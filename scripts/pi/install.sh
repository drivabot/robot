#!/bin/bash
# Installs the DrivaBot robot on a Raspberry Pi (run ON the Pi, as root); once started, it shows a code to add it to
# an account (drivabot logs). Run again to repair an install, the robot's identity and config kept:
#   curl -fsSL https://github.com/drivabot/robot/releases/latest/download/install.sh | sudo bash
# Options: --server <url> (written to the config; the robot defaults to https://api.drivabot.com), --version <x.y.z> (default: the latest release),
# --channel prd|stg|dev (the releases its updates follow, as a server of that env offers them: kept on a repair; default prd),
# --key <dbk_…> (an enrollment key from drivabot.com: the robot joins that account on its first start, no code to read):
#   curl -fsSL …/install.sh | sudo bash -s -- --server https://api.drivabot.com --key dbk_…
set -euo pipefail

REPO="${DRIVABOT_REPO:-drivabot/robot}"
HOME_DIR=/opt/drivabot
NODE_VERSION=22.22.2
SERVER=""
VERSION=""
CHANNEL=""
KEY=""

die()  { echo "install: $*" >&2; exit 1; }
step() { echo "==> $*"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --server)  SERVER="${2:-}";  shift 2 ;;
    --version) VERSION="${2:-}"; shift 2 ;;
    --channel) CHANNEL="${2:-}"; shift 2 ;;
    --key)     KEY="${2:-}";     shift 2 ;;
    *) die "unknown option: $1" ;;
  esac
done

[ "$(id -u)" = 0 ] || die "run as root (… | sudo bash)"
# The same check as robot-lib's ENROLL_KEY_RE: a typo fails here, not silently on the first start.
[ -z "$KEY" ] || [[ "$KEY" =~ ^dbk_[A-Za-z0-9_-]{43}$ ]] || die "--key: dbk_ and 43 characters, as drivabot.com shows it"
case "$CHANNEL" in ""|prd|stg|dev) ;; *) die "--channel: prd, stg or dev" ;; esac

asset_url() { # <file>: an asset of --version's release, or of the latest one
  if [ -n "$VERSION" ]; then echo "https://github.com/$REPO/releases/download/robot%40${VERSION//+/%2B}/$1"
  else echo "https://github.com/$REPO/releases/latest/download/$1"; fi
}

case "$(uname -m)" in
  aarch64) ARCH=arm64 ;;
  armv7l)  ARCH=armv7l ;;
  x86_64)  ARCH=x64 ;;
  *) die "unsupported CPU $(uname -m): Node $NODE_VERSION needs a 64-bit Pi or an ARMv7 one (Pi 2 and later)" ;;
esac

step "[1/5] System packages"
# No debconf prompts (and none of its "unable to initialize frontend" noise): nobody answers them over a pipe.
export DEBIAN_FRONTEND=noninteractive
# On a first boot (cloud-init), the system's own apt run holds the lock for a while: wait for it rather than fail.
APT=(apt-get -o DPkg::Lock::Timeout=600)
"${APT[@]}" update -qq
# ffmpeg: Debian's, for the test pattern's drawtext and the libraries our ffmpeg-whip (installed by `drivabot update`
# from the release) links against.
"${APT[@]}" install -y -qq curl ca-certificates xz-utils build-essential python3 ffmpeg espeak-ng
# The GPIO library pigpio (the npm module) builds on; missing from some images, the robot then runs without GPIO.
"${APT[@]}" install -y -qq pigpio || echo "    pigpio not available: GPIO disabled"

# Memory (a Pi 3A+ has 416 MB): a swap compressed in RAM, used before the SD card's swap file, which stalled everything
# for seconds (the camera took 16 s to start, the controls froze). lz4: the fastest on a Pi's CPU.
"${APT[@]}" install -y -qq zram-tools || echo "    zram-tools not available: swap on the SD card only"
if [ -f /etc/default/zramswap ]; then
  sed -i -E 's/^#?\s*ALGO=.*/ALGO=lz4/; s/^#?\s*PERCENT=.*/PERCENT=50/; s/^#?\s*PRIORITY=.*/PRIORITY=100/' /etc/default/zramswap
  systemctl restart zramswap || echo "    zram swap not started"
fi
# The video publisher's UDP send buffer (its -ts_buffer_size): the kernel caps it at 208 KB, ~0.3 s of video, which the
# burst queued while WHIP connects overflowed on a slow Wi-Fi. Beyond it, ffmpeg drops packets (our patch 0003).
echo 'net.core.wmem_max = 524288' > /etc/sysctl.d/90-drivabot.conf
sysctl -q -p /etc/sysctl.d/90-drivabot.conf || echo "    UDP send buffer cap not raised"
# The journal kept on the SD card, capped: a robot that froze or lost its power says why after its reboot
# (journalctl -b -1); in RAM only, as on Raspberry Pi OS, it was gone.
mkdir -p /etc/systemd/journald.conf.d /var/log/journal
printf '[Journal]\nStorage=persistent\nSystemMaxUse=50M\n' > /etc/systemd/journald.conf.d/90-drivabot.conf
systemctl restart systemd-journald || echo "    journal not kept on the SD card"
# On such boards, the camera's reserved memory (CMA) cut from 256 MB to 96: the robot has no screen, the camera and
# its encoder use ~40 MB, and the rest had to be emptied (through the swap) each time the camera started.
BOOT_CONFIG=/boot/firmware/config.txt
[ -f "$BOOT_CONFIG" ] || BOOT_CONFIG=/boot/config.txt
REBOOT_NEEDED=""
if [ -f "$BOOT_CONFIG" ] && [ "$(awk '/^MemTotal/ {print $2}' /proc/meminfo)" -lt 600000 ] \
  && grep -qx 'dtoverlay=vc4-kms-v3d' "$BOOT_CONFIG"; then
  sed -i 's/^dtoverlay=vc4-kms-v3d$/dtoverlay=vc4-kms-v3d,cma-96/' "$BOOT_CONFIG"
  REBOOT_NEEDED=1
  echo "    Camera memory set to 96 MB (applied on the next reboot)"
fi

step "[2/5] Node.js $NODE_VERSION"
if [ "$("$HOME_DIR/node/bin/node" --version 2>/dev/null || true)" != "v$NODE_VERSION" ]; then
  rm -rf "$HOME_DIR/node" && mkdir -p "$HOME_DIR/node"
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-$ARCH.tar.xz" \
    | tar -xJ -C "$HOME_DIR/node" --strip-components=1
fi

step "[3/5] Config"
if [ -n "$CHANNEL" ]; then
  # Where `drivabot channel` keeps it: every update without a version follows it.
  mkdir -p "$HOME_DIR" && echo "$CHANNEL" > "$HOME_DIR/channel"
  echo "    Channel $CHANNEL"
fi
if [ -z "$VERSION" ] && [ "$(cat "$HOME_DIR/channel" 2>/dev/null || echo prd)" != prd ]; then
  # The latest release's CLI picks the channel's newest one, which every asset below then comes from.
  CHANNEL_CLI="$(mktemp)"
  curl -fsSL "$(asset_url drivabot)" -o "$CHANNEL_CLI"
  VERSION="$(bash "$CHANNEL_CLI" latest)" || die "no release for channel $(cat "$HOME_DIR/channel") (or the latest release predates channels: --version <x.y.z>)"
  rm -f "$CHANNEL_CLI"
  echo "    Release $VERSION"
fi
if [ -n "$SERVER" ]; then
  # The release's Node CLI writes it (`drivabot config set`): one implementation of where the file goes and how it merges.
  # No release is installed yet: the CLI is fetched on its own.
  NODE_CLI="$(mktemp)"
  trap 'rm -f "$NODE_CLI"' EXIT
  curl -fsSL "$(asset_url cli.js)" -o "$NODE_CLI" || die "no cli.js in that release: a version older than the Node CLI"
  "$HOME_DIR/node/bin/node" "$NODE_CLI" config set --server-url "$SERVER" | sed 's/^/    /'
else
  echo "    Kept (a fresh install connects to https://api.drivabot.com; --server <url> for another one)"
fi
if [ -n "$KEY" ]; then
  # Where the app reads it (src/setup/setup-file.ts): presented on its first connection, removed once answered.
  mkdir -p "$HOME_DIR"
  (umask 077 && printf '%s\n' "$KEY" > "$HOME_DIR/enroll-key")
  echo "    Enrollment key saved: the robot joins its account on its first start"
fi

step "[4/5] drivabot command and service"
curl -fsSL "$(asset_url drivabot)" -o /usr/local/bin/drivabot
chmod 755 /usr/local/bin/drivabot

# A small young generation (2 MB, 16 by default) and a capped heap: the app grew to ~95 MB on a 416 MB Pi 3A+, where
# the camera then waited seconds on the memory freed for it.
NODE_FLAGS="--enable-source-maps --max-semi-space-size=2 --max-old-space-size=128"
cat > /etc/systemd/system/drivabot.service <<EOF
[Unit]
Description=DrivaBot Robot
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=root
ExecStart=$HOME_DIR/node/bin/node $NODE_FLAGS $HOME_DIR/current/main.js
Restart=always
RestartSec=5
# Above the app's own 8 s shutdown timeout: a hang costs 15 s, not systemd's default 90.
TimeoutStopSec=15
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable -q drivabot

step "[5/5] Robot release"
/usr/local/bin/drivabot update $VERSION

echo ""
echo "==> Installed: DrivaBot robot $(/usr/local/bin/drivabot version)"
if [ -n "$KEY" ]; then echo "    Joining the account of its key: sudo drivabot pair says when it is done"
else echo "    Add it to your account: sudo drivabot pair (its code and link)"; fi
echo "    Logs:   drivabot logs"
echo "    Update: sudo drivabot update (automatic when allowed on drivabot.com)"
[ -z "$REBOOT_NEEDED" ] || echo "    Reboot once to apply the camera's memory setting: sudo reboot"
