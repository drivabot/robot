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

/** A configured output pin. Its rest value is the configured `defaultValue`, not 0: an active-low pin rests at 1. */
export class Pin {
  private readonly handle: GpioHandle;

  constructor(private readonly config: PinConfig) {
    this.handle = openPin(config.pin);
    if (config.op === 'pwm') this.handle.pwmFrequency(PWM_HZ);
  }

  get op(): PinOp {
    return this.config.op;
  }

  apply(cmd: PinCommand) {
    write[cmd.op](this.handle, cmd.op === 'servo' ? cmd.pulseWidth : cmd.value);
  }

  rest() {
    write[this.config.op](this.handle, this.config.defaultValue);
  }
}
