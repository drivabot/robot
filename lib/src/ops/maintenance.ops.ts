// DrivaBot - drivabot.com
import { z } from 'zod';
import { defineOp } from './op';

export const RobotMaintenanceLeaveOp = defineOp({
  name:        'robot.maintenance.leave',
  summary:     'Leave maintenance: the device in control gives it back, the local page locks again',
  description: 'A jumper left in place opens a new 2 minute window at the next start: remove it.',
  input:       z.object({}),
  output:      z.object({ left: z.boolean() }),
  runsOn:      'robot',
  audience:    'user',
  maintenance: true,
});

export const RobotIdentityResetOp = defineOp({
  name:        'robot.identity.reset',
  summary:     'Give the robot a new identity: it shows a new pairing code, the account it belonged to loses it',
  description: 'To pair it again, with another account or the same one. Its local settings (server, camera) are kept.',
  input:       z.object({}),
  output:      z.object({ removed: z.array(z.string()) }),
  runsOn:      'robot',
  audience:    'user',
  destructive: true,
  maintenance: true,
  appliedOnRestart: true,
});

export const RobotResetOp = defineOp({
  name:        'robot.reset',
  summary:     'Factory reset: forget the local settings (server, camera) and the identity; the robot restarts unpaired',
  input:       z.object({}),
  output:      z.object({ removed: z.array(z.string()) }),
  runsOn:      'robot',
  audience:    'user',
  destructive: true,
  maintenance: true,
  appliedOnRestart: true,
});

export const RobotLogsOp = defineOp({
  name:        'robot.logs',
  summary:     'The latest log lines of the running robot app',
  description: 'Kept in memory by the app: from its local page. In a shell on the Pi, `drivabot logs` follows the journal.',
  input:       z.object({ lines: z.number().int().min(1).max(2000).default(300) }),
  output:      z.object({ lines: z.array(z.string()) }),
  runsOn:      'robot',
  audience:    'user',
  readOnly:    true,
  maintenance: true,
});
