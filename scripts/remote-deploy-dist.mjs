#!/usr/bin/env node
// DrivaBot - drivabot.com
// Run FROM dev machine. Switches the Pi to dev mode (pi-mode.mjs), syncs dist/ and restarts drivabot-dev.
// Skips gracefully if Pi is offline.
// Usage: node scripts/remote-deploy-dist.mjs  (or: pnpm deploy:dist)
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isPiOnline, ssh, scp, syncDir, remote, writeRobotConfig, ROBOT_DIR, PI_DIR } from './pi.mjs';
import { enterDevMode } from './pi-mode.mjs';

if (!(await isPiOnline())) {
  console.log('==> Pi offline, skipping deploy.');
  process.exit(0);
}

console.log('==> Stopping app on Pi...');
await enterDevMode();

const hasNodeModules = await ssh(`[ -d ${PI_DIR}/node_modules ]`, { silent: true })
  .then(() => true)
  .catch(() => false);
// The dependencies installed last, by the hash of the files they come from: a dependency added since gets installed.
const depsHash = createHash('sha256')
  .update(readFileSync(join(ROBOT_DIR, 'package.json'))).update(readFileSync(join(ROBOT_DIR, 'pnpm-lock.yaml')))
  .update(readFileSync(join(ROBOT_DIR, 'lib', 'package.json')));
for (const file of readdirSync(join(ROBOT_DIR, 'patches'))) depsHash.update(readFileSync(join(ROBOT_DIR, 'patches', file)));
const depsDigest = depsHash.digest('hex');
const installedHash = hasNodeModules
  ? (await ssh(`cat ${PI_DIR}/.deps-hash 2>/dev/null || true`, { capture: true }).catch(() => '')).trim()
  : '';

if (!hasNodeModules || installedHash !== depsDigest) {
  console.log(hasNodeModules ? '==> Dependencies changed: syncing package files...' : '==> First deploy: syncing package files...');
  await scp([
    join(ROBOT_DIR, 'package.json'),
    join(ROBOT_DIR, 'pnpm-lock.yaml'),
    join(ROBOT_DIR, 'pnpm-workspace.yaml'),
    remote(`${PI_DIR}/`),
  ]);
  await ssh(`mkdir -p ${PI_DIR}/lib ${PI_DIR}/patches`);
  await scp([join(ROBOT_DIR, 'lib', 'package.json'), remote(`${PI_DIR}/lib/`)]);
  await scp([...readdirSync(join(ROBOT_DIR, 'patches')).map((file) => join(ROBOT_DIR, 'patches', file)), remote(`${PI_DIR}/patches/`)]);

  console.log('==> Installing dependencies on Pi...');
  await ssh(
    `export NVM_DIR=$HOME/.nvm; [ -s $NVM_DIR/nvm.sh ] && source $NVM_DIR/nvm.sh; export PATH=$HOME/.local/share/pnpm:$PATH; cd ${PI_DIR} && pnpm install --frozen-lockfile && npm rebuild pigpio i2c-bus --prefix .`,
  );
  await ssh(`tee ${PI_DIR}/.deps-hash > /dev/null`, { input: depsDigest });
}

console.log('==> Syncing lib/dist/...');
await syncDir(join(ROBOT_DIR, 'lib', 'dist'), `${PI_DIR}/lib/dist`);

console.log('==> Syncing dist/...');
await syncDir(join(ROBOT_DIR, 'dist'), `${PI_DIR}/dist`);

console.log('==> Waiting for port 8888 to clear...');
await ssh("sudo fuser -k 8888/tcp 2>/dev/null || true; while sudo ss -tlnp | grep -q ':8888'; do sleep 0.2; done").catch(() => {});

const { IDENTITY_KEY, SERVER_URL } = process.env;
if (IDENTITY_KEY && SERVER_URL) {
  // The dev service's own config (DRIVABOT_CONFIG_PATH): /boot stays the release's.
  console.log(`==> Writing ${PI_DIR}/drivabot.config.json (${SERVER_URL})...`);
  await writeRobotConfig(`${PI_DIR}/drivabot.config.json`, { identityKey: IDENTITY_KEY, serverUrl: SERVER_URL });
}

console.log('==> Starting app on Pi...');
await ssh('sudo systemctl start drivabot-dev');

console.log('==> Done.');
