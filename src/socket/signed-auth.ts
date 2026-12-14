// DrivaBot - drivabot.com
import type { Socket } from 'socket.io-client';
import { robotAuthMessage, ROBOT_PROTOCOL, RobotNamespace, type RobotHandshakeAuth } from '@drivabot/robot-lib';
import type { RobotIdentity } from '../identity/identity';
import { VERSION } from '../version';
import { readPendingResult } from '../update/update-files';

/**
 * The `auth` callback of a robot socket. Socket.IO calls it once the transport is open, just before the handshake, so
 * the Engine.IO id the server picked for this connection is known and signed: the signature is worth this one only.
 * Read on every attempt, so the last update's result goes until a connection reports it.
 */
export function signedAuth(
  identity: RobotIdentity,
  namespace: (typeof RobotNamespace)[keyof typeof RobotNamespace],
  socket: () => Socket,
) {
  return (cb: (auth: RobotHandshakeAuth) => void) => {
    const engineId = socket().io.engine.id;
    cb({
      publicKey:  identity.publicKey,
      signature:  identity.sign(robotAuthMessage(namespace, engineId)),
      protocol:   ROBOT_PROTOCOL,
      version:    VERSION,
      lastUpdate: readPendingResult(),
    });
  };
}
