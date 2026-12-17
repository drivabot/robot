// DrivaBot - drivabot.com
import type { PinCommand, PinConfig, PinOp } from '@drivabot/robot-lib';
import { openPin, GpioHandle } from './gpio-factory';

/**
 * pigpio's default 800 Hz whines in the motors. 2 kHz is one of its rates at the default 5 µs sample, still 100 real
 * steps (pigpio scales the 0-255 duty onto them), well within what an MX1508 / L298N switches.
 */
const PWM_HZ = 2000;

const write: Record<PinOp, (h: GpioHandle, v: number) => void> = {
  digital: (h, v) => h.digitalWrite(v),
  pwm:     (h, v) => h.pwmWrite(v),
  servo:   (h, v) => h.servoWrite(v),
};

/** Why the outputs go back to rest: `failsafe` (no frames, no video, the link lost) or `sleep`. */
export type RestReason = 'failsafe' | 'sleep';

/**
 * A configured output pin. Its rest value is the configured `defaultValue`, not 0: an active-low pin rests at 1. Once
 * driven, a pin set to `keep` for a reason (`onFailsafe`, `onSleep`) does not rest for it; one given a value for
 * it takes that value.
 */
export class Pin {
  private readonly handle: GpioHandle;
  private last: number | null = null;

  constructor(private readonly config: PinConfig) {
    this.handle = openPin(config.pin);
    if (config.op === 'pwm') this.handle.pwmFrequency(PWM_HZ);
  }

  get op(): PinOp {
    return this.config.op;
  }

  /** Keeps its value through a sleep: given back on wake. */
  get keepOnSleep(): boolean {
    return this.config.onSleep === 'keep';
  }

  /** The last value written by a command, `null` before the first one. */
  get value(): number | null {
    return this.last;
  }

  apply(cmd: PinCommand) {
    this.write(cmd.op === 'servo' ? cmd.pulseWidth : cmd.value);
  }

  /** A servo that releases after a sleep put it in place (`releaseOnSleep`). */
  get releasesOnSleep(): boolean {
    return this.config.op === 'servo' && (this.config.releaseOnSleep ?? false);
  }

  /** No pulse any more: the servo stays where it is without forcing. Its last value stays the one to give back. */
  release() {
    write[this.config.op](this.handle, 0);
  }

  /** On wake (its first start included): `held` what the sleep kept, unless `onWake` says rest or a value. */
  wake(held: number | undefined) {
    const { onWake } = this.config;
    if (typeof onWake === 'number') this.write(onWake);
    else if (held !== undefined && onWake !== 'rest') this.write(held);
    else this.rest();
  }

  /** Back to `defaultValue`, unless it keeps its value or takes another for this reason; without one, always. */
  rest(reason?: RestReason) {
    const to = reason === 'failsafe' ? this.config.onFailsafe : reason === 'sleep' ? this.config.onSleep : undefined;
    if (to === 'keep' && this.last !== null) return;
    write[this.config.op](this.handle, typeof to === 'number' ? to : this.config.defaultValue);
  }

  private write(value: number) {
    write[this.config.op](this.handle, value);
    this.last = value;
  }
}
