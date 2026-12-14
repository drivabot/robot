// DrivaBot - drivabot.com
import { z } from 'zod';
import type { Op } from './op';

/** One input field, as a flat entry point (CLI flag, form input) shows it. */
export interface OpField {
  name:        string;
  type:        'string' | 'number' | 'boolean';
  /** Accepts null: removes the value (an empty CLI flag). */
  nullable:    boolean;
  required:    boolean;
  secret:      boolean;
  description?: string;
}

interface JsonProp { type?: string; anyOf?: JsonProp[]; description?: string }

/** Read from the JSON Schema, not zod internals: the same view the REST and MCP entry points publish. */
export function opFields(op: Op<any, any>): OpField[] {
  const schema = z.toJSONSchema(op.input, { io: 'input' }) as { properties?: Record<string, JsonProp>; required?: string[] };
  return Object.entries(schema.properties ?? {}).map(([name, prop]) => {
    const variants = prop.anyOf ?? [prop];
    const main = variants.find((v) => v.type !== 'null')?.type;
    const type = main === 'integer' ? 'number' : main;
    if (type !== 'string' && type !== 'number' && type !== 'boolean') {
      throw new Error(`Op ${op.name}: field "${name}" is ${main ?? 'untyped'}, flat entry points take string, number or boolean`);
    }
    return {
      name,
      type,
      nullable:    variants.some((v) => v.type === 'null'),
      required:    schema.required?.includes(name) ?? false,
      secret:      op.secrets.includes(name),
      description: prop.description ?? variants.find((v) => v.description)?.description,
    };
  });
}
