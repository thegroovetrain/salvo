// THE LIVE COUNTS (Story 6.6; moved here by Story 13.3, AC 11) — the public
// `GET /liveness` the home screen polls, and the operator's `GET /metrics`.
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
import type { GameServerAnnouncement, LivenessPayload } from '@salvo/shared';
import { COUNTER_KEYS, type CountersPort } from './countersPort.js';

/** How long one read of the queue, the lobbies and the registry is reused.
 *  Many pollers, one read. */
export const LIVENESS_CACHE_MS = 2000;

/** The queue block the payload carries — the queue's own live counts. */
export type QueueBlock = NonNullable<LivenessPayload['queue']>;

/** The fields of an announcement the fold reads. */
export type ServerCounts = Pick<GameServerAnnouncement, 'matches' | 'players' | 'modes'>;

/** Everything `/liveness` is folded from, read off Redis. */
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
  return { playersOnline, liveGames, queue: { ...sources.queue }, modes, serverNow: nowMs };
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
 * Record this request's viewer (when it carries a valid id) and return the size
 * of the live home-screen set — across every copy, because the set is Redis's.
 *
 * A failure degrades to 0 rather than throwing: the other counts are the more
 * load-bearing half of the payload and must survive losing this one term.
 */
export async function homeViewers(counters: CountersPort, viewer: string | null): Promise<number> {
  try {
    return await counters.viewers(COUNTER_KEYS.homeViewers, viewer, PRESENCE_TTL_MS);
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
  /** EPOCH ms — `serverNow` is a wall clock a client subtracts from its own. */
  now?: () => number;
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

  /** One real read. The clock is read AFTER it settles, so the cache's age is
   *  measured from when the counts were TRUE. A failed read is never cached. */
  private async refresh(): Promise<CacheEntry> {
    const [servers, queue, lobbyCaptains] = await Promise.all([
      this.deps.servers(),
      this.deps.queue(),
      this.deps.lobbies(),
    ]);
    const entry: CacheEntry = { at: this.now(), sources: { servers, queue, lobbyCaptains } };
    this.cache = entry;
    return entry;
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
    const sources = await this.sources();
    const viewers = await homeViewers(this.deps.counters, viewer);
    return foldLiveness(sources, this.now(), viewers);
  }
}

// --- /metrics -------------------------------------------------------------------

/** One live game server, as `/metrics` lists it. Labels, counts and timings
 *  only — no address, nothing per-match, nothing per-ship. */
export interface ServerMetrics {
  id: string;
  region: string;
  build: string;
  version: string;
  capacity: number;
  matches: number;
  players: number;
  tick: { p50: number; p95: number; max: number };
}

export interface MetaMetricsPayload {
  servers: ServerMetrics[];
  totals: {
    servers: number;
    capacity: number;
    matches: number;
    players: number;
    /** The worst server's tick: a total has no percentile of its own. */
    tick: { p95: number; max: number };
  };
}

/** Fold the registry into the operator's view. Pure. */
export function foldMetrics(servers: readonly GameServerAnnouncement[]): MetaMetricsPayload {
  const totals = { servers: servers.length, capacity: 0, matches: 0, players: 0, tick: { p95: 0, max: 0 } };
  const entries = servers.map((s): ServerMetrics => {
    totals.capacity += s.capacity;
    totals.matches += s.matches;
    totals.players += s.players;
    totals.tick.p95 = Math.max(totals.tick.p95, s.tick.p95);
    totals.tick.max = Math.max(totals.tick.max, s.tick.max);
    return {
      id: s.id, region: s.region, build: s.build, version: s.version,
      capacity: s.capacity, matches: s.matches, players: s.players,
      tick: { p50: s.tick.p50, p95: s.tick.p95, max: s.tick.max },
    };
  });
  return { servers: entries, totals };
}

// --- the routes -------------------------------------------------------------------

export interface LiveRouteDeps {
  live: LiveCounts;
  servers: () => Promise<GameServerAnnouncement[]>;
}

/** Both routes are OPEN (never behind the dev key) and never cached by anyone
 *  in between: every figure is live, and `queue.deadlineAt` is an ABSOLUTE
 *  epoch a held response would pin. */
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

  router.get('/metrics', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      res.json(foldMetrics(await deps.servers()));
    } catch {
      res.status(503).json({ error: 'the game servers could not be read' });
    }
  });

  return router;
}
