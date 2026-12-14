// DrivaBot - drivabot.com
import { z } from 'zod';
import { defineOp } from './op';

/** A terminal command's name: what the server and the video sources know of it, never its text. */
export const COMMAND_NAME_RE = /^[a-z0-9-]{1,32}$/;
export const COMMAND_MAX_LENGTH = 500;

// Maintenance, both: a shell command run as the robot's service is never set from drivabot.com, whose relay would let a
// compromised server run anything on every robot, nor read from there (a command may hold a token): on the Pi
// (`sudo drivabot commands …`) or its page in maintenance. drivabot.com sees their names only (`robot.video.devices`).
export const RobotCommandsListOp = defineOp({
  name:        'robot.commands.list',
  summary:     'The commands a terminal video source may run on this robot',
  input:       z.object({}),
  output:      z.object({ commands: z.array(z.object({ name: z.string(), command: z.string() })) }),
  runsOn:      'robot',
  audience:    'user',
  readOnly:    true,
  maintenance: true,
});

export const RobotCommandsSetOp = defineOp({
  name:        'robot.commands.set',
  summary:     'Add, change or remove (empty command) a command a terminal video source may run',
  description: 'Run through the shell (pipes allowed) by the robot\'s service. A command that ends is run again every '
    + '2 s (df -h, vcgencmd measure_temp); one that keeps running shows its last lines (journalctl -f, ping).',
  input: z.object({
    name:    z.string().regex(COMMAND_NAME_RE, 'Lowercase letters, digits and dashes').describe('Its name in the video sources: temp'),
    command: z.string().trim().min(1).max(COMMAND_MAX_LENGTH).nullable().describe('vcgencmd measure_temp (empty: removed)'),
  }),
  output:      z.object({ commands: z.array(z.string()) }),
  runsOn:      'robot',
  audience:    'user',
  maintenance: true,
});
