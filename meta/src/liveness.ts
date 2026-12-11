// THE LIVE COUNTS (Story 6.6; moved here by Story 13.3, AC 11) — the public
// `GET /liveness` the home screen polls. (The operator's numbers are not public:
// they are in the logs and behind the key-gated `/dev/servers` — epic-13
// amendment 14 a.)
//
// The home screen has to answer "is anyone playing, and is a Standard match
// about to start" BEFORE the player commits to a door. That question is about
// the whole stack, so it is answered by the one program that sees all of it:
//
//   the queue         its own state in Redis (`QueueService.liveCounts`)
//   the lobbies       captains aboard open lobbies (`LobbyService.aboard`)
//   games + players   every live game server's announcement (registry.ts)
//   home viewers      the tabs polling this very route (below)
//
// Everything the route answers is decided by `foldLiveness()`, a PURE function
// over those plain inputs and a clock.
//
// Counts are HUMANS ONLY: a bot holds no seat and no connection, so no source
// here ever sees one. Nothing may add participant counts to a player-facing
// number.
//
// What each field MEANS is documented on `LivenessPayload` itself
// (shared/src/types.ts) — in particular why
// `modes.standard.players + modes.soloVsAi.players` does NOT equal
// `playersOnline` whenever anyone is pooled, aboard a lobby, in a private
// match or reading the home screen. Read it before "reconciling" them.
//
// HOME-SCREEN PRESENCE (Eric ruling 2026-08-18). `playersOnline` counts every
// live human, and a player reading the home screen deciding which door to press
// is one. They hold no ticket and no socket — the LIVENESS POLL ITSELF is their
// heartbeat: each `GET /liveness?c=<tab id>` records that tab in Redis, and the
// count is the live size of that set. No extra request, nothing to unsubscribe,
// and a closed tab drops out on the expiry by itself. The set is in Redis, not
// in this copy: a tab's polls land on whichever copy the platform picks.
//
// DOUBLE COUNTING IS STRUCTURAL, not reconciled: the client stops beaconing the
// instant it commits to a door, so a human is either polling from home, or
// pooled, or aboard a lobby, or in a match — never two. Nothing here subtracts
// or cross-references the populations, and nothing may start.

import type { Request, Response, Router } from 'express';
import express from 'express';
import { LIVENESS_STREAM_PATH, type GameServerAnnouncement, type LivenessPayload, type LivenessServer } from '@salvo/shared';
import { COUNTER_KEYS, type CountersPort } from './countersPort.js';
import { openSse, type SseStream } from './sse.js';

/** How long one read of the queue, the lobbies and the registry is reused.
 *  Many pollers, one read. */
export const LIVENESS_CACHE_MS = 2000;

/** How long one read may take before it counts as FAILED (a hung Redis must
 *  not hold a read — or the live streams waiting on it — open forever). */
export const LIVENESS_READ_TIMEOUT_MS = 4000;

/** `work`, or a rejection once `ms` passed without it settling. Its timer is
 *  cleared either way. */
export function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`the read took longer than ${ms} ms`)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/** The queue block the payload carries — the queue's own live counts. */
export type QueueBlock = NonNullable<LivenessPayload['queue']>;

/** The fields of an announcement the fold reads: the counts it sums, and the
 *  labels a public server row is made of. Nothing else of an announcement
 *  reaches the fold, so nothing else can leak into the payload. */
export type ServerCounts = Pick<GameServerAnnouncement, 'matches' | 'players' | 'modes' | 'region' | 'name' | 'address'>;

/** Everything `/liveness` is folded from, read off Redis. Every server here is
 *  a FRESH announcement — the registry drops an expired one before the fold. */
export interface LivenessSources {
  servers: readonly ServerCounts[];
  queue: QueueBlock;
  /** Captains aboard open lobbies. */
  lobbyCaptains: number;
}

/** A count from another program or from Redis, VALIDATED: one bad number may
 *  not poison the whole register with a NaN. */
function count(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : 0;
}

function addMode(into: { players: number; games: number }, from: { players: number; games: number } | undefined): void {
  into.players += count(from?.players);
  into.games += count(from?.games);
}

function isLabel(v: unknown): v is string {
  return typeof v === 'string' && v !== '';
}

/** A row's label and whether it is the server's own name: its name when it
 *  announces one, else its region upper-cased (the fallback); undefined when it
 *  has neither (or no address) — such a server is not shown rather than shown
 *  as "UNDEFINED" (its counts still add up). */
interface RowPick {
  label: string;
  named: boolean;
  /** The address as the server registered it — what the row shows. */
  address: string;
}

function rowPick(s: ServerCounts): RowPick | undefined {
  if (!isLabel(s.address)) return undefined;
  if (isLabel(s.name)) return { label: s.name, named: true, address: s.address };
  return isLabel(s.region) ? { label: s.region.toUpperCase(), named: false, address: s.address } : undefined;
}

/** The address one logical server is known by: addresses are a bare
 *  host[:port] and a host name is case-blind, so lower-cased. */
function canonicalAddress(address: string): string {
  return address.toLowerCase();
}

/** Whether `a` should stand for the server over `b`: a registered name beats
 *  the region fallback (an old instance without one during a rollout); else
 *  the first label, then the first address, in sort order — deterministic, so
 *  the row does not flicker between polls. */
function beats(a: RowPick, b: RowPick): boolean {
  if (a.named !== b.named) return a.named;
  if (a.label !== b.label) return a.label < b.label;
  return a.address < b.address;
}

/** One pick per logical server: several live announcements from one address
 *  (by `canonicalAddress`) are one server (an old and a new instance during a
 *  deploy). */
function picksByAddress(servers: readonly ServerCounts[]): Map<string, RowPick> {
  const byAddress = new Map<string, RowPick>();
  for (const s of servers) {
    const pick = rowPick(s);
    if (pick === undefined) continue;
    const key = canonicalAddress(pick.address);
    const prev = byAddress.get(key);
    if (prev === undefined || beats(pick, prev)) byAddress.set(key, pick);
  }
  return byAddress;
}

/**
 * The public server rows (epic-13 amendment 36): ONE PER LOGICAL SERVER, keyed
 * by its public address (case-blind), all `online`. Named by the server's own name (else
 * its region); should two different servers share a name (a safety net) each
 * is numbered by its address's sorted place, so a name does not hop between servers from one poll to the next.
 * Sorted by name, so the tooltip's order is stable too.
 *
 * No `down` row: a stale server's announcement EXPIRES in Redis and the
 * registry keeps nothing else about it (registry.ts `liveServers` — the index
 * holds only the id, and is tidied when the key is gone), so its name and
 * address are no longer known to anyone.
 */
function serverRows(servers: readonly ServerCounts[]): LivenessServer[] {
  const byName = new Map<string, string[]>();
  for (const { label, address } of picksByAddress(servers).values()) {
    byName.set(label, [...(byName.get(label) ?? []), address]);
  }
  const rows: LivenessServer[] = [];
  for (const [label, addresses] of byName) {
    const sorted = [...addresses].sort();
    sorted.forEach((address, i) => {
      rows.push({ name: sorted.length > 1 ? `${label} ${i + 1}` : label, status: 'online', address });
    });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}

/**
 * Fold the stack's counts into the public payload. PURE — no clock read, no
 * I/O.
 *
 * - `playersOnline` = humans in every match on every game server, PLUS the
 *   pooled captains, PLUS the captains aboard open lobbies (a captain waiting
 *   is a player who is online), PLUS `homeViewers` — an INPUT to this function,
 *   never a side effect inside it.
 * - `liveGames` = matches on every game server, in ANY phase (ruled: boarding
 *   counts) and of any mode. Home viewers, the pool and the lobbies do not
 *   touch it — none of them is a game.
 * - `queue` = the Standard queue as the queue itself reports it. ALWAYS a
 *   block, never null: an empty pool reads `pooled: 0` with the EFFECTIVE arm
 *   minimum, so the front page never has to hardcode the threshold.
 * - `modes` = the per-mode split, for operators only. MATCHES ONLY: queued
 *   captains, lobby captains, private matches and home viewers are in neither
 *   bucket, so the two do not sum to `playersOnline`.
 * - `servers` = one public row per game server (`serverRows`).
 */
export function foldLiveness(sources: LivenessSources, nowMs: number, homeViewers = 0): LivenessPayload {
  const modes = {
    standard: { players: 0, games: 0 },
    soloVsAi: { players: 0, games: 0 },
  };
  let playersOnline = count(homeViewers) + count(sources.queue.pooled) + count(sources.lobbyCaptains);
  let liveGames = 0;
  for (const server of sources.servers) {
    playersOnline += count(server.players);
    liveGames += count(server.matches);
    addMode(modes.standard, server.modes?.standard);
    addMode(modes.soloVsAi, server.modes?.soloVsAi);
  }
  return { playersOnline, liveGames, queue: { ...sources.queue }, modes, serverNow: nowMs, servers: serverRows(sources.servers) };
}

// --- home-screen presence ----------------------------------------------------

/**
 * How long one recorded tab stays counted without polling again.
 *
 * The client polls every 10 s, so this is THREE poll intervals: a viewer
 * survives two consecutive missed polls (a backgrounded tab throttled by the
 * browser, a dropped request) without blinking out of the count, which matters
 * because the number they are reading includes themselves. It is also short
 * enough that a CLOSED tab is gone within half a minute with nothing to
 * unsubscribe. If the client's poll interval moves, this moves with it — 3x is
 * the rule.
 */
export const PRESENCE_TTL_MS = 30_000;

/** Bounds on the client's ephemeral per-tab id (`?c=`). */
const VIEWER_ID_MIN = 8;
const VIEWER_ID_MAX = 64;
/** URL-safe base64 / hex / UUID alphabet: nothing landing in Redis can carry a
 *  separator, a wildcard or a control character. */
const VIEWER_ID_CHARS = /^[A-Za-z0-9_-]+$/;

/**
 * The viewer id from a parsed query bag, or null.
 *
 * ABSENT IS LEGITIMATE and must stay that way: a smoke, a curl, an uptime probe
 * and an operator all poll this route with no `c` at all, and they get the real
 * payload without being counted. So does anything malformed — an oversized id,
 * a repeated `?c=a&c=b` (an ARRAY, which is why the `typeof` check is
 * load-bearing), a value carrying punctuation. Every one of those is silently
 * NOT RECORDED. None is an error: this route answers a population question.
 */
export function viewerIdOf(query: unknown): string | null {
  const raw = typeof query === 'object' && query !== null ? (query as Record<string, unknown>).c : undefined;
  if (typeof raw !== 'string') return null;
  if (raw.length < VIEWER_ID_MIN || raw.length > VIEWER_ID_MAX) return null;
  return VIEWER_ID_CHARS.test(raw) ? raw : null;
}

/**
 * Record these viewers (a poll's valid id, or every counted open stream's) and
 * return the size of the live home-screen set — across every copy, because the
 * set is Redis's.
 *
 * A failure degrades to 0 rather than throwing: the other counts are the more
 * load-bearing half of the payload and must survive losing this one term.
 */
export async function homeViewers(counters: CountersPort, seen: readonly string[]): Promise<number> {
  try {
    return await counters.viewers(COUNTER_KEYS.homeViewers, seen, PRESENCE_TTL_MS);
  } catch {
    return 0;
  }
}

// --- the adapter: one read of the stack + a short cache -------------------------

export interface LiveCountsDeps {
  /** Every live game server (registry.ts). */
  servers: () => Promise<GameServerAnnouncement[]>;
  queue: () => Promise<QueueBlock>;
  lobbies: () => Promise<number>;
  counters: CountersPort;
  /** This Meta API's own name (settings `name`), sent as `apiName` when set. */
  apiName?: string;
  /** EPOCH ms — `serverNow` is a wall clock a client subtracts from its own. */
  now?: () => number;
  /** Test seam; default LIVENESS_READ_TIMEOUT_MS. */
  readTimeoutMs?: number;
}

interface CacheEntry {
  at: number;
  sources: LivenessSources;
}

/**
 * THE CACHE HOLDS THE SOURCES, NOT THE FOLDED PAYLOAD, and it covers the queue,
 * the lobbies and the registry but NOT the viewer count:
 *
 *   1. Presence has to be WRITTEN on every request anyway, cache hit or not, or
 *      a viewer whose polls keep landing inside someone else's cache window
 *      never refreshes their own expiry and ages out while sitting on the page.
 *   2. The number is documented as INCLUDING YOU. A first-time visitor handed a
 *      cached count would be shown one that provably excludes them, and the
 *      correction would arrive a full poll interval later.
 *
 * The cache is this copy's own and is only ever a few-second-old read of
 * Redis: no state lives in it, and any copy answers any poll.
 */
export class LiveCounts {
  private cache: CacheEntry | null = null;
  /** The read that is RUNNING RIGHT NOW, if any: pollers that arrive inside
   *  one read's latency share it instead of each starting their own. */
  private inFlight: Promise<CacheEntry> | null = null;
  private readonly now: () => number;

  constructor(private readonly deps: LiveCountsDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** The cached sources, or null. `0 <= age < TTL`, so a clock that steps
   *  BACKWARDS invalidates the cache rather than pinning it. */
  private cached(): LivenessSources | null {
    if (this.cache === null) return null;
    const age = this.now() - this.cache.at;
    return age >= 0 && age < LIVENESS_CACHE_MS ? this.cache.sources : null;
  }

  /** One real read, failed once it outlasts the read timeout. The clock is
   *  read when the read STARTS: stamped after it finished, a read that took
   *  any time at all would still be "fresh" one cache window after it began,
   *  and a reader on that window (the live streams' tick) would get every
   *  other tick from the cache. A failed read is never cached. */
  private async refresh(): Promise<CacheEntry> {
    const at = this.now();
    const [servers, queue, lobbyCaptains] = await this.timed(Promise.all([
      this.deps.servers(),
      this.deps.queue(),
      this.deps.lobbies(),
    ]));
    const entry: CacheEntry = { at, sources: { servers, queue, lobbyCaptains } };
    this.cache = entry;
    return entry;
  }

  private timed<T>(work: Promise<T>): Promise<T> {
    return withTimeout(work, this.deps.readTimeoutMs ?? LIVENESS_READ_TIMEOUT_MS);
  }

  private async sources(): Promise<LivenessSources> {
    const hit = this.cached();
    if (hit !== null) return hit;
    this.inFlight ??= this.refresh().finally(() => {
      this.inFlight = null;
    });
    return (await this.inFlight).sources;
  }

  /** The public payload. `serverNow` is stamped on EVERY response, cached
   *  sources or not: a stale stamp would be phantom clock skew. */
  async payload(viewer: string | null = null): Promise<LivenessPayload> {
    return this.payloadFor(viewer === null ? [] : [viewer]);
  }

  /** The public payload, recording every viewer in `seen` first (the live
   *  streams' tick: one write for all of this copy's open streams). */
  async payloadFor(seen: readonly string[]): Promise<LivenessPayload> {
    const sources = await this.sources();
    const viewers = await this.timed(homeViewers(this.deps.counters, seen)).catch(() => 0);
    const payload = foldLiveness(sources, this.now(), viewers);
    return this.deps.apiName === undefined ? payload : { ...payload, apiName: this.deps.apiName };
  }

  /** Take `viewer` off the home screen at once (its counted live stream
   *  closed). A failure is swallowed: the entry then ages out on its expiry. */
  async leave(viewer: string): Promise<void> {
    try {
      await this.timed(this.deps.counters.forget(COUNTER_KEYS.homeViewers, viewer));
    } catch {
      // ages out on PRESENCE_TTL_MS instead
    }
  }
}

// --- the routes -------------------------------------------------------------------

export interface LiveRouteDeps {
  live: LiveCounts;
  /** This copy's open live streams (liveStreams.ts); absent = no stream route. */
  streams?: LiveStreamHolder;
}

/** What the stream route needs of the live streams. */
export interface LiveStreamHolder {
  attach(stream: SseStream, viewer: string | null): Promise<void>;
}

/** OPEN (never behind the dev key) and never cached by anyone in between:
 *  every figure is live, and `queue.deadlineAt` is an ABSOLUTE epoch a held
 *  response would pin. */
export function liveRouter(deps: LiveRouteDeps): Router {
  const router = express.Router();

  // `?c=<ephemeral per-tab id>` is the home-screen heartbeat — see `viewerIdOf`.
  router.get('/liveness', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      res.json(await deps.live.payload(viewerIdOf(req.query)));
    } catch {
      // The client reads any non-2xx as "unavailable" and shows no register.
      res.status(503).json({ error: 'the live counts could not be read' });
    }
  });

  // THE PUSHED LIVE DATA (epic-13 amendment 37): the open stream is the tab's
  // presence (`?c=`, the same rule as above); the copy re-reads on its own
  // timer and pushes only a change. Open like `/liveness`.
  const streams = deps.streams;
  if (streams !== undefined) {
    router.get(LIVENESS_STREAM_PATH, async (req: Request, res: Response) => {
      await streams.attach(openSse(res), viewerIdOf(req.query));
    });
  }

  return router;
}
