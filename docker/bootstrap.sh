#!/bin/bash
# The image's entrypoint, kept minimal on purpose: what changes ships in the releases, not in the image. Installs a
# release into the volume on the first start, or when DRIVABOT_VERSION changed, then hands over to that release's
# docker-entrypoint.sh (the supervisor).
set -euo pipefail

REPO="${DRIVABOT_REPO:-drivabot/robot}"
HOME_DIR="${DRIVABOT_HOME:-/opt/drivabot}"
VERSION="${DRIVABOT_VERSION:-}"
# A mirror (or a local server, to test the image), as for the CLI.
RELEASE_BASE="${DRIVABOT_RELEASE_BASE:-https://github.com/$REPO/releases/download}"

INSTALLED=""
[ -f "$HOME_DIR/current/main.js" ] && INSTALLED="$(basename "$(readlink -f "$HOME_DIR/current")")"
# DRIVABOT_VERSION is installed once per change, not on every start: the server's updates since then survive a restart.
REQUESTED_FILE="$HOME_DIR/requested-version"
REQUESTED="$(cat "$REQUESTED_FILE" 2>/dev/null || true)"

if [ -z "$INSTALLED" ] || { [ -n "$VERSION" ] && [ "$VERSION" != "$REQUESTED" ] && [ "$VERSION" != "$INSTALLED" ]; }; then
  echo "==> Installing ${VERSION:-the latest ${DRIVABOT_CHANNEL:-prd} release} into $HOME_DIR (installed: ${INSTALLED:-none})"
  if [ -n "$VERSION" ]; then url="$RELEASE_BASE/robot%40${VERSION//+/%2B}/drivabot"
  else url="https://github.com/$REPO/releases/latest/download/drivabot"; fi
  curl -fsSL "$url" -o /tmp/drivabot
  bash /tmp/drivabot install $VERSION
fi
if [ -n "$VERSION" ]; then echo "$VERSION" > "$REQUESTED_FILE"; fi

[ -f "$HOME_DIR/current/docker-entrypoint.sh" ] \
  || { echo "bootstrap: release $(basename "$(readlink -f "$HOME_DIR/current")") predates Docker support" >&2; exit 1; }
exec bash "$HOME_DIR/current/docker-entrypoint.sh"
