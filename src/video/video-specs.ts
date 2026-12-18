// DrivaBot - drivabot.com
import { MAX_VIDEO_PIXELS, MAX_VIDEO_WIDTH, RPICAM_FPS, RPICAM_PRESETS, type VideoSourceDef } from '@drivabot/robot-lib';
import type { StreamSpec } from '../stream/ffmpeg-stream';
import { rtspInput } from '../stream/rtsp';
import { whipOutput } from '../stream/whip';

type Def<K extends VideoSourceDef['kind']> = Extract<VideoSourceDef, { kind: K }>;

const DEFAULT_FPS = 30;
// A keyframe every second: a new viewer can only start decoding on one, and a lost packet's damage lasts until the
// next (rpicam does not make one on demand). Every 0.5 s they took 40 % of a 2 Mbit/s stream (47 KB against 5.6 KB
// for the other frames), which left too little for motion: the picture broke into blocks when the robot moved.
const keyframeInterval = (fps: number) => String(Math.max(1, Math.round(fps)));

const publish = (whipUrl: string, token: string) =>
  ['-c:v', 'copy', '-map', '0:v:0', '-bsf:v', 'extract_extradata', ...whipOutput(whipUrl, token)];

// Baseline H.264 at the cameras' keyframe pace, for what arrives unencoded (a USB camera's MJPEG or YUYV, a pattern).
const encodeH264 = (fps: number, bitrate: string) =>
  ['-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-profile:v', 'baseline', '-pix_fmt', 'yuv420p',
    '-g', keyframeInterval(fps), '-b:v', bitrate];

// No probing: the format and rate are given, the stream copied. By default ffmpeg reads 5 MB first, 13 s at 3 Mbit/s;
// still 32 KB was 0.7 s of a 640x480 15 fps start (its first frames are small). The first SPS gives what it needs.
// The UDP send buffer, up to install.sh's net.core.wmem_max: ~1 s of video through a Wi-Fi stall; a bigger one only
// delivers it later, beyond it ffmpeg drops packets.
const pipedH264 = (fps: number, whipUrl: string, token: string) =>
  ['-nostats', '-progress', 'pipe:1', '-fflags', 'nobuffer+genpts+discardcorrupt', '-probesize', '4096',
    '-analyzeduration', '0', '-f', 'h264', '-r', String(fps), '-i', '-', '-ts_buffer_size', '524288', ...publish(whipUrl, token)];

// --nopreview: a headless robot; looking for an X then a DRM preview window first cost up to 1.5 s at each start.
// 4 buffers, not 6: ~20 MB less on a 416 MB Pi 3A+, whose camera start waited seconds on the memory freed for it.
// No plugin folder: rpicam dlopens every encoder (libav: ffmpeg's libraries, Mesa), preview (Qt, EGL) and
// post-processing (OpenCV) plugin at start, 1.2 s of a Pi 3A+'s 2.1 s to the first byte; its own V4L2 H.264 needs none.
const NO_PLUGINS = '/nonexistent';
const noPlugins = ['--encoder-libs', NO_PLUGINS, '--preview-libs', NO_PLUGINS, '--post-process-libs', NO_PLUGINS];

// libcamera's own words when the sensor stops sending (rpicam then restarts it, sometimes for a minute): a cable more
// often than not, as a stall alone would never tell.
const RPICAM_PROBLEMS = [
  { line: /Camera frontend has timed out/, problem: 'The camera stopped answering: check its ribbon cable at both ends (latch closed), then reboot the robot if it lasts' },
];

export function rpicamSpec(def: Def<'rpicam'>, whipUrl: string, token: string): StreamSpec {
  const fps = RPICAM_FPS;
  const { width, height, bitrate } = RPICAM_PRESETS[def.quality ?? 'standard'];
  return {
    source: {
      bin: 'rpicam-vid',
      args: ['-t', '0', '--camera', String(def.camera ?? 0), '--codec', 'h264', '--width', String(width), '--height', String(height),
        '--framerate', String(fps), '--bitrate', String(bitrate), '--low-latency', '--profile', 'baseline', '--inline',
        '--intra', keyframeInterval(fps), '--flush', '--nopreview', '--buffer-count', '4', ...noPlugins, '-o', '-'],
    },
    ffmpegArgs: pipedH264(fps, whipUrl, token),
    problems: RPICAM_PROBLEMS,
  };
}

export function usbSpec(def: Def<'usb'>, whipUrl: string, token: string): StreamSpec {
  const fps = def.fps ?? DEFAULT_FPS;
  return {
    ffmpegArgs: ['-nostats', '-progress', 'pipe:1', '-f', 'v4l2', '-framerate', String(fps), '-video_size', def.resolution ?? '640x480',
      '-i', def.device, ...encodeH264(fps, '2000k'), ...whipOutput(whipUrl, token)],
  };
}

// ffmpeg's line for the camera's stream: `Stream #0:0: Video: h264 (Main), yuvj420p(pc, bt709, progressive), 2560x1440 ...`.
const RTSP_PROBLEMS: StreamSpec['problems'] = [{
  line: /Stream #\d+:\d+.*: Video: .*?\b(\d{2,5})x(\d{2,5})\b/,
  problem: ([, w, h]) => Number(w) > MAX_VIDEO_WIDTH || Number(w) * Number(h) > MAX_VIDEO_PIXELS
    ? `The IP camera sends ${w}x${h}, above 1080p: choose a stream of 1920x1080 or less in its settings (often its second stream)`
    : null,
  stop: true,
}];

// Copied as is: the camera's H.264 (WebRTC has no H.265) and its keyframe interval, which only the camera sets. Its
// size too: one above 1080p is refused, not scaled down (beyond a Pi's means).
export function rtspSpec(rtspUrl: string, whipUrl: string, token: string): StreamSpec {
  return { ffmpegArgs: ['-nostats', '-progress', 'pipe:1', ...rtspInput(rtspUrl), ...publish(whipUrl, token)], problems: RTSP_PROBLEMS };
}

// A mock robot's sources, told apart when switching between them.
const PATTERNS = ['testsrc2', 'smptehdbars', 'rgbtestsrc', 'testsrc'];

export function testPatternSpec(index: number, whipUrl: string, token: string): StreamSpec {
  const pattern = PATTERNS[index % PATTERNS.length]!;
  return {
    ffmpegArgs: ['-nostats', '-progress', 'pipe:1', '-re', '-f', 'lavfi', '-i', `${pattern}=size=1280x720:rate=${DEFAULT_FPS}`,
      ...encodeH264(DEFAULT_FPS, '1500k'), ...whipOutput(whipUrl, token)],
  };
}

export const SHELL_FPS = 5;
export const SHELL_COLUMNS = 100;
export const SHELL_ROWS = 24;

// Two levels: '\:' keeps the option parser from splitting a path (`C:/...`), the quotes keep the graph parser from
// eating that backslash first.
const filterValue = (value: string) => `'${value.replace(/\\/g, '/').replace(/:/g, '\\:')}'`;

/**
 * A terminal: `ffmpeg` (the system's, with drawtext) draws the text file the robot rewrites, re-read on every frame,
 * and encodes it; the WHIP ffmpeg (which has no drawtext) copies it. 5 frames a second: a terminal, not a film.
 */
export function shellSpec(renderer: { ffmpeg: string; font: string }, textFile: string, whipUrl: string, token: string): StreamSpec {
  const drawtext = [
    `fontfile=${filterValue(renderer.font)}`, `textfile=${filterValue(textFile)}`, 'reload=1', 'expansion=none',
    // Below the video card's toolbars, which sit over the top corners.
    'fontcolor=0xc9d1d9', 'fontsize=20', 'line_spacing=6', 'x=24', 'y=56',
  ].join(':');
  return {
    source: {
      bin: renderer.ffmpeg,
      // -re: a generated input runs as fast as it encodes otherwise, hundreds of frames a second (26 Mbit/s, which
      // choked the robot's link: its socket stalled for seconds).
      args: ['-hide_banner', '-loglevel', 'error', '-re', '-f', 'lavfi', '-i', `color=c=0x0d1117:s=1280x720:r=${SHELL_FPS}`,
        // Each frame flushed: a still terminal's frames are a few bytes, which the pipe's buffer held for seconds
        // (the first picture 6 s after the switch, every change as late).
        '-vf', `drawtext=${drawtext}`, ...encodeH264(SHELL_FPS, '800k'), '-flush_packets', '1', '-f', 'h264', '-'],
    },
    ffmpegArgs: pipedH264(SHELL_FPS, whipUrl, token),
  };
}
