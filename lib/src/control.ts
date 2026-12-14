// DrivaBot - drivabot.com
import { z } from 'zod';

export const RobotControlEvent = {
  Pins: 'control:pins', // server → robot: every output (pins, and the camera axes when configured)
} as const;

const PinCommandSchema = z.union([
  z.object({ pin: z.number(), op: z.literal('digital'), value: z.union([z.literal(0), z.literal(1)]) }),
  z.object({ pin: z.number(), op: z.literal('pwm'),     value: z.number() }),
  z.object({ pin: z.number(), op: z.literal('servo'),   pulseWidth: z.number() }),
]);

const PtzValueSchema = z.number().min(-1).max(1);
const PtzVectorSchema = z.object({
  pan:  PtzValueSchema.optional(),
  tilt: PtzValueSchema.optional(),
  zoom: PtzValueSchema.optional(),
});

/**
 * The value of each configured axis (see `PtzAxisConfig`), -1..1, by mode: an axis can have both (joystick + OSD).
 * `preset`: the token of a camera preset while its button is held; the robot goes there when it changes.
 */
export const RobotPtzPayloadSchema = z.object({
  speed:    PtzVectorSchema.optional(),
  position: PtzVectorSchema.optional(),
  preset:   z.string().optional(),
});

// One message for every output: they are sent volatile, and a second message in the same tick would be dropped.
// `s`: the frame's number, the one its UDP message carries (`RtcPinsMessage`), also on the socket: the robot says which
// it applied last (`RobotFrame.a`).
export const RobotPinOutputPayloadSchema = z.object({
  pins: z.array(PinCommandSchema),
  ptz:  RobotPtzPayloadSchema.optional(),
  s:    z.number().int().nonnegative().optional(),
});

export type PinCommand            = z.infer<typeof PinCommandSchema>;
export type RobotPinOutputPayload = z.infer<typeof RobotPinOutputPayloadSchema>;
export type RobotPtzPayload       = z.infer<typeof RobotPtzPayloadSchema>;
export type PtzVector             = z.infer<typeof PtzVectorSchema>;
