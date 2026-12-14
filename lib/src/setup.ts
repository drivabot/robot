// DrivaBot - drivabot.com
import { z } from 'zod';

/**
 * Put on the SD card next to drivabot.config.json: prepared on drivabot.com (built in the owner's browser, so the Wi-Fi
 * and camera never reach the server), read once when the robot starts, then deleted.
 */
export const SETUP_FILE = 'drivabot-setup.json';

/**
 * `dbk_` and 32 random bytes, base64url: an enrollment key made on drivabot.com (one robot or many, until it expires or
 * is revoked). The robot presenting it joins the account that made it. The server keeps only its hash.
 */
export const ENROLL_KEY_RE = /^dbk_[A-Za-z0-9_-]{43}$/;

export const SetupFileSchema = z.object({
  version:      z.literal(1),
  /** The robot presents it once online: it joins the account that made it, no code to type. */
  enrollKey:    z.string().regex(ENROLL_KEY_RE).optional(),
  /** The server that made the key (its default: https://api.drivabot.com). */
  serverUrl:    z.url().optional(),
  wifi:         z.object({ ssid: z.string().min(1).max(32), password: z.string().min(8).max(63).optional() }).optional(),
  rtspUrl:      z.url().optional(),
  onvif:        z.url().optional(),
});
export type SetupFile = z.infer<typeof SetupFileSchema>;
