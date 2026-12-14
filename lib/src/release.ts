// DrivaBot - drivabot.com
import { RELEASE_VERSION_RE } from './protocol';

/**
 * Which robot releases a server env offers (`ci-scripts release robot <env>` publishes to them, as GitHub releases):
 * `prd` the releases (`1.4.2`), `stg` the releases and their rcs (`1.5.0-rc.2`), `dev` whatever was published last,
 * a dev build of any branch (`1.5.0-my-branch+06.1530`, a pre-release) included.
 */
export const RELEASE_CHANNELS = ['dev', 'stg', 'prd'] as const;
export type ReleaseChannel = (typeof RELEASE_CHANNELS)[number];

/** `robot@<version>` GitHub releases' tag prefix. */
export const RELEASE_TAG_PREFIX = 'robot@';

/** The GitHub repo the robot's releases are published on (a server may poll another: ROBOT_RELEASES_REPO). */
export const RELEASES_REPO = 'drivabot/robot';

/** The page of a release: its notes, what changed since the previous one. */
export const releasePageUrl = (version: string, repo = RELEASES_REPO): string =>
  `https://github.com/${repo}/releases/tag/${encodeURIComponent(RELEASE_TAG_PREFIX + version)}`;

/** A GitHub release, as `GET /repos/{repo}/releases` lists it. */
export interface PublishedRelease {
  tag_name:      string;
  draft:         boolean;
  published_at:  string | null;
  assets?:       { name: string }[];
}

/** The archive `drivabot update` installs: a release is offered once its CI attached it, minutes after it is published. */
export const RELEASE_ARCHIVE = 'robot.tar.gz';

/** `release`'s version when it is a published robot release with its archive, else null. */
export function releaseVersion(release: PublishedRelease): string | null {
  if (release.draft || !release.tag_name.startsWith(RELEASE_TAG_PREFIX)) return null;
  if (!release.assets?.some(a => a.name === RELEASE_ARCHIVE)) return null;
  const version = release.tag_name.slice(RELEASE_TAG_PREFIX.length);
  return RELEASE_VERSION_RE.test(version) ? version : null;
}

const RC_RE = /^\d+\.\d+\.\d+(?:-rc\.\d+)?$/;
const RELEASE_RE = /^\d+\.\d+\.\d+$/;

type Parsed = { core: [number, number, number]; pre: string | null };

function parse(version: string): Parsed | null {
  if (!RELEASE_VERSION_RE.test(version)) return null;
  // SemVer: the build metadata (`+06.1530`) never counts in precedence.
  const [core, pre] = version.split('+')[0]!.split(/-(.*)/s);
  const [major, minor, patch] = core!.split('.').map(Number) as [number, number, number];
  return { core: [major, minor, patch], pre: pre ?? null };
}

/** SemVer precedence of two release versions (> 0: `a` is newer); null when one isn't a release version (`dev`). */
export function compareVersions(a: string, b: string): number | null {
  const pa = parse(a);
  const pb = parse(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) if (pa.core[i] !== pb.core[i]) return pa.core[i]! - pb.core[i]!;
  // 1.2.0-rc.1 < 1.2.0: a release outranks its pre-releases.
  if (pa.pre === pb.pre) return 0;
  if (pa.pre === null) return 1;
  if (pb.pre === null) return -1;
  return pa.pre.localeCompare(pb.pre, 'en', { numeric: true });
}

/** The version `channel` offers among `releases` (any order), null when none. */
export function channelRelease(channel: ReleaseChannel, releases: PublishedRelease[]): string | null {
  const versions = releases.flatMap(r => {
    const version = releaseVersion(r);
    return version ? [{ version, at: r.published_at ?? '' }] : [];
  });
  if (channel === 'dev') return versions.sort((a, b) => b.at.localeCompare(a.at))[0]?.version ?? null;
  const re = channel === 'stg' ? RC_RE : RELEASE_RE;
  return versions.map(r => r.version).filter(v => re.test(v)).sort((a, b) => compareVersions(b, a)!)[0] ?? null;
}

/** The release a robot on `current` is offered from `channel`'s `latest`: a newer one, or on `dev` any other one (a
 *  dev build of another branch is no "newer"); never to a `dev` build or an unknown version. */
export function offeredRelease(channel: ReleaseChannel, latest: string | null, current: string | null): string | null {
  if (!latest || !current) return null;
  const cmp = compareVersions(latest, current);
  if (cmp === null) return null;
  if (channel === 'dev') return latest !== current ? latest : null;
  return cmp > 0 ? latest : null;
}
