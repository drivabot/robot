// DrivaBot - drivabot.com
import { monotonicMs } from '../clock';
import { io, Socket } from 'socket.io-client';
import {
  ErrorCode, ROBOT_PROTOCOL, RobotNamespace, RobotSessionEvent, RobotSessionInfoSchema, type RobotSessionInfo, type WsResponse,
} from '@drivabot/robot-lib';
import { Notifier } from '../notifier';
import { LogService } from '../log/log.service';
import { LocalConfigService } from '../config/local-config.service';
import { VERSION } from '../version';
import { signedAuth } from './signed-auth';

/** Structural slice of a zod schema: the robot reads the lib's schemas without depending on zod itself. */
export interface Schema<T> {
  safeParse(data: unknown): { success: true; data: T } | { success: false; error: unknown };
}

export type Ack = (response: WsResponse<Record<string, unknown>>) => void;

/**
 * The server pings every second (`ws:ping`). A link that died without a word (Wi-Fi gone, the server's end reset) leaves
 * a half-open socket Socket.IO only drops after its own ping timeout, ~45 s: past this silence it is dropped here.
 */
const LINK_DEAD_MS = 4_000;
// The UDP control channel still hears the server: the socket is only stalled (TCP retransmitting after a Wi-Fi drop),
// and reconnecting it would also close the channel that still carries the frames. Dropped anyway past this.
const STALLED_MAX_MS = 20_000;

/** Options of every robot socket: reconnects forever while the server is unreachable. */
export const ROBOT_SOCKET_OPTIONS = {
  transports: ['websocket'],
  reconnection: true,
  reconnectionDelay: 3_000,
  reconnectionDelayMax: 10_000,
  reconnectionAttempts: Infinity,
};

export class SocketService {
  private readonly socket: Socket;

  readonly connected    = new Notifier();
  readonly disconnected = new Notifier();
  /** The server knows no robot with this identity (never paired, or revoked): PairingService takes over. */
  readonly unpaired     = new Notifier();
  /** Another connection with this identity took over: no reconnection until the next start, or both would take turns. */
  readonly replaced     = new Notifier();
  /** Which robot this identity is on the server, sent on each connection. */
  readonly info         = new Notifier<RobotSessionInfo>();
  private wasReplaced   = false;
  private lastPing      = 0;
  private stalledLogged = false;
  private aliveElsewhere: () => boolean = () => false;

  constructor(localConfig: LocalConfigService, private readonly log: LogService) {
    log.info(`Connecting to ${localConfig.serverUrl}${RobotNamespace.Robot} (version ${VERSION}, protocol ${ROBOT_PROTOCOL})`);
    this.socket = io(`${localConfig.serverUrl}${RobotNamespace.Robot}`, {
      ...ROBOT_SOCKET_OPTIONS,
      auth: signedAuth(localConfig.identity, RobotNamespace.Robot, () => this.socket),
    });

    this.socket.on('connect', () => {
      this.lastPing = monotonicMs();
      log.info('Connected');
      this.connected.emit();
    });

    this.socket.on(RobotSessionEvent.Replaced, () => { this.wasReplaced = true; });
    this.handle(RobotSessionEvent.Info, RobotSessionInfoSchema, (info) => this.info.emit(info));

    this.socket.on('ws:ping', (ack: () => void) => { this.lastPing = monotonicMs(); ack(); });
    setInterval(() => this.checkLink(), 1_000).unref();

    this.socket.on('disconnect', (reason) => {
      log.warn(`Disconnected: ${reason}`);
      this.disconnected.emit();
      if (this.wasReplaced) {
        log.warn(`Replaced by another connection with this identity (${localConfig.identity.fingerprint}): not reconnecting until the robot restarts`);
        this.replaced.emit();
        return;
      }
      // The server closed it (identity revoked, robot deleted): Socket.IO won't retry, the next attempt tells which.
      // Delayed, so a server closing every attempt never meets a tight loop.
      if (reason === 'io server disconnect') setTimeout(() => this.socket.connect(), ROBOT_SOCKET_OPTIONS.reconnectionDelay);
    });

    // A refusal by the server's middleware is final for Socket.IO: no automatic retry after it.
    this.socket.on('connect_error', (error: Error) => {
      if (error.message === ErrorCode.UnknownRobot) {
        log.warn('This robot is not paired with any account: pairing');
        this.unpaired.emit();
        return;
      }
      log.warn(`Connection error: ${error.message}`);
      if (error.message === ErrorCode.InvalidSignature || error.message === ErrorCode.MissingIdentity) {
        log.error('Fatal auth error, exiting');
        process.exit(1);
      }
      // Refused for another reason (server's DB down): retried later, as an unreachable server would be.
      if (!this.socket.active) setTimeout(() => this.socket.connect(), ROBOT_SOCKET_OPTIONS.reconnectionDelayMax);
    });
  }

  /** The server heard on another path (the UDP control channel): a silent socket is waited for, not dropped. */
  keepAliveWhile(probe: () => boolean) {
    this.aliveElsewhere = probe;
  }

  private checkLink() {
    const silent = monotonicMs() - this.lastPing;
    if (!this.socket.connected || silent <= LINK_DEAD_MS) { this.stalledLogged = false; return; }
    if (silent <= STALLED_MAX_MS && this.aliveElsewhere()) {
      if (!this.stalledLogged) this.log.warn(`No ping from the server for ${LINK_DEAD_MS / 1000} s, but UDP still hears it: socket stalled, waiting`);
      this.stalledLogged = true;
      return;
    }
    this.stalledLogged = false;
    this.reconnectNow(`No ping from the server for ${LINK_DEAD_MS / 1000} s: link dead`);
  }

  /** The connection is known dead (a ping lost, the Wi-Fi switched): a new one now, not after Socket.IO's own timeout. */
  reconnectNow(why: string) {
    this.log.warn(`${why}, reconnecting`);
    // disconnect() says 'disconnect' at once (pins to rest, grace period), connect() starts over.
    this.socket.disconnect();
    this.socket.connect();
  }

  get isConnected(): boolean {
    return this.socket.connected;
  }

  /** Once claimed: connects again, the identity now known. */
  reconnect() {
    this.log.info('Reconnecting');
    this.socket.connect();
  }

  emit(event: string, data?: unknown) {
    this.socket.emit(event, data);
  }

  /** Dropped when it can't go now (disconnected, buffer full): a state the next one replaces, never queued. */
  emitVolatile(event: string, data?: unknown) {
    this.socket.volatile.emit(event, data);
  }

  rpc<T>(event: string, data?: unknown, timeoutMs = 5_000): Promise<T> {
    return new Promise((resolve, reject) => {
      this.socket.timeout(timeoutMs).emit(event, data, (err: Error | null, res: T) => {
        if (err) reject(err);
        else resolve(res);
      });
    });
  }

  /**
   * A server event, its payload validated first. A handler that throws is logged, never left to crash the process;
   * the ack (a no-op when the server sent none) answers an invalid payload or a throw with an error.
   */
  handle<T>(event: string, schema: Schema<T>, handler: (payload: T, ack: Ack) => void | Promise<void>) {
    this.socket.on(event, async (raw: unknown, callback?: Ack) => {
      const ack: Ack = typeof callback === 'function' ? callback : () => {};
      const parsed = schema.safeParse(raw);
      if (!parsed.success) {
        this.log.warn(`Invalid '${event}' payload: ${String(parsed.error)}`);
        ack({ error: `Invalid payload for ${event}` });
        return;
      }
      try {
        await handler(parsed.data, ack);
      } catch (e) {
        this.log.error(`'${event}' handler failed: ${String(e)}`);
        ack({ error: String(e) });
      }
    });
  }

  close() {
    this.socket.close();
  }
}
