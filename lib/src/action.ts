// DrivaBot - drivabot.com
import { z } from 'zod';

export const ActionEvent = {
  Execute: 'action:execute',
} as const;

export const Action = {
  Sleep:        'sleep',
  Wake:         'wake',
  RebootClient: 'reboot-client',
  RebootSystem: 'reboot-system',
  // args.version: the release to install. Frozen with `action:execute`: how a robot in maintenance gets updated.
  Update:       'update',
} as const;

// Robot-side: no robotId — the robot knows its own identity
export const ActionExecutePayloadSchema = z.object({
  action: z.string(),
  args:   z.record(z.string(), z.string()).optional(),
});
export type ActionExecutePayload = z.infer<typeof ActionExecutePayloadSchema>;
