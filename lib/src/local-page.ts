// DrivaBot - drivabot.com
import { z } from 'zod';

/** Plain http to the robot itself on its network: a private IPv4 or a `.local` name, a port at most. */
export const LOCAL_PAGE_URL_RE = /^http:\/\/(10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}|[a-z0-9-]+\.local)(:\d{2,5})?\/$/;

/**
 * On `/robot`, robot -> server, on connect: where its local page is, shown to its owner only on drivabot.com, and the ops
 * it runs from there (`remoteOp`), so drivabot.com refuses the others at once instead of waiting for an answer.
 */
export const RobotLocalPageEvent = {
  Report: 'robot:local-page',
} as const;

export const LocalPageReportSchema = z.object({
  urls: z.array(z.string().regex(LOCAL_PAGE_URL_RE)).max(6),
  /** Absent from robots built before it: they run no op from drivabot.com. */
  ops:  z.array(z.string().max(64)).max(200).optional(),
});
export type LocalPageReport = z.infer<typeof LocalPageReportSchema>;
