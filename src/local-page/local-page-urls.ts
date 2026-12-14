// DrivaBot - drivabot.com
import { networkInterfaces } from 'os';
import { LOCAL_PAGE_URL_RE } from '@drivabot/robot-lib';
import { RUNTIME } from '../runtime';

/** Port 80 on a Pi (the hotspot's captive portal needs it, the service runs as root); a free one in a container. */
export function localPagePort(): number {
  return Number(process.env.LOCAL_PAGE_PORT) || (RUNTIME === 'docker' ? 4320 : 80);
}

export function ipv4Addresses(): string[] {
  return Object.values(networkInterfaces()).flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a!.address);
}

/**
 * Where the page is reached on the robot's network: its IPv4 addresses first (a phone may not resolve `.local`), then
 * its mDNS name. In a container, the addresses are the container's: none of them is shown.
 */
export function localPageUrls(fingerprint: string): string[] {
  const port = localPagePort();
  const suffix = port === 80 ? '/' : `:${port}/`;
  const hosts = RUNTIME === 'docker' ? [] : [...ipv4Addresses(), `${fingerprint.toLowerCase()}.local`];
  // The lib's rule: private LAN addresses only (not a VPN's 100.x, not a public one).
  return hosts.map((host) => `http://${host}${suffix}`).filter((url) => LOCAL_PAGE_URL_RE.test(url));
}
