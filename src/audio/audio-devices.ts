// DrivaBot - drivabot.com
import { existsSync, readFileSync } from 'fs';
import type { OpOutput, RobotAudioDevicesOp } from '@drivabot/robot-lib';

/** `/proc/asound/cards`: ` 1 [Device         ]: USB-Audio - USB PnP Sound Device` per card, its long name after ` - `. */
function cardNames(): Map<number, string> {
  const names = new Map<number, string>();
  for (const m of readFileSync('/proc/asound/cards', 'utf8').matchAll(/^\s*(\d+) \[[^\]]*\]: [^\n]*? - ([^\n]+)$/gm)) {
    names.set(Number(m[1]), m[2]!.trim());
  }
  return names;
}

/**
 * The capture devices, what `arecord -l` lists: `/proc/asound/pcm` holds one `01-00: id : name : playback 1 : capture 1`
 * line per PCM device, read without alsa-utils.
 */
function alsaCaptures(): { device: string; name: string }[] {
  if (!existsSync('/proc/asound/pcm')) return [];
  try {
    const cards = cardNames();
    return [...readFileSync('/proc/asound/pcm', 'utf8').matchAll(/^(\d+)-(\d+): [^:]*: ([^:]*)(:[^\n]*)$/gm)]
      .filter((m) => /capture \d+/.test(m[4]!))
      .map((m) => {
        const card = Number(m[1]);
        return { device: `hw:${card},${Number(m[2])}`, name: cards.get(card) ?? m[3]!.trim() };
      });
  } catch {
    return [];
  }
}

export async function audioDevices(): Promise<OpOutput<typeof RobotAudioDevicesOp>> {
  // A mock robot has no sound card: one, to try the list on a dev machine.
  if (process.env['MOCK'] === 'true') return { alsa: [{ device: 'hw:1,0', name: 'Test microphone' }] };
  return { alsa: alsaCaptures() };
}
