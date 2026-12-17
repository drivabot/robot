// DrivaBot - drivabot.com
import { LogService } from '../log/log.service';

export interface GpioHandle {
  digitalWrite(level: number): void;
  pwmWrite(value: number): void;
  servoWrite(pulseWidth: number): void;
  pwmFrequency(hz: number): void;
}

export interface GpioInput {
  digitalRead(): number;
}

type GpioClass = new (pin: number, options: { mode: number; pullUpDown?: number }) => GpioHandle & GpioInput;

class MockGpio implements GpioHandle {
  digitalWrite(_level: number) {}
  pwmWrite(_value: number) {}
  servoWrite(_pulseWidth: number) {}
  pwmFrequency(_hz: number) {}
  /** High: a pulled-up input nothing shorts. */
  digitalRead() { return 1; }
}

let Gpio: GpioClass | null = null;
let outputMode = 0;
let inputMode  = 0;
let pullUp     = 0;
let terminate: (() => void) | null = null;

/**
 * Must run before any child process exists: pigpio takes over the signals, SIGCHLD included, and Node only gets child
 * exits back if its own handler is installed after. Left to the first `new Gpio`, a running ffmpeg is never seen ending.
 */
export function initGpio(mock: boolean, log: LogService): void {
  if (mock) {
    Gpio = MockGpio as unknown as GpioClass;
    log.info('Mock GPIO');
    return;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pigpio = require('pigpio');
    // Off: its socket (*:8888, anyone on the network could drive the pins), its /dev/pigpio FIFO and the thread that
    // samples the levels for alerts (~6 % of a Pi 3A+ core): the app calls pigpio directly and uses no alerts.
    pigpio.configureInterfaces(pigpio.DISABLE_FIFO_IF | pigpio.DISABLE_SOCK_IF | pigpio.DISABLE_ALERT);
    pigpio.initialize();
    Gpio       = pigpio.Gpio;
    outputMode = pigpio.Gpio.OUTPUT;
    inputMode  = pigpio.Gpio.INPUT;
    pullUp     = pigpio.Gpio.PUD_UP;
    terminate  = () => pigpio.terminate();
    log.info('pigpio initialized (hardware mode)');
  } catch (err) {
    // A normal setup (not a Pi, a camera-only robot): pins configured on the server are then reported by ControlService.
    log.info(`No GPIO (pigpio unavailable): ${(err as Error).message.split('\n')[0]}`);
  }
}

export function terminateGpio(): void {
  terminate?.();
  terminate = null;
}

export function gpioAvailable(): boolean {
  return Gpio !== null;
}

/** An input with the internal pull-up: reads 0 while shorted to GND. */
export function openInputPin(bcmPin: number): GpioInput {
  if (!Gpio) throw new Error('GPIO unavailable (pigpio failed to load)');
  return new Gpio(bcmPin, { mode: inputMode, pullUpDown: pullUp });
}

export function openPin(bcmPin: number): GpioHandle {
  if (!Gpio) throw new Error('GPIO unavailable (pigpio failed to load)');
  return new Gpio(bcmPin, { mode: outputMode });
}
