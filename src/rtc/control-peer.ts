// DrivaBot - drivabot.com
import { CONTROL_CHANNEL } from '@drivabot/robot-lib';

/** What a control peer tells its owner. */
export interface ControlPeerEvents {
  opened(): void;
  closed(): void;
  failed(): void;
  message(data: string): void;
}

type NodeDataChannel = typeof import('node-datachannel');
type PeerConnection  = InstanceType<NodeDataChannel['PeerConnection']>;
type DataChannel     = ReturnType<PeerConnection['createDataChannel']>;

// A lost frame is worthless after the next one: retransmit timers far below SCTP's defaults (1 s minimum, 3 s initial,
// 60 s maximum), so a Wi-Fi drop doesn't hold the association for seconds. As the server's (DatachannelRtcAdapter).
const SCTP_RTO = { minRetransmitTimeout: 100, initialRetransmitTimeout: 300, maxRetransmitTimeout: 300 };

let native: NodeDataChannel | null = null;
let loadError: string | null = null;

/**
 * node-datachannel (libdatachannel, native, as the server): loaded once. Its npm package ships arm64 and x64 builds; a
 * 32-bit Pi gets ours from the release (`drivabot update`, docker/node-datachannel.Dockerfile). Missing: why, and the
 * control frames stay on the socket.
 */
export function loadControlPeers(): string | null {
  if (native || loadError) return loadError;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    native = require('node-datachannel') as NodeDataChannel;
    native.setSctpSettings(SCTP_RTO);
  } catch (e) {
    loadError = (e as Error).message.split('\n')[0] ?? 'unknown error';
  }
  return loadError;
}

/** The native threads ended, before the process exits. */
export function closeControlPeers(): void {
  native?.cleanup();
}

/** One WebRTC connection to the server with its control channel: unordered, never retransmitted. */
export class ControlPeer {
  private readonly pc: PeerConnection;
  private readonly channel: DataChannel;
  private readonly gathered: Promise<void>;
  private closed = false;

  /** loadControlPeers first: it says whether this can be. */
  constructor(events: ControlPeerEvents) {
    if (!native) throw new Error(`node-datachannel unavailable: ${loadError ?? 'not loaded'}`);
    this.pc = new native.PeerConnection('control', { iceServers: [] });
    // Before the channel: creating it starts the negotiation, and the gathering with it.
    this.gathered = new Promise((resolve) => {
      this.pc.onGatheringStateChange((state) => { if (state === 'complete') resolve(); });
    });
    this.pc.onStateChange((state) => { if (state === 'failed' && !this.closed) events.failed(); });
    this.channel = this.pc.createDataChannel(CONTROL_CHANNEL, { unordered: true, maxRetransmits: 0 });
    this.channel.onOpen(() => { if (!this.closed) events.opened(); });
    this.channel.onClosed(() => { if (!this.closed) events.closed(); });
    this.channel.onMessage((data) => { if (!this.closed && typeof data === 'string') events.message(data); });
  }

  get isOpen(): boolean {
    try { return !this.closed && this.channel.isOpen(); } catch { return false; }
  }

  /** The offer, with the candidates gathered within `gatherMs`. */
  async offer(gatherMs: number): Promise<string> {
    await Promise.race([this.gathered, new Promise((resolve) => setTimeout(resolve, gatherMs))]);
    const sdp = this.pc.localDescription()?.sdp;
    if (!sdp) throw new Error('no local description');
    return sdp;
  }

  answer(sdp: string): void {
    this.pc.setRemoteDescription(sdp, 'answer');
  }

  /** False when the channel isn't open or can't take it now (libdatachannel buffers it: a cut link): use the socket. */
  send(data: string): boolean {
    if (!this.isOpen) return false;
    try { return this.channel.sendMessage(data); } catch { return false; }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try { this.channel.close(); } catch { /* already closed */ }
    try { this.pc.close(); } catch { /* already closed */ }
  }
}
