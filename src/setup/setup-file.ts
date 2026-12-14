// DrivaBot - drivabot.com
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { SETUP_FILE, SetupFileSchema, type SetupFile } from '@drivabot/robot-lib';
import { configPaths, writeConfigFile } from '../config/config-file';
import { DRIVABOT_HOME } from '../update/update-files';
import { LogService } from '../log/log.service';

/**
 * The enrollment key (setup file, `drivabot pair <key>`), off the SD card's FAT partition: presented once online, removed
 * once the server answered for it. The running app watches it: a key written by the CLI is presented at once.
 */
export const ENROLL_KEY_FILE = join(DRIVABOT_HOME, 'enroll-key');
/** A key in the environment (an image or a compose file made for many robots): presented while the robot is unpaired. */
export const ENROLL_KEY_ENV = 'DRIVABOT_ENROLL_KEY';

/**
 * The setup file put on the SD card (prepared on drivabot.com): its server and camera go into the local config, its
 * enrollment key aside, and it is deleted. Read before the local config, so they apply on this very start. Its Wi-Fi is
 * returned, for NetworkManager. An unreadable file is renamed `.invalid`, never read again.
 */
export function applySetupFile(log: LogService): SetupFile['wifi'] | null {
  for (const dir of new Set(configPaths().map((path) => dirname(path)))) {
    const path = join(dir, SETUP_FILE);
    if (!existsSync(path)) continue;
    let setup: SetupFile | null = null;
    let problem = '';
    try {
      const parsed = SetupFileSchema.safeParse(JSON.parse(readFileSync(path, 'utf-8')));
      if (parsed.success) setup = parsed.data;
      else problem = parsed.error.issues.map((i) => `${i.path.join('.') || 'file'}: ${i.message}`).join('; ');
    } catch (e) {
      problem = (e as Error).message;
    }
    if (!setup) {
      log.error(`${path} is not a valid setup file (${problem}): renamed ${SETUP_FILE}.invalid`);
      renameSync(path, `${path}.invalid`);
      continue;
    }
    const { changed } = writeConfigFile({ serverUrl: setup.serverUrl, rtspUrl: setup.rtspUrl, onvif: setup.onvif });
    if (setup.enrollKey) writeEnrollKey(setup.enrollKey);
    rmSync(path, { force: true });
    log.info(`Setup file applied and removed: ${[...changed, setup.enrollKey && 'enrollment key', setup.wifi && `Wi-Fi ${setup.wifi.ssid}`].filter(Boolean).join(', ') || 'nothing'}`);
    return setup.wifi ?? null;
  }
  return null;
}

/** The key file, else the environment's: `source` says which, as only the file can be removed. */
export function readEnrollKey(): { key: string; source: 'file' | 'env' } | null {
  try {
    const key = readFileSync(ENROLL_KEY_FILE, 'utf-8').trim();
    if (key) return { key, source: 'file' };
  } catch { /* none */ }
  const env = process.env[ENROLL_KEY_ENV]?.trim();
  return env ? { key: env, source: 'env' } : null;
}

export function writeEnrollKey(key: string): void {
  mkdirSync(dirname(ENROLL_KEY_FILE), { recursive: true });
  writeFileSync(ENROLL_KEY_FILE, `${key}\n`, { mode: 0o600 });
}

export function clearEnrollKey(): void {
  rmSync(ENROLL_KEY_FILE, { force: true });
}
