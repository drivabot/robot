// DrivaBot - drivabot.com
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { configPaths } from '../config/config-file';
import { DRIVABOT_HOME } from '../update/update-files';

export type MaintenanceTrigger = 'env' | 'jumper' | 'file' | 'held';
/** Written before a restart its own changes cause, so the window reopens once the robot is back; consumed at start. */
const MARKER = join(DRIVABOT_HOME, 'maintenance');
/** An empty file put on the SD card from a PC, next to drivabot.config.json; consumed on entry. */
export const MAINTENANCE_TRIGGER_FILE = 'drivabot-maintenance';

/** True when a trigger file was there (now removed). */
export function consumeTriggerFile(): boolean {
  let found = false;
  for (const dir of new Set(configPaths().map((path) => dirname(path)))) {
    const path = join(dir, MAINTENANCE_TRIGGER_FILE);
    if (!existsSync(path)) continue;
    rmSync(path, { force: true });
    found = true;
  }
  return found;
}

const TRIGGERS: readonly MaintenanceTrigger[] = ['env', 'jumper', 'file', 'held'];

export function consumeMarker(): MaintenanceTrigger | null {
  let trigger: string;
  try { trigger = readFileSync(MARKER, 'utf-8').trim(); } catch { return null; }
  rmSync(MARKER, { force: true });
  return TRIGGERS.find((t) => t === trigger) ?? 'file';
}

export function writeMarker(trigger: MaintenanceTrigger): void {
  mkdirSync(dirname(MARKER), { recursive: true });
  writeFileSync(MARKER, `${trigger}
`);
}

/** True when there was one. */
export function clearMarker(): boolean {
  if (!existsSync(MARKER)) return false;
  rmSync(MARKER, { force: true });
  return true;
}
