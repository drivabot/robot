// DrivaBot - drivabot.com
import { spawn } from 'child_process';
import { CameraErrorCode, OpError } from '@drivabot/robot-lib';
import { redactUrlCredentials } from '../log/redact';
import { OnvifCamera } from './onvif-camera';

const PROBE_TIMEOUT_MS = 12_000;
/** The binary the stream runs with: what it opens is what the robot will stream (ffprobe is not built, see the Dockerfile). */
const FFMPEG = 'ffmpeg-whip';

export interface ProbeResult {
  stream: string;
  video:  { codec: string; width: number | null; height: number | null } | null;
  audio:  { codec: string } | null;
}

/** Opens the stream the way the robot will (RTSP over TCP) and reads what ffmpeg reports of its input. */
export async function probeCamera(source: { onvif?: string; rtspUrl?: string }): Promise<ProbeResult> {
  const url = source.rtspUrl ?? await onvifStream(source.onvif!);
  const stderr = await openInput(url);
  const video = /Stream #\d+:\d+[^:]*: Video: (\w+)([^\n]*)/.exec(stderr);
  const audio = /Stream #\d+:\d+[^:]*: Audio: (\w+)/.exec(stderr);
  if (!video && !audio) throw streamError(stderr);
  const size = video && /, (\d{2,5})x(\d{2,5})\b/.exec(video[2]);
  return {
    stream: redactUrlCredentials(url),
    video:  video ? { codec: video[1], width: size ? Number(size[1]) : null, height: size ? Number(size[2]) : null } : null,
    audio:  audio ? { codec: audio[1] } : null,
  };
}

async function onvifStream(onvif: string): Promise<string> {
  try {
    return await new OnvifCamera(onvif).streamUri();
  } catch (e) {
    const message = (e as Error).message ?? String(e);
    if (/not ?authori[sz]ed|unauthori[sz]ed|HTTP 401/i.test(message)) {
      throw new OpError(CameraErrorCode.Unauthorized, `The camera refused the account: ${message}`,
        'the camera account (Tapo: the one set in the app\'s camera settings, not the TP-Link one)');
    }
    throw new OpError(CameraErrorCode.Unreachable, `No ONVIF answer: ${message}`, 'check the address and port (Tapo: 2020)');
  }
}

/** No output given: ffmpeg prints the input's streams, then exits on its own; the timeout covers a silent host. */
function openInput(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(FFMPEG, ['-hide_banner', '-rtsp_transport', 'tcp', '-timeout', '8000000', '-i', url]);
    let stderr = '';
    proc.stderr.on('data', (data: Buffer) => { stderr += data.toString(); });
    const timer = setTimeout(() => proc.kill('SIGKILL'), PROBE_TIMEOUT_MS);
    proc.on('error', (err) => { clearTimeout(timer); reject(new OpError(CameraErrorCode.NoStream, `${FFMPEG} unavailable: ${err.message}`)); });
    proc.on('close', () => { clearTimeout(timer); resolve(stderr); });
  });
}

function streamError(stderr: string): OpError {
  const last = redactUrlCredentials(stderr.trim().split('\n').filter((l) => !/output file|^\s*$/i.test(l)).pop() ?? 'no answer');
  if (/401|unauthori[sz]ed/i.test(stderr)) return new OpError(CameraErrorCode.Unauthorized, `The camera refused the account: ${last}`);
  if (/refused|timed out|no route|unreachable|resolve/i.test(stderr) || !stderr.trim()) {
    return new OpError(CameraErrorCode.Unreachable, `The camera did not answer: ${last}`, 'check the address and port (RTSP: 554)');
  }
  return new OpError(CameraErrorCode.NoStream, `No stream: ${last}`, 'check the stream path (the camera\'s manual, or use its ONVIF address)');
}
