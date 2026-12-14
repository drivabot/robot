// DrivaBot - drivabot.com
import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { DRIVABOT_HOME } from '../update/update-files';

/** Off the SD card's FAT partition (readable by anyone holding the card): `scrypt:<salt>:<hash>`, hex. */
const PIN_FILE = join(DRIVABOT_HOME, 'local-page-pin');
const KEY_LENGTH = 32;

export function pinSet(): boolean {
  return existsSync(PIN_FILE);
}

/** null removes it. True when one is set afterwards. */
export function writePin(pin: string | null): boolean {
  if (pin === null) { rmSync(PIN_FILE, { force: true }); return false; }
  const salt = randomBytes(16);
  mkdirSync(dirname(PIN_FILE), { recursive: true });
  writeFileSync(PIN_FILE, `scrypt:${salt.toString('hex')}:${scryptSync(pin, salt, KEY_LENGTH).toString('hex')}\n`, { mode: 0o600 });
  return true;
}

export function verifyPin(pin: string): boolean {
  let stored: string;
  try { stored = readFileSync(PIN_FILE, 'utf-8').trim(); } catch { return false; }
  const [scheme, salt, hash] = stored.split(':');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(pin, Buffer.from(salt, 'hex'), expected.length);
  return expected.length === KEY_LENGTH && timingSafeEqual(actual, expected);
}
