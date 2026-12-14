#!/bin/bash
# The supervisor of a Docker robot, shipped in each release and started by the image's bootstrap.sh: what systemd is on
# a Pi. Restarts the app whenever it exits, on the release `current` points to then: `drivabot update` restarts the app
# by killing the pid in run/app.pid.
set -uo pipefail

HOME_DIR="${DRIVABOT_HOME:-/opt/drivabot}"
RUN="$HOME_DIR/run"
RESTART_DELAY_S=3
mkdir -p "$RUN"

app=0
stop() {
  [ "$app" -gt 0 ] && kill -TERM "$app" 2>/dev/null
  wait "$app" 2>/dev/null
  exit 0
}
trap stop TERM INT

while true; do
  echo "==> Starting $(basename "$(readlink -f "$HOME_DIR/current")")"
  # One log per run, also on the container's output: the updater reads a new release's failure from it.
  node --enable-source-maps "$HOME_DIR/current/main.js" > >(tee "$RUN/app.log") 2>&1 &
  app=$!
  echo "$app" > "$RUN/app.pid"
  wait "$app"
  echo "==> App exited ($?), restarting in ${RESTART_DELAY_S}s"
  # In the background: a docker stop during the delay is handled at once, not after it.
  sleep "$RESTART_DELAY_S" & wait $!
done
