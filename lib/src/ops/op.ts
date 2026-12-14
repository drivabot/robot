// DrivaBot - drivabot.com
import { z } from 'zod';

/** Who executes an op: its handler lives there, every other entry point (CLI, REST, MCP, local page) relays to it. */
export type OpRunsOn = 'server' | 'robot' | 'workstation';
/** `dev` ops need a source checkout: never offered to a chat or the web. */
export type OpAudience = 'user' | 'dev';

/** One action, declared once: every entry point is built from this contract, never hand-written. */
export interface Op<I extends z.ZodObject = z.ZodObject, O extends z.ZodType = z.ZodType> {
  /** Dotted, lowercase: `robot.config.set`. The CLI command, the REST route and the MCP tool derive from it. */
  name: string;
  summary: string;
  description?: string;
  input: I;
  output: O;
  runsOn: OpRunsOn;
  audience: OpAudience;
  /** Input fields never logged nor echoed back, and never taken as a chat tool argument (a form link instead). */
  secrets: readonly string[];
  /** Asks for a confirmation first (CLI prompt, MCP destructiveHint). */
  destructive: boolean;
  /** Changes nothing (MCP readOnlyHint): the only ops a locked entry point offers, e.g. the local page of a paired robot. */
  readOnly: boolean;
  /**
   * Only in maintenance where physical presence is checked (the local page: jumper, SD card file, MAINTENANCE=1).
   * The CLI, run as root on the robot itself, offers it anyway.
   */
  maintenance: boolean;
  /** Written for the next start (local config, identity): the local page restarts the app after it. */
  appliedOnRestart: boolean;
  /** The input field the CLI also takes as its one bare argument: `drivabot pair dbk_…` for `--key dbk_…`. */
  positional?: string;
}

type OpSpec<I extends z.ZodObject, O extends z.ZodType> =
  Omit<Op<I, O>, 'secrets' | 'destructive' | 'readOnly' | 'maintenance' | 'appliedOnRestart' | 'positional'> & {
    secrets?: readonly (keyof z.input<I> & string)[];
    positional?: keyof z.input<I> & string;
    destructive?: boolean; readOnly?: boolean; maintenance?: boolean; appliedOnRestart?: boolean;
  };

const OP_NAME = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9-]*)+$/;

/** Checked when the module loads: a malformed op breaks every consumer's start, not a user's call later. */
export function defineOp<I extends z.ZodObject, O extends z.ZodType>(spec: OpSpec<I, O>): Op<I, O> {
  if (!OP_NAME.test(spec.name)) throw new Error(`Op "${spec.name}": dotted lowercase segments, e.g. robot.config.set`);
  for (const key of spec.secrets ?? []) {
    if (!(key in spec.input.shape)) throw new Error(`Op ${spec.name}: secret "${key}" is not an input field`);
  }
  if (spec.positional && !(spec.positional in spec.input.shape)) throw new Error(`Op ${spec.name}: positional "${spec.positional}" is not an input field`);
  if (spec.readOnly && (spec.destructive || spec.appliedOnRestart)) throw new Error(`Op ${spec.name}: read-only yet changes something`);
  return {
    ...spec,
    secrets:     spec.secrets ?? [],
    destructive: spec.destructive ?? false,
    readOnly:    spec.readOnly ?? false,
    maintenance: spec.maintenance ?? false,
    appliedOnRestart: spec.appliedOnRestart ?? false,
  };
}

export const OpErrorCode = {
  UnknownOp:        'unknown_op',
  InvalidInput:     'invalid_input',
  PermissionDenied: 'permission_denied',
  /** The entry point is locked for changes (a paired robot's local page): read-only ops only. */
  Locked:           'locked',
  /** Allowed in maintenance only (jumper, SD card file, MAINTENANCE=1). */
  NotInMaintenance: 'not_in_maintenance',
  Internal:         'internal',
} as const;

export const OpErrorSchema = z.object({
  code:    z.string(),
  message: z.string(),
  hint:    z.string().optional(),
});
export type OpErrorBody = z.infer<typeof OpErrorSchema>;

/** The error every entry point shows as is: a stable `code` for scripts and agents, a `hint` saying what to do. */
export class OpError extends Error {
  constructor(readonly code: string, message: string, readonly hint?: string) {
    super(message);
    this.name = 'OpError';
  }

  toBody(): OpErrorBody {
    return { code: this.code, message: this.message, ...(this.hint ? { hint: this.hint } : {}) };
  }
}

/** What an op's handler returns (`implement()`'s run). */
export type OpOutput<T> = T extends Op<any, infer O> ? z.input<O> : never;
