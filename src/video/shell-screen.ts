// DrivaBot - drivabot.com
import { execFile, spawn, type ChildProcess } from 'child_process';
import { renameSync, rmSync, writeFileSync } from 'fs';
import { hostname, tmpdir } from 'os';
import { join } from 'path';
import { recentLogs } from '../log/log.service';
import { SHELL_COLUMNS, SHELL_ROWS } from './video-specs';

const REFRESH_MS = { logs: 500, top: 2_000, command: 500 } as const;

/**
 * What the terminal shows: the app's logs, top, or one of the robot's own commands (`commands-file.ts`), whose text
 * comes from the robot's disk, never from the server.
 */
export type ShellContent = { show: 'logs' } | { show: 'top' } | { show: 'command'; name: string; command: string };

// Its name, not its text, after the prompt: every viewer sees the screen, and a command may hold a token.
const promptCommand = (content: ShellContent) =>
  content.show === 'logs' ? 'drivabot logs -f' : content.show === 'top' ? 'top' : content.name;

const fit = (line: string) => line.replace(/\t/g, '  ').replace(/[\x00-\x1f\x7f]/g, '').slice(0, SHELL_COLUMNS);

/**
 * The screen of the terminal source: a prompt and the output of its command, rewritten into a text file that
 * drawtext re-reads on every frame. Renamed into place: a frame never reads it half written.
 */
export class ShellScreen {
  readonly file = join(tmpdir(), `drivabot-shell-${process.pid}.txt`);
  private timer: NodeJS.Timeout | null = null;
  private runner: CommandRunner | null = null;

  constructor(private readonly content: ShellContent) {}

  start(): void {
    this.write([]);
    if (this.content.show === 'command') {
      this.runner = new CommandRunner(this.content.command);
      this.runner.start();
    }
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), REFRESH_MS[this.content.show]);
  }

  stop(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    this.runner?.stop();
    this.runner = null;
    rmSync(this.file, { force: true });
  }

  private async refresh(): Promise<void> {
    const output = this.runner ? this.runner.screen() : this.content.show === 'logs' ? appLogs() : await topOutput();
    if (this.timer) this.write(output);
  }

  private write(output: string[]): void {
    const lines = [`drivabot@${hostname()}:~$ ${promptCommand(this.content)}`, ...output.slice(-(SHELL_ROWS - 1))].map(fit);
    const tmp = `${this.file}.tmp`;
    try {
      // A dev machine on Windows: a rename there swaps the file away while ffmpeg opens it (its read fails, ffmpeg
      // exits) or is refused while it reads it; written in place, a frame may at worst show a half-written screen.
      if (process.platform === 'win32') writeFileSync(this.file, lines.join('\n'));
      else {
        writeFileSync(tmp, lines.join('\n'));
        renameSync(tmp, this.file);
      }
    } catch {
      // The next refresh writes it again.
    }
  }
}

// The stream tools' own output (ffmpeg, rpicam-vid) is most of the log while the video runs: the app's lines only.
const TOOL_LINE = / \[(?:video|audio)\] \[/;

/** The app's latest lines, the time only: the date would take a fifth of each line. */
function appLogs(): string[] {
  return recentLogs(500).filter((l) => !TOOL_LINE.test(l)).slice(-(SHELL_ROWS - 1))
    .map((l) => l.replace(/^\[\d{4}-\d\d-\d\dT(\d\d:\d\d:\d\d)\.\d+Z\]/, '$1'));
}

function topOutput(): Promise<string[]> {
  return new Promise((resolve) => {
    execFile('top', ['-b', '-n', '1', '-w', String(SHELL_COLUMNS)], { timeout: 5_000 }, (err, stdout) => {
      resolve(err ? [`top: ${err.message}`] : stdout.split('\n').slice(0, SHELL_ROWS - 1));
    });
  });
}

const RERUN_MS    = 2_000;
const KEPT_LINES  = 200;
const MAX_PARTIAL = 4_096;
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g;

/**
 * One of the robot's commands, through the shell (the owner's own, written on the robot: pipes allowed). One that ends
 * runs again every 2 s, its last output shown meanwhile (`watch`); one still running after 2 s shows its lines as they
 * come (`tail -f`).
 */
class CommandRunner {
  private child: ChildProcess | null = null;
  private live: string[] = [];
  private partial = '';
  private last: string[] = [];
  private startedAt = 0;
  private rerun: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(private readonly command: string) {}

  start(): void {
    this.live = [];
    this.partial = '';
    this.startedAt = Date.now();
    const [bin, args] = process.platform === 'win32' ? ['cmd', ['/d', '/s', '/c', this.command]] : ['sh', ['-c', this.command]];
    const child = spawn(bin, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      // Its own process group: stopping kills what it started too (a pipe's every process).
      detached: process.platform !== 'win32',
      env: { ...process.env, TERM: 'dumb', COLUMNS: String(SHELL_COLUMNS), LINES: String(SHELL_ROWS - 1) },
    });
    this.child = child;
    const take = (chunk: Buffer) => this.take(chunk.toString('utf-8'));
    child.stdout?.on('data', take);
    child.stderr?.on('data', take);
    child.on('error', (err) => { this.last = [`${err.message}`]; });
    child.on('close', (code) => {
      if (this.child !== child) return;
      this.child = null;
      if (this.partial) this.push(this.partial);
      this.last = this.live.length ? this.live : code ? [`(exit ${code}, no output)`] : ['(no output)'];
      if (!this.stopped) this.rerun = setTimeout(() => this.start(), RERUN_MS);
    });
  }

  stop(): void {
    this.stopped = true;
    if (this.rerun) clearTimeout(this.rerun);
    const child = this.child;
    this.child = null;
    if (!child?.pid) return;
    try {
      if (process.platform === 'win32') child.kill();
      else process.kill(-child.pid, 'SIGTERM');
    } catch {
      // Already gone
    }
  }

  /** The previous run's output while a short command reruns; the live lines of a long one. */
  screen(): string[] {
    const running = this.child !== null;
    if (running && (Date.now() - this.startedAt > RERUN_MS || this.last.length === 0)) {
      return this.partial ? [...this.live, this.partial] : this.live;
    }
    return this.last;
  }

  private take(text: string) {
    const lines = (this.partial + text.replace(ANSI, '')).split('\n');
    this.partial = lines.pop()!.slice(-MAX_PARTIAL);
    for (const line of lines) this.push(line);
  }

  private push(line: string) {
    // A carriage return redraws the line (a progress bar): what follows the last one.
    const text = line.replace(/\r$/, '');
    this.live.push(text.slice(text.lastIndexOf('\r') + 1));
    if (this.live.length > KEPT_LINES) this.live.splice(0, this.live.length - KEPT_LINES);
  }
}
