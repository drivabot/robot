// DrivaBot - drivabot.com
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, type KeyObject } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { ED25519_HEX_RE, OpError, OpErrorCode, robotFingerprint } from '@drivabot/robot-lib';
import { DRIVABOT_HOME } from '../update/update-files';

/** Generated on the first start, kept across updates and reinstalls (the Docker volume holds it too). */
export const IDENTITY_FILE = join(DRIVABOT_HOME, 'identity.key');

// An Ed25519 PKCS#8 / SPKI DER is a fixed prefix + the 32 raw bytes: the hex seed and public key are those bytes.
const PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');
const SPKI_PREFIX_LENGTH = 12;

export interface RobotIdentity {
  publicKey:   string;
  fingerprint: string;
  source:      'config' | 'generated';
  /** Hex signature of `message`. */
  sign(message: string): string;
}

function fromSeed(seed: string, source: RobotIdentity['source']): RobotIdentity {
  if (!ED25519_HEX_RE.test(seed)) throw new Error(`Invalid identity key (${source}): 64 hex characters expected`);
  const key: KeyObject = createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, Buffer.from(seed, 'hex')]), format: 'der', type: 'pkcs8' });
  const spki = createPublicKey(key).export({ format: 'der', type: 'spki' });
  const publicKey = spki.subarray(SPKI_PREFIX_LENGTH).toString('hex');
  return {
    publicKey,
    fingerprint: robotFingerprint(publicKey),
    source,
    sign: (message) => sign(null, Buffer.from(message), key).toString('hex'),
  };
}

function generateSeed(): string {
  const { privateKey } = generateKeyPairSync('ed25519');
  return privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(PKCS8_PREFIX.length).toString('hex');
}

/** The configured key (env / config file) when set, the generated one otherwise; null when there is none yet. */
export function readIdentity(configured: string | undefined): RobotIdentity | null {
  if (configured) return fromSeed(configured.trim().toLowerCase(), 'config');
  if (!existsSync(IDENTITY_FILE)) return null;
  let seed: string;
  try {
    seed = readFileSync(IDENTITY_FILE, 'utf-8').trim();
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'EACCES' || code === 'EPERM') throw new OpError(OpErrorCode.PermissionDenied, `No access to ${IDENTITY_FILE}`, 'Run it as root: sudo drivabot …');
    throw e;
  }
  return fromSeed(seed, 'generated');
}

/** Like `readIdentity`, generating and saving the key on the first start. */
export function loadIdentity(configured: string | undefined): { identity: RobotIdentity; created: boolean } {
  const existing = readIdentity(configured);
  if (existing) return { identity: existing, created: false };
  const seed = generateSeed();
  mkdirSync(dirname(IDENTITY_FILE), { recursive: true });
  writeFileSync(IDENTITY_FILE, `${seed}\n`, { mode: 0o600, flag: 'wx' });
  return { identity: fromSeed(seed, 'generated'), created: true };
}
