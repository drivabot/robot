// DrivaBot - drivabot.com
import type { Component } from '../lifecycle';
import { LogService } from '../log/log.service';
import * as nm from './nmcli';

/**
 * Wi-Fi power save only while asleep: awake, the radio dozing between beacons gets the controls late and in bursts;
 * asleep, only the socket's pings and a Wake come in, and a few hundred ms more change nothing. First of the
 * components: off before anything else starts. Set on at boot (asleep); a reconnection takes NetworkManager's off.
 */
export class RadioPowerService implements Component {
  readonly name = 'radio-power';

  constructor(private readonly log: LogService) {}

  async start(): Promise<void> {
    await this.set(false);
  }

  async stop(): Promise<void> {
    await this.set(true);
  }

  private async set(on: boolean) {
    if (!nm.wifiManaged()) return;
    const { ok, tool } = await nm.setRadioPowerSave(on).catch(() => ({ ok: false, tool: null }));
    if (ok) this.log.info(`Wi-Fi power save ${on ? 'on (asleep)' : 'off (awake)'}`);
    else if (tool) this.log.warn(`Wi-Fi power save not set ${on ? 'on' : 'off'} (${tool} failed)`);
  }
}
