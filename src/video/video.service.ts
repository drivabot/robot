// DrivaBot - drivabot.com
import { activeVideoSource, RobotVideoEvent, RobotVideoSelectPayloadSchema, videoSources, type VideoSourceDef } from '@drivabot/robot-lib';
import { LocalConfigService } from '../config/local-config.service';
import { CommandService } from '../command/command.service';
import { LogService } from '../log/log.service';
import { SocketService } from '../socket/socket.service';
import { HealthRegistry } from '../health/health.registry';
import { FfmpegStream, StreamSpec } from '../stream/ffmpeg-stream';
import { rtspOrReport, type RtspUrl } from '../camera/rtsp-url';
import { Notifier } from '../notifier';
import type { Component, RuntimeConfig } from '../lifecycle';
import { rpicamSpec, rtspSpec, shellSpec, testPatternSpec, usbSpec } from './video-specs';
import { ShellScreen, type ShellContent } from './shell-screen';
import { readCommands } from './commands-file';
import { shellRenderer } from './video-devices';

/** A spec for a WHIP URL and token: kept, so a reconnection's new token reaches the next restart. */
type SpecBuilder = (whipUrl: string, token: string) => StreamSpec;

// What the robot captures: the rest (name, flips the viewers apply) changes nothing in the stream.
const capture = ({ id: _id, name: _name, hflip: _h, vflip: _v, ...rest }: VideoSourceDef) => JSON.stringify(rest);

const describe = (source: VideoSourceDef) => `${source.name} (${source.kind}${source.kind === 'usb' ? ` ${source.device}` : ''})`;

/** The video: one of the configured sources streams at a time, the one chosen from the video card (`select`). */
export class VideoService implements Component {
  readonly name = 'video';
  /** A source chosen while awake (the sound follows it). */
  readonly switched = new Notifier<VideoSourceDef>();
  /** Frames going out (true) or not (false): the drivers only see the robot through them. */
  readonly flowing: Notifier<boolean>;
  private readonly stream: FfmpegStream;
  private build: SpecBuilder | null = null;
  private running: RuntimeConfig | null = null;
  /** Chosen while awake: beats the config's `videoSource` until the server sends a new one with the next wake. */
  private chosen: string | null = null;
  private shell: ShellScreen | null = null;
  private streaming: VideoSourceDef | null = null;
  // Switches and wakes one after another: a click while a camera starts waits for it.
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    socket: SocketService,
    private readonly localConfig: LocalConfigService,
    private readonly rtsp: RtspUrl,
    command: CommandService,
    private readonly health: HealthRegistry,
    private readonly log: LogService,
  ) {
    this.stream = new FfmpegStream(command, log, false, localConfig.ffmpegBin);
    this.stream.error.register((message) => health.set(this.name, message));
    this.flowing = this.stream.flowing;
    socket.handle(RobotVideoEvent.Select, RobotVideoSelectPayloadSchema, async ({ sourceId }, ack) => {
      this.log.info(`Source ${sourceId} chosen`);
      const result = await this.select(sourceId);
      ack(typeof result === 'string' ? { error: result } : { data: result });
    });
  }

  start(config: RuntimeConfig): Promise<void> {
    this.running = config;
    this.chosen = null;
    return this.enqueue(() => this.startSource(config));
  }

  /** The video card's choice: only the video restarts, if its capture changed. Why it was refused, as a string. */
  select(sourceId: string): Promise<{ restarted: boolean } | string> {
    return this.enqueue(async () => {
      const config = this.running;
      if (!config) return 'The robot is asleep';
      const source = videoSources(config.config.video).find((s) => s.id === sourceId);
      if (!source) return `No video source ${sourceId}`;
      this.chosen = sourceId;
      this.switched.emit(source);
      // The same capture (only flipped otherwise, by the viewers): the stream goes on.
      if (this.streaming && capture(this.streaming) === capture(source)) {
        this.streaming = source;
        this.log.info(`Source: ${describe(source)}, same capture: not restarted`);
        return { restarted: false };
      }
      await this.stopSource();
      if (this.running === config) await this.startSource(config);
      return { restarted: true };
    });
  }

  refresh(config: RuntimeConfig): void {
    this.running = config;
    if (this.build) this.stream.update(this.build(config.videoWhipUrl, config.publishToken));
  }

  stop(): Promise<void> {
    this.running = null;
    return this.enqueue(() => this.stopSource());
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task);
    this.queue = next.catch(() => {});
    return next;
  }

  private async startSource(config: RuntimeConfig): Promise<void> {
    const sources = videoSources(config.config.video);
    const source  = activeVideoSource(sources, this.chosen ?? config.videoSource);
    this.health.set(this.name, null);
    const build = await this.builder(source, sources.indexOf(source));
    if (!build) return;
    this.build = build;
    this.streaming = source;
    this.log.info(`Source: ${describe(source)}${this.localConfig.mock && source.kind !== 'shell' ? ', a test pattern (mock)' : ''}`);
    await this.stream.start(build(config.videoWhipUrl, config.publishToken));
  }

  private async stopSource(): Promise<void> {
    this.build = null;
    this.streaming = null;
    await this.stream.stop();
    this.shell?.stop();
    this.shell = null;
  }

  /** `null`: nothing to publish, the reason (if any) reported as the component's problem. */
  private async builder(source: VideoSourceDef, index: number): Promise<SpecBuilder | null> {
    if (source.kind === 'shell') {
      const renderer = await shellRenderer();
      if (!renderer) {
        this.report('No terminal on this robot: it needs an ffmpeg with drawtext and a monospace font');
        return null;
      }
      const content = this.shellContent(source);
      if (!content) return null;
      const screen = new ShellScreen(content);
      screen.start();
      this.shell = screen;
      return (whipUrl, token) => shellSpec(renderer, screen.file, whipUrl, token);
    }
    // No camera on a dev machine: a pattern, so the whole chain (WHIP, viewers, controls waiting for the video) runs.
    if (this.localConfig.mock) return (whipUrl, token) => testPatternSpec(index, whipUrl, token);
    switch (source.kind) {
      case 'rpicam':
        return (whipUrl, token) => rpicamSpec(source, whipUrl, token);
      case 'usb':
        return (whipUrl, token) => usbSpec(source, whipUrl, token);
      case 'rtsp': {
        const url = await rtspOrReport(this.rtsp, this.name, this.health, this.log);
        return url ? (whipUrl, token) => rtspSpec(url, whipUrl, token) : null;
      }
    }
  }

  /** `null`: a command the robot no longer has, reported. */
  private shellContent(source: Extract<VideoSourceDef, { kind: 'shell' }>): ShellContent | null {
    if (source.show !== 'command') return { show: source.show };
    const command = source.command ? readCommands()[source.command] : undefined;
    if (command) return { show: 'command', name: source.command!, command };
    this.report(`No command ${source.command ?? '(none chosen)'} on this robot: sudo drivabot commands set --name ${source.command ?? '<name>'} --command "…"`);
    return null;
  }

  private report(problem: string) {
    this.log.error(problem);
    this.health.set(this.name, problem);
  }
}
