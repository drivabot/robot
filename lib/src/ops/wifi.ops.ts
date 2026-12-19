// DrivaBot - drivabot.com
import { z } from 'zod';
import { defineOp } from './op';

/** The one NetworkManager picks first at boot or after a drop first: the highest `autoconnect-priority`. */
export const SavedWifiSchema = z.array(z.object({
  name:     z.string().describe('The connection, what the ops take: Raspberry Pi Imager\'s is `preconfigured`'),
  ssid:     z.string().describe('The network it joins'),
  active:   z.boolean(),
  priority: z.number(),
  signal:   z.number().nullable().optional().describe('From NetworkManager\'s last scan, null when not seen: not in range (robot.wifi.list only)'),
}));

/** null: the system's Wi-Fi is not the robot's (no NetworkManager, a container). */
export const WifiStateSchema = z.object({
  connected: z.object({ ssid: z.string(), signal: z.number() }).nullable(),
  saved:     SavedWifiSchema,
}).nullable();

export const RobotWifiListOp = defineOp({
  name:        'robot.wifi.list',
  summary:     'The Wi-Fi network the robot is connected to and the ones saved on it',
  description: 'Read on request only. By name: their passwords never leave the robot.',
  input:       z.object({}),
  output:      z.object({ wifi: WifiStateSchema }),
  runsOn:      'robot',
  audience:    'user',
  readOnly:    true,
});

export const RobotWifiScanOp = defineOp({
  name:        'robot.wifi.scan',
  summary:     'List the Wi-Fi networks the robot sees',
  description: 'While it runs its setup hotspot, the networks seen just before it started (one radio: no scan meanwhile).',
  input:       z.object({}),
  output:      z.object({
    networks: z.array(z.object({
      ssid:        z.string(),
      signal:      z.number(),
      secured:     z.boolean(),
      security:    z.string().describe('NetworkManager\'s label (WPA2, WPA2 WPA3...), empty for an open network'),
      unsupported: z.string().nullable().describe('Why the robot cannot join it (WPA3 only, 802.1X), null when it can'),
    })),
  }),
  runsOn:   'robot',
  audience: 'user',
  readOnly: true,
});

export const RobotWifiRemoveOp = defineOp({
  name:        'robot.wifi.remove',
  summary:     'Forget a Wi-Fi network saved on the robot',
  description: 'Never the one it is connected through: it would go offline (connect it to another network first).',
  input:       z.object({ name: z.string().min(1).max(64).describe('The saved network, as robot.wifi.list lists it') }),
  output:      z.object({ removed: z.boolean() }),
  runsOn:      'robot',
  audience:    'user',
});

export const RobotWifiMoveOp = defineOp({
  name:        'robot.wifi.move',
  summary:     'Set the order the robot tries its saved Wi-Fi networks in',
  description: 'Position 1: the one NetworkManager picks first at boot or after a drop, when several are in range. The saved '
    + 'networks get priorities 10 apart in that order. The connection in use stays: robot.wifi.connect moves it now.',
  input: z.object({
    name:     z.string().min(1).max(64).describe('The saved network, as robot.wifi.list lists it'),
    position: z.number().int().min(1).max(100).describe('1: tried first'),
  }),
  output:   z.object({ saved: SavedWifiSchema }),
  runsOn:   'robot',
  audience: 'user',
});

export const RobotWifiConnectOp = defineOp({
  name:        'robot.wifi.connect',
  summary:     'Move the robot to another of its saved Wi-Fi networks now',
  description: 'After the answer, the link drops for a few seconds. Back to the network it left when it does not reach the '
    + 'server from the new one within a minute: a network without internet never strands it. Not while its setup hotspot runs.',
  input:       z.object({ name: z.string().min(1).max(64).describe('The saved network, as robot.wifi.list lists it') }),
  output:      z.object({ status: z.literal('switching') }),
  runsOn:      'robot',
  audience:    'user',
});

export const RobotWifiAddOp = defineOp({
  name:        'robot.wifi.add',
  summary:     'Give the robot a Wi-Fi network; from its setup hotspot, it leaves the hotspot to join it',
  description: 'joining: the hotspot stops while the robot tries (it comes back with the error on a failure). saved: kept for '
    + 'when it is in range, the current connection untouched.',
  input: z.object({
    ssid:     z.string().min(1).max(32),
    password: z.string().min(8).max(63).optional().describe('WPA2 passphrase (WPA2/WPA3 transition works, WPA3 only does not); none for an open network'),
  }),
  output:   z.object({ status: z.enum(['joining', 'saved']) }),
  runsOn:   'robot',
  audience: 'user',
  secrets:  ['password'],
});
