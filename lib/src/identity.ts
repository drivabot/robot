// DrivaBot - drivabot.com
import { z } from 'zod';

/**
 * A robot's identity is an Ed25519 key pair it generates itself: the private key never leaves it, the server knows the
 * public key only. Both are hex (the private key is its 32-byte seed), so they fit an env var or a vault field.
 */
export const ED25519_HEX_RE = /^[0-9a-f]{64}$/;

export const RobotNamespace = {
  Robot:   '/robot',
  /** An identity no robot has yet: it waits there to be claimed with a code. */
  Pairing: '/pairing',
} as const;

/**
 * Server -> robot on `/robot`, sent (payload `{}`) right before the server closes a session: another connection proved
 * the same identity and took its place (a restart before the old socket timed out, or a second device with this key).
 */
export const RobotSessionEvent = {
  Replaced: 'session:replaced',
  /** Sent on connect: which robot this identity is, and where its owner manages it (its local page links to it). */
  Info:     'session:info',
} as const;

export const RobotSessionInfoSchema = z.object({ robotId: z.string(), name: z.string(), webUrl: z.url() });
export type RobotSessionInfo = z.infer<typeof RobotSessionInfoSchema>;

/**
 * What the robot signs to connect: the connection's Engine.IO id, picked by the server for each connection and known to
 * the client before it sends its handshake, so a signature is worth one connection only (no nonce, no clock).
 */
export function robotAuthMessage(namespace: (typeof RobotNamespace)[keyof typeof RobotNamespace], connectionId: string): string {
  return `drivabot-robot-auth:${namespace}:${connectionId}`;
}

/** Short and public, shown where people match a robot to its page: logs, the pairing page, later the hotspot SSID. */
export function robotFingerprint(publicKey: string): string {
  return `drivabot-${publicKey.slice(0, 4).toUpperCase()}`;
}
