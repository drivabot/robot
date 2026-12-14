// DrivaBot - drivabot.com
/** ffmpeg input of an RTSP camera (or a Frigate / go2rtc restream), shared by the video and audio publishers. */
export function rtspInput(url: string): string[] {
  // TCP: a lost UDP packet corrupts the picture until the next keyframe. Probed 1 s, not 5: the SDP already names
  // the codecs, the rest is the first frames.
  return ['-fflags', 'nobuffer+discardcorrupt', '-rtsp_transport', 'tcp', '-analyzeduration', '1000000', '-i', url];
}
