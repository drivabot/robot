// DrivaBot - drivabot.com
import type { Op } from './op';
import { RobotConfigGetOp, RobotConfigSetOp, RobotStatusOp } from './robot.ops';
import { RobotCameraDiscoverOp, RobotCameraGetOp, RobotCameraProbeOp } from './camera.ops';
import { RobotIdentityResetOp, RobotLogsOp, RobotMaintenanceLeaveOp, RobotResetOp } from './maintenance.ops';
import { RobotWifiAddOp, RobotWifiConnectOp, RobotWifiListOp, RobotWifiMoveOp, RobotWifiRemoveOp, RobotWifiScanOp } from './wifi.ops';
import { RobotPinGetOp, RobotPinSetOp } from './pin.ops';
import { RobotPairOp } from './pairing.ops';
import { RobotVideoDevicesOp } from './video.ops';
import { RobotAudioDevicesOp } from './audio.ops';
import { RobotCommandsListOp, RobotCommandsSetOp } from './commands.ops';

export * from './op';
export * from './dispatch';
export * from './fields';
export * from './robot.ops';
export * from './camera.ops';
export * from './maintenance.ops';
export * from './wifi.ops';
export * from './pin.ops';
export * from './pairing.ops';
export * from './video.ops';
export * from './audio.ops';
export * from './commands.ops';

/** Every op, whoever runs it: the entry points (CLI, REST, MCP, docs) are built by walking this list. */
export const OPS: readonly Op<any, any>[] = [
  RobotStatusOp, RobotPairOp, RobotConfigGetOp, RobotConfigSetOp, RobotCameraGetOp, RobotCameraProbeOp, RobotCameraDiscoverOp,
  RobotMaintenanceLeaveOp, RobotIdentityResetOp, RobotResetOp, RobotLogsOp, RobotWifiListOp, RobotWifiScanOp, RobotWifiAddOp,
  RobotWifiRemoveOp, RobotWifiConnectOp, RobotWifiMoveOp, RobotPinGetOp, RobotPinSetOp, RobotVideoDevicesOp, RobotAudioDevicesOp, RobotCommandsListOp, RobotCommandsSetOp,
];

const names = OPS.map((op) => op.name);
const duplicate = names.find((name, i) => names.indexOf(name) !== i);
if (duplicate) throw new Error(`Op ${duplicate} declared twice`);
