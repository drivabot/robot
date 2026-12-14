// DrivaBot - drivabot.com
import type { PtzAxis, PtzPosition, PtzPreset, PtzVector } from '@drivabot/robot-lib';

/** A camera's pan / tilt / zoom, -1..1 on every axis. One per protocol (ONVIF...), chosen by the local config. */
export interface PtzDriver {
  /** Finds the camera's PTZ; the axes it really has. */
  connect(): Promise<PtzAxis[]>;
  /** Moves at these velocities until the next call or `stop`. */
  move(velocity: PtzVector): Promise<void>;
  /** The camera's own move to a position. */
  goTo(position: PtzVector): Promise<void>;
  stop(): Promise<void>;
  position(): Promise<PtzPosition>;
  presets(): Promise<PtzPreset[]>;
  goToPreset(token: string): Promise<void>;
}
