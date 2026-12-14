// DrivaBot - drivabot.com
import { monotonicMs } from '../clock';
import type { PtzAxisConfig, PtzPosition, PtzPreset, PtzVector, RobotPtzPayload } from '@drivabot/robot-lib';
import { HealthRegistry } from '../health/health.registry';
import { LogService } from '../log/log.service';
import { Notifier } from '../notifier';
import type { PtzDriver } from './ptz-driver';

const HEALTH = 'ptz';
const RETRY_MS = 10_000;
// The server rounds nothing but the robot does (0.01): a target this close to the reported position is that position.
const ECHO = 0.015;
const WATCH_MS = 300;
/** How long a reported position may come back from the server (the control loop's follow) as a target. */
const ECHO_MS = 3_000;
const MOVED = 0.002;
/** The camera's own move (to a position, a preset) may take this long to start: watched meanwhile. */
const START_MS = 1_500;
/** By how much the axis favoured (rising, or moving) may be smaller and still take or keep the speed move. */
const SWITCH = 0.05;

const key = (v: PtzVector) => JSON.stringify(v, ['pan', 'tilt', 'zoom']);
const isZero = (v: PtzVector) => Object.values(v).every((x) => !x);

/**
 * The camera axes the server configured, owned by ControlService (its failsafe stops them). The server repeats its
 * values 10 times a second: only a change reaches the camera, one at a time, the latest values winning. Only standard
 * ONVIF moves, the camera doing the rest: a velocity, a position (absolute move), a preset. A speed axis moving holds
 * the position axes and the presets. The camera is reached even with no axis configured: its presets are listed for
 * the config editor.
 */
export class PtzService {
  private axes: PtzAxisConfig[] = [];
  private oneAxis = false;
  private ready = false;
  private latest: RobotPtzPayload | null = null;
  private busy = false;
  private speed: PtzVector = {};
  /** The speed values asked last, before keeping one axis: tells an axis rising. */
  private asked: PtzVector = {};
  private target: PtzVector | null = null;
  private preset: string | null = null;
  private presetList: PtzPreset[] | null = null;
  private startUntil = 0;
  private lastError: string | null = null;
  /** The positions recently reported: the server sets its position inputs to them. */
  private reported: { at: PtzPosition; t: number }[] = [];
  private watching = false;
  /** Bumped by every start / stop: a connection that ends after a sleep is dropped. */
  private run = 0;
  /** The camera's position while it moves, faster than the telemetry. */
  readonly moved = new Notifier<PtzPosition>();

  constructor(private readonly driver: PtzDriver | null, private readonly health: HealthRegistry, private readonly log: LogService) {}

  /** Connects in the background: an unreachable camera never holds the wake (video, audio start after). */
  start(axes: PtzAxisConfig[], oneAxis: boolean): void {
    const run = ++this.run;
    this.axes = axes;
    this.oneAxis = oneAxis;
    this.ready = false;
    this.latest = null;
    this.speed = {};
    this.asked = {};
    // Unknown until the first values: the camera stays where it is at wake, not sent to the input's neutral.
    this.target = null;
    this.preset = null;
    this.presetList = null;
    this.reported = [];
    this.lastError = null;
    this.health.set(HEALTH, null);
    if (!this.driver) {
      if (axes.length) this.report(`${axes.length} PTZ axes configured but no ONVIF camera (onvif) in the robot config`);
      return;
    }
    void this.connect(run, axes);
  }

  private async connect(run: number, axes: PtzAxisConfig[]) {
    try {
      const has = await this.driver!.connect();
      if (run !== this.run) return;
      const missing = axes.filter((a) => !has.includes(a.axis)).map((a) => a.axis);
      this.axes = axes.filter((a) => has.includes(a.axis));
      // A config made for another camera still drives what this one has.
      if (missing.length) this.log.warn(`The camera has no ${missing.join(', ')}: ignored`);
      this.presetList = has.length ? await this.listPresets() : [];
      if (run !== this.run) return;
      this.ready = true;
      if (this.lastError) { this.lastError = null; this.health.set(HEALTH, null); }
      this.log.info(`Started, axes: ${this.axes.map((a) => `${a.axis}(${a.mode})`).join(', ') || 'none'}${this.oneAxis ? ' one at a time' : ''} (camera has ${has.join(', ') || 'none'}), ${this.presetList.length} presets`);
    } catch (e) {
      if (run !== this.run) return;
      // Nothing configured uses the camera: not a problem of the robot.
      if (axes.length) this.report(`Camera unreachable: ${(e as Error).message}`);
      else this.log.info(`Camera unreachable: ${(e as Error).message}`);
      setTimeout(() => { if (run === this.run) void this.connect(run, axes); }, RETRY_MS);
    }
  }

  private async listPresets(): Promise<PtzPreset[]> {
    try {
      return await this.driver!.presets();
    } catch (e) {
      this.log.warn(`No presets: ${(e as Error).message}`);
      return [];
    }
  }

  /** The camera's presets, null until it answers. */
  get presets(): PtzPreset[] | null {
    return this.ready ? this.presetList : null;
  }

  apply(values: RobotPtzPayload) {
    if (!this.ready) return;
    this.latest = values;
    void this.flush();
  }

  /** Link lost or asleep: what moves on its own stops; a move to a position or a preset ends where it goes. */
  rest() {
    if (!this.ready) return;
    this.latest = null;
    if (!isZero(this.speed)) void this.send('stop', () => this.driver!.stop());
    this.speed = {};
    this.asked = {};
  }

  stop() {
    this.rest();
    this.run++;
    this.ready = false;
  }

  /** The latest reading when it is fresh (the watch reads while the camera moves): one request less to the camera. */
  async position(): Promise<PtzPosition | null> {
    if (!this.ready) return null;
    const last = this.reported[this.reported.length - 1];
    if (last && monotonicMs() - last.t < WATCH_MS) return last.at;
    try {
      return await this.read();
    } catch {
      return null;
    }
  }

  private async read(): Promise<PtzPosition> {
    const at = await this.driver!.position();
    const t = monotonicMs();
    this.reported = [...this.reported.filter((r) => t - r.t < ECHO_MS), { at, t }];
    return at;
  }

  /** Reports the position while the camera moves, then until it settles (it coasts a little after a stop). */
  private async watch() {
    if (this.watching) return;
    this.watching = true;
    const run = this.run;
    let last: PtzPosition | null = null;
    let still = 0;
    const moving = () => !isZero(this.speed) || monotonicMs() < this.startUntil;
    while (run === this.run && this.ready && (moving() || still < 2)) {
      await new Promise((r) => setTimeout(r, WATCH_MS));
      const at = await this.position();
      if (!at) break;
      const changed = !last || (['pan', 'tilt', 'zoom'] as const).some((a) => Math.abs((at[a] ?? 0) - (last![a] ?? 0)) > MOVED);
      if (changed) { this.moved.emit(at); last = at; still = 0; } else still++;
    }
    this.watching = false;
  }

  private async flush() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.latest) {
        const values = this.latest;
        this.latest = null;
        await this.step(values);
      }
    } finally {
      this.busy = false;
    }
  }

  private async step(values: RobotPtzPayload) {
    const asked: PtzVector = {};
    const target: PtzVector = {};
    for (const { axis, mode } of this.axes) {
      const v = values[mode]?.[axis];
      if (mode === 'speed') asked[axis] = round(v ?? 0);
      else if (v !== undefined) target[axis] = round(v);
    }
    const speed = this.oneAxis ? oneAxis(asked, this.asked, this.speed) : asked;
    this.asked = asked;

    if (key(speed) !== key(this.speed)) {
      this.speed = speed;
      if (isZero(speed)) { await this.send('stop', () => this.driver!.stop()); return; }
      await this.send('move', () => this.driver!.move(speed), speed);
      void this.watch();
      return;
    }
    // A speed move would be cut short: a preset or a position waits until the speed axes are back at 0.
    if (!isZero(speed)) return;
    const preset = values.preset ?? null;
    if (preset !== this.preset) {
      this.preset = preset;
      if (preset) {
        const name = this.presetList?.find((p) => p.token === preset)?.name;
        await this.ownMove(`preset ${name ?? '?'} (${preset})`, () => this.driver!.goToPreset(preset));
        return;
      }
    }
    if (!Object.keys(target).length) return;
    if (this.target === null) { this.target = target; return; }
    if (key(target) === key(this.target)) return;
    this.target = target;
    // The server following the camera (moved by a speed axis, or on its way to a target): not a move to make.
    if (this.isReported(target)) return;
    await this.ownMove(`goTo ${key(target)}`, async () => this.driver!.goTo(await this.complete(target)));
  }

  /** A move the camera makes on its own, watched until it ends. */
  private async ownMove(what: string, call: () => Promise<void>) {
    this.startUntil = monotonicMs() + START_MS;
    await this.send(what, call);
    void this.watch();
  }

  /** Pan and tilt go together in one move: an axis not driven by position keeps where the camera is. */
  private async complete(target: PtzVector): Promise<PtzVector> {
    if (('pan' in target) === ('tilt' in target)) return target;
    const at = await this.read();
    return { pan: at.pan, tilt: at.tilt, ...target };
  }

  private isReported(target: PtzVector) {
    const axes = Object.keys(target) as (keyof PtzVector)[];
    return this.reported.some(({ at }) => axes.every((a) => at[a] !== undefined && Math.abs(at[a]! - target[a]!) <= ECHO));
  }

  private async send(what: string, call: () => Promise<void>, values?: PtzVector) {
    this.log.info(`${what}${values ? ` ${key(values)}` : ''}`);
    try {
      await call();
      if (this.lastError) { this.lastError = null; this.health.set(HEALTH, null); this.log.info(`${what} works again`); }
    } catch (e) {
      // Repeated 10 times a second while it fails: logged once per new reason.
      this.report(`${what} failed: ${(e as Error).message}`);
    }
  }

  private report(message: string) {
    if (message === this.lastError) return;
    this.lastError = message;
    this.log.warn(message);
    this.health.set(HEALTH, message);
  }
}

/**
 * For a camera moving one axis at a time: pan or tilt, the other held at 0. The axis rising wins once about as large
 * (a key pressed while another is held, both at 1, even through an input's ramp), else the axis moving keeps it until
 * the other is clearly larger: a joystick drifting off straight or held at a diagonal doesn't flip 10 times a second.
 */
function oneAxis(speed: PtzVector, before: PtzVector, moving: PtzVector): PtzVector {
  const pan = Math.abs(speed.pan ?? 0);
  const tilt = Math.abs(speed.tilt ?? 0);
  if (!pan || !tilt) return speed;
  const [wasTilt, wasPan] = [Math.abs(before.tilt ?? 0), Math.abs(before.pan ?? 0)];
  // Rising from clearly below the other: a joystick's jitter at a diagonal is not a key pressed.
  const tiltUp = tilt > wasTilt && wasTilt < wasPan - SWITCH;
  const panUp = pan > wasPan && wasPan < wasTilt - SWITCH;
  const rising = tiltUp === panUp ? null : tiltUp ? 'tilt' : 'pan';
  const favoured = rising ?? (moving.tilt ? 'tilt' : moving.pan ? 'pan' : null);
  const bias = favoured === 'tilt' ? SWITCH : favoured === 'pan' ? -SWITCH : 0;
  return tilt + bias > pan ? { ...speed, pan: 0 } : { ...speed, tilt: 0 };
}

function round(v: number) {
  return Math.round(Math.max(-1, Math.min(1, v)) * 100) / 100;
}
