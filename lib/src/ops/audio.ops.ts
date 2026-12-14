// DrivaBot - drivabot.com
import { z } from 'zod';
import { defineOp } from './op';

export const RobotAudioDevicesOp = defineOp({
  name:        'robot.audio.devices',
  summary:     'The microphones this robot can stream: its ALSA capture devices',
  description: 'What the microphone setting offers to pick. Read on request only.',
  input:       z.object({}),
  output:      z.object({
    /** ALSA capture devices (`arecord -l`): the `hw:<card>,<device>` to give the microphone, and the card's name. */
    alsa: z.array(z.object({ device: z.string(), name: z.string() })),
  }),
  runsOn:   'robot',
  audience: 'user',
  readOnly: true,
});
