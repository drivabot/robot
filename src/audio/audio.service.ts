// DrivaBot - drivabot.com
import { activeVideoSource, sourceAudio, videoSources, type AudioConfig, type VideoSourceDef } from '@drivabot/robot-lib';
import { LocalConfigService } from '../config/local-config.service';
import { CommandService } from '../command/command.service';
import { LogService } from '../log/log.service';
import { HealthRegistry } from '../health/health.registry';
import { FfmpegStream, StreamSpec } from '../stream/ffmpeg-stream';
import { rtspInput } from '../stream/rtsp';
import { whipOutput } from '../stream/whip';
import { rtspOrReport, type RtspUrl } from '../camera/rtsp-url';
import type { Component, RuntimeConfig } from '../lifecycle';

// Opus at 48 kHz stereo whatever the source: what WebRTC plays (an IP camera sends 8 kHz G.711, a sound card varies),
// and ffmpeg's WHIP muxer only sends stereo (mono: `Not yet implemented`). 32 kbit/s: a robot's microphone, or an IP
// camera's, is mono, its two channels the same, which Opus codes as one (mid/side); 64 only doubled the bitrate.
const publish = (filter: string, whipUrl: string, token: string) =>
  ['-af', filter, '-ar', '48000', '-ac', '2', '-c:a', 'libopus', '-b:a', '32k', '-application', 'lowdelay',
    ...whipOutput(whipUrl, token)];

// Timestamps counted in samples: ALSA stamps them with the wall clock, and a Pi has no RTC, so the network time setting
// it minutes after boot jumped them by hours, which aresample=async=1 filled with silence until the OOM killer stopped
// ffmpeg (300 MB on a 416 MB Pi 3A+, the whole robot frozen meanwhile).
const ALSA_FILTER = 'asetpts=N/SR/TB';
// A camera's own clock: async=1 stretches or pads to its timestamps, its drift never builds into a delay.
const RTSP_FILTER = 'aresample=async=1';

// The input's layout as -ch_layout: ffmpeg n9.1 refuses an input -ac (`Inconsistent channel layout requested`).
const alsaSpec = (alsaDevice: string, whipUrl: string, token: string): StreamSpec => ({
  ffmpegArgs: ['-nostats', '-progress', 'pipe:1', '-f', 'alsa', '-ar', '48000', '-ch_layout', 'stereo', '-i', alsaDevice,
    ...publish(ALSA_FILTER, whipUrl, token)],
});

const rtspSpec = (rtspUrl: string, whipUrl: string, token: string): StreamSpec => ({
  ffmpegArgs: ['-nostats', '-progress', 'pipe:1', ...rtspInput(rtspUrl), '-map', '0:a:0', '-vn', ...publish(RTSP_FILTER, whipUrl, token)],
});

/** A spec for a WHIP URL and token: kept, so a reconnection's new token reaches the next restart. */
type SpecBuilder = (whipUrl: string, token: string) => StreamSpec;

const describe = (audio: AudioConfig) => audio.source === 'rtsp' ? 'rtsp' : `alsa ${audio.alsaDevice}`;

/**
 * The sound, from the video source streaming (`sourceAudio`: the IP camera's own, else the robot's microphone),
 * restarted only when it changes.
 */
export class AudioService implements Component {
  readonly name = 'audio';
  private readonly stream: FfmpegStream;
  private build: SpecBuilder | null = null;
  private running: RuntimeConfig | null = null;
  /** What publishes now, as JSON: `null` for silence. */
  private publishing: string | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    localConfig: LocalConfigService,
    private readonly rtsp: RtspUrl,
    command: CommandService,
    private readonly health: HealthRegistry,
    private readonly log: LogService,
  ) {
    this.stream = new FfmpegStream(command, log, localConfig.mock, localConfig.ffmpegBin);
    this.stream.error.register((message) => health.set(this.name, message));
  }

  start(config: RuntimeConfig): Promise<void> {
    this.running = config;
    // The video's starting source, as VideoService picks it on a wake.
    const source = activeVideoSource(videoSources(config.config.video), config.videoSource);
    return this.enqueue(() => this.startAudio(config, sourceAudio(source, config.config.audio)));
  }

  /** The video switched: its sound, if it is another. */
  follow(source: VideoSourceDef): Promise<void> {
    return this.enqueue(async () => {
      const config = this.running;
      if (!config) return;
      const audio = sourceAudio(source, config.config.audio);
      if (JSON.stringify(audio) === this.publishing) return;
      await this.stopAudio();
      if (this.running === config) await this.startAudio(config, audio);
    });
  }

  refresh(config: RuntimeConfig): void {
    this.running = config;
    if (this.build) this.stream.update(this.build(config.audioWhipUrl, config.publishToken));
  }

  stop(): Promise<void> {
    this.running = null;
    return this.enqueue(() => this.stopAudio());
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task);
    this.queue = next.catch(() => {});
    return next;
  }

  private async startAudio(config: RuntimeConfig, audio: AudioConfig | null): Promise<void> {
    this.health.set(this.name, null);
    this.publishing = JSON.stringify(audio);
    if (!audio) {
      this.log.info('No audio for this source, not started');
      return;
    }
    const build = await this.builder(audio);
    if (!build) return;
    this.build = build;
    this.log.info(`Source: ${describe(audio)}`);
    await this.stream.start(build(config.audioWhipUrl, config.publishToken));
  }

  private async stopAudio(): Promise<void> {
    this.build = null;
    this.publishing = null;
    await this.stream.stop();
  }

  /** `null`: nothing to publish, the reason reported as the component's problem. */
  private async builder(audio: AudioConfig): Promise<SpecBuilder | null> {
    if (audio.source !== 'rtsp') return (whipUrl, token) => alsaSpec(audio.alsaDevice, whipUrl, token);
    const url = await rtspOrReport(this.rtsp, this.name, this.health, this.log);
    return url ? (whipUrl, token) => rtspSpec(url, whipUrl, token) : null;
  }
}
