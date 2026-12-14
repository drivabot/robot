// DrivaBot - drivabot.com

/**
 * The WHIP output of every publisher. DTLS stays passive (ffmpeg's default): dtls_active hung the handshake now and
 * then (30 s of no video on a Pi wake), MediaMTX's ICE checks unanswered once OpenSSL owns the socket. Passive cost 1 s
 * (the first ClientHello dropped) until our ffmpeg patch 0001.
 */
export const whipOutput = (whipUrl: string, token: string): string[] =>
  ['-authorization', token, '-f', 'whip', whipUrl];
