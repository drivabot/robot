// DrivaBot - drivabot.com
import {
  LocalPageReport, OpDispatcher, OpError, OpErrorCode, RemoteOpRequestSchema, remoteOp, RobotLocalPageEvent, RobotOpEvent,
  type RemoteOpResult,
} from '@drivabot/robot-lib';
import { SocketService } from '../socket/socket.service';
import { LogService } from '../log/log.service';
import { localPageUrls } from '../local-page/local-page-urls';

/** Lets the ack reach the server before the process exits. */
const RESTART_DELAY_MS = 500;

/**
 * What the robot's owner does from drivabot.com: ops relayed by the server (the same registry and dispatcher as the
 * local page and the CLI), and where its local page is, so drivabot.com can link to it.
 */
export class RemoteOpsService {
  constructor(
    socket: SocketService,
    dispatcher: OpDispatcher,
    fingerprint: string,
    /** Applies a changed local config: the supervisor (systemd, docker-entrypoint.sh) starts the app again. */
    restart: (reason: string) => void,
    log: LogService,
  ) {
    socket.connected.register(() => {
      const ops = dispatcher.ops.filter((op) => remoteOp(op.name)).map((op) => op.name);
      socket.emit(RobotLocalPageEvent.Report, { urls: localPageUrls(fingerprint), ops } satisfies LocalPageReport);
    });

    socket.handle(RobotOpEvent.Run, RemoteOpRequestSchema, async ({ name, input }, rawAck) => {
      const ack = rawAck as unknown as (result: RemoteOpResult) => void;
      const op = remoteOp(name);
      if (!op || !dispatcher.ops.includes(op)) {
        ack({ error: new OpError(OpErrorCode.UnknownOp, `${name} can't be run from drivabot.com`).toBody() });
        return;
      }
      // Never the input: it may carry secrets (Wi-Fi password, camera credentials).
      log.info(`Op ${name} from drivabot.com`);
      try {
        const data = await dispatcher.run(name, input);
        ack({ data, restart: op.appliedOnRestart });
        if (op.appliedOnRestart) setTimeout(() => restart(`drivabot.com: ${name}`), RESTART_DELAY_MS);
      } catch (e) {
        const body = e instanceof OpError ? e.toBody() : { code: OpErrorCode.Internal, message: (e as Error).message ?? String(e) };
        log.warn(`Op ${name} from drivabot.com failed: ${body.code}`);
        ack({ error: body });
      }
    });
  }
}
