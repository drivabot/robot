// DrivaBot - drivabot.com
// Shared helper for the robot/scripts/remote-*.mjs deploy scripts. Uses a dedicated SSH key (see
// setup-ssh-key.mjs) instead of sshpass, and scp instead of rsync — both sshpass and rsync aren't
// available on native Windows, so this works without WSL/git-bash.
import { config } from 'dotenv';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, posix } from 'node:path';
import { SCRIPTS_DIR, ROBOT_DIR } from './paths.mjs';

export { SCRIPTS_DIR, ROBOT_DIR };
export const KEY_PATH = join(SCRIPTS_DIR, '.ssh', 'id_drivabot');

config({ path: join(SCRIPTS_DIR, '.env') });

export const PI_USER = process.env.PI_USER;
export const PI_HOST = process.env.PI_HOST;
export const PI_DIR = process.env.PI_DIR;

// Resolves with stdout when `capture` is set (it is then not shown), else with nothing.
function run(cmd, args, { input, silent, capture } = {}) {
  return new Promise((resolve, reject) => {
    const stdio = silent ? 'ignore' : [input !== undefined ? 'pipe' : 'inherit', capture ? 'pipe' : 'inherit', 'inherit'];
    const child = spawn(cmd, args, { stdio });
    if (input !== undefined && !silent) child.stdin.end(input);
    let out = '';
    child.stdout?.on('data', (d) => { out += d; });
    child.on('exit', (code) => (code === 0 ? resolve(capture ? out : undefined) : reject(new Error(`${cmd} exited with code ${code}`))));
    child.on('error', reject);
  });
}

// The dedicated key (`pnpm setup:ssh-key`) when there is one, else your own key or agent. Never a password prompt.
const sshFlags = [...(existsSync(KEY_PATH) ? ['-i', KEY_PATH] : []), '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=no'];

// remoteCmd is forwarded as-is to the Pi's own shell — no local shell involved, so no local
// quoting concerns (only the remote/Pi-side bash quoting rules apply, same as the old scripts).
export function ssh(remoteCmd, { connectTimeout, input, silent, capture } = {}) {
  const timeoutFlags = connectTimeout ? ['-o', `ConnectTimeout=${connectTimeout}`] : [];
  return run('ssh', [...sshFlags, ...timeoutFlags, `${PI_USER}@${PI_HOST}`, remoteCmd], { input, silent, capture });
}

/** The release's config file on the Pi: the SD card's (/boot/firmware) when there is one, since it wins; /boot otherwise. */
export async function releaseConfigPath() {
  const sd = '/boot/firmware/drivabot.config.json';
  return (await ssh(`[ -f ${sd} ]`, { silent: true }).then(() => true, () => false)) ? sd : '/boot/drivabot.config.json';
}

/**
 * Sets the identity key and server in a robot config file on the Pi, keeping its other (local-only) keys and dropping
 * the pre-identity `token`. The JSON goes through stdin, never through the shell, so no value is ever quoted.
 */
export async function writeRobotConfig(path, { identityKey, serverUrl }, { sudo = false } = {}) {
  const pre = sudo ? 'sudo ' : '';
  let current = {};
  try { current = JSON.parse((await ssh(`${pre}cat ${path} 2>/dev/null || true`, { capture: true })) || '{}'); }
  catch { console.warn(`==> ${path} is not valid JSON: rewritten from scratch`); }
  const { token: _legacy, ...kept } = current;
  await ssh(`${pre}tee ${path} > /dev/null`, { input: JSON.stringify({ ...kept, serverUrl, identityKey }, null, 2) + '\n' });
}

export function scp(args) {
  return run('scp', [...sshFlags, ...args]);
}

export function remote(path) {
  return `${PI_USER}@${PI_HOST}:${path}`;
}

export async function isPiOnline() {
  try {
    await ssh('true', { connectTimeout: 3, silent: true });
    return true;
  } catch {
    return false;
  }
}

// scp has no --delete: wipe the remote dir first, so stale files never linger. The target must not exist, so
// scp creates it with the content (`join(dir, '.')` drops the dot and nested dist/dist).
export async function syncDir(localDir, remoteDir) {
  await ssh(`rm -rf ${remoteDir} && mkdir -p ${posix.dirname(remoteDir)}`);
  await scp(['-r', localDir, remote(remoteDir)]);
}
