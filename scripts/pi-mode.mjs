#!/usr/bin/env node
// DrivaBot - drivabot.com
// Run FROM dev machine. Picks which build the Pi runs: `dev` (drivabot-dev, dist/ synced by deploy:dist) or `release`
// (drivabot, /opt/drivabot/current, kept up to date by the server). Only one is enabled, so a reboot keeps the mode.
// Usage: node scripts/pi-mode.mjs [dev|release]  (no argument: show the current mode). With SERVER_URL and IDENTITY_KEY set,
// `release` also points the release at that server (/boot/drivabot.config.json); the workspace's `pi:release <env>` sets them.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scp, ssh, remote, writeRobotConfig, releaseConfigPath, SCRIPTS_DIR, PI_DIR } from './pi.mjs';

const DEV = 'drivabot-dev';
const RELEASE = 'drivabot';

const succeeds = (cmd) => ssh(cmd, { silent: true }).then(() => true, () => false);

export async function installDevService() {
  console.log(`==> Installing the ${DEV} service...`);
  await scp([join(SCRIPTS_DIR, 'install-service.sh'), remote('/tmp/drivabot-install-service.sh')]);
  await ssh(`ROBOT_DIR=${PI_DIR} bash /tmp/drivabot-install-service.sh`);
}

export async function currentMode() {
  if (await succeeds(`systemctl is-enabled --quiet ${DEV}`)) return 'dev';
  if (await succeeds(`systemctl is-enabled --quiet ${RELEASE}`)) return 'release';
  return 'none';
}

/** Leaves the dev service enabled but stopped: deploy:dist starts it once dist/ is synced. */
export async function enterDevMode() {
  if (!(await succeeds(`[ -f /etc/systemd/system/${DEV}.service ]`))) await installDevService();
  if (await succeeds(`systemctl is-enabled --quiet ${RELEASE}`)) console.log(`==> Release service disabled (back with pnpm pi:mode release, or the workspace's pnpm pi:release <env>)`);
  await ssh(`sudo systemctl disable --now ${RELEASE} 2>/dev/null; sudo systemctl stop ${DEV}; sudo systemctl enable --quiet ${DEV}`);
}

async function enterReleaseMode() {
  if (!(await succeeds('[ -e /opt/drivabot/current ]'))) {
    throw new Error('No release installed on the Pi: run the install command from the README first.');
  }
  const { IDENTITY_KEY, SERVER_URL } = process.env;
  if (IDENTITY_KEY && SERVER_URL) {
    const path = await releaseConfigPath();
    console.log(`==> Writing ${path} (${SERVER_URL})...`);
    await writeRobotConfig(path, { identityKey: IDENTITY_KEY, serverUrl: SERVER_URL }, { sudo: true });
  }
  await ssh(`sudo systemctl disable --now ${DEV} 2>/dev/null; sudo systemctl enable --now ${RELEASE}; sudo systemctl restart ${RELEASE}`);
  await ssh('readlink /opt/drivabot/current | xargs basename | sed "s/^/==> Release mode: /"');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  if (mode === 'dev') {
    await enterDevMode();
    console.log('==> Dev mode: the Pi runs dist/ once deployed (pnpm deploy:dist or dev:remote).');
  } else if (mode === 'release') {
    await enterReleaseMode();
  } else if (!mode) {
    console.log(`==> Current mode: ${await currentMode()}`);
  } else {
    console.error('Usage: pi-mode.mjs [dev|release]');
    process.exit(1);
  }
}
