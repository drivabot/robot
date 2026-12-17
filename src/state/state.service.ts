// DrivaBot - drivabot.com
import { RobotConfigEvent, RobotConfigSchema, type RobotConfig, type RobotStatus } from '@drivabot/robot-lib';
import { LogService } from '../log/log.service';
import { SocketService } from '../socket/socket.service';
import { RemoteConfigService } from '../config/remote-config.service';
import { HealthRegistry } from '../health/health.registry';
import type { Component, RuntimeConfig } from '../lifecycle';
import { Notifier } from '../notifier';

export type Desired = 'awake' | 'asleep';
type Actual = 'sleeping' | 'waking' | 'awake' | 'stopping' | 'error';

/** A short drop (wifi blip, server redeploy) keeps the streams up: only the pins go back to rest at once. */
const DISCONNECT_GRACE_MS = 10_000;

/**
 * Owns wake/sleep. `desired` is what the server asked for and survives reconnections; `actual` is what the hardware
 * does. Every event only updates the inputs and calls `reconcile()`, which runs serialized and converges actual to
 * desired. A failed wake stays in error (reported, never retried by itself) until a new request: a Wake action,
 * a reconnection, a config update.
 */
export class StateService {
  private desired: Desired = 'awake';
  private actual:  Actual  = 'sleeping';
  private connected        = false;
  private graceTimer: NodeJS.Timeout | null = null;
  /** What telemetry keeps reporting while a wake runs: a retry from error must not flash 'awake' or 'sleeping'. */
  private wakingFrom: RobotStatus = 'sleeping';
  private reconcilePending = false;
  /** The updater was asked to replace this version: hardware off, wakes refused until it restarts us. */
  private updating = false;
  private wakeError: string | null = null;
  private running: RuntimeConfig | null = null;
  private queue: Promise<void> = Promise.resolve();
  /** Telemetry reports a new status at once: the server shows the video once it hears 'awake', 2 s later otherwise. */
  readonly statusChanged = new Notifier();

  constructor(
    socket: SocketService,
    private readonly remoteConfig: RemoteConfigService,
    private readonly components: Component[],
    private readonly onLinkLost: () => void,
    private readonly health: HealthRegistry,
    private readonly log: LogService,
  ) {
    socket.connected.register(() => {
      this.connected = true;
      this.clearGrace();
      // Still awake: a short drop, the streams kept running on the previous connection's credentials.
      const keptAwake = this.actual === 'awake';
      void this.reconcile('connected');
      if (keptAwake) this.enqueue(() => this.refreshAfterReconnect());
    });
    socket.disconnected.register(() => {
      this.connected = false;
      this.onLinkLost();
      this.clearGrace();
      this.graceTimer = setTimeout(() => { this.graceTimer = null; void this.reconcile('disconnect grace over'); }, DISCONNECT_GRACE_MS);
      void this.reconcile('disconnected');
    });
    socket.handle(RobotConfigEvent.Update, RobotConfigSchema, (config) => this.onConfigUpdate(config));
  }

  get status(): RobotStatus {
    if (this.updating) return 'updating';
    switch (this.actual) {
      case 'error':    return 'error';
      case 'waking':   return this.wakingFrom;
      case 'awake':    return this.health.ok ? 'awake' : 'error';
      case 'stopping': return 'sleeping';
      case 'sleeping': return this.connected ? 'sleeping' : 'connecting';
    }
  }

  /** Woken up and running, its errors included: someone may be driving. */
  get awake(): boolean {
    return this.actual === 'awake';
  }

  get errors(): string[] {
    return this.health.errors;
  }

  /** Resolves once the hardware matches the request: null, or why a wake failed. */
  async request(desired: Desired, reason: string): Promise<string | null> {
    if (this.updating && desired === 'awake') return 'Updating';
    if (this.desired !== desired) this.log.info(`Desired → ${desired} (${reason})`);
    this.desired = desired;
    await this.reconcile(reason);
    return desired === 'awake' && this.actual === 'error' ? this.wakeError : null;
  }

  /** Puts the hardware to sleep for good: the updater restarts the process. */
  async beginUpdate(reason: string): Promise<void> {
    this.updating = true;
    await this.request('asleep', `update (${reason})`);
  }

  /** The updater couldn't start: back to normal, asleep until someone wakes the robot. */
  endUpdate(): void {
    this.updating = false;
  }

  /** A config edited while awake applies at once: same config, nothing restarts (no stream blip). */
  private onConfigUpdate(config: RobotConfig) {
    if (!this.running || JSON.stringify(config) === JSON.stringify(this.running.config)) return;
    this.log.info('Config changed while awake: restarting');
    this.enqueue(async () => {
      if (this.actual !== 'awake') return;
      await this.sleep('config update');
      // wake() directly: a reconcile() from inside the queue would wait behind this very task.
      if (this.desired === 'awake' && this.connected) await this.wake('config update');
    });
  }

  /**
   * Back within the grace period, still awake: the server issued this connection a new publish token, and a stream
   * restarting with the old one is refused (401) for good. Fetched again: new credentials go to the components for
   * their next restart, nothing stops; a config changed meanwhile restarts everything, as an update would.
   */
  private async refreshAfterReconnect() {
    if (this.actual !== 'awake' || !this.running || !this.connected) return;
    let config: RuntimeConfig;
    try { config = await this.remoteConfig.fetch(); }
    catch (e) { this.log.error(`Config refresh after reconnection failed: ${String(e)}`); return; }
    if (this.actual !== 'awake') return;
    if (JSON.stringify(config.config) !== JSON.stringify(this.running.config)) {
      this.log.info('Config changed while disconnected: restarting');
      await this.sleep('config update');
      if (this.desired === 'awake' && this.connected) await this.wake('config update');
      return;
    }
    this.running = config;
    for (const component of this.components) component.refresh?.(config);
    this.log.info('Reconnected awake: credentials renewed');
  }

  private reconcile(reason: string): Promise<void> {
    // The server sends a Wake with every input while not awake: one pending reconcile covers them all, it reads the
    // inputs when it runs.
    if (this.reconcilePending) return this.queue;
    this.reconcilePending = true;
    return this.enqueue(async () => {
      this.reconcilePending = false;
      const wantAwake = !this.updating && this.desired === 'awake' && (this.connected || (this.graceTimer !== null && this.actual === 'awake'));
      if (wantAwake && this.actual !== 'awake') {
        if (this.connected) await this.wake(reason);
      } else if (!wantAwake && this.actual !== 'sleeping') {
        await this.sleep(reason);
      }
    });
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(task).catch((e) => this.log.error(`Task failed: ${String(e)}`));
    return this.queue;
  }

  private setActual(actual: Actual) {
    const before = this.status;
    this.actual = actual;
    this.log.info(`State → ${actual}`);
    if (this.status !== before) this.statusChanged.emit();
  }

  private async wake(reason: string) {
    this.log.info(`Waking (${reason})`);
    this.wakingFrom = this.actual === 'error' ? 'error' : 'sleeping';
    this.setActual('waking');
    this.health.clear();
    try {
      const config = await this.remoteConfig.fetch();
      for (const component of this.components) await component.start(config);
      this.running = config;
      this.setActual('awake');
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.log.error(`Wake failed: ${message}`);
      await this.stopAll();
      this.wakeError = `Wake failed: ${message}`;
      this.health.set('wake', this.wakeError);
      this.setActual('error');
    }
  }

  private async sleep(reason: string) {
    this.log.info(`Sleeping (${reason})`);
    this.setActual('stopping');
    await this.stopAll();
    this.health.clear();
    this.setActual('sleeping');
  }

  private async stopAll() {
    this.running = null;
    await Promise.all(this.components.map((c) =>
      c.stop().catch((e) => this.log.error(`Stop failed (${c.name}): ${String(e)}`))));
  }

  private clearGrace() {
    if (this.graceTimer) { clearTimeout(this.graceTimer); this.graceTimer = null; }
  }
}
