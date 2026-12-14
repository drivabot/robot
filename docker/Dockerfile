# syntax=docker/dockerfile:1
# Two uses, one ffmpeg recipe:
#   --target ffmpeg-bin   the ffmpeg-whip binary alone, for a Pi: attached to each release (release-robot.yml), or
#                         ffmpeg/build.sh then pnpm deploy:ffmpeg to try a patch on a dev Pi
#   (default) robot       the robot without a Pi (IP camera, no GPIO), built on its host by docker-compose.yml.
#                         Only the runtime: the app is a release that bootstrap.sh installs into the /opt/drivabot
#                         volume, updated from drivabot.com like on a Pi.

FROM debian:bookworm AS ffmpeg-build

RUN apt-get update && apt-get install -y \
    build-essential git pkg-config nasm \
    libssl-dev libx264-dev libopus-dev libasound2-dev \
    && rm -rf /var/lib/apt/lists/*

# A release tag, not master: two builds months apart must give the same binary. At least n8.1: before it the WHIP
# offer always bundles two streams (`BUNDLE 0 1`), refused by MediaMTX when only the video is sent.
RUN git clone --depth=1 --branch n9.1 https://git.ffmpeg.org/ffmpeg.git /ffmpeg
WORKDIR /ffmpeg
COPY ffmpeg/patches /patches
RUN git apply /patches/*.patch

# The image's arch, not uname's: a 32-bit ARM image built on a 64-bit host reports aarch64, and configure then picked
# the 64-bit assembly (configure takes Debian's names: armhf, arm64, amd64).
RUN ./configure \
    --arch="$(dpkg --print-architecture)" \
    --prefix=/usr/local \
    --enable-openssl \
    --enable-version3 \
    --enable-libx264 \
    --enable-libopus \
    --enable-alsa \
    --enable-gpl \
    --disable-debug \
    --disable-doc \
    --disable-ffplay \
    --disable-ffprobe \
  && make -j$(nproc)

FROM scratch AS ffmpeg-bin
COPY --from=ffmpeg-build /ffmpeg/ffmpeg /ffmpeg

# The Node version install.sh puts on a Pi.
FROM node:22.22.2-bookworm-slim AS robot
# procps: the app's pkill of leftover publishers. The libraries: what ffmpeg-whip links against.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl procps libssl3 libx264-164 libopus0 libasound2 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=ffmpeg-build /ffmpeg/ffmpeg /usr/local/bin/ffmpeg-whip
COPY --chmod=755 docker/bootstrap.sh /usr/local/bin/drivabot-bootstrap
# Read by the app (src/runtime.ts, src/update/update-files.ts) and the drivabot CLI.
ENV DRIVABOT_RUNTIME=docker \
    DRIVABOT_HOME=/opt/drivabot \
    DRIVABOT_NODE_BIN=/usr/local/bin \
    DRIVABOT_CLI=/opt/drivabot/current/drivabot
VOLUME /opt/drivabot
ENTRYPOINT ["drivabot-bootstrap"]
