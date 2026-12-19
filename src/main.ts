// DrivaBot - drivabot.com
import { spawnSync } from 'child_process';
import { VERSION } from './version';
import { LogService } from './log/log.service';
import { LocalConfigService } from './config/local-config.service';
import { initGpio, terminateGpio } from './control/gpio-factory';
import { openBattery } from './telemetry/battery';
import { CommandService } from './command/command.service';
import { startRuntimeWatchdog } from './runtime-watchdog';
import { SocketService } from './socket/socket.service';
import { PairingService } from './pairing/pairing.service';
import { RemoteConfigService } from './config/remote-config.service';
import { HealthRegistry } from './health/health.registry';
import { ControlService } from './control/control.service';
import { RadioPowerService } from './wifi/radio-power.service';
import { WifiRoamingService } from './wifi/wifi-roaming.service';
import { ControlLinkService } from './rtc/control-link.service';
import { closeControlPeers } from './rtc/control-peer';
import { PtzService } from './ptz/ptz.service';
import { OnvifCamera } from './camera/onvif-camera';
import { RtspUrl } from './camera/rtsp-url';
import { VideoService } from './video/video.service';
import { AudioService } from './audio/audio.service';
import { StateService } from './state/state.service';
import { ActionService } from './action/action.service';
import { TelemetryService } from './telemetry/telemetry.service';
import { ChatService } from './chat/chat.service';
import { UpdateService } from './update/update.service';
import { RUNTIME } from './runtime';
import { OpDispatcher } from '@drivabot/robot-lib';
import { ROBOT_OP_HANDLERS } from './ops/robot-ops';
import { LocalPageService } from './local-page/local-page.service';
import { MaintenanceService } from './maintenance/maintenance.service';
import { WifiService } from './wifi/wifi.service';
import { RemoteOpsService } from './remote/remote-ops.service';
import { applySetupFile } from './setup/setup-file';
import { saveNetwork, wifiManaged } from './wifi/nmcli';

/** Past this, a stuck teardown no longer holds the exit (systemd would SIGKILL us later anyway). */
const SHUTDOWN_TIMEOUT_MS = 8_000;

const log = new LogService();
log.info(`DrivaBot Robot ${VERSION}`);

// Before the local config: the server and camera of an SD card's setup file apply on this very start.
const setupWifi   = applySetupFile(log.child('setup'));
const localConfig = new LocalConfigService(log.child('config'));
initGpio(localConfig.mock, log.child('gpio'));
const maintenance = new MaintenanceService(localConfig.maintenanceJumper, log.child('maintenance'));
maintenance.start();

// Publishers a crash or a SIGKILL left behind still hold the camera. No shell: pkill never matches itself.
for (const pattern of ['rpicam-vid', 'ffmpeg-whip', 'libcamera']) spawnSync('pkill', ['-f', pattern]);

const health       = new HealthRegistry();
const command      = new CommandService(log.child('command'));
startRuntimeWatchdog(command, log.child('watchdog'));
const socket       = new SocketService(localConfig, log.child('socket'));
const pairing      = new PairingService(socket, localConfig, log.child('pairing'));
const wifi         = new WifiService(localConfig.identity.fingerprint, log.child('wifi'));
wifi.watchServer(socket);
wifi.start();
if (setupWifi && wifiManaged()) {
  const setupLog = log.child('setup');
  saveNetwork(setupWifi.ssid, setupWifi.password).then(
    () => setupLog.info(`Wi-Fi ${setupWifi.ssid} saved: joined when in range`),
    (e: unknown) => setupLog.error(`Wi-Fi ${setupWifi.ssid} not saved: ${String(e)}`),
  );
} else if (setupWifi) {
  log.child('setup').warn(`Wi-Fi ${setupWifi.ssid} ignored: this system's Wi-Fi is not managed by the robot (no NetworkManager, or a container)`);
}
const dispatcher   = new OpDispatcher(ROBOT_OP_HANDLERS);
const localPage    = new LocalPageService(dispatcher, pairing, maintenance, wifi, localConfig.identity.fingerprint,
  (reason) => void shutdown(reason), log.child('local-page'));
localPage.start();
new RemoteOpsService(socket, dispatcher, localConfig.identity.fingerprint, (reason) => void shutdown(reason), log.child('remote-ops'));
const remoteConfig = new RemoteConfigService(socket, log.child('remote-config'));
const camera       = localConfig.onvifUrl && !localConfig.mock ? new OnvifCamera(localConfig.onvifUrl) : null;
const rtsp         = new RtspUrl(localConfig, camera, log.child('camera'));
const ptz          = new PtzService(camera, health, log.child('ptz'));
const controlLink  = new ControlLinkService(socket, log.child('rtc'));
const control      = new ControlService(socket, controlLink, ptz, health, log.child('control'));
const video        = new VideoService(socket, localConfig, rtsp, command, health, log.child('video'));
const audio        = new AudioService(localConfig, rtsp, command, health, log.child('audio'));
video.switched.register((source) => void audio.follow(source));
video.flowing.register((flowing) => control.videoFlowing(flowing));
const radioPower   = new RadioPowerService(log.child('wifi'));
const wifiRoaming  = new WifiRoamingService(wifi, control.failsafeChanged, log.child('wifi'));
void radioPower.stop();
const state        = new StateService(socket, remoteConfig, [radioPower, wifiRoaming, control, video, audio], () => control.halt(), health, log.child('state'));
const update       = new UpdateService(socket, state, command, log.child('update'));
new ActionService(socket, state, update, shutdown, log.child('action'));
new TelemetryService(socket, controlLink, state, localConfig.mock ? null : openBattery(log.child('battery')), ptz, control, log.child('telemetry'));
new ChatService(socket, command, log.child('chat'));

let shuttingDown = false;

async function shutdown(reason: string, then: 'exit' | 'reboot' = 'exit', code = 0): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info(`Shutting down (${reason})`);
  const timeout = setTimeout(() => { log.error('Shutdown timed out, exiting'); process.exit(1); }, SHUTDOWN_TIMEOUT_MS);
  await state.request('asleep', 'shutdown');
  socket.close();
  // Its native threads, if any: the channel closed with the socket
  closeControlPeers();
  pairing.close();
  localPage.stop();
  maintenance.stop();
  wifi.stop();
  terminateGpio();
  clearTimeout(timeout);
  if (then === 'reboot' && RUNTIME === 'docker') {
    log.info('No system to reboot in a container: restarting the app only');
  } else if (then === 'reboot') {
    log.info('Rebooting the system');
    await command.run('sudo', ['reboot']);
  }
  process.exit(code);
}

// Installed after initGpio on purpose: the handler installed last receives the signal, pigpio's would just exit.
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT',  () => void shutdown('SIGINT'));
process.on('SIGHUP',  () => void shutdown('SIGHUP'));
// systemd sends SIGCONT right after SIGTERM: left to pigpio, its handler calls exit() inside the signal handler, which
// deadlocks Node (spinning until systemd's SIGKILL, 90 s later).
process.on('SIGCONT', () => {});
process.on('unhandledRejection', (reason) => log.error(`Unhandled rejection: ${String(reason)}`));
process.on('uncaughtException', (err) => {
  log.error(`Uncaught exception: ${err.stack ?? String(err)}`);
  void shutdown('uncaught exception', 'exit', 1);
});
