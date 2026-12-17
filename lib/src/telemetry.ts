// DrivaBot - drivabot.com
import { z } from 'zod';

export const RobotTelemetryEvent = {
  // robot → server, volatile: its frames (`RobotFrame`) on the socket when its UDP channel is down.
  Frame: 'telemetry:frame',
  // Before the frames (robots up to 1.0.x), still taken from them:
  Push: 'telemetry:push', // robot → server (fire-and-forget, every 2s)
  Ptz:  'telemetry:ptz',  // robot → server: `RobotPtzReport` while the camera moves (~3/s), the OSD cross following it
  Failsafe: 'telemetry:failsafe', // robot → server: `RobotFailsafeReport` when its failsafe trips or clears
} as const;

export const RobotStatusSchema = z.enum(['connecting', 'sleeping', 'awake', 'error', 'updating']);
export type RobotStatus = z.infer<typeof RobotStatusSchema>;

export const BatteryDataSchema = z.object({
  voltage:  z.number(), // V
  current:  z.number(), // mA (positive = charging, negative = discharging)
  charging: z.boolean(),
});
export type BatteryData = z.infer<typeof BatteryDataSchema>;

export const NetworkQualitySchema = z.object({
  dbm:     z.number(), // signal level in dBm
  percent: z.number(), // 0–100 %
});
export type NetworkQuality = z.infer<typeof NetworkQualitySchema>;

/** Where the camera points, as it reports it: -1..1 end to end. An axis the camera lacks (no zoom) is absent. */
export const PtzPositionSchema = z.object({
  pan:  z.number().optional(),
  tilt: z.number().optional(),
  zoom: z.number().optional(),
});
export type PtzPosition = z.infer<typeof PtzPositionSchema>;

/** A position saved in the camera (its app), a preset output's `ptzPreset` is its token. */
export const PtzPresetSchema = z.object({ token: z.string(), name: z.string() });
export type PtzPreset = z.infer<typeof PtzPresetSchema>;

/** Why the failsafe holds the outputs at rest: no pin frame for 500 ms (`link`), or no video going out (`video`). */
export const FailsafeReasonSchema = z.enum(['link', 'video']);
export type FailsafeReason = z.infer<typeof FailsafeReasonSchema>;

export const RobotTelemetryDataSchema = z.object({
  status:         RobotStatusSchema,
  errors:         z.array(z.string()),
  cpuLoad:        z.number(), // 0–100 %
  socTemp:        z.number(), // °C
  ramUsed:        z.number(), // 0–100 %
  uptime:         z.number(), // seconds
  networkQuality: NetworkQualitySchema.nullable(),
  battery:        BatteryDataSchema.nullable(),
  // Optional: robots older than PTZ don't send it.
  ptz:            PtzPositionSchema.nullable().optional(),
  // The camera's presets, for the config editor; null until the camera answers.
  ptzPresets:     z.array(PtzPresetSchema).nullable().optional(),
  // The outputs held at rest: the pin frames stopped (link or driver gone), or the video did. Optional: older robots.
  failsafe:       z.boolean().optional(),
  // Why, while it is tripped. Optional: older robots only know the pin frames (`link`).
  failsafeReason: FailsafeReasonSchema.nullable().optional(),
});
export type RobotTelemetryData = z.infer<typeof RobotTelemetryDataSchema>;

export const RobotPtzReportSchema = RobotTelemetryDataSchema.pick({ ptz: true });
export type RobotPtzReport = z.infer<typeof RobotPtzReportSchema>;

export const RobotFailsafeReportSchema = RobotTelemetryDataSchema.pick({ failsafe: true, failsafeReason: true });
export type RobotFailsafeReport = z.infer<typeof RobotFailsafeReportSchema>;

/**
 * Robot → server, like a radio receiver's telemetry: awake, every 2 ROBOT_FRAME_MS on its UDP channel (`RtcRobotFrame`),
 * every ROBOT_SOCKET_FRAME_MS on the socket when the channel is down; asleep, every second; at once on a change of
 * status or failsafe. A whole state each time, a lost one replaced by the next.
 */
export const RobotFrameSchema = z.object({
  // Grows with each frame: one older than the last taken (the channel is unordered) is dropped.
  s:        z.number().int().nonnegative(),
  // The last pin frame applied (its `s`, 0 none yet on this connection), and how many ms ago: what the robot does now.
  a:        z.number().int().nonnegative(),
  ad:       z.number().nonnegative(),
  // Pin frames received on this connection, and the highest `s` among them: how many of the server's got through.
  r:        z.number().int().nonnegative(),
  h:        z.number().int().nonnegative(),
  status:   RobotStatusSchema,
  failsafe: FailsafeReasonSchema.nullable(),
  ptz:      PtzPositionSchema.nullable(),
  // The full telemetry: every 2 s, and at once on a change of status.
  tel:      RobotTelemetryDataSchema.optional(),
});
export type RobotFrame = z.infer<typeof RobotFrameSchema>;

/** The robot's frame period on its UDP channel, the server's own (its pin frames) included. */
export const ROBOT_FRAME_MS        = 20;
/** On the socket: nothing is lost there, the period only says the robot is still there. */
export const ROBOT_SOCKET_FRAME_MS = 100;
