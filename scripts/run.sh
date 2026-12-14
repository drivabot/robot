#!/bin/bash
# Run directly ON the Pi.
# Usage: SERVER_URL=http://... [IDENTITY_KEY=...] bash scripts/run.sh (no key: generated once, then paired by code)
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROBOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && source "$NVM_DIR/nvm.sh"

NODE_BIN="$(which node)"

exec sudo -E SERVER_URL="$SERVER_URL" \
  "$NODE_BIN" --enable-source-maps --max-semi-space-size=2 --max-old-space-size=128 "$ROBOT_DIR/dist/main.js"
