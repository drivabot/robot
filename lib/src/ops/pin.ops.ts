// DrivaBot - drivabot.com
import { z } from 'zod';
import { defineOp } from './op';

/** Six digits: typed on a phone, guessed at most a few times (the page blocks after failures). */
export const LOCAL_PAGE_PIN_RE = /^\d{6}$/;

export const RobotPinGetOp = defineOp({
  name:     'robot.pin.get',
  summary:  'Whether a PIN unlocks the local page of this paired robot',
  input:    z.object({}),
  output:   z.object({ set: z.boolean() }),
  runsOn:   'robot',
  audience: 'user',
  readOnly: true,
});

export const RobotPinSetOp = defineOp({
  name:        'robot.pin.set',
  summary:     'Set the PIN that unlocks the local page of a paired robot (empty: removed, the page is read-only)',
  description: 'From drivabot.com or the unlocked page itself. The robot keeps only a hash of it; forgotten, the '
    + 'maintenance mode (jumper, SD card file) unlocks the page and sets a new one. A factory reset removes it.',
  input:       z.object({ pin: z.string().regex(LOCAL_PAGE_PIN_RE, '6 digits').nullable().describe('6 digits; empty removes it') }),
  output:      z.object({ set: z.boolean() }),
  runsOn:      'robot',
  audience:    'user',
  secrets:     ['pin'],
});
