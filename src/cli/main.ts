// DrivaBot - drivabot.com
// The robot's Node CLI (cli.js in a release): `scripts/pi/drivabot` hands it every command it doesn't run itself.
import { OPS, OpDispatcher } from '@drivabot/robot-lib';
import { ROBOT_OP_HANDLERS } from '../ops/robot-ops';
import { runCli } from './cli';

const dispatcher = new OpDispatcher(ROBOT_OP_HANDLERS);
const missing = dispatcher.missing(OPS.filter((op) => op.runsOn === 'robot'));
if (missing.length > 0) throw new Error(`Robot ops without a handler: ${missing.join(', ')}`);

void runCli(process.argv.slice(2), dispatcher, { bin: 'drivabot', prefix: 'robot.' }).then((code) => { process.exitCode = code; });
