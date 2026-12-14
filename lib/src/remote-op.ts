// DrivaBot - drivabot.com
import { z } from 'zod';
import { OPS, type Op, type OpErrorBody } from './ops';

/**
 * On `/robot`, server -> robot (acked `RemoteOpResult`): an op asked by the robot's owner on drivabot.com. The server
 * relays it without storing it nor logging its input (`secrets` included: Wi-Fi password, camera credentials).
 */
export const RobotOpEvent = {
  Run: 'op:run',
} as const;

export const RemoteOpRequestSchema = z.object({ name: z.string(), input: z.record(z.string(), z.unknown()) });
export type RemoteOpRequest = z.infer<typeof RemoteOpRequestSchema>;

export type RemoteOpResult = { data: unknown; restart?: boolean } | { error: OpErrorBody };

/**
 * What the owner may run from drivabot.com: the robot's user ops, never a maintenance one (those need someone in front of
 * the robot: jumper, SD card file).
 */
export function remoteOp(name: string): Op | undefined {
  return OPS.find((op) => op.name === name && op.runsOn === 'robot' && op.audience === 'user' && !op.maintenance);
}
