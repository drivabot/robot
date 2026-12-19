// DrivaBot - drivabot.com
import { existsSync, rmSync } from 'fs';
import {
  implement, OpError, OpErrorCode, OpHandler, RobotConfigGetOp, RobotWifiConnectOp, RobotWifiListOp, RobotWifiMoveOp, RobotWifiRemoveOp, RobotCameraDiscoverOp, RobotCameraGetOp, RobotCameraProbeOp, RobotConfigSetOp, RobotIdentityResetOp,
  RobotLogsOp, RobotMaintenanceLeaveOp, RobotPairOp, RobotPinGetOp, RobotPinSetOp, RobotResetOp, RobotStatusOp, RobotWifiAddOp, RobotWifiScanOp, RobotVideoDevicesOp, RobotAudioDevicesOp, RobotCommandsListOp, RobotCommandsSetOp,
} from '@drivabot/robot-lib';
import { CONFIG_ENV, effectiveServerUrl, effectiveValue, LocalConfigKey, mergeConfigFiles, readConfigFiles, writeConfigFile } from '../config/config-file';
import { readConnectedMarker } from '../update/update-files';
import { RUNTIME } from '../runtime';
import { VERSION } from '../version';
import { IDENTITY_FILE, readIdentity } from '../identity/identity';
import { recentLogs } from '../log/log.service';
import { readCommands, writeCommand } from '../video/commands-file';
import { clearMarker } from '../maintenance/maintenance-files';
import { runningMaintenance } from '../maintenance/maintenance.service';
import { runningWifi } from '../wifi/wifi.service';
import { cachedSignals, connectedWifi, forgetNetwork, hotspotActive, savedNetworks, saveNetwork, scan, setPriority, wifiManaged } from '../wifi/nmcli';
import { probeCamera } from '../camera/camera-probe';
import { discoverCameras } from '../camera/ws-discovery';
import { videoDevices } from '../video/video-devices';
import { audioDevices } from '../audio/audio-devices';
import { pinSet, writePin } from '../local-page/pin';
import { pair } from '../pairing/pair-op';

/** The generated key file and the configured key: what a new identity, or a reset, removes. */
function removeIdentity(): string[] {
  if (process.env[CONFIG_ENV.identityKey]) {
    throw new OpError(OpErrorCode.InvalidInput, `The identity comes from ${CONFIG_ENV.identityKey}`, 'Remove it from the environment (the compose file), then restart');
  }
  const removed = writeConfigFile({ identityKey: null }).changed.map(String);
  if (existsSync(IDENTITY_FILE)) { rmSync(IDENTITY_FILE); removed.push(IDENTITY_FILE); }
  return removed;
}

function identityStatus(configured: string | undefined) {
  const identity = readIdentity(configured);
  return identity && { publicKey: identity.publicKey, fingerprint: identity.fingerprint, source: identity.source };
}

/** The handlers of every `runsOn: 'robot'` op: the CLI runs them here, other entry points will relay to them. */
export const ROBOT_OP_HANDLERS: OpHandler<any, any>[] = [
  implement(RobotStatusOp, async () => {
    const reads = readConfigFiles();
    const file  = mergeConfigFiles(reads);
    const isSet = (key: LocalConfigKey) => Boolean(effectiveValue(key, file));
    return {
      version: VERSION,
      runtime: RUNTIME,
      config:  {
        files:      reads.map(({ path, state }) => ({ path, state })),
        env:        Object.values(CONFIG_ENV).filter((name) => Boolean(process.env[name])),
        serverUrl:  effectiveServerUrl(file),
        rtspUrlSet: isSet('rtspUrl'),
        onvifSet:   isSet('onvif'),
      },
      identity:       identityStatus(effectiveValue('identityKey', file)),
      lastConnection: readConnectedMarker(),
      localPagePin:   pinSet(),
      maintenanceJumperInPlace: runningMaintenance()?.state.jumperInPlace ?? false,
    };
  }),

  implement(RobotPairOp, async ({ key }) => pair(key)),

  implement(RobotConfigGetOp, async () => {
    const file = mergeConfigFiles(readConfigFiles());
    return {
      serverUrl: effectiveServerUrl(file),
      camera:    cameraState(file),
      wifi:      await wifiState(),
      maintenanceJumper:        effectiveValue('maintenanceJumper', file) === 'off' ? 'off' as const : 'on' as const,
      maintenanceJumperInPlace: runningMaintenance()?.state.jumperInPlace ?? false,
      localPagePin:             pinSet(),
      env:                      Object.values(CONFIG_ENV).filter((name) => Boolean(process.env[name])),
    };
  }),

  implement(RobotConfigSetOp, async (input) => writeConfigFile(input)),

  implement(RobotCameraGetOp, async () => ({ camera: cameraState(mergeConfigFiles(readConfigFiles())) })),

  implement(RobotWifiListOp, async () => ({ wifi: await wifiState() })),

  implement(RobotPinGetOp, async () => ({ set: pinSet() })),

  implement(RobotCameraProbeOp, async (input) => probeCamera(input)),

  implement(RobotCameraDiscoverOp, async () => ({ cameras: await discoverCameras() })),
  implement(RobotVideoDevicesOp, videoDevices),
  implement(RobotAudioDevicesOp, audioDevices),
  implement(RobotCommandsListOp, async () => ({ commands: Object.entries(readCommands()).map(([name, command]) => ({ name, command })) })),
  implement(RobotCommandsSetOp, async ({ name, command }) => ({ commands: writeCommand(name, command) })),

  implement(RobotMaintenanceLeaveOp, async () => {
    // From the CLI (no running app here): only the marker that would reopen a window at the next start.
    const maintenance = runningMaintenance();
    if (maintenance) maintenance.leave(); else clearMarker();
    return { left: true };
  }),

  implement(RobotIdentityResetOp, async () => ({ removed: removeIdentity() })),

  implement(RobotResetOp, async () => {
    const removed = removeIdentity();
    const others = (Object.keys(CONFIG_ENV) as LocalConfigKey[]).filter((key) => key !== 'identityKey');
    removed.push(...writeConfigFile(Object.fromEntries(others.map((key) => [key, null]))).changed);
    if (clearMarker()) removed.push('maintenance');
    if (pinSet()) { writePin(null); removed.push('local page PIN'); }
    return { removed };
  }),

  implement(RobotPinSetOp, async ({ pin }) => ({ set: writePin(pin) })),

  implement(RobotLogsOp, async ({ lines }) => ({ lines: recentLogs(lines) })),

  implement(RobotWifiScanOp, async () => {
    requireWifi();
    // Asked to NetworkManager, not the service's state: the hotspot may have been stopped from outside.
    const hotspot = await hotspotActive();
    return { networks: hotspot ? runningWifi()?.seen ?? [] : await scan() };
  }),

  implement(RobotWifiRemoveOp, async ({ name }) => {
    requireWifi();
    const network = (await savedNetworks()).find((n) => n.name === name);
    if (!network) throw new OpError(OpErrorCode.InvalidInput, `No saved network named ${name}`);
    if (network.active) throw new OpError(OpErrorCode.InvalidInput, `The robot is connected through ${name}`, 'connect it to another network first, or it goes offline');
    await forgetNetwork(name);
    return { removed: true };
  }),

  implement(RobotWifiMoveOp, async ({ name, position }) => {
    requireWifi();
    const saved = await savedNetworks();
    const index = saved.findIndex((n) => n.name === name);
    if (index < 0) throw new OpError(OpErrorCode.InvalidInput, `No saved network named ${name}`);
    const order = saved.filter((n) => n.name !== name);
    order.splice(Math.min(position, saved.length) - 1, 0, saved[index]!);
    // 10 apart, the last at 10: the priority a network added later gets, so it ties with the last.
    for (const [i, network] of order.entries()) {
      const priority = (order.length - i) * 10;
      if (network.priority !== priority) await setPriority(network.name, priority);
    }
    return { saved: await savedNetworks() };
  }),

  implement(RobotWifiConnectOp, async ({ name }) => {
    requireWifi();
    const wifi = runningWifi();
    if (!wifi) throw new OpError(OpErrorCode.InvalidInput, 'Only the running robot switches networks', `from drivabot.com or its local page; here, sudo nmcli connection up "${name}"`);
    if (wifi.state.joining) throw new OpError(OpErrorCode.InvalidInput, `The robot is already joining ${wifi.state.joining}`);
    if (await hotspotActive()) throw new OpError(OpErrorCode.InvalidInput, 'The robot runs its setup hotspot', 'add the network: it leaves the hotspot to join it');
    const saved   = await savedNetworks();
    const network = saved.find((n) => n.name === name);
    if (!network) throw new OpError(OpErrorCode.InvalidInput, `No saved network named ${name}`);
    if (network.active) throw new OpError(OpErrorCode.InvalidInput, `The robot is already connected through ${name}`);
    // After the answer: the link this request came through drops.
    setTimeout(() => void wifi.switchTo(name, saved.find((n) => n.active)?.name ?? null), 1_000);
    return { status: 'switching' as const };
  }),

  implement(RobotWifiAddOp, async ({ ssid, password }) => {
    requireWifi();
    // From the hotspot, the networks seen before it started tell: it would leave the hotspot for a join that fails.
    const wifi    = runningWifi();
    const hotspot = Boolean(wifi) && await hotspotActive();
    const seen    = hotspot ? wifi!.seen.find((n) => n.ssid === ssid) : undefined;
    if (seen?.unsupported) throw new OpError(OpErrorCode.InvalidInput, `${ssid}: ${seen.unsupported}`);
    await saveNetwork(ssid, password);
    if (!wifi || !hotspot) return { status: 'saved' as const };
    // After the answer: the hotspot this request came through goes down.
    setTimeout(() => void wifi.join(ssid), 1_000);
    return { status: 'joining' as const };
  }),
];

/** `rtsp://admin:secret@host` → `rtsp://admin:•••@host`: what a page may show of a camera address. */
/** The camera set on the robot (file or env), passwords masked. */
function cameraState(file: ReturnType<typeof mergeConfigFiles>) {
  const camera = (key: 'onvif' | 'rtspUrl') => { const url = effectiveValue(key, file); return url ? maskPassword(url) : null; };
  return { onvif: camera('onvif'), rtspUrl: camera('rtspUrl') };
}

/** null: the system's Wi-Fi is not the robot's (no NetworkManager, a container). */
async function wifiState() {
  if (!wifiManaged()) return null;
  const [connected, saved, signals] = await Promise.all([connectedWifi(), savedNetworks(), cachedSignals()]);
  return {
    connected: connected && { ssid: connected.ssid, signal: connected.signal },
    saved:     saved.map((n) => ({ ...n, signal: signals.get(n.ssid) ?? null })),
  };
}

function maskPassword(url: string): string {
  try {
    const parsed = new URL(url);
    if (!parsed.password) return url;
    parsed.password = '•••';
    return parsed.toString().replace(/\/$/, '').replace(encodeURIComponent('•••'), '•••');
  } catch {
    return '(not a URL)';
  }
}

function requireWifi(): void {
  if (!wifiManaged()) throw new OpError(OpErrorCode.InvalidInput, 'The Wi-Fi of this system is not managed by the robot', 'Set it up on the host (no NetworkManager, or a container)');
}
