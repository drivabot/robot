// DrivaBot - drivabot.com
import { existsSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { OpError, OpErrorCode } from '@drivabot/robot-lib';

/** The local config: only what the server must never send (secrets, URLs the robot opens). */
export interface LocalConfigFile {
  identityKey?: string;
  serverUrl?: string;
  rtspUrl?:   string;
  onvif?:     string;
  /** `off`: the maintenance jumper's GPIO is not read (a HAT uses it). */
  maintenanceJumper?: 'on' | 'off';
}
export type LocalConfigKey = keyof LocalConfigFile;

/** Env overrides the files (Docker sets them in its compose file). */
export const CONFIG_ENV: Record<LocalConfigKey, string> = {
  identityKey: 'IDENTITY_KEY', serverUrl: 'SERVER_URL', rtspUrl: 'RTSP_URL', onvif: 'ONVIF_URL',
  maintenanceJumper: 'MAINTENANCE_JUMPER',
};

// Raspberry Pi OS Bookworm and later mount the FAT partition a PC sees at /boot/firmware; /boot is the root filesystem.
const ROOT_FILE = '/boot/drivabot.config.json';
const SD_FILE   = '/boot/firmware/drivabot.config.json';

/** Read in this order, the last one winning: a value written on the SD card from a PC beats the installed one. */
export function configPaths(): string[] {
  const own = process.env.DRIVABOT_CONFIG_PATH;
  return own ? [own] : [ROOT_FILE, SD_FILE];
}

/** The file that wins, so a written value is never shadowed: the SD card's when there is one. */
export function configWritePath(): string {
  return process.env.DRIVABOT_CONFIG_PATH ?? (existsSync(SD_FILE) ? SD_FILE : ROOT_FILE);
}

export interface ConfigFileRead {
  path:   string;
  state:  'loaded' | 'missing' | 'unreadable';
  values: LocalConfigFile;
}

function readOne(path: string): ConfigFileRead {
  if (!existsSync(path)) return { path, state: 'missing', values: {} };
  let text: string;
  try {
    text = readFileSync(path, 'utf-8');
  } catch (e) {
    // chmod 600 on /boot: a user other than root (the CLI without sudo) can't read it.
    if (isPermissionError(e)) return { path, state: 'unreadable', values: {} };
    throw e;
  }
  try {
    return { path, state: 'loaded', values: JSON.parse(text) as LocalConfigFile };
  } catch (e) {
    throw new OpError(OpErrorCode.InvalidInput, `${path} is not valid JSON: ${(e as Error).message}`, 'Fix or delete the file');
  }
}

export function readConfigFiles(): ConfigFileRead[] {
  return configPaths().map(readOne);
}

export function mergeConfigFiles(reads: readonly ConfigFileRead[]): LocalConfigFile {
  return reads.reduce<LocalConfigFile>((config, read) => ({ ...config, ...read.values }), {});
}

/** Where a robot connects when nothing else is set: a fresh install, a compose file without SERVER_URL. */
export const DEFAULT_SERVER_URL = 'https://api.drivabot.com';

/** The env var when set, the files otherwise. Empty counts as unset: a compose file's `SERVER_URL:` must not hide the file's. */
export function effectiveValue(key: LocalConfigKey, file: LocalConfigFile): string | undefined {
  return process.env[CONFIG_ENV[key]] || file[key] || undefined;
}

export function effectiveServerUrl(file: LocalConfigFile): string {
  return effectiveValue('serverUrl', file) ?? DEFAULT_SERVER_URL;
}

/**
 * Merges `patch` into the winning file: `undefined` keeps a key, `null` removes it, from every file (a lower one
 * would show through otherwise). Atomic per file: a power cut never leaves half a JSON.
 */
export function writeConfigFile(patch: { [K in LocalConfigKey]?: string | null }): { path: string; changed: LocalConfigKey[] } {
  const path = configWritePath();
  const keys = (Object.keys(patch) as LocalConfigKey[]).filter((key) => patch[key] !== undefined);
  const changed = new Set<LocalConfigKey>();

  const targets = new Set([path, ...configPaths().filter((p) => existsSync(p))]);
  for (const target of targets) {
    const read = readOne(target);
    if (read.state === 'unreadable') throw permissionDenied(target);
    const next: Record<string, unknown> = { ...read.values };
    for (const key of keys) {
      const value = patch[key];
      if (value === null) {
        if (key in next) { delete next[key]; changed.add(key); }
      } else if (target === path && next[key] !== value) {
        next[key] = value;
        changed.add(key);
      }
    }
    if (target !== path && read.state === 'missing') continue;
    write(target, next);
  }
  return { path, changed: [...changed] };
}

function write(path: string, values: Record<string, unknown>): void {
  const tmp = `${path}.tmp`;
  try {
    // 600: it may hold secrets (camera credentials, an identity key). Ignored on the FAT partition, which has no permissions.
    writeFileSync(tmp, `${JSON.stringify(values, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, path);
  } catch (e) {
    if (isPermissionError(e)) throw permissionDenied(path);
    throw e;
  }
}

function isPermissionError(e: unknown): boolean {
  const code = (e as NodeJS.ErrnoException).code;
  return code === 'EACCES' || code === 'EPERM';
}

function permissionDenied(path: string): OpError {
  return new OpError(OpErrorCode.PermissionDenied, `No access to ${path}`, 'Run it as root: sudo drivabot …');
}
