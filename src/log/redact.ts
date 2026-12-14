// DrivaBot - drivabot.com
/** `user:password@` of any URL in a log line (an RTSP camera's, which ffmpeg also prints back). */
export function redactUrlCredentials(text: string): string {
  return text.replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1***@');
}
