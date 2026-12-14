// DrivaBot - drivabot.com
import { createHash, randomBytes } from 'crypto';
import type { PtzAxis, PtzPosition, PtzPreset, PtzVector } from '@drivabot/robot-lib';
import type { PtzDriver } from '../ptz/ptz-driver';

const TIMEOUT_MS = 5_000;
/** A move or a reading answers in tens of ms: past this its connection is stuck, a new request answers at once. */
const QUICK_MS = 1_500;
const QUICK_ATTEMPTS = 3;
const DEVICE_PATH = '/onvif/device_service';

/** The few elements read back, by local name: cameras differ in namespace prefixes. */
function element(xml: string, name: string): string | null {
  return new RegExp(`<(?:\\w+:)?${name}\\b[^>]*?(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`).exec(xml)?.[0] ?? null;
}

function attr(xml: string, name: string): number | undefined {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(xml);
  return m ? Number(m[1]) : undefined;
}

function text(xml: string, name: string): string | null {
  return new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([^<]*)<`).exec(xml)?.[1] ?? null;
}

function vector(tag: string, v: PtzVector): string {
  const panTilt = v.pan !== undefined || v.tilt !== undefined
    ? `<tt:PanTilt x="${v.pan ?? 0}" y="${v.tilt ?? 0}"/>` : '';
  const zoom = v.zoom !== undefined ? `<tt:Zoom x="${v.zoom}"/>` : '';
  return `<tptz:${tag}>${panTilt}${zoom}</tptz:${tag}>`;
}

const profileToken = (profile: string | undefined) => (profile && /^[^>]*\btoken="([^"]+)"/.exec(profile)?.[1]) || '';

/**
 * An ONVIF Profile S camera over plain SOAP, the calls needed, no library: its PTZ and its RTSP stream. `url` is the
 * camera's `http://user:password@host:port` (Tapo: port 2020, the camera account set in the app, not the TP-Link one).
 */
export class OnvifCamera implements PtzDriver {
  private readonly base: string;
  private readonly host: string;
  private readonly user: string;
  private readonly password: string;
  private mediaUrl = '';
  private ptzUrl = '';
  private profile = '';
  private found: Promise<PtzAxis[]> | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(url: string) {
    const u = new URL(url);
    this.base     = `${u.protocol}//${u.host}`;
    this.host     = u.hostname;
    this.user     = decodeURIComponent(u.username);
    this.password = decodeURIComponent(u.password);
  }

  /** Found once for the PTZ and the stream; a failure is retried by the next call. */
  connect(): Promise<PtzAxis[]> {
    this.found ??= this.discover().catch((e: unknown) => { this.found = null; throw e; });
    return this.found;
  }

  /** The main profile's RTSP URL, with the account (the camera gives none) and our host for the camera's own address. */
  async streamUri(): Promise<string> {
    await this.connect();
    const res = await this.call(this.mediaUrl, '<trt:GetStreamUri><trt:StreamSetup><tt:Stream>RTP-Unicast</tt:Stream>'
      + '<tt:Transport><tt:Protocol>RTSP</tt:Protocol></tt:Transport></trt:StreamSetup>'
      + `<trt:ProfileToken>${this.profile}</trt:ProfileToken></trt:GetStreamUri>`);
    const uri = text(element(res, 'MediaUri') ?? '', 'Uri');
    if (!uri) throw new Error('the camera gives no RTSP stream');
    const u = new URL(uri.replace(/&amp;/g, '&'));
    u.hostname = this.host;
    u.username = encodeURIComponent(this.user);
    u.password = encodeURIComponent(this.password);
    return u.toString();
  }

  private async discover(): Promise<PtzAxis[]> {
    const caps = await this.call(this.base + DEVICE_PATH, '<tds:GetCapabilities><tds:Category>All</tds:Category></tds:GetCapabilities>');
    const mediaAddr = text(element(caps, 'Media') ?? '', 'XAddr');
    const ptzAddr   = text(element(caps, 'PTZ') ?? '', 'XAddr');
    if (!mediaAddr) throw new Error('the camera has no ONVIF media service');
    // The camera's own address may be one we can't reach (another interface, a NAT): keep ours, take its path.
    this.mediaUrl = this.base + new URL(mediaAddr).pathname;
    this.ptzUrl   = ptzAddr ? this.base + new URL(ptzAddr).pathname : '';

    const profiles = (await this.call(this.mediaUrl, '<trt:GetProfiles/>')).split(/<(?:\w+:)?Profiles\b/).slice(1);
    // The PTZ profile when the camera has one (usually the main stream), else the first: the main stream.
    const ptzProfile = this.ptzUrl ? profiles.find((p) => element(p, 'PTZConfiguration')) : undefined;
    const profile = ptzProfile ?? profiles[0];
    this.profile = profileToken(profile);
    if (!this.profile) throw new Error('no media profile on the camera');

    const axes: PtzAxis[] = [];
    if (!ptzProfile) return axes;
    if (element(ptzProfile, 'PanTiltLimits') || element(ptzProfile, 'DefaultContinuousPanTiltVelocitySpace')) axes.push('pan', 'tilt');
    if (element(ptzProfile, 'ZoomLimits') || element(ptzProfile, 'DefaultContinuousZoomVelocitySpace')) axes.push('zoom');
    return axes;
  }

  async move(velocity: PtzVector): Promise<void> {
    await this.quick(this.ptzUrl, `<tptz:ContinuousMove>${this.token()}${vector('Velocity', velocity)}</tptz:ContinuousMove>`);
  }

  async goTo(position: PtzVector): Promise<void> {
    await this.quick(this.ptzUrl, `<tptz:AbsoluteMove>${this.token()}${vector('Position', position)}</tptz:AbsoluteMove>`);
  }

  async stop(): Promise<void> {
    await this.quick(this.ptzUrl, `<tptz:Stop>${this.token()}<tptz:PanTilt>true</tptz:PanTilt><tptz:Zoom>true</tptz:Zoom></tptz:Stop>`);
  }

  async position(): Promise<PtzPosition> {
    const res = await this.quick(this.ptzUrl, `<tptz:GetStatus>${this.token()}</tptz:GetStatus>`);
    const pos = element(res, 'Position') ?? '';
    const panTilt = element(pos, 'PanTilt') ?? '';
    const zoom = element(pos, 'Zoom') ?? '';
    return { pan: attr(panTilt, 'x'), tilt: attr(panTilt, 'y'), zoom: attr(zoom, 'x') };
  }

  async presets(): Promise<PtzPreset[]> {
    const res = await this.call(this.ptzUrl, `<tptz:GetPresets>${this.token()}</tptz:GetPresets>`);
    return res.split(/<(?:\w+:)?Preset\b/).slice(1).flatMap((p) => {
      const token = /^[^>]*\btoken="([^"]+)"/.exec(p)?.[1];
      if (!token) return [];
      return [{ token, name: unescapeXml(text(p, 'Name') ?? token) }];
    });
  }

  async goToPreset(token: string): Promise<void> {
    await this.quick(this.ptzUrl, `<tptz:GotoPreset>${this.token()}<tptz:PresetToken>${escapeXml(token)}</tptz:PresetToken></tptz:GotoPreset>`);
  }

  private token() {
    return `<tptz:ProfileToken>${this.profile}</tptz:ProfileToken>`;
  }

  /** WS-Security UsernameToken with a password digest: the password itself never goes over the wire. */
  private security(): string {
    const nonce = randomBytes(16);
    const created = new Date().toISOString();
    const digest = createHash('sha1').update(Buffer.concat([nonce, Buffer.from(created), Buffer.from(this.password)])).digest('base64');
    return '<Security s:mustUnderstand="1" xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">'
      + `<UsernameToken><Username>${escapeXml(this.user)}</Username>`
      + `<Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">${digest}</Password>`
      + `<Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">${nonce.toString('base64')}</Nonce>`
      + `<Created xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">${created}</Created>`
      + '</UsernameToken></Security>';
  }

  /** For calls a repeat doesn't change (a move, a stop, a reading): a stuck one (seen through Docker's NAT) is sent again. */
  private async quick(url: string, body: string): Promise<string> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.call(url, body, QUICK_MS);
      } catch (e) {
        if ((e as Error).name !== 'TimeoutError' || attempt === QUICK_ATTEMPTS) throw e;
      }
    }
  }

  /** One request at a time (the watch's readings, the telemetry's): a camera serves one, the others wait on it anyway. */
  private call(url: string, body: string, timeoutMs = TIMEOUT_MS): Promise<string> {
    const next = this.queue.then(() => this.send(url, body, timeoutMs));
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async send(url: string, body: string, timeoutMs: number): Promise<string> {
    const envelope = '<?xml version="1.0" encoding="UTF-8"?>'
      + '<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:tds="http://www.onvif.org/ver10/device/wsdl"'
      + ' xmlns:trt="http://www.onvif.org/ver10/media/wsdl" xmlns:tptz="http://www.onvif.org/ver20/ptz/wsdl"'
      + ' xmlns:tt="http://www.onvif.org/ver10/schema">'
      + `<s:Header>${this.security()}</s:Header><s:Body>${body}</s:Body></s:Envelope>`;
    const res = await fetch(url, {
      method:  'POST',
      headers: { 'Content-Type': 'application/soap+xml; charset=utf-8' },
      body:    envelope,
      signal:  AbortSignal.timeout(timeoutMs),
    });
    const xml = await res.text();
    if (!res.ok || element(xml, 'Fault')) {
      const reason = text(element(xml, 'Reason') ?? '', 'Text') ?? text(xml, 'Subcode') ?? `HTTP ${res.status}`;
      throw new Error(`${/<(?:\w+:)?(\w+)\b/.exec(body)?.[1]}: ${reason}`);
    }
    return xml;
  }
}

function unescapeXml(s: string): string {
  return s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(lt|gt|amp|quot|apos));/gi, (_, d, h, n) =>
    d ? String.fromCharCode(Number(d)) : h ? String.fromCharCode(parseInt(h, 16)) : ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" } as Record<string, string>)[n.toLowerCase()]!);
}

function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
