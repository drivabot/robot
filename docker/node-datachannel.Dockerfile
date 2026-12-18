# node-datachannel's native module for a 32-bit Pi (armv7l), the one CPU its npm package ships no build for: built
# here under QEMU (node-datachannel.yml), attached to each robot release, put in place by `drivabot update`.
# OpenSSL linked in statically (node-datachannel's CMakeLists): nothing more to install on the Pi.
# Usage: docker buildx build --platform linux/arm/v7 -f docker/node-datachannel.Dockerfile \
#          --build-arg NDC_VERSION=<package.json's> --target bin --output type=local,dest=out .
ARG NODE_VERSION=22.22.2

FROM node:${NODE_VERSION}-bookworm AS build
ARG NDC_VERSION
RUN apt-get update && apt-get install -y --no-install-recommends cmake g++ make git libssl-dev python3 ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /build
# Its published sources, at the version the release's package.json pins: the JS npm installs on the Pi matches it.
RUN npm pack "node-datachannel@${NDC_VERSION}" --silent && tar -xzf node-datachannel-*.tgz
WORKDIR /build/package
RUN npm install --ignore-scripts --no-audit --no-fund --loglevel=error && npx cmake-js build

FROM scratch AS bin
COPY --from=build /build/package/build/Release/node_datachannel.node /node_datachannel.node
