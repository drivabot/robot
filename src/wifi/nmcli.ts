// DrivaBot - drivabot.com
import { execFile } from 'child_process';
import { pbkdf2Sync } from 'crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import { RUNTIME } from '../runtime';

const NMCLI = '/usr/bin/nmcli';
export const HOTSPOT_CONNECTION = 'drivabot-hotspot';
export const HOTSPOT_IP = '10.42.0.1';
/** NetworkManager's dnsmasq for shared connections reads this: every name resolves to the robot (captive portal). */
const PORTAL_CONF = '/etc/NetworkManager/dnsmasq-shared.d/drivabot-portal.conf';

/**
 * Wi-Fi power save off for every connection that leaves it to the default: asleep between the access point's beacons,
 * the radio got the packets sent to the robot (its controls) late and in bursts, while the video it sends went out
 * unharmed. The Pi's brcmfmac turns it on by default.
 */
const POWERSAVE_CONF = '/etc/NetworkManager/conf.d/drivabot-wifi-powersave.conf';
const POWERSAVE_OFF  = '[connection]\nwifi.powersave=2\n';

export interface WifiNetwork {
  ssid:        string;
  signal:      number;
  secured:     boolean;
  /** NetworkManager's label (`WPA2`, `WPA2 WPA3`, `WPA1 WPA2 802.1X`), empty for an open network. */
  security:    string;
  /** Why the robot cannot join it, null when it can. */
  unsupported: string | null;
}

/**
 * A network saved by the robot is WPA-PSK (`saveNetwork`). WPA3 (SAE, OWE) fails on the Pi's Wi-Fi chip: only the
 * transition mode (`WPA2 WPA3`) works, through WPA2. 802.1X needs a login, not a passphrase; WEP is not WPA.
 */
export function unsupportedReason(security: string): string | null {
  const modes = security.split(/\s+/).filter(Boolean);
  if (modes.includes('802.1X')) return 'WPA Enterprise (802.1X): a login, not a password';
  const wpa3 = modes.some((m) => m === 'WPA3' || m === 'OWE');
  const wpa   = modes.some((m) => m === 'WPA1' || m === 'WPA2');
  if (wpa3 && !wpa) return 'WPA3 only: the Raspberry Pi does not join it (set the router to WPA2/WPA3)';
  return modes.includes('WEP') && !wpa ? 'WEP: too old, the robot saves WPA networks only' : null;
}

/** NetworkManager (Raspberry Pi OS Bookworm and later); never in a container, whose network is the host's business. */
export function wifiManaged(): boolean {
  return RUNTIME !== 'docker' && existsSync(NMCLI);
}

/** No shell: SSIDs and passphrases go through as plain arguments. */
function nmcli(args: string[], timeoutMs = 20_000): Promise<{ ok: boolean; out: string; err: string }> {
  return new Promise((resolve) => {
    execFile(NMCLI, args, { timeout: timeoutMs }, (error, out, err) => {
      resolve({ ok: !error, out: String(out), err: String(err || error?.message || '') });
    });
  });
}

/**
 * Power save off on each connection from now on (NetworkManager's file). The radio itself follows the robot's state
 * (`RadioPowerService`): on while asleep, off while awake.
 */
export async function disablePowerSave(): Promise<void> {
  const current = existsSync(POWERSAVE_CONF) ? readFileSync(POWERSAVE_CONF, 'utf8') : null;
  if (current !== POWERSAVE_OFF) {
    mkdirSync(dirname(POWERSAVE_CONF), { recursive: true });
    writeFileSync(POWERSAVE_CONF, POWERSAVE_OFF);
    await nmcli(['general', 'reload', 'conf']);
  }
}

/**
 * The radio's power save now, until the next connection (which takes NetworkManager's setting, off): `iw`, or
 * `iwconfig` where only wireless-tools is installed. `tool` null: neither is installed.
 */
export async function setRadioPowerSave(on: boolean): Promise<{ ok: boolean; tool: string | null }> {
  const state = on ? 'on' : 'off';
  for (const [bin, args] of [['/usr/sbin/iw', ['dev', 'wlan0', 'set', 'power_save', state]], ['/sbin/iwconfig', ['wlan0', 'power', state]]] as const) {
    if (!existsSync(bin)) continue;
    const ok = await new Promise<boolean>((resolve) => execFile(bin, [...args], { timeout: 5_000 }, (error) => resolve(!error)));
    return { ok, tool: bin.split('/').pop()! };
  }
  return { ok: false, tool: null };
}

/** `nmcli -t` fields: `:` separated, a literal `:` escaped as `\:`. */
function fields(line: string): string[] {
  return line.split(/(?<!\\):/).map((field) => field.replace(/\\:/g, ':'));
}

async function activeConnections(): Promise<string[][]> {
  const { out } = await nmcli(['-t', '-f', 'NAME,TYPE', 'connection', 'show', '--active']);
  return out.split('\n').filter(Boolean).map(fields);
}

/** A network connection up, other than the hotspot (Wi-Fi or Ethernet). */
export async function online(): Promise<boolean> {
  return (await activeConnections()).some(([name, type]) => name !== HOTSPOT_CONNECTION && /wireless|ethernet/.test(type ?? ''));
}

export async function hotspotActive(): Promise<boolean> {
  return (await activeConnections()).some(([name]) => name === HOTSPOT_CONNECTION);
}

/** One access point (a router's 2.4 and 5 GHz radios, a mesh's nodes: one SSID, several BSSIDs). */
export interface AccessPoint extends WifiNetwork { bssid: string }

/** Every access point in range after a fresh scan, strongest first. */
export async function scanAccessPoints(): Promise<AccessPoint[]> {
  const { out } = await nmcli(['-t', '-f', 'BSSID,SSID,SIGNAL,SECURITY', 'device', 'wifi', 'list', '--rescan', 'yes'], 30_000);
  return out.split('\n').map(fields)
    .filter(([bssid, ssid]) => bssid && ssid)
    .map(([bssid, ssid, signal, security]) => {
      const label = security && security !== '--' ? security : '';
      return { bssid: bssid!, ssid: ssid!, signal: Number(signal) || 0, secured: Boolean(label), security: label, unsupported: unsupportedReason(label) };
    })
    .sort((a, b) => b.signal - a.signal);
}

/** The networks in range, each by its strongest access point. */
export async function scan(): Promise<WifiNetwork[]> {
  const best = new Map<string, WifiNetwork>();
  for (const { bssid: _bssid, ...network } of await scanAccessPoints()) if (!best.has(network.ssid)) best.set(network.ssid, network);
  return [...best.values()];
}

/** Open on purpose: a documented password protects nothing; the setup window and the ops it allows do (local page). */
export async function startHotspot(ssid: string): Promise<void> {
  mkdirSync(dirname(PORTAL_CONF), { recursive: true });
  writeFileSync(PORTAL_CONF, `address=/#/${HOTSPOT_IP}\n`);
  await nmcli(['connection', 'delete', HOTSPOT_CONNECTION]);
  const add = await nmcli(['connection', 'add', 'type', 'wifi', 'ifname', 'wlan0', 'con-name', HOTSPOT_CONNECTION,
    'autoconnect', 'no', 'ssid', ssid, '802-11-wireless.mode', 'ap', '802-11-wireless.band', 'bg',
    'ipv4.method', 'shared', 'ipv4.addresses', `${HOTSPOT_IP}/24`, 'ipv6.method', 'disabled']);
  if (!add.ok) throw new Error(`hotspot not created: ${add.err.trim()}`);
  const up = await nmcli(['connection', 'up', HOTSPOT_CONNECTION], 45_000);
  if (!up.ok) throw new Error(`hotspot not started: ${up.err.trim()}`);
}

export async function stopHotspot(): Promise<void> {
  await nmcli(['connection', 'down', HOTSPOT_CONNECTION]);
  rmSync(PORTAL_CONF, { force: true });
}

/**
 * Saved under the SSID's name (replacing a previous one), preferred over the networks set before. The passphrase goes
 * in as its WPA PSK: process arguments are readable by every user of the system, the PSK at least isn't the password.
 */
export async function saveNetwork(ssid: string, password: string | undefined): Promise<void> {
  await nmcli(['connection', 'delete', ssid]);
  const security = password
    ? ['wifi-sec.key-mgmt', 'wpa-psk', 'wifi-sec.psk', pbkdf2Sync(password, ssid, 4096, 32, 'sha1').toString('hex')]
    : [];
  const add = await nmcli(['connection', 'add', 'type', 'wifi', 'ifname', 'wlan0', 'con-name', ssid, 'ssid', ssid,
    ...security, 'connection.autoconnect', 'yes', 'connection.autoconnect-priority', '10']);
  if (!add.ok) throw new Error(add.err.trim());
}

/** The strongest signal of each SSID NetworkManager last saw (its own periodic scans): no radio scan for this. */
export async function cachedSignals(): Promise<Map<string, number>> {
  const { out } = await nmcli(['-t', '-f', 'SSID,SIGNAL', 'device', 'wifi', 'list', '--rescan', 'no']);
  const best = new Map<string, number>();
  for (const [ssid, signal] of out.split('\n').map(fields)) {
    if (ssid && (best.get(ssid) ?? -1) < (Number(signal) || 0)) best.set(ssid, Number(signal) || 0);
  }
  return best;
}

/** The Wi-Fi it is connected to (not the hotspot), from the last scan's cache: no radio scan for this. */
export async function connectedWifi(): Promise<{ ssid: string; signal: number; bssid: string } | null> {
  const { out } = await nmcli(['-t', '-f', 'ACTIVE,SSID,SIGNAL,BSSID', 'device', 'wifi', 'list', '--rescan', 'no']);
  const [, ssid, signal, bssid] = out.split('\n').map(fields).find(([active, ssid]) => active === 'yes' && ssid) ?? [];
  return ssid && !(await hotspotActive()) ? { ssid, signal: Number(signal) || 0, bssid: bssid ?? '' } : null;
}

/** `name`: the connection, what the ops take; `ssid`: the network it joins, what a person knows it by. */
export interface SavedNetwork { name: string; ssid: string; active: boolean; priority: number }

/**
 * The Wi-Fi connections NetworkManager keeps (the hotspot aside). A name may differ from its SSID: Raspberry Pi Imager's
 * is `preconfigured`. The one it picks first at boot or after a drop first (highest `autoconnect-priority`).
 */
export async function savedNetworks(): Promise<SavedNetwork[]> {
  const { out } = await nmcli(['-t', '-f', 'NAME,TYPE,ACTIVE,AUTOCONNECT-PRIORITY', 'connection', 'show']);
  const saved = out.split('\n').filter(Boolean).map(fields)
    .filter(([name, type]) => name !== HOTSPOT_CONNECTION && type === '802-11-wireless');
  const networks = await Promise.all(saved.map(async ([name, , active, priority]) => {
    const { ok, out: ssid } = await nmcli(['-g', '802-11-wireless.ssid', 'connection', 'show', name!]);
    return { name: name!, ssid: (ok && fields(ssid.trim())[0]) || name!, active: active === 'yes', priority: Number(priority) || 0 };
  }));
  return networks.sort((a, b) => b.priority - a.priority);
}

/** Only for NetworkManager's own choice (boot, a drop): the connection in use stays up. */
export async function setPriority(name: string, priority: number): Promise<void> {
  const { ok, err } = await nmcli(['connection', 'modify', name, 'connection.autoconnect-priority', String(priority)]);
  if (!ok) throw new Error(err.trim());
}

/** The saved Wi-Fi connections by the SSID they join, the one tried first for an SSID saved twice. */
export async function savedSsids(): Promise<Map<string, string>> {
  const bySsid = new Map<string, string>();
  for (const { name, ssid } of await savedNetworks()) if (!bySsid.has(ssid)) bySsid.set(ssid, name);
  return bySsid;
}

export async function forgetNetwork(name: string): Promise<void> {
  const { ok, err } = await nmcli(['connection', 'delete', name]);
  if (!ok) throw new Error(err.trim());
}

/**
 * `bssid`: that access point of the network. `up … ap <bssid>` is only a hint the Pi's chip ignores (tried: it stayed on
 * the other band), so the profile is locked to it for this activation, then unlocked: the active connection keeps it,
 * NetworkManager's next own choice (boot, a drop) is free again.
 */
export async function join(name: string, bssid?: string): Promise<{ ok: boolean; error: string }> {
  if (bssid) await nmcli(['connection', 'modify', name, '802-11-wireless.bssid', bssid]);
  try {
    const { ok, err } = await nmcli(['--wait', '45', 'connection', 'up', name], 60_000);
    return { ok, error: err.trim() };
  } finally {
    if (bssid) await nmcli(['connection', 'modify', name, '802-11-wireless.bssid', '']);
  }
}
