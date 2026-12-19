// DrivaBot - drivabot.com
import { RobotConfigEvent, RobotConfigInitSchema, videoSources, type RobotConfigInit, type WsResponse } from '@drivabot/robot-lib';
import { SocketService } from '../socket/socket.service';
import { LogService } from '../log/log.service';
import type { RuntimeConfig } from '../lifecycle';

/** Fetched on each wake, so a config edited while asleep applies on the next one. */
export class RemoteConfigService {
  constructor(private readonly socket: SocketService, private readonly log: LogService) {}

  async fetch(): Promise<RuntimeConfig> {
    const res = await this.socket.rpc<WsResponse<unknown>>(RobotConfigEvent.Get);
    if (res.error) throw new Error(`Config refused: ${res.error}`);
    const parsed = RobotConfigInitSchema.safeParse(res.data);
    if (!parsed.success) throw new Error(`Invalid config: ${parsed.error.message}`);
    const config = deepFreeze(parsed.data);
    this.log.info(`Loaded: robotId=${config.robotId} pins=${config.config.pins?.length ?? 0} ptz=${config.config.ptz?.map((a) => `${a.axis}(${a.mode})`).join(',') || 'none'}${config.config.ptzOneAxis ? ' (one axis)' : ''} video=${videoSources(config.config.video).map((s) => `${s.id}(${s.kind})`).join(',')}${config.videoSource ? ` [${config.videoSource}]` : ''} audio=${describeAudio(config.config.audio)}${describeRoaming(config.config.wifiRoaming)}`);
    return config;
  }
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function describeAudio(audio: RobotConfigInit['config']['audio']): string {
  if (!audio) return 'off';
  return audio.source === 'rtsp' ? 'rtsp' : `alsa:${audio.alsaDevice}`;
}

/** ` wifi-roaming(link-lost,asleep)`, nothing when off. */
function describeRoaming(roaming: { linkLost?: boolean; asleep?: boolean; sameNetwork?: boolean } | undefined): string {
  const when = [roaming?.linkLost && 'link-lost', roaming?.asleep && 'asleep', roaming?.sameNetwork === false && 'other-networks-only'].filter(Boolean);
  return when.length ? ` wifi-roaming(${when.join(',')})` : '';
}
