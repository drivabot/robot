// DrivaBot - drivabot.com
import { readCommands } from './commands-file';
import { execFile } from 'child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'fs';
import { join } from 'path';
import { promisify } from 'util';
import type { OpOutput, RobotVideoDevicesOp } from '@drivabot/robot-lib';
import { effectiveValue, mergeConfigFiles, readConfigFiles } from '../config/config-file';

const run = promisify(execFile);

// A monospace font for the terminal: Debian's (the Pi, the Docker image) first, then a Windows dev machine's.
const FONTS = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
  '/usr/share/fonts/TTF/DejaVuSansMono.ttf',
  'C:/Windows/Fonts/consola.ttf',
];

let renderer: Promise<{ ffmpeg: string; font: string } | null> | null = null;

/** What draws the terminal source: the system's ffmpeg when it has drawtext (the WHIP one doesn't), and a font. Asked once. */
export function shellRenderer(): Promise<{ ffmpeg: string; font: string } | null> {
  renderer ??= (async () => {
    const font = FONTS.find((f) => existsSync(f));
    if (!font) return null;
    try {
      const { stdout } = await run('ffmpeg', ['-hide_banner', '-filters'], { timeout: 10_000 });
      return /\sdrawtext\s/.test(stdout) ? { ffmpeg: 'ffmpeg', font } : null;
    } catch {
      return null;
    }
  })();
  return renderer;
}

/** `rpicam-hello --list-cameras`: `0 : ov5647 [2592x1944 ...]` per camera. */
async function piCameras(): Promise<{ camera: number; model: string }[]> {
  try {
    const { stdout, stderr } = await run('rpicam-hello', ['--list-cameras'], { timeout: 10_000 });
    return [...`${stdout}\n${stderr}`.matchAll(/^(\d+) : (\S+)/gm)].map((m) => ({ camera: Number(m[1]), model: m[2]! }));
  } catch {
    return [];
  }
}

/**
 * The USB cameras: a V4L2 node under a USB device, its first one (a webcam adds a metadata node). The Pi's own nodes
 * (unicam, codec, ISP) sit on the SoC, not on USB.
 */
function usbCameras(): { device: string; name: string }[] {
  const root = '/sys/class/video4linux';
  if (!existsSync(root)) return [];
  return readdirSync(root).flatMap((node) => {
    try {
      const dir = join(root, node);
      if (!realpathSync(dir).includes('/usb')) return [];
      if (readFileSync(join(dir, 'index'), 'utf8').trim() !== '0') return [];
      return [{ device: `/dev/${node}`, name: readFileSync(join(dir, 'name'), 'utf8').trim() }];
    } catch {
      return [];
    }
  }).sort((a, b) => a.device.localeCompare(b.device, undefined, { numeric: true }));
}

export async function videoDevices(): Promise<OpOutput<typeof RobotVideoDevicesOp>> {
  const file = mergeConfigFiles(readConfigFiles());
  const rtsp = Boolean(effectiveValue('rtspUrl', file) ?? effectiveValue('onvif', file));
  const shell = (await shellRenderer()) !== null;
  const commands = Object.keys(readCommands());
  // A mock robot streams test patterns for every camera: one of each, to try the list on a dev machine.
  if (process.env['MOCK'] === 'true') {
    return { rpicam: [{ camera: 0, model: 'test pattern' }], usb: [{ device: '/dev/video0', name: 'Test pattern' }], rtsp, shell, commands };
  }
  return { rpicam: await piCameras(), usb: usbCameras(), rtsp, shell, commands };
}
