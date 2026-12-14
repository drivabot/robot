// DrivaBot - drivabot.com
import { setTimeout as sleep } from 'timers/promises';
import { OpError, OpErrorCode, type OpOutput, type RobotPairOp } from '@drivabot/robot-lib';
import { writeEnrollKey } from '../setup/setup-file';
import { readPairingFile, type PairingFile } from './pairing-file';

type PairOutput = OpOutput<typeof RobotPairOp>;
type KeyResult = PairOutput['key'];

/** The app presents a key within a second or two; past this the server is slow or unreachable, the key stays. */
const KEY_WAIT_MS = 20_000;

/**
 * `drivabot pair [key]`, in any process (the CLI's included): reads the running app's pairing file. A key is written
 * where the app watches it, then the app's answer is awaited.
 */
export async function pair(key: string | undefined): Promise<PairOutput> {
  let state = readPairingFile();
  if (!key) return view(state, null);

  if (state?.paired) {
    throw new OpError(OpErrorCode.InvalidInput, `This robot is already added to an account${state.account ? `, as ${state.account.name}` : ''}`,
      'drivabot identity reset, then restart it, to add it to another account');
  }
  const since = Date.now();
  writeEnrollKey(key);
  if (!state?.online) return view(state, 'waiting');

  let result: KeyResult = 'waiting';
  while (Date.now() - since < KEY_WAIT_MS) {
    await sleep(500);
    state = readPairingFile();
    if (!state) break;
    const answer = state.lastKey && Date.parse(state.lastKey.at) >= since ? state.lastKey.result : null;
    if (answer === 'refused') { result = 'refused'; break; }
    if (answer === 'accepted' || state.paired) {
      result = 'accepted';
      // Its name comes with the reconnection that follows
      if (state.account) break;
    }
  }
  return view(state, result);
}

function view(state: PairingFile | null, key: KeyResult): PairOutput {
  return {
    next:        next(state, key),
    paired:      state?.paired ?? null,
    online:      state?.online ?? false,
    running:     Boolean(state),
    fingerprint: state?.fingerprint ?? null,
    code:        state?.paired ? null : state?.code ?? null,
    account:     state?.account ?? null,
    key,
  };
}

function next(state: PairingFile | null, key: KeyResult): string {
  if (key === 'refused') return 'Key refused (used, expired or revoked): make another on drivabot.com, or run drivabot pair for the code';
  if (!state) {
    return key ? 'The robot app is not running: the key is presented when it starts (drivabot status, drivabot logs)'
      : 'The robot app is not running: drivabot status, drivabot logs';
  }
  if (state.paired && state.account) return `Added to an account as ${state.account.name}: ${state.account.url}`;
  if (state.paired || key === 'accepted') return 'Added to the account of the key';
  if (key === 'waiting') return 'Key saved: presented as soon as the robot reaches the server (drivabot logs)';
  if (state.code) {
    return `Open ${state.code.url}, or enter ${state.code.code} on drivabot.com (Robots → Add a robot). `
      + `Valid until ${new Date(state.code.expiresAt).toLocaleTimeString()}, renewed while the robot stays online`;
  }
  return 'Not connected to the server yet: check its network (drivabot logs)';
}
