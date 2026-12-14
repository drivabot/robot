// DrivaBot - drivabot.com
import { LogService } from '../log/log.service';
import { loadIdentity, IDENTITY_FILE, type RobotIdentity } from '../identity/identity';
import { effectiveServerUrl, effectiveValue, LocalConfigFile, mergeConfigFiles, readConfigFiles } from './config-file';

/** Env + the config files (config-file.ts), read once at boot. Reads no child process: safe before the GPIO init. */
export class LocalConfigService {
  readonly identity: RobotIdentity;
  readonly serverUrl: string;
  /** No hardware: mock GPIO, no stream publisher. */
  readonly mock: boolean;
  /** The `rtsp` source when set (a Frigate / go2rtc restream, a camera without ONVIF). Local only: it may hold credentials. */
  readonly rtspUrl: string | null;
  /** The IP camera, `http://user:password@host:port` (ONVIF): its PTZ, and its stream without `rtspUrl`. Local only. */
  readonly onvifUrl: string | null;
  /** The WHIP publisher: the release's `ffmpeg-whip`, or any ffmpeg with the WHIP muxer (FFMPEG_BIN, dev machines). */
  readonly ffmpegBin: string;
  /** GPIO 16 read as the maintenance jumper, unless a HAT needs it (`maintenanceJumper: off`). */
  readonly maintenanceJumper: boolean;

  constructor(private readonly log: LogService) {
    const file = this.loadFiles();
    const { identity, created } = loadIdentity(effectiveValue('identityKey', file));
    this.identity  = identity;
    this.log.info(`Identity ${identity.fingerprint} (${created ? `generated: ${IDENTITY_FILE}` : identity.source}), public key ${identity.publicKey}`);
    // Never missing: a robot that can't start can't show its local page either, where the address gets fixed.
    this.serverUrl = effectiveServerUrl(file);
    this.mock      = process.env['MOCK'] === 'true';
    this.rtspUrl   = effectiveValue('rtspUrl', file) ?? null;
    this.onvifUrl  = effectiveValue('onvif', file) ?? null;
    this.ffmpegBin = process.env['FFMPEG_BIN'] || 'ffmpeg-whip';
    this.maintenanceJumper = effectiveValue('maintenanceJumper', file) !== 'off';
    const set = (v: string | null) => (v ? 'set' : 'none');
    this.log.info(`serverUrl=${this.serverUrl}${effectiveValue('serverUrl', file) ? '' : ' (default)'} rtsp=${set(this.rtspUrl)} onvif=${set(this.onvifUrl)}${this.mock ? ' (mock)' : ''}${this.ffmpegBin === 'ffmpeg-whip' ? '' : ` ffmpeg=${this.ffmpegBin}`}`);
  }

  private loadFiles(): LocalConfigFile {
    const reads = readConfigFiles();
    for (const read of reads) {
      if (read.state === 'unreadable') throw new Error(`Cannot read ${read.path}: permission denied`);
      if (read.state === 'loaded') this.log.info(`Loaded from ${read.path}`);
    }
    return mergeConfigFiles(reads);
  }
}
