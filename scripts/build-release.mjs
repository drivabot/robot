#!/usr/bin/env node
// DrivaBot - drivabot.com
// Builds a release archive: one bundled main.js (robot-lib, socket.io-client inside), and only the native modules
// left for the Pi to install (they compile for its CPU). The archive is what `drivabot update` installs.
// Usage: node scripts/build-release.mjs <version>   (lib built first: pnpm --filter @drivabot/robot-lib build)
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RELEASE_VERSION_RE, ROBOT_PROTOCOL } from '@drivabot/robot-lib';
import { ROBOT_DIR, SCRIPTS_DIR } from './paths.mjs';

const version = process.argv[2];
if (!RELEASE_VERSION_RE.test(version ?? '')) {
  console.error('Usage: node scripts/build-release.mjs <x.y.z>');
  process.exit(1);
}
// The web shows `MIN_ROBOT_VERSION` (protocol.0.0): a protocol bump ships as a new major (`BREAKING:` line), never 1.x.
if (Number(version.split('.')[0]) !== ROBOT_PROTOCOL) {
  console.error(`Robot ${version}: its major must be the protocol level (${ROBOT_PROTOCOL}). A protocol bump needs a BREAKING: commit.`);
  process.exit(1);
}

const OUT = join(ROBOT_DIR, 'release');
const STAGE = join(OUT, 'robot');
rmSync(OUT, { recursive: true, force: true });
mkdirSync(STAGE, { recursive: true });

const pkg = JSON.parse(readFileSync(join(ROBOT_DIR, 'package.json'), 'utf-8'));
const native = pkg.optionalDependencies;

console.log(`==> Bundling robot ${version}`);
// main.js: the app. cli.js: the Node CLI scripts/pi/drivabot hands the registry's ops to (install.sh fetches it alone).
for (const [entry, out] of [[join('src', 'main.ts'), 'main.js'], [join('src', 'cli', 'main.ts'), 'cli.js']]) {
  await build({
    entryPoints: [join(ROBOT_DIR, entry)],
    outfile: join(STAGE, out),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    sourcemap: true,
    external: Object.keys(native),
    define: { __DRIVABOT_VERSION__: JSON.stringify(version) },
    logLevel: 'warning',
  });
}

// Optional: a module that fails to compile (no pigpio lib) leaves the robot on its mock / fail-graceful paths.
writeFileSync(join(STAGE, 'package.json'), `${JSON.stringify({
  name: '@drivabot/robot', version, private: true, optionalDependencies: native,
}, null, 2)}\n`);
// Executable in the archive: Docker runs both from the release itself (a Pi's install copies the CLI with its mode).
for (const [from, to] of [[join(SCRIPTS_DIR, 'pi', 'drivabot'), 'drivabot'], [join(SCRIPTS_DIR, 'docker', 'docker-entrypoint.sh'), 'docker-entrypoint.sh']]) {
  copyFileSync(from, join(STAGE, to));
  chmodSync(join(STAGE, to), 0o755);
}

console.log('==> Packing');
// Relative paths: GNU tar reads `C:` in an absolute Windows path as a remote host.
execFileSync('tar', ['-czf', 'robot.tar.gz', '-C', 'robot', '.'], { cwd: OUT, stdio: 'inherit' });
copyFileSync(join(SCRIPTS_DIR, 'pi', 'install.sh'), join(OUT, 'install.sh'));
copyFileSync(join(SCRIPTS_DIR, 'pi', 'drivabot'), join(OUT, 'drivabot'));
copyFileSync(join(STAGE, 'cli.js'), join(OUT, 'cli.js'));

// The image a Docker robot builds comes from this release's tag: later Dockerfile changes reach it with a newer compose.
const COMPOSE_REF = 'robot.git#main';
const compose = readFileSync(join(ROBOT_DIR, 'lib', 'docker-compose.yml'), 'utf-8');
if (!compose.includes(COMPOSE_REF)) throw new Error(`lib/docker-compose.yml: ${COMPOSE_REF} not found, cannot pin the build`);
writeFileSync(join(OUT, 'docker-compose.yml'), compose.replace(COMPOSE_REF, `robot.git#robot@${version}`));
console.log(`==> release/robot.tar.gz, release/install.sh, release/drivabot, release/cli.js, release/docker-compose.yml (${version})`);
