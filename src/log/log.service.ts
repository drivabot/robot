// DrivaBot - drivabot.com
const KEPT_LINES = 2_000;
const recent: string[] = [];

/** The process's latest lines, for its local page (journald or Docker keep the full log). */
export function recentLogs(count: number): string[] {
  return recent.slice(-count);
}

export class LogService {
  constructor(private readonly scope?: string) {}

  /** Same output, every line prefixed with `[scope]`. */
  child(scope: string): LogService {
    return new LogService(this.scope ? `${this.scope}:${scope}` : scope);
  }

  info(message: string) {
    console.log(this.format('INFO ', message));
  }

  warn(message: string) {
    console.warn(this.format('WARN ', message));
  }

  error(message: string) {
    console.error(this.format('ERROR', message));
  }

  private format(level: string, message: string): string {
    const line = `[${new Date().toISOString()}] ${level} ${this.scope ? `[${this.scope}] ` : ''}${message}`;
    recent.push(line);
    if (recent.length > KEPT_LINES) recent.splice(0, recent.length - KEPT_LINES);
    return line;
  }
}
