// DrivaBot - drivabot.com
import { z } from 'zod';
import { defineOp } from './op';

export const RobotVideoDevicesOp = defineOp({
  name:        'robot.video.devices',
  summary:     'The video sources this robot can stream: its Pi cameras, USB cameras, IP camera and terminal',
  description: 'What the video source list offers to add. Read on request only.',
  input:       z.object({}),
  output:      z.object({
    /** `rpicam-hello --list-cameras`: the number to give a Pi camera source, and the sensor. */
    rpicam: z.array(z.object({ camera: z.number(), model: z.string() })),
    /** USB (V4L2) capture devices. */
    usb:    z.array(z.object({ device: z.string(), name: z.string() })),
    /** An IP camera is set in the robot's local config. */
    rtsp:   z.boolean(),
    /** It can draw a terminal (an ffmpeg with drawtext and a monospace font). */
    shell:  z.boolean(),
    /** The commands a terminal may run (`robot.commands.set`), by name. */
    commands: z.array(z.string()),
  }),
  runsOn:   'robot',
  audience: 'user',
  readOnly: true,
});
