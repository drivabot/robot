// DrivaBot - drivabot.com
import type { BatteryData } from '@drivabot/robot-lib';
import { LogService } from '../log/log.service';

// INA219 on I2C bus 1, at the first of its addresses that answers: UPS boards put it on 0x43 or 0x42.
// Shunt: 0.1Ω, calibration: 4096 → current_lsb = 0.1mA
const INA219_BUS   = 1;
const INA219_ADDRS = [0x43, 0x42, 0x41, 0x40, 0x44, 0x45];
const INA219_CAL   = 0x0010; // 0x1000 big-endian → write as 0x0010 in SMBus word
// The config register's power-on value (0x399F, byte-swapped): an INA219, not another chip on these addresses (a
// PCA9685 servo board sits on 0x40). Nothing here writes the config, so it keeps that value until a power cycle.
const INA219_CONFIG_RESET = 0x9F39;
// The current's sign while charging depends on how the board wires the shunt: the 0x43 UPS reads negative, the 0x42
// one positive. Reported positive while charging whatever the board: the 0x43 one's is flipped.
const CHARGING_NEGATIVE = new Set([0x43]);
const REG_CONFIG  = 0x00;
const REG_CAL     = 0x05;
const REG_BUS_V   = 0x02;
const REG_CURRENT = 0x04;

interface I2cBus {
  readWord(addr: number, cmd: number, cb: (err: Error | null, val: number) => void): void;
  readWordSync(addr: number, cmd: number): number;
  writeWordSync(addr: number, cmd: number, val: number): void;
}

export type BatteryReader = () => Promise<BatteryData | null>;

/** `null` when there is no INA219 (no I2C, no hat): telemetry then reports no battery. */
export function openBattery(log: LogService): BatteryReader | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const bus: I2cBus = require('i2c-bus').openSync(INA219_BUS);
    const addr = INA219_ADDRS.find(a => isIna219(bus, a));
    if (addr === undefined) throw new Error(`no INA219 on ${INA219_ADDRS.map(hex).join(', ')}`);
    bus.writeWordSync(addr, REG_CAL, INA219_CAL);
    log.info(`INA219 battery monitor ready on ${hex(addr)}`);
    return () => read(bus, addr);
  } catch (err) {
    log.info(`No battery monitor (I2C/INA219 unavailable): ${(err as Error).message.split('\n')[0]}`);
    return null;
  }
}

function isIna219(bus: I2cBus, addr: number): boolean {
  try {
    return bus.readWordSync(addr, REG_CONFIG) === INA219_CONFIG_RESET;
  } catch {
    return false; // nothing answers there
  }
}

const hex = (addr: number) => `0x${addr.toString(16)}`;

function read(bus: I2cBus, addr: number): Promise<BatteryData | null> {
  return new Promise((resolve) => {
    bus.readWord(addr, REG_BUS_V, (err, rawV) => {
      if (err) return resolve(null);
      bus.readWord(addr, REG_CURRENT, (err2, rawI) => {
        if (err2) return resolve(null);
        const voltage = Math.round(((swapBytes(rawV) >> 3) * 4) / 10) / 100; // V, 2 decimals
        let raw = swapBytes(rawI);
        if (raw > 0x7FFF) raw -= 0x10000;                                     // signed 16-bit
        const current = Math.round(raw * 0.1) * (CHARGING_NEGATIVE.has(addr) ? -1 : 1) || 0; // mA, + charging
        resolve({ voltage, current, charging: current > 0 });
      });
    });
  });
}

function swapBytes(val: number): number {
  return ((val & 0xFF) << 8) | ((val >> 8) & 0xFF);
}
