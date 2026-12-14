// DrivaBot - drivabot.com
import { z } from 'zod';

/**
 * Level of the robot <-> server contract, sent by the robot on connect: +1 with every breaking change to this lib (an
 * event renamed, a payload field required), in the same commit as the `BREAKING:` line that bumps the robot's major.
 * A robot below the server's level still connects, in maintenance: the server ignores its events and sends it only an
 * update (`action:execute`, `Action.Update`). So the handshake `auth` and that action's payload and ack never change.
 */
export const ROBOT_PROTOCOL = 1;

/** The robot's major is its protocol (`build-release.mjs` enforces it): the oldest release this server accepts. */
export const MIN_ROBOT_VERSION = `${ROBOT_PROTOCOL}.0.0`;

/** What a robot that sends no level speaks: those built before the level existed, below every level. */
export const LEGACY_ROBOT_PROTOCOL = 0;

/** `auth` of the robot's socket handshake. */
export interface RobotHandshakeAuth {
  publicKey: string;
  /** Of `robotAuthMessage(namespace, <this connection's Engine.IO id>)`, hex. */
  signature: string;
  protocol:  number;
  /** Release the robot runs (`1.4.2`), `dev` outside a release build; absent on robots older than the field. */
  version?: string;
  /** Outcome of the last update, sent until a connection reports it. */
  lastUpdate?: UpdateResult;
}

/** Written by the robot's updater (`drivabot update`): what the last update did. */
export const UpdateResultSchema = z.object({
  from:  z.string().nullable(),
  to:    z.string(),
  ok:    z.boolean(),
  error: z.string().max(500).optional(),
  at:    z.string(), // ISO date
});
export type UpdateResult = z.infer<typeof UpdateResultSchema>;

/** A release version (`1.4.2`, `1.5.0-rc.1`, a dev build `1.5.0-my-branch+06.1530`): anything else never reaches a
 *  robot's updater command line. */
export const RELEASE_VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.]+)?$/;

/** A robot connected in maintenance: its protocol is below the server's. */
export interface OutdatedRobotData {
  protocol: number; // the robot's
  required: number; // the server's
}
