// DrivaBot - drivabot.com
import { ChildProcess } from 'child_process';
import { basename } from 'path';
import { CommandService } from '../command/command.service';
import { LogService } from '../log/log.service';
import { Notifier } from '../notifier';
import { redactUrlCredentials } from '../log/redact';

const RESTART_DELAY = 3_000;
const KILL_TIMEOUT  = 3_000;
const STALL_TIMEOUT = 15_000;
// Until its first progress: rpicam's first frames (7 to 16 s on a Pi 3A+, an RTSP camera's answer) and the WHIP
// handshake (~2 s).
const STARTUP_TIMEOUT = 30_000;
// ffmpeg reports its progress every 0.5 s: three reports without a new frame and the stream counts as stopped.
const FLOW_TIMEOUT = 1_500;

export interface StreamSpec {
  /** A producer piped into ffmpeg's stdin (`-i -`). */
  source?: { bin: string; args: string[] };
  /** ffmpeg arguments, `-nostats -progress pipe:1` first: the stall watchdog reads that output. */
  ffmpegArgs: string[];
  /**
   * Output lines that name the problem better than a stall: reported as it, until frames flow again. A function
   * reads the matched line, `null` when it is fine after all. `stop`: the stream ends there, not relaunched (a
   * relaunch would only fail the same way), until it is started again.
   */
  problems?: { line: RegExp; problem: string | ((match: RegExpMatchArray) => string | null); stop?: boolean }[];
}

/** One launch: the processes of the pipeline, all killed together, any exit ending it. */
interface Run {
  readonly procs: ChildProcess[];
}

/** A WHIP publisher kept alive: restarted when it exits, and when it stops progressing. */
export class FfmpegStream {
  private run:          Run | null = null;
  /** What the next (re)launch runs: replaced by update() without touching the running one. */
  private spec:         StreamSpec | null = null;
  private restartTimer: NodeJS.Timeout | null = null;
  private stallTimer:   NodeJS.Timeout | null = null;
  private flowTimer:    NodeJS.Timeout | null = null;
  private isFlowing     = false;
  /** The problem reported, until frames flow or the stream stops: reported once. */
  private problem:      string | null = null;

  /** A problem (a known output line, an exit, a stall), `null` once frames flow again or a clean start is under way. */
  readonly error = new Notifier<string | null>();
  /** Whether the stream progresses now: on with its first progress, off 1.5 s after its last one or when it ends. */
  readonly flowing = new Notifier<boolean>();

  constructor(
    private readonly command: CommandService,
    private readonly log: LogService,
    /** No stream at all (mock hardware): a mock robot's video is a test pattern, its own spec, with this off. */
    private readonly mock: boolean,
    private readonly ffmpegBin: string,
  ) {}

  async start(spec: StreamSpec): Promise<void> {
    await this.stop();
    if (this.mock) {
      this.log.info('Mock mode, not started');
      return;
    }
    this.log.info('Starting');
    this.spec = spec;
    this.launch(spec);
  }

  /**
   * The next restart runs this instead; the running pipeline keeps going (a WHIP session is checked once, when it
   * opens). For new credentials: the server gives the robot a new publish token on each connection.
   */
  update(spec: StreamSpec): void {
    if (this.spec) this.spec = spec;
  }

  async stop(): Promise<void> {
    this.spec = null;
    this.problem = null;
    if (this.restartTimer) { clearTimeout(this.restartTimer); this.restartTimer = null; }
    this.clearStallTimer();
    this.setFlowing(false);
    const run = this.run;
    this.run = null;
    if (run) {
      // Fed by a source, ffmpeg holds no device: only the source must be gone before the next launch opens the camera.
      // ffmpeg's own exit waits on its WHIP DELETE (~0.5 s); a new publisher replaces its session on the server anyway.
      const [first, publisher] = run.procs;
      if (publisher) void this.kill(publisher);
      await this.kill(first!);
      this.log.info('Stopped');
    }
  }

  private launch(spec: StreamSpec) {
    // A problem stays said across the relaunches it causes, until frames flow: a camera that keeps failing stays named.
    if (!this.problem) this.error.emit(null);

    const source = spec.source && this.command.spawn(spec.source.bin, spec.source.args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const ffmpeg = this.command.spawn(this.ffmpegBin, spec.ffmpegArgs, { stdio: [source ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    if (source) {
      // Either side dying breaks the pipe: an EPIPE left unhandled would crash the process, the 'close' handles it.
      ffmpeg.stdin?.on('error', () => {});
      source.stdout?.on('error', () => {});
      source.stdout?.pipe(ffmpeg.stdin!);
    }

    const run: Run = { procs: source ? [source, ffmpeg] : [ffmpeg] };
    this.run = run;

    // A publisher whose server went away stays alive without a word: only its progress tells.
    // No single counter moves for every stream: a copied raw H.264 one has no usable out_time, audio has no frame.
    let progress = '';
    ffmpeg.stdout?.on('data', (data: Buffer) => {
      const latest = (data.toString().match(/^(frame|total_size|out_time_us)=\d+/gm) ?? []).join();
      if (this.run !== run || !latest || latest === progress) return;
      progress = latest;
      this.armStallTimer(run, STALL_TIMEOUT);
      this.markFlowing();
    });

    for (const proc of run.procs) {
      const name = proc === ffmpeg ? basename(this.ffmpegBin) : spec.source!.bin;
      proc.stderr?.on('data', (data: Buffer) => {
        for (const line of data.toString().split('\n')) {
          const t = line.trim();
          if (t && !/^#\d+/.test(t)) this.log.info(`[${name}] ${redactUrlCredentials(t)}`);
          for (const known of spec.problems ?? []) {
            const match = t.match(known.line);
            const problem = match && (typeof known.problem === 'string' ? known.problem : known.problem(match));
            if (!problem || this.run !== run) continue;
            this.report(problem);
            if (known.stop) this.onEnd(run, problem, false);
          }
        }
      });
      proc.on('close', (code, signal) => this.onEnd(run, `${name} exited (${signal ?? `code ${code}`})`));
      // Not installed: a restart would only fail the same way every few seconds.
      proc.on('error', (err) => this.onEnd(run, `${name} failed: ${err.message}`, (err as NodeJS.ErrnoException).code !== 'ENOENT'));
    }

    this.armStallTimer(run, STARTUP_TIMEOUT);
  }

  private armStallTimer(run: Run, timeout: number) {
    this.clearStallTimer();
    this.stallTimer = setTimeout(() => this.onEnd(run, `stalled for ${timeout}ms`), timeout);
  }

  private clearStallTimer() {
    if (this.stallTimer) { clearTimeout(this.stallTimer); this.stallTimer = null; }
  }

  /** A problem said once, not on each of its lines. */
  private report(problem: string) {
    if (this.problem === problem) return;
    this.problem = problem;
    this.log.error(problem);
    this.error.emit(problem);
  }

  private markFlowing() {
    if (this.flowTimer) clearTimeout(this.flowTimer);
    this.flowTimer = setTimeout(() => { this.flowTimer = null; this.setFlowing(false); }, FLOW_TIMEOUT);
    this.setFlowing(true);
  }

  private setFlowing(flowing: boolean) {
    if (!flowing && this.flowTimer) { clearTimeout(this.flowTimer); this.flowTimer = null; }
    if (this.isFlowing === flowing) return;
    this.isFlowing = flowing;
    this.flowing.emit(flowing);
    // Frames again: whatever went wrong is over.
    if (flowing && this.problem) { this.problem = null; this.error.emit(null); }
  }

  private onEnd(run: Run, reason: string, restart = true) {
    // Stopped or already replaced: nothing to restart.
    if (this.run !== run) return;
    this.run = null;
    this.clearStallTimer();
    this.setFlowing(false);
    // The rest of the pipeline may still be running: it goes too before the relaunch.
    for (const proc of run.procs) void this.kill(proc);
    // A known problem already said why: the stall is only its consequence.
    if (this.problem) this.log.error(reason);
    else this.report(reason);
    if (!restart) return;
    this.log.info(`Restarting in ${RESTART_DELAY}ms`);
    this.restartTimer = setTimeout(() => { this.restartTimer = null; if (this.spec) this.launch(this.spec); }, RESTART_DELAY);
  }

  private kill(proc: ChildProcess): Promise<void> {
    if (proc.exitCode !== null || proc.signalCode !== null || !proc.pid) return Promise.resolve();
    return new Promise((resolve) => {
      const force = setTimeout(() => proc.kill('SIGKILL'), KILL_TIMEOUT);
      // 'exit', not 'close': 'close' also waits for its pipes, and rpicam's stdout, paused once ffmpeg stopped reading
      // it, never ends. The stop then hung for good, and every wake behind it (the robot stuck asleep).
      proc.once('exit', () => { clearTimeout(force); resolve(); });
      proc.kill('SIGTERM');
    });
  }
}
