// DrivaBot - drivabot.com
import { mkdirSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import type { PinConfig } from '@drivabot/robot-lib';
import { DRIVABOT_HOME } from '../update/update-files';

/**
 * The output pins and the level they rest at, for `drivabot rest-pins` (the service's ExecStopPost): an app killed
 * hard leaves pigpio's PWM running, so whatever ended it, the pins become inputs pulled to their rest level.
 * The contract with scripts/pi/drivabot: one `<gpio> <up|down>` per line.
 */
export const REST_PINS_FILE = join(DRIVABOT_HOME, 'run', 'rest-pins');

// A servo without pulses goes limp: down. A PWM resting at half duty or more (active low) pulls up, as a digital 1.
const pull = ({ op, defaultValue }: PinConfig) => op === 'digital' ? (defaultValue ? 'up' : 'down')
  : op === 'pwm' ? (defaultValue >= 128 ? 'up' : 'down')
  : 'down';

/** Best effort: without it the pins only rest when the app does. */
export function writeRestPins(pins: readonly PinConfig[]): string | null {
  try {
    mkdirSync(dirname(REST_PINS_FILE), { recursive: true });
    writeFileSync(REST_PINS_FILE, pins.map((p) => `${p.pin} ${pull(p)}\n`).join(''));
    return null;
  } catch (e) {
    return String(e);
  }
}
