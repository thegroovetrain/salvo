// THE LINK (Story 13.3, AC 16 / AC 10) — the shapes the Meta API and the game
// servers exchange through Redis, and the names of the keys they travel under.
// The two are SEPARATE PROGRAMS (epic-13 amendment 12): this file is the whole
// contract between them. Types, key names and pure helpers only — no Redis
// client, no Node API, no Colyseus.
//
// REDIS IS THE TRUST BOUNDARY. A game server believes what arrives here (it
// replaces the lobby trust ticket) but still sanitizes every field; the Meta
// API sanitizes everything a browser sent before it writes a request.
//
//   presence    hc:gs:<serverId>            the announcement, JSON, with an
//                                           expiry: a stopped server drops out
//               hc:gs:index                 SET of server ids ever announced;
//                                           the key above is the truth, this
//                                           only saves a KEYS scan
//   host match  hc:gs:<serverId>:host       LIST of requests for ONE server
//               hc:host:<requestId>:open    exists while the asker still waits:
//                                           its expiry IS the deadline, less
//                                           `replyTripMs` (no two hosts' clocks
//                                           are ever compared)
//               hc:meta:<metaId>:replies    LIST of replies for ONE Meta copy
//   results     hc:results                  STREAM, read by the consumer group
//                                           `meta`: one copy takes each entry
//               hc:result:<matchId>:seen    set once per match id (de-dupe)

import type { BotDifficulty } from './metaApi.js';

/** Bumped when a link message changes shape; either side drops what it does
 *  not understand. */
export const LINK_VERSION = 1;

/** The link's own clocks, in ms. Plumbing, not gameplay: nothing here is a
 *  game tunable and no client reads it. */
export const LINK_TIMING = {
  /** A game server announces itself this often (AC 16). */
  announceEveryMs: 2000,
  /** ...and each announcement lives this long: three missed beats and the
   *  server is gone from every Meta API copy's registry. */
  announceTtlMs: 6000,
  /** How long the Meta API waits for the seats before the captains are told
   *  the match could not start. Well inside a seat's own life (Colyseus holds
   *  an unclaimed seat 15 s). */
  hostTimeoutMs: 5000,
  /** A game server must BEGIN a request within this long of it being asked;
   *  later than that and it is dropped unstarted. Shorter than the wait above
   *  by the time an arena takes to build, so a match that is started is one
   *  whose seats still reach a waiting asker. */
  hostStartByMs: 3500,
  /** The reply's trip back: the asker's open key goes this much before its wait
   *  ends, so a server that still sees the key can answer in time. A server
   *  therefore starts only with `hostTimeoutMs - hostStartByMs - replyTripMs` of
   *  the key's life left — the same moment, seen from its side. */
  replyTripMs: 250,
  /** A request or reply nobody collected is swept after this long. */
  mailboxTtlMs: 30000,
  /** A result a Meta API copy took but never acknowledged is taken over by
   *  another copy after this long. */
  resultReclaimMs: 30000,
  /** How long a match id is remembered for the results de-dupe. */
  resultSeenTtlMs: 24 * 60 * 60 * 1000,
} as const;

/** The consumer group every Meta API copy reads the results stream through. */
export const LINK_RESULTS_GROUP = 'meta';

const LINK_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** True for a string safe to splice into a key: server ids, request ids, Meta
 *  copy ids and match ids all pass through here before they name a key. */
export function isLinkId(v: unknown): v is string {
  return typeof v === 'string' && LINK_ID.test(v);
}

/** Every key the link touches. Callers pass ids that satisfy `isLinkId`. */
export const LINK_KEYS = {
  serverIndex: 'hc:gs:index',
  server: (serverId: string): string => `hc:gs:${serverId}`,
  hostRequests: (serverId: string): string => `hc:gs:${serverId}:host`,
  hostOpen: (requestId: string): string => `hc:host:${requestId}:open`,
  hostReplies: (metaId: string): string => `hc:meta:${metaId}:replies`,
  results: 'hc:results',
  resultSeen: (matchId: string): string => `hc:result:${matchId}:seen`,
} as const;

/** Which door a match came through — the arena listing's and the match
 *  record's own three values. */
export type LinkMatchMode = 'standard' | 'soloVsAi' | 'private';

export const LINK_MATCH_MODES: readonly LinkMatchMode[] = ['standard', 'soloVsAi', 'private'];

/** One mode's share of a game server's load. */
export interface LinkModeCount {
  players: number;
  games: number;
}

/**
 * A GAME SERVER'S ANNOUNCEMENT. Counts and timings only — nothing per-ship, no
 * callsign, no room id.
 */
export interface GameServerAnnouncement {
  v: number;
  /** The server's id for the life of its process. */
  id: string;
  /** Where a browser reaches it: a bare host[:port], no scheme. */
  address: string;
  region: string;
  /** The server's display name in the site's server list: HC_SERVER_NAME,
   *  else Render's RENDER_SERVICE_NAME. Optional and additive — an
   *  announcement without it still parses (the list falls back to the
   *  region), so the link's version is unchanged. */
  name?: string;
  /** The commit the server was built from. */
  build: string;
  /** The root package version. */
  version: string;
  /** The wire protocol the server speaks; a Meta API copy only sends captains
   *  to a server that speaks its own. */
  pv: number;
  /** HC_CAPACITY: how many matches this server may hold at once. */
  capacity: number;
  /** Matches running now. */
  matches: number;
  /** Captains connected now. */
  players: number;
  /** ONE MATCH'S sim step, ms, over the last minute, across this server's
   *  matches. An ops figure. */
  tick: { p50: number; p95: number; max: number };
  /** THE WHOLE SERVER'S TICK, ms, over the last minute: every match's sim
   *  steps inside one tick period, added up. Its p95 is what the server's
   *  admission gate reads (epic-13 amendment 15). */
  load: { p50: number; p95: number; max: number };
  /** The server's own admission gate (amendment 15): false while its tick time
   *  is over the line. A closed server refuses "host this match"; the Meta API
   *  skips it. The matches it already runs are untouched. */
  open: boolean;
  /** The operator's per-mode split of `matches` and `players` — the two
   *  buckets `LivenessPayload.modes` has always had. A private match is a
   *  match and its captains are players, in neither bucket. */
  modes: { standard: LinkModeCount; soloVsAi: LinkModeCount };
}

/** One captain in a "host this match" request. Every field is sanitized again
 *  by the game server. The shift rides the seat's server-only `auth`. */
export interface HostCaptain {
  name?: string;
  cls: string;
  horn: string;
  shift: string;
}

/** "HOST THIS MATCH" — the Meta API to ONE game server. */
export interface HostMatchRequest {
  v: number;
  /** Unique per ask. A game server answers a repeated id with the reply it
   *  already gave; it never creates a second arena for it. */
  id: string;
  /** The asking Meta API copy; the reply goes to its list. */
  metaId: string;
  expectedCaptains: number;
  botFill: boolean;
  mode: LinkMatchMode;
  /** A pinned map seed (the dev-only `/dev/host` route); absent = the server
   *  rolls one. */
  mapSeed?: number;
  /** A private lobby host's seed TEXT, cleaned; absent or blank = no seed. THE
   *  GAME SERVER turns it into the map seed (hash, test-generate, suffix
   *  retry): the Meta API holds no game code and never generates a map. */
  seedText?: string;
  /** Solo vs AI only: the tier every bot gets (epic-13 amendment 59). Absent
   *  on every other mode: the game server picks (Casual fill rolls a mix,
   *  a private lobby gets Normal). An optional field: LINK_VERSION unchanged. */
  botDifficulty?: BotDifficulty;
  /** Private lobby only: the host's bots, one tier each, in berth order
   *  (Eric 2026-12-14). The game server builds exactly these. Absent = no
   *  bots. An optional field: LINK_VERSION unchanged. */
  botTiers?: BotDifficulty[];
  captains: HostCaptain[];
}

/** A seat, as Colyseus builds it, naming the game server that issued it. */
export interface LinkSeat {
  name: string;
  sessionId: string;
  roomId: string;
  processId: string;
  /** The game server's address: a bare host[:port], no scheme. */
  publicAddress: string;
}

/**
 * Why a game server would not host a match.
 *   full         it holds HC_CAPACITY matches already
 *   closed       its tick-time gate is shut (epic-13 amendment 15)
 *   stopping     it is shutting down
 *   bad-request  the request itself could not be hosted by any server
 *   failed       it took the request and the create or the seats went wrong
 */
export type HostRefusal = 'full' | 'closed' | 'bad-request' | 'failed' | 'stopping';

export const HOST_REFUSALS: readonly HostRefusal[] = ['full', 'closed', 'bad-request', 'failed', 'stopping'];

/**
 * True for a refusal that says ONLY "no room here right now": the server
 * created nothing and another server — or this one, later — may take the same
 * match. The Meta API holds such a match and tries again (amendment 15 c);
 * every other refusal is a real failure.
 */
export function isRoomRefusal(reason: HostRefusal): boolean {
  return reason === 'full' || reason === 'closed' || reason === 'stopping';
}

/** The answer to a `HostMatchRequest`. `seats` lines up with the request's
 *  captains, index for index; null where that one seat was refused. */
export type HostMatchReply =
  | { v: number; id: string; ok: true; serverId: string; roomId: string; seats: Array<LinkSeat | null> }
  | { v: number; id: string; ok: false; serverId: string; reason: HostRefusal };

/**
 * A FINISHED MATCH, game server to Meta API. The header is counts only and is
 * all the Meta API reads today; `record` is the server's full MatchRecord,
 * carried opaque until the Meta API has a store for it (Story 14.1).
 */
export interface MatchResultEnvelope {
  v: number;
  serverId: string;
  matchId: string;
  mode: string;
  participants: number;
  durationS: number;
  record: unknown;
}

/** Callsign cap, in code points. The game server's cap is the authoritative
 *  one; the client's entry field mirrors it (client/src/util/text.ts). */
export const NAME_MAX = 14;

/**
 * Unicode category C — control, format (zero-width joiners, bidi overrides),
 * surrogate, private-use and unassigned code points. None is a legitimate
 * callsign character and each is an identity-spoofing tool: a zero-width-only
 * name renders as a blank captain, a bidi override mangles everything painted
 * after it.
 */
const CONTROL_OR_FORMAT = /\p{C}/gu;

/**
 * Sanitize a callsign (Story 2.3). Anything that is not a string becomes
 * undefined (the caller falls back to `CAPTAIN-n`); otherwise control / format
 * code points are stripped FIRST, then the name is trimmed and capped at
 * NAME_MAX code points (Array.from, so a surrogate pair is never split). Empty
 * after that is undefined too. Pure; never throws. Run at the Meta API's door
 * and again on the game server.
 */
export function sanitizeName(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const trimmed = v.replace(CONTROL_OR_FORMAT, '').trim();
  if (trimmed === '') return undefined;
  return Array.from(trimmed).slice(0, NAME_MAX).join('');
}

/** What a captain is told when a match could not be formed: the arena could
 *  not be created, a seat could not be reserved, or the wait for the seats ran
 *  out. NOT said for lack of room: a match no server has room for waits
 *  (epic-13 amendment 15 c). */
export const FORM_FAILED_ERROR = 'could not start a match — please try again';
