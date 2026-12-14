// DrivaBot - drivabot.com
import { CommandService } from './command/command.service';
import { LogService } from './log/log.service';
import { RUNTIME } from './runtime';

/** Past this without a sign of life systemd kills the app (its ExecStopPost rests the pins) and restarts it. */
const WATCHDOG_S = 10;
const PING_MS    = 3_000;

/**
 * systemd's watchdog, turned on by the app itself (`WATCHDOG_USEC`), so an older release run by the same unit (a
 * rollback) is never killed for not answering: a frozen event loop stops the pings, the failsafe timer with it.
 * Only when the unit lets the app's processes notify (`NotifyAccess=all`, written by `drivabot update`).
 */
export function startRuntimeWatchdog(command: CommandService, log: LogService): void {
  if (RUNTIME !== 'systemd' || !process.env.NOTIFY_SOCKET) return;
  // --pid: the message is the app's, not the short-lived systemd-notify's, which may be gone before systemd reads it.
  const notify = (...messages: string[]) => {
    const proc = command.spawn('systemd-notify', [`--pid=${process.pid}`, ...messages], { quiet: true, stdio: 'ignore' });
    proc.on('error', () => {});
  };
  notify(`WATCHDOG_USEC=${WATCHDOG_S * 1_000_000}`, 'WATCHDOG=1');
  setInterval(() => notify('WATCHDOG=1'), PING_MS).unref();
  log.info(`systemd watchdog on: ${WATCHDOG_S} s`);
}
