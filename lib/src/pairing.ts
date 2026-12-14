// DrivaBot - drivabot.com
import { z } from 'zod';
import { ENROLL_KEY_RE } from './setup';

/** On the `/pairing` namespace, server → robot. */
export const PairingEvent = {
  /** A code to show, sent on connect and again before it expires. */
  Code:    'pairing:code',
  /** Someone claimed it: the robot connects to `/robot`, its identity now known. */
  Claimed: 'pairing:claimed',
} as const;


/** On the `/pairing` namespace, robot -> server. */
export const PairingRobotEvent = {
  /**
   * Its enrollment key (setup file, `drivabot pair <key>`, DRIVABOT_ENROLL_KEY), acked `PairingRedeemResult`: accepted,
   * `Claimed` follows.
   */
  Redeem: 'pairing:redeem',
} as const;

export const PairingRedeemSchema = z.object({ key: z.string().regex(ENROLL_KEY_RE) });
export type PairingRedeem = z.infer<typeof PairingRedeemSchema>;

export const PairingRedeemError = {
  /** Unknown, used, expired or revoked: the robot forgets it and shows its code. */
  Invalid:     'token_invalid', // the value of 2.0.0 robots, which presented a token: they drop it and show their code
  RateLimited: 'rate_limited',
} as const;
export type PairingRedeemResult = { robotId: string } | { error: (typeof PairingRedeemError)[keyof typeof PairingRedeemError] };

export const PairingCodeSchema = z.object({
  code:      z.string(),
  /** The web page that claims it. */
  url:       z.url(),
  expiresAt: z.string(), // ISO date
});
export type PairingCode = z.infer<typeof PairingCodeSchema>;

export const PairingClaimedSchema = z.object({ robotId: z.string() });
export type PairingClaimed = z.infer<typeof PairingClaimedSchema>;
