// DrivaBot - drivabot.com
/**
 * What supervises this process: systemd on a Pi (install.sh), or a release's docker-entrypoint.sh in a container,
 * where there is no systemd to start the updater in and no system of our own to reboot. Set by docker/Dockerfile.
 */
export const RUNTIME: 'systemd' | 'docker' = process.env.DRIVABOT_RUNTIME === 'docker' ? 'docker' : 'systemd';
