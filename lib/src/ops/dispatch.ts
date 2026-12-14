// DrivaBot - drivabot.com
import { z } from 'zod';
import { Op, OpError, OpErrorCode } from './op';

export interface OpHandler<I extends z.ZodObject = z.ZodObject, O extends z.ZodType = z.ZodType> {
  op: Op<I, O>;
  run(input: z.output<I>): Promise<z.input<O>>;
}

/** Binds an op to its implementation, on the side that executes it (`runsOn`). */
export function implement<I extends z.ZodObject, O extends z.ZodType>(
  op: Op<I, O>,
  run: (input: z.output<I>) => Promise<z.input<O>>,
): OpHandler<I, O> {
  return { op, run };
}

/** The one path into a handler: every entry point calls `run`, so input and output are always validated. */
export class OpDispatcher {
  private readonly handlers = new Map<string, OpHandler>();

  constructor(handlers: readonly OpHandler<any, any>[]) {
    for (const handler of handlers) {
      if (this.handlers.has(handler.op.name)) throw new Error(`Op ${handler.op.name} implemented twice`);
      this.handlers.set(handler.op.name, handler);
    }
  }

  get ops(): Op[] {
    return [...this.handlers.values()].map((handler) => handler.op);
  }

  /** The ops of `expected` with no handler here: a registry op its executor forgot. */
  missing(expected: readonly Op[]): string[] {
    return expected.filter((op) => !this.handlers.has(op.name)).map((op) => op.name);
  }

  async run(name: string, input: unknown): Promise<unknown> {
    const handler = this.handlers.get(name);
    if (!handler) throw new OpError(OpErrorCode.UnknownOp, `Unknown op ${name}`);
    const parsed = handler.op.input.safeParse(input);
    if (!parsed.success) throw new OpError(OpErrorCode.InvalidInput, z.prettifyError(parsed.error));
    return handler.op.output.parse(await handler.run(parsed.data));
  }
}
