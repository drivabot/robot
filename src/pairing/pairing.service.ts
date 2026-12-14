// DrivaBot - drivabot.com
import { unwatchFile, watchFile } from 'fs';
import { io, Socket } from 'socket.io-client';
import {
  ErrorCode, PairingClaimedSchema, PairingCodeSchema, PairingEvent, PairingRedeemError, PairingRobotEvent, RobotNamespace,
  type PairingCode, type PairingRedeem, type PairingRedeemResult,
} from '@drivabot/robot-lib';
import { clearEnrollKey, ENROLL_KEY_FILE, readEnrollKey } from '../setup/setup-file';
import { writePairingFile, type KeyOutcome } from './pairing-file';
import { LocalConfigService } from '../config/local-config.service';
import { LogService } from '../log/log.service';
import { ROBOT_SOCKET_OPTIONS, SocketService } from '../socket/socket.service';
import { signedAuth } from '../socket/signed-auth';
import { writeConnectedMarker } from '../update/update-files';
import { VERSION } from '../version';
import { Notifier } from '../notifier';

/** What the server said of this identity: null until it answered once. The local page locks itself unless false. */
export interface PairingState {
  paired: boolean | null;
  /** Connected to the server right now (on /robot or /pairing). */
  online: boolean;
  /** The code to claim, while unpaired and online. */
  code:   PairingCode | null;
  /** Another device or process with this identity holds the session: this one stays offline until restarted. */
  replaced: boolean;
  /** Once paired and connected: its name and its page on drivabot.com (kept while offline). */
  account:  { name: string; url: string } | null;
}

/**
 * While the server knows no robot with this identity: waits on `/pairing`, shows the code it gets (log box, local page,
 * `drivabot pair` through the pairing file), presents its enrollment key if it has one, and once claimed hands back to
 * the robot socket without a restart.
 */
export class PairingService {
  private pairing: Socket | null = null;
  private current: PairingState = { paired: null, online: false, code: null, replaced: false, account: null };
  private lastKey: KeyOutcome | null = null;
  private redeeming = false;
  /** The environment's key was answered for: not presented again by this process. */
  private envKeyDone = false;
  readonly changed = new Notifier<PairingState>();

  constructor(
    private readonly socket: SocketService,
    private readonly localConfig: LocalConfigService,
    private readonly log: LogService,
  ) {
    socket.unpaired.register(() => { this.set({ paired: false }); this.start(); });
    socket.connected.register(() => {
      this.set({ paired: true, online: true, code: null });
      // Already someone's robot: a key has nothing left to do (the server would refuse it anyway).
      if (readEnrollKey()?.source === 'file') { clearEnrollKey(); this.log.info('Already paired: the enrollment key is dropped'); }
    });
    socket.disconnected.register(() => this.set({ online: false }));
    socket.replaced.register(() => this.set({ replaced: true }));
    socket.info.register(({ robotId, name, webUrl }) => {
      this.set({ account: { name, url: `${webUrl.replace(/\/$/, '')}/robots?robot=${encodeURIComponent(robotId)}&tab=network` } });
    });
    // A key written meanwhile (`drivabot pair <key>`): presented at once
    watchFile(ENROLL_KEY_FILE, { interval: 1_000 }, (now) => {
      if (now.size === 0) return;
      if (this.current.paired) { clearEnrollKey(); this.outcome('refused'); this.log.warn('Already paired: the enrollment key is dropped'); return; }
      if (this.pairing?.connected) this.redeem(this.pairing);
    });
    this.write();
  }

  /** Stops watching the key file (shutdown). */
  close(): void {
    unwatchFile(ENROLL_KEY_FILE);
    this.stop();
  }

  get state(): PairingState {
    return this.current;
  }

  private set(patch: Partial<PairingState>): void {
    this.current = { ...this.current, ...patch };
    this.write();
    this.changed.emit(this.current);
  }

  private outcome(result: KeyOutcome['result']): void {
    this.lastKey = { result, at: new Date().toISOString() };
    this.write();
  }

  private write(): void {
    const { paired, online, code, account } = this.current;
    writePairingFile({ pid: process.pid, fingerprint: this.localConfig.identity.fingerprint, paired, online, code, account, lastKey: this.lastKey });
  }

  private start(): void {
    if (this.pairing) return;
    const url = `${this.localConfig.serverUrl}${RobotNamespace.Pairing}`;
    this.log.info(`Waiting to be claimed (${this.localConfig.identity.fingerprint}) on ${url}`);
    const pairing: Socket = io(url, {
      ...ROBOT_SOCKET_OPTIONS,
      auth: signedAuth(this.localConfig.identity, RobotNamespace.Pairing, () => pairing),
    });
    this.pairing = pairing;

    // The server accepted this release's identity: healthy for the updater too, or a first install of a robot nobody
    // has claimed yet would roll back (and an install without a previous release would fail).
    pairing.on('connect', () => { writeConnectedMarker(VERSION); this.set({ online: true }); this.redeem(pairing); });
    pairing.on('disconnect', () => this.set({ online: false, code: null }));

    pairing.on(PairingEvent.Code, (raw: unknown) => {
      const parsed = PairingCodeSchema.safeParse(raw);
      if (!parsed.success) { this.log.warn(`Invalid pairing code: ${parsed.error.message}`); return; }
      this.set({ code: parsed.data });
      this.show(parsed.data);
    });

    pairing.on(PairingEvent.Claimed, (raw: unknown) => {
      const parsed = PairingClaimedSchema.safeParse(raw);
      this.log.info(`Claimed${parsed.success ? ` as robot ${parsed.data.robotId}` : ''}`);
      this.stop();
      this.set({ paired: true, code: null });
      this.socket.reconnect();
    });

    pairing.on('connect_error', (error: Error) => {
      this.log.warn(`Pairing connection error: ${error.message}`);
      if (error.message === ErrorCode.InvalidSignature || error.message === ErrorCode.MissingIdentity) {
        this.log.error('Fatal auth error, exiting');
        process.exit(1);
      }
      if (!pairing.active) setTimeout(() => pairing.connect(), ROBOT_SOCKET_OPTIONS.reconnectionDelayMax);
    });
  }

  /** Its enrollment key, if any: the robot joins that account without a code. A file's is kept until the server answered. */
  private redeem(pairing: Socket): void {
    const found = readEnrollKey();
    if (!found || this.redeeming || (found.source === 'env' && this.envKeyDone)) return;
    const { key, source } = found;
    const forget = () => { if (source === 'file') clearEnrollKey(); else this.envKeyDone = true; };
    this.redeeming = true;
    this.log.info(`Presenting the enrollment key (${source === 'file' ? ENROLL_KEY_FILE : 'environment'})`);
    pairing.timeout(15_000).emit(PairingRobotEvent.Redeem, { key } satisfies PairingRedeem, (err: Error | null, result?: PairingRedeemResult) => {
      this.redeeming = false;
      // `Claimed` comes before the ack, which then never arrives (the pairing socket is closed): accepted
      if (this.current.paired) { forget(); this.outcome('accepted'); this.log.info('Enrollment key accepted'); return; }
      if (err || !result) { this.outcome('retry'); this.log.warn('Enrollment key: no answer, presented again on the next connection'); return; }
      if ('robotId' in result) { forget(); this.outcome('accepted'); this.log.info(`Enrollment key accepted: robot ${result.robotId}`); return; }
      if (result.error === PairingRedeemError.Invalid) {
        forget();
        this.outcome('refused');
        this.log.warn('Enrollment key refused (used, expired or revoked): add this robot with its code instead');
      } else {
        this.outcome('retry');
        this.log.warn(`Enrollment key not accepted now (${result.error}): presented again on the next connection`);
      }
    });
  }

  private stop(): void {
    this.pairing?.close();
    this.pairing = null;
  }

  private show({ code, url, expiresAt }: PairingCode): void {
    const lines = [
      '┌──────────────────────────────────────────────────────────────',
      `│ Add this robot to your account: ${url}`,
      `│ or enter the code ${code} on drivabot.com (Robots → Add a robot)`,
      `│ ${this.localConfig.identity.fingerprint}, code valid until ${new Date(expiresAt).toLocaleTimeString()}`,
      '│ Over SSH: drivabot pair shows it again',
      '└──────────────────────────────────────────────────────────────',
    ];
    for (const line of lines) this.log.info(line);
  }
}
