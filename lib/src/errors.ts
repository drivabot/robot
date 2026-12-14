// DrivaBot - drivabot.com
export const ErrorCode = {
  /** No public key or signature in the handshake. */
  MissingIdentity:    'MISSING_IDENTITY',
  /** The signature doesn't match the key and this connection: a broken identity, never retried. */
  InvalidSignature:   'INVALID_SIGNATURE',
  /** A valid identity no robot has (never paired, or revoked): the robot goes pairing. */
  UnknownRobot:       'UNKNOWN_ROBOT',
  ServiceUnavailable: 'SERVICE_UNAVAILABLE',
} as const;

export type ErrorCode = typeof ErrorCode[keyof typeof ErrorCode];
