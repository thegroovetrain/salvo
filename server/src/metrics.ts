// The game server's own measurements (Story 0.3; trimmed by epic-13 amendment
// 14 (a), "Minimum": this server exposes `/health` only — the `/metrics` route
// is gone, and with it the figures only that route reported). What is left is
// what the link announces and what the admission gate reads:
//
//   - `arenaCount()`   matches running in this process.
//   - `localPlayers()` connections, from `matchMaker.stats.local` (the stand-in
//                      the link uses when the arena census cannot be read).
//   - `roomTick()`     ONE MATCH'S sim step, ms: p50 / p95 / max across every
//                      registered room's last ~60 s of steps. It does NOT grow
//                      with the number of rooms.
//   - `serverLoad()`   THE WHOLE SERVER'S TICK, ms: every room's steps inside
//                      one tick period (CONFIG.tick.simDtMs), ADDED UP, over the
//                      last minute. Node runs the rooms one after another, so
//                      this is the figure that grows with room count — and its
//                      p95 is what the admission gate reads (admission.ts,
//                      epic-13 amendment 15).
//
// Nothing here is served over HTTP. The numbers reach an operator through the
// link's log lines (`link.load`, `link.gate`) and the Meta API's key-gated dev
// route, which reads the announcements.
//
// This is adapter/ops code, NOT sim code. Time comes from a MONOTONIC source
// (`performance.now()`), swappable via `__setNowSource()` for deterministic
// tests (the same test-only convention as `resetMetrics()`). The sim purity rule
// that bans wall-clock reads applies to `shared/` and `game/`, not this
// Colyseus-side registry.
//
// THE TICK PATH (`recordTick`) IS O(1) AND ALLOCATES NOTHING FOR THE SERVER
// FIGURE: one clock read, one add, and — once per period — one write into two
// preallocated typed arrays. Every reader runs OFF the tick (the link's
// announce beat).

import { CONFIG } from '@salvo/shared';
import { matchMaker } from 'colyseus';

/** Per-room tick-duration ring: last ~60s at 20Hz. */
const TICK_RING_CAPACITY = 1200;

/** One tick period, ms: the sim step both sides run. */
const PERIOD_MS = CONFIG.tick.simDtMs;
/** How many tick periods the server-load window holds: one minute of them. */
export const SERVER_LOAD_PERIODS = Math.round(60_000 / PERIOD_MS);

/** Handle a room uses to feed its own metrics; opaque to callers. */
export interface RoomMetricsHandle {
  recordTick(durationMs: number): void;
  unregister(): void;
}

/** p50 / p95 / max, ms, and how many samples they were taken over (so a zero
 *  is interpretable). */
export interface TickStats {
  p50: number;
  p95: number;
  max: number;
  samples: number;
}

/** The whole server's tick. `forced` marks the dev override (`setDevTickOverride`):
 *  a figure that stands even on a server with no match. */
export interface ServerLoad extends TickStats {
  forced?: true;
}

interface RoomMetrics {
  ticks: number[];
  tickWrite: number;
}

// --- pure math helpers (exported for direct unit testing) ---------------------

/** Round to 2 decimal places. */
export function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

/**
 * Nearest-rank percentile over an ascending-sorted array.
 * `p` is 0..100; returns 0 for an empty array.
 */
export function nearestRank(sorted: number[], p: number): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const rank = Math.ceil((p / 100) * n);
  const idx = Math.min(Math.max(rank, 1), n) - 1;
  return sorted[idx];
}

/**
 * p50/p95/max (rounded ms) over tick samples, plus the sample count.
 * All zeros when there are no samples.
 */
export function computeTickPercentiles(samples: number[]): TickStats {
  const n = samples.length;
  if (n === 0) return { p50: 0, p95: 0, max: 0, samples: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    p50: round2(nearestRank(sorted, 50)),
    p95: round2(nearestRank(sorted, 95)),
    max: round2(sorted[n - 1]),
    samples: n,
  };
}

// --- clock ---------------------------------------------------------------------

/** Monotonic clock source (ms); swappable for deterministic tests. */
let nowMs: () => number = () => performance.now();

/** Test-only: override the monotonic clock source (mirrors `resetMetrics`). */
export function __setNowSource(fn: () => number): void {
  nowMs = fn;
}

// --- the whole server's tick -----------------------------------------------------
//
// A ring of finished periods: `loadSums[i]` is the summed step time of the
// period whose index is `loadPeriods[i]` (-1 = never written). The period being
// filled lives in two scalars and is flushed into the ring when the first step
// of a LATER period arrives. Preallocated once; the tick path never allocates.

const loadSums = new Float64Array(SERVER_LOAD_PERIODS);
const loadPeriods = new Float64Array(SERVER_LOAD_PERIODS).fill(-1);
let loadWrite = 0;
/** The period being filled; -1 before the first step. */
let openPeriod = -1;
let openSum = 0;
/** The dev override (`setDevTickOverride`); null = read the real figure. */
let devTickOverride: number | null = null;

/** TICK PATH. Add one room's step to the period it landed in. */
function addServerStep(durationMs: number): void {
  const period = Math.floor(nowMs() / PERIOD_MS);
  if (period !== openPeriod) {
    if (openPeriod >= 0) {
      loadSums[loadWrite] = openSum;
      loadPeriods[loadWrite] = openPeriod;
      loadWrite = (loadWrite + 1) % SERVER_LOAD_PERIODS;
    }
    openPeriod = period;
    openSum = 0;
  }
  openSum += durationMs;
}

/**
 * THE WHOLE SERVER'S TICK over the last minute: p50 / p95 / max of the
 * per-period sums, and how many periods. Called OFF the tick (it allocates and
 * sorts). Periods older than the window are ignored, so the figure recovers
 * once load drops, and a server that has stepped nothing for a minute reads
 * `samples: 0`. The period still being filled is left out until it is over.
 */
export function serverLoad(): ServerLoad {
  if (devTickOverride !== null) {
    return { p50: devTickOverride, p95: devTickOverride, max: devTickOverride, samples: 1, forced: true };
  }
  const nowPeriod = Math.floor(nowMs() / PERIOD_MS);
  const oldest = nowPeriod - SERVER_LOAD_PERIODS;
  // (-1 marks a slot never written, whatever the clock reads.)
  const inWindow = (period: number): boolean => period >= 0 && period >= oldest && period < nowPeriod;
  const sums: number[] = [];
  for (let i = 0; i < SERVER_LOAD_PERIODS; i++) {
    if (inWindow(loadPeriods[i])) sums.push(loadSums[i]);
  }
  if (inWindow(openPeriod)) sums.push(openSum);
  return computeTickPercentiles(sums);
}

/**
 * DEV ONLY — reached through `POST /dev/tick`, mounted only under
 * HC_DEV_OPTIONS=1 (devTick.ts), and by tests. A number REPLACES what
 * `serverLoad()` answers (p50 = p95 = max = that number, marked `forced`) so a
 * smoke can shut and reopen the admission gate without loading the server;
 * null clears it.
 */
export function setDevTickOverride(p95: number | null): void {
  devTickOverride = p95;
}

// --- registry ----------------------------------------------------------------

const registry = new Map<string, RoomMetrics>();

/** TICK PATH. One room's step: its own ring, and the server's period sum. */
function pushTick(room: RoomMetrics, durationMs: number): void {
  addServerStep(durationMs);
  if (room.ticks.length < TICK_RING_CAPACITY) {
    room.ticks.push(durationMs);
    return;
  }
  room.ticks[room.tickWrite] = durationMs;
  room.tickWrite = (room.tickWrite + 1) % TICK_RING_CAPACITY;
}

/**
 * Register a room; returns a handle it feeds and unregisters on dispose.
 * Re-registering the same id resets that room's samples.
 */
export function registerRoom(roomId: string): RoomMetricsHandle {
  const room: RoomMetrics = { ticks: [], tickWrite: 0 };
  registry.set(roomId, room);
  return {
    recordTick: (durationMs: number) => pushTick(room, durationMs),
    unregister: () => {
      // Only delete if this handle's room is still the registered one.
      if (registry.get(roomId) === room) registry.delete(roomId);
    },
  };
}

/** How many arenas are running in this process: every ArenaRoom registers at
 *  create and unregisters at dispose. Unlike `matchMaker.stats.local.roomCount`
 *  this counts MATCHES only — what a game server announces over the link
 *  (Story 13.3) and what HC_CAPACITY caps. */
export function arenaCount(): number {
  return registry.size;
}

/** ONE MATCH'S sim step across every registered room's samples. Off the tick. */
export function roomTick(): TickStats {
  const all: number[] = [];
  for (const room of registry.values()) {
    for (const t of room.ticks) all.push(t);
  }
  return computeTickPercentiles(all);
}

/**
 * Connections to this process, from `matchMaker.stats.local`. Guards a
 * throwing/unavailable matchMaker (unit tests, pre-listen) by answering 0
 * rather than throwing.
 */
export function localPlayers(): number {
  try {
    const local = matchMaker.stats.local;
    if (local && typeof local.ccu === 'number') return local.ccu;
  } catch {
    // fall through
  }
  return 0;
}

/** Test-only: clear the registry, the server-load window and the dev override. */
export function resetMetrics(): void {
  registry.clear();
  loadSums.fill(0);
  loadPeriods.fill(-1);
  loadWrite = 0;
  openPeriod = -1;
  openSum = 0;
  devTickOverride = null;
}
