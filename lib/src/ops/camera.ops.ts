// DrivaBot - drivabot.com
import { z } from 'zod';
import { defineOp } from './op';

export const CameraErrorCode = {
  /** Nothing answered at that address, or not in time. */
  Unreachable:  'camera_unreachable',
  /** The camera answered but refused the credentials. */
  Unauthorized: 'camera_unauthorized',
  /** It answered, but with no stream the robot can read. */
  NoStream:     'camera_no_stream',
} as const;

/** Their password masked (`rtsp://admin:•••@host:554/stream`); null when not set. */
export const CameraStateSchema = z.object({ onvif: z.string().nullable(), rtspUrl: z.string().nullable() });

export const RobotCameraGetOp = defineOp({
  name:        'robot.camera.get',
  summary:     'The IP camera set on the robot, its password masked',
  description: 'Read on request only. The password never leaves the robot.',
  input:       z.object({}),
  output:      z.object({ camera: CameraStateSchema }),
  runsOn:      'robot',
  audience:    'user',
  readOnly:    true,
});

export const RobotCameraProbeOp = defineOp({
  name:        'robot.camera.probe',
  summary:     'Test a camera before saving it: opens its stream from the robot and reports what it carries',
  description: 'Give the ONVIF address (its stream address is asked to the camera) or the RTSP address directly.',
  input: z.object({
    onvif:   z.url().optional().describe('http://user:password@host:port'),
    rtspUrl: z.url().optional().describe('rtsp://user:password@host:554/stream'),
  }).refine((input) => Boolean(input.onvif) !== Boolean(input.rtspUrl), 'Give either onvif or rtspUrl'),
  output: z.object({
    /** The stream that was opened, credentials removed. */
    stream: z.string(),
    video:  z.object({ codec: z.string(), width: z.number().nullable(), height: z.number().nullable() }).nullable(),
    audio:  z.object({ codec: z.string() }).nullable(),
  }),
  runsOn:   'robot',
  audience: 'user',
  secrets:  ['onvif', 'rtspUrl'],
  readOnly: true,
});

export const RobotCameraDiscoverOp = defineOp({
  name:    'robot.camera.discover',
  summary: 'List the ONVIF cameras on the robot\'s network (WS-Discovery, a few seconds)',
  input:   z.object({}),
  output:  z.object({
    cameras: z.array(z.object({
      /** The camera's ONVIF service address, without credentials: add them to use it as `onvif`. */
      address: z.string(),
      name:    z.string().nullable(),
      model:   z.string().nullable(),
    })),
  }),
  runsOn:   'robot',
  audience: 'user',
  readOnly: true,
});
