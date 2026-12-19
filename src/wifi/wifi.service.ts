// DrivaBot - drivabot.com
import { monotonicMs } from '../clock';
import { LogService } from '../log/log.service';
import { Notifier } from '../notifier';
import * as nm from './nmcli';

/** Long enough for a Wi-Fi to associate and get its address after boot. */
const BOOT_GRACE_MS = 45_000;
/** The hotspot's setup ops (Wi-Fi) stay offered this long after it first starts; a restart reopens it. */
const SETUP_WINDOW_MS = 15 * 60_000;
/** An unused hotspot steps aside this often for the known networks (a box rebooting slower than the robot)... */
const RETRY_EVERY_MS = 5 * 60_000;
/** ...for this long. */
const RETRY_FOR_MS = 40_000;
/** A page request through the hotspot this recent: someone is setting it up, the retry waits. */
const IN_USE_MS = 2 * 60_000;
/** A switch asked for by hand must reach the server this soon from the new network, or the robot goes back. */
const SWITCH_CONFIRM_MS = 60_000;

/** The server connection, as a switch asked for by hand checks it. */
export interface ServerLink {
  readonly connected: Notifier;
  reconnectNow(why: string): void;
}

export interface WifiState {
  hotspot:    boolean;
  ssid:       string;
  /** The setup ops are offered through the hotspot. */
  windowOpen: boolean;
  /** The network being joined (the hotspot is down meanwhile). */
  joining:    string | null;
  lastError:  string | null;
}

let running: WifiService | null = null;
/** The running app's service: the op handlers reach it when the local page runs them; none in the CLI. */
export function runningWifi(): WifiService | null {
  return running;
}

/** No network a while after boot: opens the setup hotspot `drivabot-XXXX`, its captive portal leading to the local page. */
export class WifiService {
  private current: Omit<WifiState, 'windowOpen'>;
  private openedAt = 0;
  private lastClientAt = 0;
  private networks: nm.WifiNetwork[] = [];
  private timer: NodeJS.Timeout | null = null;
  private server: ServerLink | null = null;
  readonly changed = new Notifier<WifiState>();

  constructor(fingerprint: string, private readonly log: LogService) {
    this.current = { hotspot: false, ssid: fingerprint, joining: null, lastError: null };
    running = this;
  }

  get state(): WifiState {
    return { ...this.current, windowOpen: this.current.hotspot && monotonicMs() - this.openedAt < SETUP_WINDOW_MS };
  }

  /** The networks seen before the hotspot started: one radio, no scan while it runs. */
  get seen(): nm.WifiNetwork[] {
    return this.networks;
  }

  start(): void {
    if (!nm.wifiManaged()) {
      this.log.info('Wi-Fi not managed here (no NetworkManager, or a container): no setup hotspot');
      return;
    }
    nm.disablePowerSave()
      .catch((e) => this.log.warn(`Wi-Fi power save left to NetworkManager's default: ${(e as Error).message}`));
    this.timer = setTimeout(() => void this.checkAtBoot(), BOOT_GRACE_MS);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** The running app's server connection: a switch asked for by hand goes back when it is not reached. */
  watchServer(server: ServerLink): void {
    this.server = server;
  }

  /**
   * Moves to a saved network asked for by name (drivabot.com, the local page). Back to `from` when the join fails or the
   * server is not reached from it within a minute: a network without internet (a captive portal) never strands it.
   */
  async switchTo(name: string, from: string | null): Promise<void> {
    this.set({ joining: name, lastError: null });
    this.log.info(`Switching to ${name}${from ? ` from ${from}` : ''}, as asked`);
    const { ok, error } = await nm.join(name);
    if (ok && await this.reachesServer()) {
      this.log.info(`Switched to ${name}: server reached`);
      this.set({ joining: null });
      return;
    }
    const failure = ok ? `No server from ${name} within ${SWITCH_CONFIRM_MS / 1000} s` : `Could not join ${name}: ${error}`;
    if (!from) {
      this.log.warn(`${failure} (NetworkManager falls back on its saved networks)`);
    } else {
      this.log.warn(`${failure}: back to ${from}`);
      const back = await nm.join(from);
      if (!back.ok) this.log.error(`Could not join ${from} again: ${back.error} (NetworkManager falls back on its saved networks)`);
      this.server?.reconnectNow(`Back on ${from}`);
    }
    this.set({ joining: null, lastError: failure });
  }

  /** A fresh connection to the server: the old one went with the network it left, unnoticed until its timeout. */
  private reachesServer(): Promise<boolean> {
    const server = this.server;
    if (!server) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { off(); resolve(false); }, SWITCH_CONFIRM_MS);
      const off   = server.connected.register(() => { clearTimeout(timer); off(); resolve(true); });
      server.reconnectNow('Wi-Fi switched');
    });
  }

  /** A local page request came through the hotspot. */
  noteClient(): void {
    this.lastClientAt = monotonicMs();
  }

  /** Leaves the hotspot to join a saved network; back to the hotspot, with the error, when that fails. */
  async join(ssid: string): Promise<void> {
    this.set({ joining: ssid, lastError: null });
    this.log.info(`Leaving the hotspot to join ${ssid}`);
    await nm.stopHotspot();
    this.set({ hotspot: false });
    const { ok, error } = await nm.join(ssid);
    if (ok) {
      this.stop();
      this.log.info(`Joined ${ssid}`);
      this.set({ joining: null });
      return;
    }
    this.log.warn(`Could not join ${ssid}: ${error}`);
    this.set({ joining: null, lastError: `Could not join ${ssid}: ${error}` });
    await this.openHotspot(false);
  }

  private async checkAtBoot(): Promise<void> {
    if (await nm.online()) { this.log.info('Network up: no setup hotspot'); return; }
    this.networks = await nm.scan().catch(() => []);
    this.log.warn(`No network ${BOOT_GRACE_MS / 1000} s after boot: setup hotspot ${this.current.ssid}`);
    await this.openHotspot(true);
  }

  private async openHotspot(newWindow: boolean): Promise<void> {
    try {
      await nm.startHotspot(this.current.ssid);
      if (newWindow) this.openedAt = monotonicMs();
      this.set({ hotspot: true });
      this.log.info(`Hotspot ${this.current.ssid} up: join it, its page opens on its own (or http://${nm.HOTSPOT_IP})`);
    } catch (e) {
      this.log.error(`Setup hotspot failed: ${(e as Error).message}`);
    }
    this.scheduleRetry();
  }

  private scheduleRetry(): void {
    this.stop();
    this.timer = setTimeout(() => void this.retryKnownNetworks(), RETRY_EVERY_MS);
  }

  private async retryKnownNetworks(): Promise<void> {
    if (this.current.joining || monotonicMs() - this.lastClientAt < IN_USE_MS) { this.scheduleRetry(); return; }
    this.log.info('Hotspot unused: trying the known networks');
    await nm.stopHotspot();
    this.set({ hotspot: false });
    await new Promise((resolve) => setTimeout(resolve, RETRY_FOR_MS));
    if (await nm.online()) { this.log.info('Network back: hotspot off'); return; }
    this.networks = await nm.scan().catch(() => this.networks);
    await this.openHotspot(false);
  }

  private set(patch: Partial<Omit<WifiState, 'windowOpen'>>): void {
    this.current = { ...this.current, ...patch };
    this.changed.emit(this.state);
  }
}
