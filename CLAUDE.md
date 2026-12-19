# robot — DrivaBot Pi client

Sibling checkout of `workspace/` (dev commands, env: `../workspace/CLAUDE.md`). pnpm workspace with `lib/`
(`@drivabot/robot-lib`, consumed by server and web through `link:`). Deploy to the Pi: `pnpm deploy:dist` (the `drivabot-dev`
service, own config; disables the release's `drivabot` until `pnpm pi:mode release`).
Releases: `pnpm build:release` (esbuild bundles `main.js` + `cli.js`, `scripts/pi/install.sh` + `scripts/pi/drivabot` → `release/`), attached
to the GitHub release by `.github/workflows/release-robot.yml`, with our patched ffmpeg (`ffmpeg-whip-<arch>.gz`, the
Dockerfile's `ffmpeg-bin` target with `ffmpeg/patches/`) that `drivabot update` installs to `/usr/local/bin`. The Pi layout (`/opt/drivabot/releases/<v>`, `current`)
is the CLI's: the app only reads `DRIVABOT_HOME` paths from `src/update/update-files.ts`.
Docker robot (no Pi): its compose file is `lib/docker-compose.yml` (in the lib: drivabot.com shows it, `DOCKER_COMPOSE`;
its values only from `.env`); `docker/Dockerfile` (also the `ffmpeg-bin` target of `ffmpeg/build.sh`) builds only the runtime;
`docker/bootstrap.sh` installs a release into the volume, then runs its `docker-entrypoint.sh` (`scripts/docker/`), the
supervisor standing in for systemd. Anything systemd-specific goes through `RUNTIME` (`src/runtime.ts`) in the app and
`$RUNTIME` in the CLI, never a bare `systemctl`.

Node.js Pi client — Socket.IO, GPIO (pigpio), I2C, video stream (rpicam-vid or RTSP + WHIP), PTZ camera (ONVIF).

## Structure

```
lib/           # @drivabot/robot-lib — public WebSocket contract (built with tsup, part of this repo)
src/
├── main.ts    # Manual DI, hardware init, graceful shutdown
├── lifecycle.ts # Component contract (start(config)/stop()) + frozen RuntimeConfig
├── notifier.ts  # Typed in-process events (Notifier<T>)
├── config/    # config-file (paths, merge, write) + local-config (env + files, MOCK) + remote-config (fetched on each wake)
├── identity/  # Ed25519 key pair: IDENTITY_KEY / identityKey, else generated once in $DRIVABOT_HOME/identity.key
├── pairing/   # Unknown identity: waits on /pairing, shows its code (log box, local page, `drivabot pair` via run/pairing.json), presents its enrollment key, back to /robot once claimed
├── local-page/ # HTTP page on the LAN (port 80, Docker 4320, LOCAL_PAGE_PORT) + mDNS drivabot-xxxx.local, drivabot.local, DNS-SD _drivabot._tcp (lists the other robots): runs ops
├── wifi/      # NetworkManager (nmcli): no network 45 s after boot → open setup hotspot drivabot-XXXX + captive portal (DNS → page); config `wifiRoaming` (`linkLost`, `asleep`): a stronger saved network on a lost link held 5 s and/or asleep (`wifi-roaming.service.ts`)
├── maintenance/ # Physical presence: GPIO 16 jumper (pins 34-36 on the board's edge, boot or held 3 s), SD card file, MAINTENANCE=1 → a 2 min window, the first page session takes control (WPS-like)
├── ops/       # Handlers of the registry's `runsOn: 'robot'` ops (lib/src/ops)
├── setup/     # drivabot-setup.json on the SD card (made on drivabot.com): server, camera, Wi-Fi applied at start; its enrollment key kept in $DRIVABOT_HOME/enroll-key
├── remote/    # The owner on drivabot.com: ops relayed by the server (op:run), the local page's addresses reported on connect
├── cli/       # Node CLI (cli.js): a command per robot op, built from the registry; scripts/pi/drivabot forwards to it
├── socket/    # Socket.IO client → /robot namespace, auth signed per connection (signed-auth); handle() validates server payloads
├── state/     # Desired vs actual state, reconcile()
├── action/    # Server actions (wake, sleep, reboot, update) → StateService
├── update/    # Starts `drivabot update` (scripts/pi/drivabot) detached; files shared with the CLI under /opt/drivabot
├── health/    # HealthRegistry: current problems → telemetry status/errors
├── control/   # Configured outputs (GPIO pins, PTZ axes), failsafe, pigpio/mock (gpio-factory)
├── camera/    # The IP camera: OnvifCamera (plain SOAP: PTZ driver, stream URL), RtspUrl the video and audio read
├── ptz/       # PTZ camera axes (PtzService, owned by control) through a PtzDriver: standard ONVIF moves only
├── stream/    # FfmpegStream: a WHIP publisher pipeline kept alive (exit or stall → restart)
├── video/     # rpicam-vid or an RTSP camera → ffmpeg-whip (Component), source chosen by the server config
├── audio/     # ALSA or an RTSP camera → ffmpeg-whip (Component), source chosen by the server config
├── telemetry/ # System metrics, battery (INA219 over I2C)
├── chat/      # Chat messages → espeak-ng
├── command/   # Child processes, no shell
└── log/       # Timestamped, scoped logger (log.child('scope'))
```

## Key patterns

- **No framework**: manual DI in `main.ts`; services get a `log.child('<scope>')`, never `console.*`
- **Events**: services expose `Notifier`s (`socket.connected`, `stream.error`…), no global bus
- **State**: `StateService` keeps `desired` (set by actions, survives reconnections) apart from `actual`; anything that
  changes either calls `reconcile()`, never a direct wake/sleep. Hardware only runs while awake
- **Hardware that runs while awake** implements `Component` and is added to the list in `main.ts`: wake starts the list
  in order with the `RuntimeConfig`, sleep stops it all. A component's problems go to `HealthRegistry`
- **Hardware init**: `initGpio()` before any child process (see its comment), I2C through `openBattery()`; no
  hardware side effect at import time. Always open pins through `gpio-factory`, never import pigpio directly
- **Optional hardware**: missing hardware (no pigpio, no INA219) is a normal setup, logged as info, never an error;
  the server config decides what is used (`pins`, `ptz`, `audio`, `video`). The local config holds only what the server
  never stores: secrets and local sources (URLs the robot opens). The owner may set them from drivabot.com (an op the
  server relays as is, never stored nor logged) or locally (page, SD card file). Scripts writing it merge (`writeRobotConfig`)

- **Ops**: an action someone triggers on the robot (CLI, the local page, the owner on drivabot.com through the server's
  `op:run` relay, `src/remote/`) is an op of the
  registry (`lib/src/ops`, `defineOp`), implemented in `src/ops/` with `implement()`; entry points are built from
  the registry, never a hand-written command. Bash (`scripts/pi/*`) only bootstraps (install.sh, before Node) or
  updates (`drivabot update`, outside the release so it can roll a broken one back); it calls the Node CLI otherwise

## Conventions

- Files: `<domain>.service.ts` — one service per file
- Header: every `.ts` / `.mjs` file starts with `// DrivaBot - drivabot.com` (line 1, or line 2 under a shebang); no other generic header
- Server → robot events: `socket.handle(event, Schema, handler)` with the lib's zod schema, never a raw `on`
- Child processes: `CommandService.spawn(bin, args)`, never a shell: server values (URLs, devices) and secrets go
  through as plain arguments
- Pins: only the configured ones are driven; rest = their `defaultValue`, not 0
- Local page: every action is an op through the dispatcher, never its own logic; a write op restarts the app to apply
  it; only `readOnly` ops while the robot is paired (or its pairing unknown) unless its PIN unlocked this browser
  (`robot.pin.set`, hash in `DRIVABOT_HOME`); `maintenance` ops, and everything else, only for the session that took
  control of a maintenance window. Sessions are cookies bound to the client's IP; the hotspot's Wi-Fi setup goes to the first phone using it
- Fail-fast on a broken identity (`InvalidSignature`), pairing on an unknown one (`UnknownRobot`), fail-gracefully on
  hardware (return `null`, log, continue). No shared secret: the publish token comes from the server per connection
- Config is immutable once loaded — services read it, never write it

## Public pages

drivabot.com/docs and /build (and the landing) describe this repo: their sections name the files they rely on
(`@sync` comments in `../web/src`). After changing behavior a user sees (install, pairing, Wi-Fi, camera, controls,
updates, parts, dimensions, wiring), run `pnpm sync:check` in `../web` and update the pages it lists.
