// DrivaBot - drivabot.com
import { LocalConfigService } from '../config/local-config.service';
import { LogService } from '../log/log.service';
import { HealthRegistry } from '../health/health.registry';
import type { OnvifCamera } from './onvif-camera';

/**
 * The RTSP URL the video and audio read: `rtspUrl` when set (a restream: go2rtc, Frigate), else the ONVIF camera's
 * own stream. Asked once: a camera's stream URL does not change.
 */
export class RtspUrl {
  private url: string | null = null;

  constructor(private readonly localConfig: LocalConfigService, private readonly camera: OnvifCamera | null, private readonly log: LogService) {}

  /** Throws when the camera can't be asked: the caller reports it. */
  async get(): Promise<string | null> {
    if (this.localConfig.rtspUrl) return this.localConfig.rtspUrl;
    if (!this.camera) return null;
    if (!this.url) {
      this.url = await this.camera.streamUri();
      this.log.info(`Stream from the ONVIF camera: ${new URL(this.url).host}${new URL(this.url).pathname}`);
    }
    return this.url;
  }
}

/** The RTSP URL for a component chosen to read it; null with the reason reported as the component's problem. */
export async function rtspOrReport(rtsp: RtspUrl, component: string, health: HealthRegistry, log: LogService): Promise<string | null> {
  try {
    const url = await rtsp.get();
    if (url) return url;
    log.error('RTSP source chosen but no camera (onvif or rtspUrl) in the robot config');
    health.set(component, 'RTSP source chosen but no camera (onvif or rtspUrl) in the robot config');
  } catch (e) {
    log.error(`Camera unreachable: ${(e as Error).message}`);
    health.set(component, `Camera unreachable: ${(e as Error).message}`);
  }
  return null;
}
