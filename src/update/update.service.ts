// DrivaBot - drivabot.com
import { closeSync, existsSync, mkdirSync, openSync } from 'fs';
import { dirname } from 'path';
import { RELEASE_VERSION_RE } from '@drivabot/robot-lib';
import { LogService } from '../log/log.service';
import { CommandService } from '../command/command.service';
import { SocketService } from '../socket/socket.service';
import { StateService } from '../state/state.service';
import { VERSION } from '../version';
import { RUNTIME } from '../runtime';
import { markResultReported, UPDATE_LOG, DRIVABOT_CLI, writeConnectedMarker } from './update-files';

/**
 * Hands an update to the updater (`drivabot update <version>`: install.sh's on a Pi, the current release's in Docker).
 * It runs outside this process: it restarts the app, checks the new version connects, and rolls back otherwise.
 */
export class UpdateService {
  private updating = false;

  constructor(
    socket: SocketService,
    private readonly state: StateService,
    private readonly command: CommandService,
    private readonly log: LogService,
  ) {
    socket.connected.register(() => {
      markResultReported();
      writeConnectedMarker(VERSION);
    });
  }

  /** Null once the updater runs (this process gets restarted by it), else why it can't. */
  async start(version: string, reason: string): Promise<string | null> {
    if (this.updating) return null;
    if (!RELEASE_VERSION_RE.test(version)) return `Invalid version: ${version}`;
    if (version === VERSION) return `Already on ${version}`;
    if (!existsSync(DRIVABOT_CLI)) return `No updater at ${DRIVABOT_CLI} (not installed with install.sh or the Docker image)`;

    this.log.info(`Updating ${VERSION} → ${version} (${reason})`);
    this.updating = true;
    await this.state.beginUpdate(reason);

    const error = RUNTIME === 'docker' ? this.startDetached(version) : await this.startSystemdUnit(version);
    if (error) {
      this.log.error(`Updater failed to start: ${error}`);
      this.updating = false;
      this.state.endUpdate();
      return `Updater failed to start: ${error}`;
    }
    this.log.info('Updater started, waiting for the restart');
    return null;
  }

  /** Outside this service's cgroup, so the updater survives the restart it triggers. */
  private async startSystemdUnit(version: string): Promise<string | null> {
    const res = await this.command.run('systemd-run', ['--unit', 'drivabot-update', '--collect', '--quiet', DRIVABOT_CLI, 'update', version]);
    return 'error' in res ? res.error : res.code !== 0 ? (res.stderr.trim() || `systemd-run exited with ${res.code}`) : null;
  }

  /** Its own session, adopted by the container's init once this process exits: the updater kills it to restart it. */
  private startDetached(version: string): string | null {
    try {
      mkdirSync(dirname(UPDATE_LOG), { recursive: true });
      const out  = openSync(UPDATE_LOG, 'w');
      const proc = this.command.spawn(DRIVABOT_CLI, ['update', version], { detached: true, stdio: ['ignore', out, out] });
      closeSync(out);
      proc.on('error', (err) => this.log.error(`Updater failed: ${err.message}`));
      proc.unref();
      this.log.info(`Updater output: ${UPDATE_LOG}`);
      return null;
    } catch (err) {
      return (err as Error).message;
    }
  }
}
