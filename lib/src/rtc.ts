// DrivaBot - drivabot.com
import { z } from 'zod';
import { RobotPinOutputPayloadSchema } from './control';
import { RobotFrameSchema } from './telemetry';

/**
 * The control link over UDP: a WebRTC data channel to the server, unordered and never retransmitted, like a radio
 * link. The socket stays for everything else, and carries the frames whenever the channel is not open.
 */
export const RobotRtcEvent = {
  Offer: 'rtc:offer', // robot → server, ack: `WsResponse<RtcAnswer>`: the robot offers, the server answers
} as const;

/** The data channel's label, the same for the robot and the browser. */
export const CONTROL_CHANNEL = 'control';

// Complete SDP (no trickle): the host candidates are known at once, and the server is public.
export const RtcOfferSchema  = z.object({ sdp: z.string().min(1).max(20_000) });
export const RtcAnswerSchema = z.object({ sdp: z.string().min(1) });
export type RtcOffer  = z.infer<typeof RtcOfferSchema>;
export type RtcAnswer = z.infer<typeof RtcAnswerSchema>;

/**
 * Server → robot on the channel: the pin frame, `s` growing on each one. Unordered: one older than the last applied
 * is dropped, the next one (a frame later, 20 ms) replaces a lost one.
 */
export const RtcPinsMessageSchema = z.object({ t: z.literal('pins'), s: z.number().int(), p: RobotPinOutputPayloadSchema });
export type RtcPinsMessage = z.infer<typeof RtcPinsMessageSchema>;

/**
 * Both ways on every channel (robot and browser), every RTC_HEARTBEAT_MS while it is open: the link is alive even
 * while the socket (TCP) stalls on a lost packet, so a FAILSAFE is shown only when both are silent.
 */
export const RTC_HEARTBEAT_MS = 250;
export const RtcHeartbeatSchema = z.object({ t: z.literal('hb') });
export type RtcHeartbeat = z.infer<typeof RtcHeartbeatSchema>;
export const RTC_HEARTBEAT = JSON.stringify({ t: 'hb' } satisfies RtcHeartbeat);

/** Robot → server on the channel: its frame (`RobotFrame`), tagged. */
export const RtcRobotFrameSchema = RobotFrameSchema.extend({ t: z.literal('robot') });
export type RtcRobotFrame = z.infer<typeof RtcRobotFrameSchema>;
