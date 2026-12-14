// DrivaBot - drivabot.com
import { z } from 'zod';
import { ENROLL_KEY_RE } from '../setup';
import { PairingCodeSchema } from '../pairing';
import { defineOp } from './op';

export const RobotPairOp = defineOp({
  name:        'robot.pair',
  summary:     'Add this robot to an account: its code to enter on drivabot.com, or an enrollment key made there',
  description: 'Without a key: the code and link while the robot waits to be added, its account once it is. '
    + 'With a key (drivabot.com → Add a robot → Give it a key): the robot presents it at once and joins that account. '
    + 'Run on the robot itself, over SSH for one on another network.',
  input:       z.object({
    key: z.string().regex(ENROLL_KEY_RE, 'dbk_ and 43 characters, as drivabot.com shows it').optional()
      .describe('An enrollment key from drivabot.com (dbk_…)'),
  }),
  output:      z.object({
    /** What to do next, in a sentence. */
    next:        z.string(),
    /** null: the server has not answered yet (offline, or the app not running). */
    paired:      z.boolean().nullable(),
    online:      z.boolean(),
    /** The robot's app runs: it presents keys and shows codes. */
    running:     z.boolean(),
    fingerprint: z.string().nullable(),
    code:        PairingCodeSchema.nullable(),
    account:     z.object({ name: z.string(), url: z.string() }).nullable(),
    /** The key given now: joined its account, refused (used, expired, revoked) or waiting for the server. */
    key:         z.enum(['accepted', 'refused', 'waiting']).nullable(),
  }),
  runsOn:      'robot',
  audience:    'user',
  secrets:     ['key'],
  positional:  'key',
});
