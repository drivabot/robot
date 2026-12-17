// DrivaBot - drivabot.com
import {
  ROBOT_FRAME_MS, ROBOT_SOCKET_FRAME_MS, RobotTelemetryEvent, type PtzPosition, type RobotFrame, type RobotTelemetryData,
  type RtcRobotFrame,
} from '@drivabot/robot-lib';
import type { PtzService } from '../ptz/ptz.service';
import type { ControlService } from '../control/control.service';
import type { ControlLinkService } from '../rtc/control-link.service';
import { SocketService } from '../socket/socket.service';
import { StateService } from '../state/state.service';
import { LogService } from '../log/log.service';
import { monotonicMs } from '../clock';
import type { BatteryReader } from './battery';
import { createCpuLoadSampler, readNetworkQuality, readRamUsed, readSocTemp, readUptime } from './system';

// The full telemetry (battery, load, temperature, presets...): read this often, carried by the next frame.
const FULL_MS = 2_000;
// Awake, one frame for two of the server's pin frames: enough for the round trip and the link quality it measures.
const AWAKE_FRAME_MS = ROBOT_FRAME_MS * 2;
// Asleep nothing moves: a frame a second says the robot's state, a change goes at once.
const ASLEEP_FRAME_MS = 1_000;

/**
 * The robot's frames to the server, like a radio receiver's telemetry: what it applied, its status, its failsafe and
 * its camera's position, every AWAKE_FRAME_MS on the UDP channel while awake (every ROBOT_SOCKET_FRAME_MS on the
 * socket, volatile: a frame that can't go is dropped, never queued), every ASLEEP_FRAME_MS asleep; at once on a change
 * of status or failsafe. The full telemetry with one every 2 s and on a change of status. Each says the whole state:
 * a lost one is replaced by the next.
 */
export class TelemetryService {
  private frameTimer: NodeJS.Timeout | null = null;
  private framePeriod = 0;
  private fullTimer:  NodeJS.Timeout | null = null;
  private readonly cpuLoad = createCpuLoadSampler();
  private s = 0;
  private socketAt = -Infinity;
  /** The full telemetry read last, until a frame carries it. */
  private full: RobotTelemetryData | null = null;
  /** The camera's position, as it reported it last. */
  private ptzPosition: PtzPosition | null = null;

  constructor(
    private readonly socket: SocketService,
    private readonly link: Pick<ControlLinkService, 'send'>,
    private readonly state: Pick<StateService, 'status' | 'errors' | 'awake' | 'statusChanged'>,
    private readonly battery: BatteryReader | null,
    private readonly ptz: Pick<PtzService, 'position' | 'moved' | 'presets'>,
    private readonly control: Pick<ControlService, 'failsafe' | 'feedback' | 'failsafeChanged'>,
    private readonly log: LogService,
  ) {
    socket.connected.register(()    => this.start());
    socket.disconnected.register(() => this.stop());
    state.statusChanged.register(() => {
      if (!this.frameTimer) return;
      this.schedule();
      // The new status at once, the full telemetry with the frame after
      this.sendFrame(true);
      this.readFull();
    });
    control.failsafeChanged.register(() => { if (this.frameTimer) this.sendFrame(true); });
    ptz.moved.register((position) => { this.ptzPosition = position; });
  }

  private async read(): Promise<RobotTelemetryData> {
    const [battery, ptz] = await Promise.all([this.battery?.() ?? null, this.ptz.position()]);
    if (ptz) this.ptzPosition = ptz;
    return {
      status:         this.state.status,
      errors:         this.state.errors,
      cpuLoad:        this.cpuLoad(),
      socTemp:        readSocTemp(),
      ramUsed:        readRamUsed(),
      uptime:         readUptime(),
      networkQuality: readNetworkQuality(),
      battery,
      ptz,
      ptzPresets:     this.ptz.presets,
      failsafe:       this.control.failsafe !== null,
      failsafeReason: this.control.failsafe,
    };
  }

  private readFull() {
    this.read().then((full) => { this.full = full; }, (e) => this.log.error(`Telemetry read failed: ${String(e)}`));
  }

  /** `now`: a change, sent on the socket too without waiting for its pace. */
  private sendFrame(now = false) {
    // Numbered when it goes: the server counts the gaps as lost
    const frame: RobotFrame = {
      s:        this.s + 1,
      ...this.control.feedback(),
      status:   this.state.status,
      failsafe: this.control.failsafe,
      ptz:      this.ptzPosition,
      ...(this.full ? { tel: this.full } : {}),
    };
    if (this.link.send(JSON.stringify({ t: 'robot', ...frame } satisfies RtcRobotFrame))) { this.s++; this.full = null; return; }
    // On the socket at its own pace: the full telemetry waits for the frame that goes
    const at = monotonicMs();
    if (!now && at - this.socketAt < Math.max(ROBOT_SOCKET_FRAME_MS, this.framePeriod) - ROBOT_FRAME_MS / 2) return;
    this.socketAt = at;
    this.s++;
    this.full = null;
    this.socket.emitVolatile(RobotTelemetryEvent.Frame, frame);
  }

  private start() {
    this.stop();
    this.s = 0;
    this.socketAt = -Infinity;
    this.readFull();
    this.schedule();
    this.fullTimer = setInterval(() => this.readFull(), FULL_MS);
  }

  /** The frames at the pace of the robot's state: fast awake, slow asleep. */
  private schedule() {
    const period = this.state.awake ? AWAKE_FRAME_MS : ASLEEP_FRAME_MS;
    if (this.frameTimer && period === this.framePeriod) return;
    if (this.frameTimer) clearInterval(this.frameTimer);
    this.framePeriod = period;
    this.frameTimer = setInterval(() => this.sendFrame(), period);
  }

  private stop() {
    if (this.frameTimer) { clearInterval(this.frameTimer); this.frameTimer = null; }
    this.framePeriod = 0;
    if (this.fullTimer)  { clearInterval(this.fullTimer);  this.fullTimer = null; }
    this.full = null;
  }
}
