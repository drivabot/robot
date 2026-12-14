# @drivabot/robot-lib

Public WebSocket contract robot <-> server (zod schemas, types via `z.infer`), also read by server-lib. Consumed through
`link:` by server and web (via server-lib, which re-exports what web needs); robot uses it as `workspace:*`.

- Dual build (tsup, `tsup.config.ts`, zod external): CJS for NestJS (`require`), ESM for Vite; `exports` routes
  `import` to `.js` / `.d.ts` and `require` to `.cjs` / `.d.cts`. Never edit `dist/`.
- After a change: `pnpm build` here (or `pnpm dev` in watch) before the consumers see it.
- `*Event`: `as const` object of event names; enums built from it with `z.enum(Obj)`. `*Payload`: input / request type.
  `*Response`: ack, always `WsResponse<T>`.
- No `type XEvent = typeof XEvent[...]`, no `{ [Event.Foo]: Payload }` maps: import the types directly.
- `ErrorCode` here = robot auth errors only; web / server errors live in server-lib.
- A change an already released robot can't follow (renamed / removed event or field, new required field) bumps
  `ROBOT_PROTOCOL` (`src/protocol.ts`) in the same commit, whose message carries a `BREAKING:` line: the server then
  keeps older robots in maintenance and updates them. An additive change (optional field, new event) bumps nothing.
- Never changed, even with a bump: the handshake `auth` and `action:execute` `update` (payload, ack). They are how a
  robot in maintenance gets updated. (Broken once, by protocol 2: the token gave way to the signed identity.)
- Identity (`identity.ts`): the robot signs `robotAuthMessage(namespace, engine id)` with its Ed25519 key; a valid
  but unknown key goes to `/pairing` (`pairing.ts`) until someone claims its code. No shared secret anywhere.
- `src/ops/`: the op registry (`OPS`), the one source for every entry point (CLI, later REST, MCP, docs).
  `<Name>Op = defineOp({ name: 'robot.x.y', input, output, runsOn, audience, secrets, readOnly, maintenance, appliedOnRestart })` in `<domain>.ops.ts`, added
  to `OPS`; flat entry points take string / number / boolean fields only (`opFields`). Contract only: handlers live
  with the executor (`implement()`), all called through `OpDispatcher.run` (input and output validated).
- `RobotConfig` stays lean (pins, ptz, audio, video): the server maps its `ControlConfig` to it before sending.
