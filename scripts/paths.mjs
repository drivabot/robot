// DrivaBot - drivabot.com
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

export const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url));
export const ROBOT_DIR = dirname(SCRIPTS_DIR);
