// DrivaBot - drivabot.com
import { monotonicMs } from '../clock';
import {
  RTC_HEARTBEAT, RTC_HEARTBEAT_MS, RobotRtcEvent, RtcAnswerSchema, RtcPinsMessageSchema, type RobotPinOutputPayload, type RtcOffer,
  type WsResponse,
} from '@drivabot/robot-lib';
import { Notifier } from '../notifier';
import { LogService } from '../log/log.service';
import { SocketService } from '../socket/socket.service';
import { ControlPeer, loadControlPeers } from './control-peer';

// The host candidates are known at once; srflx ones (behind a NAT) a little later, never all of them in time.
const GATHER_MS = 300;
// Not open by then, or closed: tried again while the socket is up, which carries the frames meanwhile.
const OPEN_TIMEOUT_MS = 10_000;
const RETRY_MS        = 15_000;
// The server's heartbeat comes every RTC_HEARTBEAT_MS: a few lost in a row still count as heard.
const HEARD_WITHIN_MS = RTC_HEARTBEAT_MS * 4;

/**
 * The control frames over UDP: a WebRTC data channel to the server, unordered and never retransmitted, like a radio
 * link. A lost frame is replaced by the next (20 ms later) instead of holding the following ones back as TCP does.
 * Opened on each connection; the socket carries the frames whenever it isn't open.
 */
export class ControlLinkService {
  private peer: ControlPeer | null = null;
  private lastSeq = 0;
  private timer: NodeJS.Timeout | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  /** When the channel last received anything from the server (a frame, its heartbeat). */
  private heardAt = 0;
  private attempt = 0;
  private unavailableLogged = false;

  /** A pin frame from the channel, the stale ones (overtaken by a newer) dropped. */
  readonly frame = new Notifier<RobotPinOutputPayload>();

  constructor(private readonly socket: SocketService, private readonly log: LogService) {
    socket.connected.register(() => void this.open());
    socket.disconnected.register(() => this.close());
    socket.keepAliveWhile(() => this.isOpen && monotonicMs() - this.heardAt <= HEARD_WITHIN_MS);
  }

  get isOpen(): boolean {
    return this.peer?.isOpen ?? false;
  }

  /** On the channel when it is open; false otherwise, and the caller uses the socket. */
  send(data: string): boolean {
    return this.peer?.send(data) ?? false;
  }

  private async open() {
    this.close();
    const attempt = ++this.attempt;
    const unavailable = loadControlPeers();
    // Said once: without the native module (a release missing it for this CPU) there is no channel to retry.
    if (unavailable) {
      if (!this.unavailableLogged) this.log.warn(`No UDP control channel (${unavailable}): frames on the socket`);
      this.unavailableLogged = true;
      return;
    }
    const peer = new ControlPeer({
      opened: () => {
        if (attempt !== this.attempt) return;
        this.clearTimer();
        this.log.info('Control over UDP (WebRTC data channel)');
        // The server counts it as alive while the socket stalls (TCP on a lost packet): no false FAILSAFE shown.
        this.heartbeat = setInterval(() => peer.send(RTC_HEARTBEAT), RTC_HEARTBEAT_MS);
      },
      closed: () => {
        if (attempt !== this.attempt) return;
        this.log.warn('UDP control channel closed: frames back on the socket');
        this.retryLater();
      },
      failed: () => {
        if (attempt !== this.attempt) return;
        this.log.warn('UDP control channel failed: frames stay on the socket');
        this.retryLater();
      },
      message: (data) => {
        if (attempt !== this.attempt) return;
        this.heardAt = monotonicMs();
        let json: unknown;
        try { json = JSON.parse(data); } catch { return; }
        const parsed = RtcPinsMessageSchema.safeParse(json);
        if (!parsed.success || parsed.data.s <= this.lastSeq) return;
        this.lastSeq = parsed.data.s;
        this.frame.emit({ ...parsed.data.p, s: parsed.data.s });
      },
    });
    this.peer = peer;
    this.lastSeq = 0;

    try {
      const offer: RtcOffer = { sdp: await peer.offer(GATHER_MS) };
      const res = await this.socket.rpc<WsResponse<unknown>>(RobotRtcEvent.Offer, offer).catch(() => null);
      if (attempt !== this.attempt) return;
      // No answer: a server older than the channel. The socket it is, until the next connection.
      if (!res) { this.log.info('The server has no UDP control channel: frames on the socket'); this.close(); return; }
      const answer = RtcAnswerSchema.safeParse(res.data);
      // An older server, without the channel: the socket it is.
      if (res.error || !answer.success) { this.log.info(`No UDP control channel (${res.error ?? 'no answer'}): frames on the socket`); this.close(); return; }
      peer.answer(answer.data.sdp);
      this.timer = setTimeout(() => {
        if (attempt !== this.attempt || this.isOpen) return;
        this.log.warn(`UDP control channel not open after ${OPEN_TIMEOUT_MS / 1000} s: frames stay on the socket`);
        this.retryLater();
      }, OPEN_TIMEOUT_MS);
    } catch (e) {
      if (attempt !== this.attempt) return;
      this.log.warn(`UDP control channel not set up (${(e as Error).message}): frames on the socket`);
      this.retryLater();
    }
  }

  /** Closed, then opened again later while the socket is up. */
  private retryLater() {
    this.close();
    this.timer = setTimeout(() => { this.timer = null; if (this.socket.isConnected) void this.open(); }, RETRY_MS);
  }

  private close() {
    this.clearTimer();
    if (this.heartbeat) { clearInterval(this.heartbeat); this.heartbeat = null; }
    this.attempt++;
    const peer = this.peer;
    this.peer = null;
    peer?.close();
  }

  private clearTimer() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
  }
}
