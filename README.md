# DrivaBot Robot

Drive your robot from any browser: live video, sound and real-time control. **[drivabot.com](https://drivabot.com)**

Install this app on the machine next to your robot, add it to your account on drivabot.com with the code it shows, and
anyone you invite can drive it.

## Install

Nothing to copy: on its first start the robot creates its own identity (a key that never leaves it) and shows a code
and a link in its logs. Open the link, or enter the code on [drivabot.com](https://drivabot.com) (Robots → Add a robot):
it comes online at once.

### Raspberry Pi

For a robot with motors, servos or lights (GPIO) and the Pi camera. Either way, the robot installs under
`/opt/drivabot`, starts on boot, shows up on drivabot.com and [updates by itself](#updates).

#### When flashing the card

Flash Raspberry Pi OS with [Raspberry Pi Imager](https://www.raspberrypi.com/software/) (set its Wi-Fi there), then, on
the card's boot partition, add to the end of `user-data` the line drivabot.com gives (**Robots → Add a robot → Nothing
installed yet**), your enrollment key in it:

```yaml
runcmd:
  - curl -fsSL https://github.com/drivabot/robot/releases/latest/download/install.sh | bash -s -- --key dbk_…
```

The Pi installs the robot on its first boot (a few minutes) and joins your account. Without `--key`, add it to your
account afterwards, either:

- **Give it a key** (no code to read, works on any network, an office's included): on drivabot.com, **Robots → Add a
  robot → DrivaBot is installed** gives `sudo drivabot pair dbk_…` to run over SSH. **Enrollment keys** (the key icon next
  to Add a robot) makes keys for several robots, with the expiry you choose, and revokes them; its **SD card** way
  downloads `drivabot-setup.json` to copy to the card's boot partition: the robot joins your account on its next start,
  then deletes the file (the file may also carry `wifi`, `rtspUrl`, `onvif`, applied the same way).
- **Its code**: `drivabot pair` over SSH, or its page, `http://drivabot.local` from a device on the same network (which
  lists the other robots there, and links straight to drivabot.com); enter it on drivabot.com.

The page also sets up the camera and the Wi-Fi. Once the robot is paired it is read-only, unless its owner set a PIN on
drivabot.com (the robot's Network tab, which also sets the Wi-Fi from anywhere; the camera is on its Hardware tab):
typed on the page, it unlocks it for 30 minutes, also through the robot's hotspot.

#### On a running Pi

```bash
curl -fsSL https://github.com/drivabot/robot/releases/latest/download/install.sh | sudo bash
# or, as drivabot.com gives it (Add a robot → Raspberry Pi OS, no DrivaBot): joins your account at once
curl -fsSL https://github.com/drivabot/robot/releases/latest/download/install.sh | sudo bash -s -- --key dbk_…
```

`--server <url>` for a server other than drivabot.com's. Run it again to repair an install: the robot keeps its identity and config. Lost or given away? **Revoke** its identity
on drivabot.com (the robot's General tab): it disconnects and shows a new code to pair it again.

Moved away from its Wi-Fi, or the Wi-Fi changed? A minute after boot without a network, the robot opens its own open
network, `drivabot-XXXX`: join it from a phone, its page opens on its own and lists the networks to choose from; the Pi
then joins yours. Through that hotspot only the Wi-Fi can be set, for 15 minutes after it starts (restart the Pi to
reopen it), or anything with the page's PIN; unused, it steps aside every 5 minutes to try the known networks again. (A first install needs the
Wi-Fi set in Raspberry Pi Imager: the robot isn't there yet to open its hotspot.)

The Pi does not join a WPA3-only network (SAE, OWE): set the router to WPA2/WPA3, it joins in WPA2. A scan gives each
network's security and marks those it cannot join (WPA3 only, WPA Enterprise, WEP); from the setup hotspot, adding
one is refused.

With several Wi-Fi networks saved, **Switch Wi-Fi automatically** (the robot's Network tab on drivabot.com, both off
by default) moves it to a saved network at least 20 points stronger when its own is below 40 %: only while nobody can
drive (a scan and a switch cut the link for seconds), at the moments turned on, **when the link is lost** (for 5 s)
and **while asleep** (every 2 minutes), 5 minutes at least between two moves. Another access point of the same network
counts too unless **Same network too** is off (the router's other band, a mesh node): Raspberry Pi OS turns the Wi-Fi
chip's own roaming off, so it holds on to a weak one. The same tab shows the network it is on, and **Connect** moves it to another saved one at once:
back to the one it left when it does not reach drivabot.com from the new one within a minute. Its arrows set the order
the robot tries its saved networks in at boot or after a drop (NetworkManager's priorities), the connection in use kept.

| On the Pi | |
|---|---|
| `sudo drivabot pair` / `pair dbk_…` | Its code and link to add it to an account (or the account it is in); with a key from drivabot.com, joins that account at once |
| `drivabot status` / `logs` / `version` | Service and robot status (config, identity, last connection), live logs, installed version |
| `sudo drivabot update [x.y.z]` | Install a release now, without waiting for the automatic update |
| `sudo drivabot channel [prd\|stg\|dev]` | The releases a plain `update` follows: `prd` (default), `stg` (its release candidates too), `dev` (any build); `install.sh --channel` sets it at install, `DRIVABOT_CHANNEL` on a Docker robot. The server's own automatic updates follow its env's |
| `drivabot config get` / `camera get` / `wifi list` / `pin get` | The local config as it stands, or one part of it (camera passwords masked, Wi-Fi networks by name), also readable from drivabot.com on request |
| `sudo drivabot config set --rtsp-url … --onvif …` | Change the local config (applied on the next start) |
| `sudo drivabot commands set --name temp --command "vcgencmd measure_temp"` / `commands list` | A command a terminal video source may run (through the shell; empty `--command` removes it). Set on the robot only, never from drivabot.com, which sees its name alone |
| `sudo drivabot wifi scan` / `wifi add --ssid … --password …` / `wifi remove --name …` / `wifi move --name … --position …` | Networks in range, add one (joined when in range), forget a saved one (never the one in use), set the order it tries them in |
| `drivabot help` / `drivabot <command> --help` | Every command and its options; `--json` on any of them for scripts |

#### Maintenance

Takes a paired robot back without its account: its page then offers everything again, a new identity (to pair it
again) and a factory reset included. Like WPS, a trigger opens a 2 minute window: the first device to press **Take
control** on the page gets it, the others stay read-only, until it leaves (or 30 minutes without using the page). The
triggers prove someone is at the robot:

- **Jumper**: GPIO 16 to GND, header pins 36 and 34 (the board's edge row, 3rd and 4th from the USB ports' end): in place at
  boot, or held 3 s while running (a screwdriver's tip will do). Left in place it opens nothing more until it is removed
  and held again, but it opens a window at every start: the page and drivabot.com remind you to remove it.
- **SD card**: an empty file named `drivabot-maintenance` next to `drivabot.config.json`, removed once read.

```
 inner row       31 33 35 37 39
 board's edge    32 34 36 38 40     <- end of the header next to the USB ports
                    GND GPIO 16
```

GPIO 16 is never driven, whatever the robot's config; it stays clear of I2S sound HATs (GPIO 18-21) and hardware PWM.
A HAT that uses it: `sudo drivabot config set --maintenance-jumper off`.

### Docker

For an IP camera alone (video, sound, pan / tilt / zoom; no GPIO), from any Linux machine: a NAS, a server, the
Frigate box.

Get the [`docker-compose.yml`](lib/docker-compose.yml) of the latest release:

```bash
curl -fsSLO https://github.com/drivabot/robot/releases/latest/download/docker-compose.yml
echo "DRIVABOT_ENROLL_KEY=dbk_…" > .env   # optional: your key from drivabot.com (Add a robot → Docker), it joins your account
echo "ONVIF_URL=http://user:password@host:port" >> .env   # optional: your camera (see IP camera), or later from drivabot.com
docker compose up -d --build    # the first build takes a few minutes
docker compose exec robot /opt/drivabot/current/drivabot pair   # its link and code (or its page: http://<this machine>:4320)
```

Follow the link (or enter the code on drivabot.com, **Robots → Add a robot**): the robot is paired and connects at
once. Its identity is a key generated in the `drivabot` volume: `docker compose down && up` keeps it paired, deleting
the volume pairs it again. Several robots to set up? Give each the same reusable enrollment key from drivabot.com,
`DRIVABOT_ENROLL_KEY=dbk_…` in its `.env`: each joins your account on its first start, named after its fingerprint. To set the identity
yourself, give a 64-hex-character `IDENTITY_KEY`; the robot then pairs once with that key like any other.

The robot [updates by itself](#updates) like a Pi, the container keeps running. Logs:
`docker compose exec robot /opt/drivabot/current/drivabot logs`. [Maintenance](#maintenance): `MAINTENANCE: "1"` in the
compose file (no jumper in a container).

## IP camera

Tell the robot where the camera is, then pick **RTSP** as the video and / or audio source in the robot's settings on
drivabot.com.

On a Pi: `sudo drivabot config set --onvif … --rtsp-url …`, or edit `drivabot.config.json` (`/boot`, or the SD card's
boot partition from a PC).

| | Pi: `drivabot.config.json` | Docker: `.env` |
|---|---|---|
| ONVIF camera: stream + pan / tilt / zoom | `"onvif": "http://user:password@host:port"` | `ONVIF_URL` |
| Stream only: a camera without ONVIF, a Frigate / go2rtc restream | `"rtspUrl": "rtsp://user:password@host:554/stream"` | `RTSP_URL` |

Set both to stream from a restream and keep pan / tilt / zoom. The credentials stay on the robot, never on
drivabot.com.

## Updates

drivabot.com keeps the robot up to date by itself while it sleeps, or right away with **Update now**. If a new version
never connects, the robot goes back to the previous one and you are notified. Turn automatic updates off in the
robot's settings.

## Development

The Pi to deploy to goes in this repo's `scripts/.env` (`PI_USER`, `PI_HOST`, `PI_DIR`). The scripts use your own SSH key
(`~/.ssh` or an agent) once it is in the Pi's `authorized_keys`, or a dedicated key that `pnpm setup:ssh-key` installs
(asks its password once). Then, from the `workspace` repo:

| Command | |
|---|---|
| `pnpm dev:robot:remote [dev\|stg\|prd]` | Build on save and run it on the Pi, against your local server or that env |
| `pnpm pi:release [dev\|stg\|prd]` | Put the Pi back on its installed release |
| `pnpm pi:mode` | Show whether the Pi runs the dev build or the release |
| `porlocal run robot` | A mock robot (no hardware, no video) on the local server |

Releases (maintainers), from the `workspace` repo, as server and web deploy: `pnpm ci-scripts release robot dev` (any
pushed branch: `robot@x.y.z-<branch>+DD.HHmm`, the last one kept), `stg` (main as `robot@x.y.z-rc.N`), `prd` (promotes
the latest rc to `robot@x.y.z`). Each tags and publishes a GitHub release (a pre-release on dev and stg), to which CI
attaches `robot.tar.gz`, `install.sh`, the `drivabot` CLI and its Node part `cli.js`. A server offers its robots its own
env's channel (`ROBOT_RELEASE_CHANNEL`, else its `APP_ENV`): on dev, whatever was published last.

## Contributing

Pull requests are not accepted for now. Bugs, ideas and improvements are welcome as issues; you're free to fork and
adapt the robot app under the MIT license.
