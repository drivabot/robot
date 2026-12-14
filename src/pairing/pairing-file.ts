// DrivaBot - drivabot.com
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { OpError, OpErrorCode, type PairingCode } from '@drivabot/robot-lib';
import { DRIVABOT_HOME } from '../update/update-files';

/**
 * The running app's pairing state, for the CLI (`drivabot pair`, another process): written on every change. Root only:
 * its code adds the robot to whoever enters it first.
 */
const PAIRING_FILE = join(DRIVABOT_HOME, 'run', 'pairing.json');

/** What the server answered to the last enrollment key presented, and when. */
export type KeyOutcome = { result: 'accepted' | 'refused' | 'retry'; at: string };

export interface PairingFile {
  pid:         number;
  fingerprint: string;
  paired:      boolean | null;
  online:      boolean;
  code:        PairingCode | null;
  account:     { name: string; url: string } | null;
  lastKey:     KeyOutcome | null;
}

export function writePairingFile(state: PairingFile): void {
  try {
    mkdirSync(dirname(PAIRING_FILE), { recursive: true });
    // Whole or nothing: the CLI may read it at any time
    writeFileSync(`${PAIRING_FILE}.tmp`, JSON.stringify(state), { mode: 0o600 });
    renameSync(`${PAIRING_FILE}.tmp`, PAIRING_FILE);
  } catch { /* the CLI then says the app is not running */ }
}

/** null: no app wrote it, or its process is gone. Throws for a user who may not read it: root's, as the app. */
export function readPairingFile(): PairingFile | null {
  let state: PairingFile;
  try {
    state = JSON.parse(readFileSync(PAIRING_FILE, 'utf-8')) as PairingFile;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EACCES') throw new OpError(OpErrorCode.PermissionDenied, 'The pairing state is root\'s', 'sudo drivabot pair');
    return null;
  }
  try {
    process.kill(state.pid, 0);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EPERM') return null; // EPERM: alive, someone else's
  }
  return state;
}
