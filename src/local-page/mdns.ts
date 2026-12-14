// DrivaBot - drivabot.com
import { monotonicMs } from '../clock';
import makeMdns from 'multicast-dns';
import { LogService } from '../log/log.service';
import { ipv4Addresses } from './local-page-urls';

const TTL_S = 120;
/** Every robot answers it too: one robot on the network, no name to know. Shared by several, any of them answers. */
export const SHARED_NAME = 'drivabot.local';
/** DNS-SD service type: each robot announces itself under it and lists the others, for the page's robot list. */
const SERVICE = '_drivabot._tcp.local';
/** How often the others are asked again; one unheard for 3 rounds is gone. */
const BROWSE_EVERY_MS = 60_000;
const PEER_EXPIRY_MS = 3 * BROWSE_EVERY_MS;

/** Another robot on this network, as it announced itself. */
export interface MdnsPeer {
  fingerprint: string;
  /** Its page, by address: a phone may not resolve `.local`. */
  url:         string;
}

export interface MdnsPublisher {
  stop(): void;
  /** The other robots heard on this network lately. */
  peers(): MdnsPeer[];
}

interface Heard { fingerprint: string; address: string; port: number; seenAt: number }

type Answer = { name: string; type: string; ttl?: number; data?: unknown };

/**
 * Answers `<name>.local` (and `drivabot.local`) with the robot's addresses, announces the robot as a `_drivabot._tcp`
 * service and listens for the others. Our own responder rather than an avahi alias: the same code on a Pi and a dev
 * machine, nothing to install, and the Pi's own hostname is left alone (avahi keeps answering for it).
 */
export function publishMdns(name: string, fingerprint: string, port: number, log: LogService): MdnsPublisher {
  const host = `${name}.local`;
  const instance = `${name}.${SERVICE}`;
  const heard = new Map<string, Heard>();
  const mdns = makeMdns({ reuseAddr: true });

  const addresses = (ttl: number) => ipv4Addresses().map((data) => ({ name: host, type: 'A' as const, ttl, flush: true, data }));
  const service = (ttl: number) => [
    { name: SERVICE, type: 'PTR' as const, ttl, data: instance },
    { name: instance, type: 'SRV' as const, ttl, flush: true, data: { port, target: host, weight: 0, priority: 0 } },
    { name: instance, type: 'TXT' as const, ttl, flush: true, data: [`fp=${fingerprint}`] },
  ];

  mdns.on('error', (err: Error) => log.warn(`mDNS: ${err.message}`));

  mdns.on('query', (query) => {
    for (const q of query.questions) {
      const asked = q.name.toLowerCase();
      const type = q.type as string;
      if ((asked === host || asked === SHARED_NAME) && (type === 'A' || type === 'ANY')) {
        // The shared name is not ours alone: no cache flush, or each robot's answer would evict the others'.
        const flush = asked === host;
        mdns.respond({ answers: ipv4Addresses().map((data) => ({ name: asked, type: 'A' as const, ttl: TTL_S, flush, data })) });
      } else if (asked === SERVICE && (type === 'PTR' || type === 'ANY')) {
        const [ptr, ...rest] = service(TTL_S);
        mdns.respond({ answers: [ptr!], additionals: [...rest, ...addresses(TTL_S)] });
      } else if (asked === instance && (type === 'SRV' || type === 'TXT' || type === 'ANY')) {
        mdns.respond({ answers: service(TTL_S).slice(1), additionals: addresses(TTL_S) });
      }
    }
  });

  // Another robot's answer (to our browse, or its own announcement): its address is where the packet came from.
  mdns.on('response', (response, rinfo) => {
    const records = [...response.answers, ...(response.additionals ?? [])] as Answer[];
    for (const srv of records.filter((r) => r.type === 'SRV' && r.name.toLowerCase().endsWith(`.${SERVICE}`))) {
      const key = srv.name.toLowerCase();
      if (key === instance) continue;
      if (srv.ttl === 0) { heard.delete(key); continue; }
      const txt = records.find((r) => r.type === 'TXT' && r.name.toLowerCase() === key);
      const fp = txtValue(txt?.data, 'fp') ?? key.split('.')[0]!.toUpperCase();
      const { port: peerPort } = srv.data as { port: number };
      heard.set(key, { fingerprint: fp, address: rinfo.address, port: peerPort, seenAt: monotonicMs() });
    }
  });

  const browse = () => mdns.query({ questions: [{ name: SERVICE, type: 'PTR' }] });
  // Announced at once, so the robots already there list this one without waiting for their next round.
  mdns.respond({ answers: service(TTL_S), additionals: addresses(TTL_S) });
  browse();
  const timer = setInterval(browse, BROWSE_EVERY_MS);

  log.info(`mDNS: ${host} and ${SHARED_NAME} → ${ipv4Addresses().join(', ') || 'no address yet'}, announced as ${instance}`);
  return {
    stop() {
      clearInterval(timer);
      // Goodbye: the others drop it at once instead of after its TTL.
      mdns.respond({ answers: service(0) }, () => mdns.destroy());
    },
    peers() {
      const now = monotonicMs();
      for (const [key, peer] of heard) if (now - peer.seenAt > PEER_EXPIRY_MS) heard.delete(key);
      return [...heard.values()]
        .map((peer) => ({ fingerprint: peer.fingerprint, url: `http://${peer.address}${peer.port === 80 ? '' : `:${peer.port}`}/` }))
        .sort((a, b) => a.fingerprint.localeCompare(b.fingerprint));
    },
  };
}

/** `fp=DRIVABOT-16F5` out of a TXT record (strings or buffers, as multicast-dns decodes them). */
function txtValue(data: unknown, key: string): string | undefined {
  const entries = (Array.isArray(data) ? data : [data]).map((entry) => String(entry ?? ''));
  return entries.find((entry) => entry.startsWith(`${key}=`))?.slice(key.length + 1) || undefined;
}
