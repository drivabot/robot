// DrivaBot - drivabot.com
import type { FailsafeReason } from '@drivabot/robot-lib';
import { monotonicMs } from '../clock';
import type { Component, RuntimeConfig } from '../lifecycle';
import { LogService } from '../log/log.service';
import { Notifier } from '../notifier';
import { WifiService } from './wifi.service';
import * as nm from './nmcli';

/** The failsafe held this long on a lost link: not a hiccup, and nobody drives anyway. */
const LINK_LOST_FOR_MS = 5_000;
/** Below this signal (%) the current network is worth leaving... */
const WEAK_SIGNAL = 40;
/** ...for a saved one at least this many points stronger: no back and forth between two alike. */
const BETTER_BY = 20;
/** Asleep, the signal is looked at this often; the radio scans only when it is weak. */
const ASLEEP_CHECK_EVERY_MS = 2 * 60_000;
/** At least this long between two switches. */
const COOLDOWN_MS = 5 * 60_000;

/**
 * The server config's `wifiRoaming`: moves to a clearly stronger saved Wi-Fi, only when the move cuts nobody off. A scan
 * delays the controls (one radio) and a switch drops the link for seconds, so both wait for a failsafe held on a lost
 * link (`linkLost`), or for the robot asleep (`asleep`), each turned on by the owner. NetworkManager's priorities only choose at boot or after a drop; an explicit `up` beats
 * them and it never moves back on its own. Never with the setup hotspot up. Another access point of the same network
 * counts unless `sameNetwork` is off (a router's other band, a mesh node): Raspberry Pi OS turns the chip's own roaming
 * off (brcmfmac `roamoff=1`), so it would keep a weak one.
 */
export class WifiRoamingService implements Component {
  readonly name = 'wifi-roaming';

  /** From the config fetched on each wake, kept while asleep: off until the first wake after boot. */
  private onLinkLost   = false;
  private whenAsleep   = false;
  private sameNetwork  = true;
  private awake        = false;
  private checking     = false;
  private lastSwitchAt = -Infinity;
  /** The last "nothing better" logged: asleep on a weak network, the same line every 2 minutes would be noise. */
  private lastNote     = '';
  private linkTimer:   NodeJS.Timeout | null = null;
  private asleepTimer: NodeJS.Timeout | null = null;

  constructor(private readonly wifi: WifiService, failsafeChanged: Notifier<FailsafeReason | null>, private readonly log: LogService) {
    failsafeChanged.register((reason) => this.onFailsafe(reason));
  }

  async start(config: RuntimeConfig): Promise<void> {
    this.onLinkLost = config.config.wifiRoaming?.linkLost ?? false;
    this.whenAsleep = config.config.wifiRoaming?.asleep ?? false;
    this.sameNetwork = config.config.wifiRoaming?.sameNetwork ?? true;
    this.awake   = true;
    this.clearTimers();
  }

  async stop(): Promise<void> {
    this.awake = false;
    this.clearTimers();
    if (!this.whenAsleep || !nm.wifiManaged()) return;
    this.asleepTimer = setInterval(() => void this.check('Asleep'), ASLEEP_CHECK_EVERY_MS);
    this.asleepTimer.unref();
  }

  private onFailsafe(reason: FailsafeReason | null) {
    if (reason !== 'link' || !this.awake || !this.onLinkLost) { this.clearLinkTimer(); return; }
    if (this.linkTimer) return;
    this.linkTimer = setTimeout(() => { this.linkTimer = null; void this.check('Link lost'); }, LINK_LOST_FOR_MS);
  }

  private async check(why: string): Promise<void> {
    const { hotspot, joining } = this.wifi.state;
    if (this.checking || hotspot || joining || monotonicMs() - this.lastSwitchAt < COOLDOWN_MS) return;
    this.checking = true;
    try {
      // Not connected: NetworkManager is already joining one of its saved networks.
      const current = await nm.connectedWifi();
      if (!current || current.signal >= WEAK_SIGNAL) return;
      const saved   = await nm.savedSsids();
      // Its own network only, and another access point of it not wanted: nothing to scan for.
      if (!this.sameNetwork && [...saved.keys()].every((ssid) => ssid === current.ssid)) return;
      const started = monotonicMs();
      const found   = await nm.scanAccessPoints();
      // How long the radio was busy: the link it serves waits meanwhile.
      const scanned = `scan ${((monotonicMs() - started) / 1000).toFixed(1)} s`;
      // Strongest first
      const better = found.find((n) => n.bssid !== current.bssid && (this.sameNetwork || n.ssid !== current.ssid)
        && saved.has(n.ssid) && !n.unsupported && n.signal >= current.signal + BETTER_BY);
      if (!better) {
        const note = `${current.ssid} weak (${current.signal} %), no saved network or access point clearly stronger`;
        if (note !== this.lastNote) this.log.info(`${why}: ${note} (${scanned})`);
        this.lastNote = note;
        return;
      }
      this.lastNote     = '';
      this.lastSwitchAt = monotonicMs();
      const target = better.ssid === current.ssid ? `another access point of ${better.ssid} (${better.bssid}, ${better.signal} %)` : `${better.ssid} (${better.signal} %)`;
      this.log.info(`${why}: leaving ${current.ssid} (${current.bssid}, ${current.signal} %) for ${target} (${scanned})`);
      const { ok, error } = await nm.join(saved.get(better.ssid)!, better.bssid);
      if (ok) this.log.info(`Joined ${target}`);
      else this.log.warn(`Could not join ${target}: ${error} (NetworkManager falls back on its saved networks)`);
    } catch (e) {
      this.log.warn(`Wi-Fi roaming check failed: ${(e as Error).message}`);
    } finally {
      this.checking = false;
    }
  }

  private clearLinkTimer() {
    if (this.linkTimer) clearTimeout(this.linkTimer);
    this.linkTimer = null;
  }

  private clearTimers() {
    this.clearLinkTimer();
    if (this.asleepTimer) clearInterval(this.asleepTimer);
    this.asleepTimer = null;
  }
}
