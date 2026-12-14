// DrivaBot - drivabot.com
import { createSocket } from 'dgram';
import { randomUUID } from 'crypto';

const MULTICAST = '239.255.255.250';
const PORT = 3702;
const LISTEN_MS = 3_000;

export interface DiscoveredCamera {
  address: string;
  name:    string | null;
  model:   string | null;
}

const probe = (id: string) => '<?xml version="1.0" encoding="UTF-8"?>'
  + '<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope" xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing"'
  + ' xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" xmlns:dn="http://www.onvif.org/ver10/network/wsdl">'
  + `<e:Header><w:MessageID>uuid:${id}</w:MessageID><w:To>urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To>`
  + '<w:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action></e:Header>'
  + '<e:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></e:Body></e:Envelope>';

const field = (xml: string, name: string) => new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([^<]*)<`).exec(xml)?.[1]?.trim() ?? '';
const scope = (scopes: string, key: string) => {
  const m = new RegExp(`onvif://www\\.onvif\\.org/${key}/(\\S+)`).exec(scopes);
  return m ? decodeURIComponent(m[1]) : null;
};

/** ONVIF cameras answering a WS-Discovery probe on this network (multicast: none from a Docker bridge network). */
export function discoverCameras(): Promise<DiscoveredCamera[]> {
  return new Promise((resolve) => {
    const found = new Map<string, DiscoveredCamera>();
    const socket = createSocket({ type: 'udp4', reuseAddr: true });
    const done = () => { socket.close(); resolve([...found.values()]); };
    socket.on('error', done);
    socket.on('message', (msg) => {
      const xml = msg.toString();
      // A camera lists one address per interface: the first IPv4 HTTP one is the one the robot can use.
      const address = field(xml, 'XAddrs').split(/\s+/).find((a) => /^https?:\/\/\d+\.\d+\.\d+\.\d+/.test(a));
      if (!address || found.has(address)) return;
      const scopes = field(xml, 'Scopes');
      found.set(address, { address, name: scope(scopes, 'name'), model: scope(scopes, 'hardware') });
    });
    socket.bind(0, () => {
      socket.send(probe(randomUUID()), PORT, MULTICAST);
      setTimeout(done, LISTEN_MS);
    });
  });
}
