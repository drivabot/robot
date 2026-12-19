// DrivaBot - drivabot.com
import { z } from 'zod';

export const RobotConfigEvent = {
  Get:    'config:get',    // robot → server (with ack)
  Update: 'config:update', // server → robot (push, no ack)
} as const;

export const PinOpSchema = z.enum(['digital', 'pwm', 'servo']);
export type PinOp = z.infer<typeof PinOpSchema>;

/**
 * The maintenance jumper's pin (BCM; header pin 36, next to the GND of pin 34): both on the board's edge, near the USB
 * corner, easy to reach with a screwdriver's tip. Never driven, whatever the config. Free of I2S sound HATs (18-21),
 * hardware PWM (12, 13, 18, 19), I2C, SPI0 and the UART.
 */
export const MAINTENANCE_GPIO = 16;

/** A GPIO a config may drive (BCM number). */
export const GpioPinSchema = z.number().int().min(0)
  .refine((pin) => pin !== MAINTENANCE_GPIO, `GPIO ${MAINTENANCE_GPIO} is reserved for the maintenance jumper`);

export const PinConfigSchema = z.object({
  pin:          GpioPinSchema,
  op:           PinOpSchema,
  defaultValue: z.number(),
  // What it does when the failsafe trips (no frames, no video, the link lost): back to `defaultValue` (none), `keep`
  // its last value (a camera on servos that must not swing back to center), or this value (hazard lights on).
  onFailsafe: z.union([z.literal('keep'), z.number()]).optional(),
  // When the robot goes to sleep: `defaultValue` (none), `keep` its last value (given back on wake), or this value.
  onSleep:    z.union([z.literal('keep'), z.number()]).optional(),
  // A servo released (no pulse) a moment after the sleep put it in place: it stays there without forcing, humming or
  // drawing current; the value it was given still comes back on wake.
  releaseOnSleep: z.boolean().optional(),
  // When the robot wakes, its first start included: what the sleep kept, else `defaultValue` (none); `rest` on
  // `defaultValue` anyway; or this value (a light on). The server's frames follow.
  onWake:     z.union([z.literal('rest'), z.number()]).optional(),
});
export type PinConfig = z.infer<typeof PinConfigSchema>;

// `alsa`: a sound card of the robot (the only source before the choice existed: no `source` means `alsa`).
// `rtsp`: the audio track of the robot's local `rtspUrl` (see VideoSourceSchema). No audio: no `audio` at all.
export const AudioSourceSchema = z.enum(['alsa', 'rtsp']);
export type AudioSource = z.infer<typeof AudioSourceSchema>;

export const AudioConfigSchema = z.union([
  z.object({ source: z.literal('alsa').optional(), alsaDevice: z.string().min(1) }),
  z.object({ source: z.literal('rtsp') }),
]);
export type AudioConfig = z.infer<typeof AudioConfigSchema>;

// `rpicam`: the Pi camera. `rtsp`: the URL in the robot's local config, never sent by the server (the robot
// would open whatever it is given). No 'none': a robot is driven from its video, one without can't be driven.
export const VideoSourceSchema = z.enum(['rpicam', 'rtsp']);
export type VideoSource = z.infer<typeof VideoSourceSchema>;

export const USB_RESOLUTIONS = ['640x480', '1280x720', '1920x1080'] as const;

// The largest picture a robot streams, 1080p: beyond it the Wi-Fi saturates and the viewers' browsers struggle, for
// nothing seen on a phone. An IP camera above it is refused (its stream is copied, a Pi can't scale it down).
export const MAX_VIDEO_WIDTH  = 1920;
export const MAX_VIDEO_PIXELS = 1920 * 1080;

// A Pi camera streams at 30 fps, at one of 3 presets the owner picks from the robot's network: its size grows with
// its bitrate, all at ~0.16 bits per pixel, which keeps the Pi's Baseline H.264 clean when the robot moves (1024x768
// still broke into blocks at 0.085 to 0.1; 1296x972 left out, 6 Mbit/s at that rate). Every size is scaled from the
// sensor's 1296x972 (the OV5647's full field binned, the IMX219 scaled): the same field.
export const VIDEO_QUALITIES = ['low', 'standard', 'high'] as const;
export type VideoQuality = typeof VIDEO_QUALITIES[number];
export const RPICAM_FPS = 30;
export const RPICAM_PRESETS: Record<VideoQuality, { width: number; height: number; bitrate: number }> = {
  low:      { width: 640,  height: 480, bitrate: 1_500_000 },
  standard: { width: 800,  height: 600, bitrate: 2_300_000 },
  high:     { width: 1024, height: 768, bitrate: 3_800_000 },
};

const sourceBase = {
  id:    z.string().regex(/^[a-z0-9-]{1,32}$/),
  name:  z.string().trim().min(1).max(32),
  // Flips the viewers apply (a camera mounted the other way): the robot streams the picture as it comes, so two
  // sources that differ only by them switch without a restart.
  hflip: z.boolean().optional(),
  vflip: z.boolean().optional(),
};

/**
 * A video source the owner set up, one of which streams at a time (chosen from the video card). Two sources may use
 * the same camera with other settings (flipped, another size). `rtsp`: the robot's local IP camera, its address never
 * sent by the server. `shell`: a terminal the robot draws, running one of a fixed set of commands (never one sent).
 */
export const VideoSourceDefSchema = z.discriminatedUnion('kind', [
  z.object({
    ...sourceBase, kind: z.literal('rpicam'),
    camera:  z.number().int().min(0).max(7).optional(),
    // Absent: standard.
    quality: z.enum(VIDEO_QUALITIES).optional(),
  }),
  z.object({
    ...sourceBase, kind: z.literal('usb'),
    // A V4L2 capture device: the robot opens nothing else whatever it is sent.
    device:     z.string().regex(/^\/dev\/video\d{1,3}$/),
    resolution: z.enum(USB_RESOLUTIONS).optional(),
    fps:        z.number().int().min(1).max(60).optional(),
  }),
  z.object({ ...sourceBase, kind: z.literal('rtsp') }),
  // `command`: one of the robot's own commands (`robot.commands.set`), named only: its text never leaves the robot.
  z.object({
    ...sourceBase, kind: z.literal('shell'),
    show:    z.enum(['logs', 'top', 'command']),
    command: z.string().regex(/^[a-z0-9-]{1,32}$/).optional(),
  }),
]);
export type VideoSourceDef  = z.infer<typeof VideoSourceDefSchema>;
export type VideoSourceKind = VideoSourceDef['kind'];

export const MAX_VIDEO_SOURCES = 8;

// Absent: `rpicam`, what every robot streamed before the choice existed. `source` stays for robots older than
// `sources` (their config needs it): set to the first source they can stream.
export const VideoConfigSchema = z.object({
  source:  VideoSourceSchema,
  sources: z.array(VideoSourceDefSchema).max(MAX_VIDEO_SOURCES).optional(),
}).refine((v) => new Set(v.sources?.map((s) => s.id)).size === (v.sources?.length ?? 0), { message: 'Two video sources share an id', path: ['sources'] });
export type VideoConfig = z.infer<typeof VideoConfigSchema>;

/** The sources of a config: its list, or the one source of a config from before the list. */
export function videoSources(video: VideoConfig | undefined): VideoSourceDef[] {
  if (video?.sources?.length) return video.sources;
  return [{ id: 'camera', name: 'Camera', kind: video?.source ?? 'rpicam' }];
}

/** `source` for robots older than `sources`: the first source they know how to stream. */
export function legacyVideoSource(sources: readonly VideoSourceDef[]): VideoSource {
  const known = sources.find((s): s is Extract<VideoSourceDef, { kind: VideoSource }> => s.kind === 'rpicam' || s.kind === 'rtsp');
  return known?.kind ?? 'rpicam';
}

/**
 * The sound published while a source streams, from its kind: the IP camera's own, the robot's microphone for the
 * others. `null`: none (the robot has no audio set, its owner's choice for every source).
 */
export function sourceAudio(source: VideoSourceDef, robotAudio: AudioConfig | undefined): AudioConfig | null {
  if (!robotAudio) return null;
  return source.kind === 'rtsp' ? { source: 'rtsp' } : robotAudio;
}

/** The source that streams: the chosen one while it is still in the list, else the first. */
export function activeVideoSource(sources: readonly VideoSourceDef[], chosen: string | null | undefined): VideoSourceDef {
  return sources.find((s) => s.id === chosen) ?? sources[0]!;
}

export const RobotVideoEvent = {
  // server → robot (acked `WsResponse`): stream this source from now on, only the video restarts.
  Select: 'video:select',
} as const;

export const RobotVideoSelectPayloadSchema = z.object({ sourceId: z.string() });
export type RobotVideoSelectPayload = z.infer<typeof RobotVideoSelectPayloadSchema>;

// A camera's pan / tilt / zoom, driven through the camera named in the robot's local config (never sent by the
// server). `speed`: the value is a velocity, 0 stops. `position`: the value is where the axis goes, -1..1 end to end.
export const PtzAxisSchema = z.enum(['pan', 'tilt', 'zoom']);
export type PtzAxis = z.infer<typeof PtzAxisSchema>;

export const PtzModeSchema = z.enum(['speed', 'position']);
export type PtzMode = z.infer<typeof PtzModeSchema>;

export const PtzAxisConfigSchema = z.object({ axis: PtzAxisSchema, mode: PtzModeSchema });
export type PtzAxisConfig = z.infer<typeof PtzAxisConfigSchema>;

// Lean config — only what the robot needs at runtime
/** When the robot may move to a stronger saved Wi-Fi: each moment the owner turned on. */
export const WifiRoamingSchema = z.object({
  /** The failsafe held 5 s on a lost link: nobody drives anyway. */
  linkLost: z.boolean().optional(),
  /** Asleep, checked every 2 minutes. */
  asleep:   z.boolean().optional(),
  /** Another access point of the network it is on counts too (a router's other band, a mesh node). Absent: yes. */
  sameNetwork: z.boolean().optional(),
});
export type WifiRoaming = z.infer<typeof WifiRoamingSchema>;

export const RobotConfigSchema = z.object({
  pins:    z.array(PinConfigSchema).optional(),
  ptz:     z.array(PtzAxisConfigSchema).optional(),
  // The camera can't move pan and tilt together (Tapo): in speed, one of the two moves, the one pushed last.
  ptzOneAxis: z.boolean().optional(),
  // Moves to a clearly stronger saved Wi-Fi when nobody drives: the link lost for 5 s, asleep, each the owner's choice.
  // Absent, or both off: never.
  wifiRoaming: WifiRoamingSchema.optional(),
  audio:   AudioConfigSchema.optional(),
  video:   VideoConfigSchema.optional(),
});
export type RobotConfig = z.infer<typeof RobotConfigSchema>;

// Payload the server sends back on config:get ack
export const RobotConfigInitSchema = z.object({
  robotId:       z.string(),
  videoWhipUrl:  z.string(),
  audioWhipUrl:  z.string(),
  /** The WHIP `Authorization` of this connection only: void once it closes, never a lasting secret in ffmpeg's args. */
  publishToken:  z.string(),
  config:        RobotConfigSchema,
  /** The video source chosen from the video card (kept by the server, not in the config): the first when absent. */
  videoSource:   z.string().optional(),
});
export type RobotConfigInit = z.infer<typeof RobotConfigInitSchema>;
