// DrivaBot - drivabot.com
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { DRIVABOT_HOME } from '../update/update-files';

/**
 * The commands a terminal video source may run, by name: written on the robot only (`robot.commands.set`, a
 * maintenance op), read when a source starts. Off the SD card's FAT partition, which anyone holding the card can edit.
 */
const COMMANDS_FILE = join(DRIVABOT_HOME, 'commands.json');

export function readCommands(): Record<string, string> {
  if (!existsSync(COMMANDS_FILE)) return {};
  try {
    const parsed = JSON.parse(readFileSync(COMMANDS_FILE, 'utf-8')) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch {
    return {};
  }
}

/** null removes it. The names left. */
export function writeCommand(name: string, command: string | null): string[] {
  const commands = readCommands();
  if (command === null) delete commands[name];
  else commands[name] = command;
  mkdirSync(dirname(COMMANDS_FILE), { recursive: true });
  const tmp = `${COMMANDS_FILE}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(commands, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, COMMANDS_FILE);
  return Object.keys(commands);
}
