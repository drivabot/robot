// DrivaBot - drivabot.com
import { RobotControlEvent, RobotPinOutputPayloadSchema, type FailsafeReason, type PinCommand, type RobotPinOutputPayload } from '@drivabot/robot-lib';
import { LogService } from '../log/log.service';
import { HealthRegistry } from '../health/health.registry';
import { SocketService } from '../socket/socket.service';
import type { Component, RuntimeConfig } from '../lifecycle';
import { Pin, type RestReason } from './pin';
import { gpioAvailable } from './gpio-factory';
import { PtzService } from '../ptz/ptz.service';
import { Notifier } from '../notifier';
import { writeRestPins } from './rest-file';
import type { ControlLinkService } from '../rtc/control-link.service';
import { monotonicMs } from '../clock';

/**
 * Like a radio receiver: the server repeats the pin frame every 20 ms on UDP (100 ms on the socket) even when nothing
 * moves, so this long without one means the link (or the driver behind it) is gone and the outputs go back to rest.
 * Until then the last values hold: a short gap (a 4G hiccup) doesn't stop the robot.
 */
const FAILSAFE_MS = 500;
/** How long a `releaseOnSleep` servo gets to reach its sleep position before it is released. */
const RELEASE_AFTER_MS = 1_000;

export class ControlService implements Component {
  readonly name = 'control';

  private readonly pins = new Map<number, Pin>();
  private readonly rejected = new Set<string>();
  private active   = false;
  private failsafeTimer: NodeJS.Timeout | null = null;
  private tripped: FailsafeReason | null = null;
  /** No pin frame for FAILSAFE_MS. */
  private linkLost = false;
  /** The video stopped: the drivers would steer a frozen picture. Until its first frame too. */
  private videoLost = true;
  private hasOutputs = false;
  /** The values of the `onSleep: keep` pins at the last sleep (`<gpio>:<op>`): given back to them on wake. */
  private readonly held = new Map<string, number>();
  /** Releases the `releaseOnSleep` servos once the sleep put them in place; cleared on wake. */
  private releaseTimer: NodeJS.Timeout | null = null;

  /** The failsafe tripped, with why, or cleared (`null`): the drivers see it on the video. */
  readonly failsafeChanged = new Notifier<FailsafeReason | null>();

  // What the robot's frames say of the pin frames, counted per connection (the server numbers them so)
  private applied   = 0;
  private appliedAt = 0;
  private received  = 0;
  private highest   = 0;

  constructor(
    socket: SocketService,
    link: ControlLinkService,
    private readonly ptz: PtzService,
    private readonly health: HealthRegistry,
    private readonly log: LogService,
  ) {
    // The same frames over UDP (the data channel, when open) or the socket.
    socket.handle(RobotControlEvent.Pins, RobotPinOutputPayloadSchema, (frame) => this.onFrame(frame));
    link.frame.register((frame) => this.onFrame(frame));
    socket.connected.register(() => { this.applied = 0; this.appliedAt = 0; this.received = 0; this.highest = 0; });
  }

  /** For the robot's frames: the last pin frame applied (`a`), how many ms ago (`ad`), how many received (`r`), the highest (`h`). */
  feedback(): { a: number; ad: number; r: number; h: number } {
    return { a: this.applied, ad: this.applied ? Math.round(monotonicMs() - this.appliedAt) : 0, r: this.received, h: this.highest };
  }

  /**
   * A pin frame. Re-arms the failsafe itself, not the socket's ping: a server that is up but no longer sends commands
   * must stop the robot too.
   */
  private onFrame({ pins, ptz, s }: RobotPinOutputPayload) {
    this.received++;
    if (s !== undefined && s > this.highest) this.highest = s;
    if (!this.active) return;
    this.armFailsafe();
    if (this.linkLost) { this.linkLost = false; this.updateTripped(); }
    // Video stopped: the outputs stay at rest whatever the frames say.
    if (this.videoLost) return;
    this.apply(pins);
    if (ptz) this.ptz.apply(ptz);
    // A frame from a server that numbers them (on the socket too since the robot's frames)
    if (s !== undefined && s > this.applied) { this.applied = s; this.appliedAt = monotonicMs(); }
  }

  /**
   * The video's frames going out or not. Without them the drivers steer blind (a stuck camera, its link still up): the
   * outputs go back to rest and the failsafe shows until the frames are back.
   */
  videoFlowing(flowing: boolean) {
    if (this.videoLost === !flowing) return;
    this.videoLost = !flowing;
    if (!this.active) return;
    if (this.videoLost) {
      this.log.warn('Failsafe: no video, outputs back to rest');
      this.rest('failsafe');
    }
    this.updateTripped();
  }

  async start(config: RuntimeConfig): Promise<void> {
    this.clearRelease();
    this.pins.clear();
    this.rejected.clear();
    const pinConfigs = config.config.pins ?? [];
    // Reported, not thrown: a robot without GPIO (camera only, not a Pi) still streams; its pin commands are rejected.
    if (pinConfigs.length && !gpioAvailable()) {
      const message = `${pinConfigs.length} pins configured but no GPIO on this robot`;
      this.log.warn(message);
      this.health.set(this.name, message);
    }
    for (const pinConfig of gpioAvailable() ? pinConfigs : []) {
      const pin = new Pin(pinConfig);
      // A pin kept through the sleep wakes where it slept (a camera on servos stays aimed), one with a wake value takes
      // it (a light on); its first start, nothing kept yet.
      pin.wake(pinConfig.onSleep === 'keep' ? this.held.get(`${pinConfig.pin}:${pinConfig.op}`) : undefined);
      this.pins.set(pinConfig.pin, pin);
    }
    this.held.clear();
    if (gpioAvailable()) {
      const error = writeRestPins(pinConfigs);
      if (error) this.log.warn(`Rest pins not saved, a killed app leaves them as they are: ${error}`);
    }
    this.ptz.start(config.config.ptz ?? [], config.config.ptzOneAxis ?? false);
    // Nothing to drive (camera only): a failsafe would only be noise.
    this.hasOutputs = this.pins.size > 0 || (config.config.ptz?.length ?? 0) > 0;
    this.active = true;
    // Until the video's first frame: the drivers see nothing yet.
    this.updateTripped();
    // Armed now, not on the first frame: a link that dies right after the wake still brings the pins back to rest.
    this.armFailsafe();
    this.log.info(`Started, pins: ${[...this.pins].map(([n, p]) => `${n}(${p.op})`).join(', ') || 'none'}`);
  }

  async stop(): Promise<void> {
    this.active = false;
    this.clearFailsafe();
    this.linkLost = false;
    this.updateTripped();
    this.rest('sleep');
    for (const [n, pin] of this.pins) if (pin.keepOnSleep && pin.value !== null) this.held.set(`${n}:${pin.op}`, pin.value);
    const releasing = [...this.pins].filter(([, pin]) => pin.releasesOnSleep);
    if (releasing.length) {
      // Time for the servo to get there first.
      this.releaseTimer = setTimeout(() => {
        this.releaseTimer = null;
        for (const [n, pin] of releasing) {
          try { pin.release(); } catch (e) { this.log.error(`Pin ${n} release failed: ${String(e)}`); }
        }
      }, RELEASE_AFTER_MS);
    }
    this.ptz.stop();
    this.log.info('Stopped');
  }

  /** Link lost: outputs to rest now, without waiting for the failsafe. Stays active for when the link comes back. */
  halt() {
    if (!this.active) return;
    this.clearFailsafe();
    this.rest('failsafe');
    this.log.info('Halted (link lost)');
  }

  private apply(commands: PinCommand[]) {
    if (!this.active) return;
    for (const cmd of commands) {
      const pin = this.pins.get(cmd.pin);
      // Only the configured pins, with their configured op: the server never drives an arbitrary GPIO.
      if (!pin || pin.op !== cmd.op) {
        const key = `${cmd.pin}:${cmd.op}`;
        if (!this.rejected.has(key)) { this.rejected.add(key); this.log.warn(`Rejected command for unconfigured pin ${key}`); }
        continue;
      }
      pin.apply(cmd);
    }
  }

  private armFailsafe() {
    this.clearFailsafe();
    this.failsafeTimer = setTimeout(() => {
      this.failsafeTimer = null;
      this.log.warn('Failsafe triggered: outputs back to rest');
      this.rest('failsafe');
      this.linkLost = true;
      this.updateTripped();
    }, FAILSAFE_MS);
  }

  /** Why the outputs are held at rest, `null` when they are not. */
  get failsafe(): FailsafeReason | null {
    return this.tripped;
  }

  /** Tripped by a lost link (first: nothing reaches the robot) or a stopped video, while active with something to drive. */
  private updateTripped() {
    const tripped: FailsafeReason | null = !this.active || !this.hasOutputs ? null
      : this.linkLost ? 'link' : this.videoLost ? 'video' : null;
    if (this.tripped === tripped) return;
    this.tripped = tripped;
    if (!tripped && this.active) this.log.info('Failsafe cleared');
    this.failsafeChanged.emit(tripped);
  }

  private clearRelease() {
    if (this.releaseTimer) clearTimeout(this.releaseTimer);
    this.releaseTimer = null;
  }

  private clearFailsafe() {
    if (this.failsafeTimer) { clearTimeout(this.failsafeTimer); this.failsafeTimer = null; }
  }

  /** Every output to rest but the pins keeping their value for this reason; the camera's speed moves stop. */
  private rest(reason: RestReason) {
    this.ptz.rest();
    for (const [n, pin] of this.pins) {
      try { pin.rest(reason); } catch (e) { this.log.error(`Pin ${n} rest failed: ${String(e)}`); }
    }
  }
}
