// DrivaBot - drivabot.com
import compose from '../docker-compose.yml';

/**
 * A Docker robot's docker-compose.yml, as the release ships it (its build unpinned): drivabot.com shows it to copy. One
 * file, `lib/docker-compose.yml`, bundled as text: its values come from the `.env` next to it.
 */
export const DOCKER_COMPOSE: string = compose;
