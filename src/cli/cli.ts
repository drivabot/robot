// DrivaBot - drivabot.com
import { parseArgs } from 'util';
import { Op, OpDispatcher, OpError, OpErrorBody, OpErrorCode, OpField, opFields } from '@drivabot/robot-lib';

/** Exit codes scripts and agents can rely on. */
const EXIT = { ok: 0, failed: 1, usage: 2 } as const;

interface CliOptions {
  bin:    string;
  /** Stripped from op names to make commands: `robot.config.set` → `config set`. */
  prefix: string;
}

const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** A command per op, its flags from the op's input: nothing here knows any op. `--json` for scripts and agents. */
export async function runCli(argv: string[], dispatcher: OpDispatcher, { bin, prefix }: CliOptions): Promise<number> {
  const ops = dispatcher.ops.filter((op) => op.name.startsWith(prefix));
  const command = (op: Op) => op.name.slice(prefix.length).replace(/\./g, ' ');
  const json = argv.includes('--json');

  const firstFlag = argv.findIndex((arg) => arg.startsWith('-'));
  const words = firstFlag < 0 ? argv : argv.slice(0, firstFlag);
  const rest  = firstFlag < 0 ? [] : argv.slice(firstFlag);

  if (words.length === 0 || words.join(' ') === 'help') {
    console.log(usage(bin, ops, command));
    return EXIT.ok;
  }
  // `drivabot pair dbk_…`: the last word is the op's positional field
  let op = ops.find((candidate) => command(candidate) === words.join(' '));
  let positional: string | undefined;
  if (!op && words.length > 1) {
    op = ops.find((candidate) => candidate.positional && command(candidate) === words.slice(0, -1).join(' '));
    if (op) positional = words[words.length - 1];
  }
  if (!op) return fail(json, { code: OpErrorCode.UnknownOp, message: `Unknown command: ${words.join(' ')}`, hint: `${bin} help` }, EXIT.usage);

  const fields = opFields(op);
  if (rest.includes('--help')) {
    console.log(commandHelp(bin, op, command(op), fields));
    return EXIT.ok;
  }

  let input: Record<string, unknown>;
  try {
    input = toInput(fields, rest);
    if (positional !== undefined) {
      if (input[op.positional!] !== undefined) throw new Error(`--${kebab(op.positional!)} given twice`);
      input[op.positional!] = positional;
    }
  } catch (e) {
    return fail(json, { code: OpErrorCode.InvalidInput, message: (e as Error).message, hint: `${bin} ${command(op)} --help` }, EXIT.usage);
  }

  try {
    const result = await dispatcher.run(op.name, input);
    console.log(json ? JSON.stringify(result, null, 2) : render(result).join('\n'));
    return EXIT.ok;
  } catch (e) {
    const body = e instanceof OpError ? e.toBody() : { code: OpErrorCode.Internal, message: (e as Error).message ?? String(e) };
    return fail(json, body, e instanceof OpError && e.code === OpErrorCode.InvalidInput ? EXIT.usage : EXIT.failed);
  }
}

function toInput(fields: OpField[], args: string[]): Record<string, unknown> {
  const options = Object.fromEntries(fields.map((f) => [kebab(f.name), { type: f.type === 'boolean' ? 'boolean' as const : 'string' as const }]));
  const { values } = parseArgs({ args, options: { ...options, json: { type: 'boolean' } }, strict: true, allowPositionals: false }) as
    { values: Record<string, string | boolean | undefined> };
  const input: Record<string, unknown> = {};
  for (const field of fields) {
    const raw = values[kebab(field.name)];
    if (raw === undefined) continue;
    if (field.nullable && raw === '') input[field.name] = null;
    else if (field.type === 'number') input[field.name] = Number(raw);
    else input[field.name] = raw;
  }
  return input;
}

/** On stdout with --json (one parseable document either way), on stderr otherwise. */
function fail(json: boolean, error: OpErrorBody, code: number): number {
  if (json) console.log(JSON.stringify({ error }, null, 2));
  else console.error(`error: ${error.message}${error.hint ? `\nhint: ${error.hint}` : ''}`);
  return code;
}

function usage(bin: string, ops: Op[], command: (op: Op) => string): string {
  const width = Math.max(...ops.map((op) => command(op).length));
  return [
    `Usage: ${bin} <command> [options] [--json]`,
    '',
    'Commands:',
    ...ops.map((op) => `  ${command(op).padEnd(width)}  ${op.summary}`),
    '',
    `${bin} <command> --help: its options.`,
  ].join('\n');
}

function commandHelp(bin: string, op: Op, command: string, fields: OpField[]): string {
  const flag = (f: OpField) => `--${kebab(f.name)}${f.type === 'boolean' ? '' : ` <${f.type}>`}`;
  const width = Math.max(6, ...fields.map((f) => flag(f).length));
  return [
    `Usage: ${bin} ${command}${op.positional ? ` [<${kebab(op.positional)}>]` : ''} [options] [--json]`,
    '',
    op.summary,
    ...(op.description ? [op.description] : []),
    '',
    'Options:',
    ...fields.map((f) => `  ${flag(f).padEnd(width)}  ${f.description ?? ''}${f.required ? ' (required)' : ''}`),
    `  ${'--json'.padEnd(width)}  Output as JSON`,
  ].join('\n');
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const scalar = (v: unknown) => (v === null || v === undefined ? '-' : String(v));

/** YAML-like, for people; --json for anything parsing it. */
function render(value: unknown, indent = ''): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => isObject(item)
      ? render(item, `${indent}  `).map((line, i) => (i === 0 ? `${indent}- ${line.slice(indent.length + 2)}` : line))
      : [`${indent}- ${scalar(item)}`]);
  }
  if (isObject(value)) {
    return Object.entries(value).flatMap(([key, v]) => (isObject(v) || (Array.isArray(v) && v.length > 0))
      ? [`${indent}${key}:`, ...render(v, `${indent}  `)]
      : [`${indent}${key}: ${Array.isArray(v) ? '[]' : scalar(v)}`]);
  }
  return [`${indent}${scalar(value)}`];
}
