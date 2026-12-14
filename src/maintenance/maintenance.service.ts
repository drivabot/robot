// DrivaBot - drivabot.com
import { monotonicMs } from '../clock';
import { MAINTENANCE_GPIO } from '@drivabot/robot-lib';
import { gpioAvailable, openInputPin, type GpioInput } from '../control/gpio-factory';
import { LogService } from '../log/log.service';
import { Notifier } from '../notifier';
import { clearMarker, consumeMarker, consumeTriggerFile, writeMarker, type MaintenanceTrigger } from './maintenance-files';

/** A jumper shorted this long while running opens maintenance without a restart (a screwdriver's tip will do). */
const HOLD_MS = 3_000;
const POLL_MS = 200;
/** Like WPS: once triggered, the first device that takes control within this window gets it, nobody after. */
export const MAINTENANCE_WINDOW_MS = 2 * 60_000;
/** The device in control loses it after this long without a request. */
const IDLE_MS = 30 * 60_000;

export interface MaintenanceState {
  /** A window is open or a device is in control. */
  active:      boolean;
  trigger:     MaintenanceTrigger | null;
  /** While nobody took control yet: when the window closes (ISO). */
  windowUntil: string | null;
  /** A device is in control. */
  taken:       boolean;
  /** The jumper is shorted right now, outside a hold: left in place, it opens a window at every start. */
  jumperInPlace: boolean;
  /** GPIO 16 is read (a Pi, `maintenanceJumper` on): the local page then shows the pins to short. */
  jumperWatched: boolean;
}

let running: MaintenanceService | null = null;
/** The running app's service: the op handlers reach it when the local page runs them; none in the CLI. */
export function runningMaintenance(): MaintenanceService | null {
  return running;
}

/**
 * Physical presence, proven on the robot itself: GPIO 16 shorted to GND (at boot, or held 3 s), an empty
 * `drivabot-maintenance` file on the SD card, or MAINTENANCE=1 (Docker). Each opens a 2 minute window, once: the first
 * device to take control on the local page gets every op, until it leaves or goes idle. A jumper left in place
 * triggers nothing more until it is removed and held again, or the robot restarts.
 */
export class MaintenanceService {
  private trigger: MaintenanceTrigger | null = null;
  private windowUntil = 0;
  private holder: string | null = null;
  private holderSeenAt = 0;
  private jumperShorted = false;
  private holding = false;
  private poll: NodeJS.Timeout | null = null;
  readonly changed = new Notifier<MaintenanceState>();

  constructor(private readonly jumperEnabled: boolean, private readonly log: LogService) {
    running = this;
  }

  get state(): MaintenanceState {
    this.expire();
    const windowOpen = this.trigger !== null && this.holder === null;
    return {
      active:        this.trigger !== null,
      trigger:       this.trigger,
      windowUntil:   windowOpen ? new Date(Date.now() + this.windowUntil - monotonicMs()).toISOString() : null,
      taken:         this.holder !== null,
      jumperInPlace: this.jumperShorted && !this.holding,
      jumperWatched: this.poll !== null,
    };
  }

  /** After initGpio, before any pin is driven. */
  start(): void {
    const jumper = this.openJumper();
    const trigger = this.bootTrigger(jumper);
    if (trigger) this.open(trigger);
    if (jumper) this.watch(jumper, trigger === 'jumper');
  }

  stop(): void {
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
  }

  /** The first device within the window takes control (`holder`: its local page session). */
  claim(holder: string): boolean {
    this.expire();
    if (this.trigger === null || this.holder !== null) return false;
    this.holder = holder;
    this.holderSeenAt = monotonicMs();
    this.log.warn(`Maintenance taken by a device (${this.trigger}): the window is closed to others`);
    this.changed.emit(this.state);
    return true;
  }

  /** This session is in control (and stays so a while longer). */
  holds(holder: string | null): boolean {
    this.expire();
    if (!holder || holder !== this.holder) return false;
    this.holderSeenAt = monotonicMs();
    return true;
  }

  /** Ends maintenance: the window or the control, and the marker that would reopen it at the next start. */
  leave(): void {
    clearMarker();
    if (this.trigger === null) return;
    this.log.info('Maintenance left');
    this.close();
  }

  /** Before a restart caused by an op of the device in control: the window reopens once the robot is back. */
  keepAcrossRestart(): void {
    if (this.trigger && this.holder) writeMarker(this.trigger);
  }

  private open(trigger: MaintenanceTrigger): void {
    this.trigger = trigger;
    this.windowUntil = monotonicMs() + MAINTENANCE_WINDOW_MS;
    // A new trigger takes control back from whoever had it: someone at the robot beats a device on the network.
    this.holder = null;
    this.log.warn(`*** MAINTENANCE (${trigger}): the first device to take control on the local page within ${MAINTENANCE_WINDOW_MS / 60_000} min gets every action ***`);
    this.changed.emit(this.state);
  }

  private close(): void {
    this.trigger = null;
    this.holder = null;
    this.changed.emit(this.state);
  }

  private expire(): void {
    if (this.trigger === null) return;
    const now = monotonicMs();
    if (this.holder === null && now > this.windowUntil) {
      this.log.info('Maintenance window closed: nobody took control');
      this.close();
    } else if (this.holder !== null && now - this.holderSeenAt > IDLE_MS) {
      this.log.info('Maintenance ended: the device in control went idle');
      this.close();
    }
  }

  private bootTrigger(jumper: GpioInput | null): MaintenanceTrigger | null {
    if (['1', 'true'].includes(process.env.MAINTENANCE ?? '')) return 'env';
    if (consumeTriggerFile()) return 'file';
    if (jumper?.digitalRead() === 0) return 'jumper';
    return consumeMarker();
  }

  private openJumper(): GpioInput | null {
    if (!this.jumperEnabled) { this.log.info('Maintenance jumper off (maintenanceJumper: off)'); return null; }
    if (!gpioAvailable()) return null;
    try {
      return openInputPin(MAINTENANCE_GPIO);
    } catch (e) {
      this.log.warn(`Maintenance jumper unreadable on GPIO ${MAINTENANCE_GPIO}: ${(e as Error).message}`);
      return null;
    }
  }

  /** A hold opens a window once; the jumper must be released before the next one (`usedAtBoot`: in place at start). */
  private watch(jumper: GpioInput, usedAtBoot: boolean): void {
    this.log.info(`Maintenance jumper watched: GPIO ${MAINTENANCE_GPIO} (header pin 36) to GND (pin 34), ${HOLD_MS / 1000} s`);
    let shortedSince: number | null = null;
    let spent = usedAtBoot;
    this.poll = setInterval(() => {
      const shorted = jumper.digitalRead() === 0;
      if (!shorted) {
        shortedSince = null; spent = false; this.holding = false;
        if (this.jumperShorted) { this.jumperShorted = false; this.changed.emit(this.state); }
        return;
      }
      if (!this.jumperShorted) { this.jumperShorted = true; this.changed.emit(this.state); }
      if (spent) return;
      shortedSince ??= monotonicMs();
      this.holding = true;
      if (monotonicMs() - shortedSince < HOLD_MS) return;
      spent = true;
      this.holding = false;
      this.open('held');
    }, POLL_MS);
  }
}
