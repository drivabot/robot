// DrivaBot - drivabot.com

/**
 * Milliseconds on a clock that never jumps, for every delay the robot measures. A Pi has no real-time clock: it boots
 * on the last saved time and NTP then moves it by hours, which made `Date.now()` deltas read as a dead link.
 */
export const monotonicMs = (): number => performance.now();
