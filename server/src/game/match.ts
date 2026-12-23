// Match lifecycle — the room's phase state machine, pure logic (zero Colyseus
// imports; ArenaRoom is a thin adapter that forwards join/leave/tick and
// implements the side-effect hooks). Phases:
//
//   waiting   — TWO ROOMS WEAR THIS PHASE (Story 6.1, epic-6 amendment 8), and
//               which one you are in is decided by MatchTimings.expectedCaptains:
//                 · BOARDING (expectedCaptains set — every queue-formed
//                   production room): the held start line. Everyone is on the
//                   water at their spawn, but the helm is dead, nothing
//                   activates and the radar is off (truesight is NOT — "radar
//                   off" means the sensor, not blindness). The countdown does
//                   not arm until the whole seated group is aboard, or until
//                   the boarding grace expires with >= minHumans present.
//                   A grace that expires BELOW minHumans ends the room: the
//                   captains aboard go back to their queue (epic-13 39 m).
//                 · READY ROOM (no expectedCaptains — the dev/sandbox door):
//                   the shipped behavior, unchanged to the byte. Ships
//                   spawn/drive/aim/FIRE freely (including mine drops), but all
//                   damage is suppressed (World.damageEnabled=false; target
//                   practice). Respawn works.
//   gathering — ≥ CONFIG.match.minHumans humans present; the room stays
//               UNLOCKED for joinWindowMs (CONFIG.match.joinWindow) so more
//               captains can pile into the same room. Same weapons-safe
//               policy as waiting; countdownEndT carries the window deadline.
//               Joins never reset the timer. CANCELS back to waiting (WITHOUT
//               unlock — it was never locked) if humans drop below the
//               minimum. joinWindowMs <= 0 skips this phase entirely (legacy:
//               straight to countdown + lock — smokes/tests/batch-sim).
//   countdown — the join window elapsed (or joinWindowMs <= 0 at minHumans);
//               countdownEndT = now + countdown. The room LOCKS (late joiners
//               land in fresh rooms via joinOrCreate). CANCELS back to waiting
//               (and unlocks) if humans drop below the minimum.
//   active    — countdown elapsed: the
//               field is cleared and every hull redeployed to the spawn ring,
//               THEN the storm timeline anchors. Damage live, respawn DISABLED
//               (death → spectator frames, see frames.ts). Sink order is
//               tracked for placement; a player leaving mid-match counts as
//               sunk-at-leave-time.
//   finished  — AFLOAT CAPTAINS ≤ 1 (amendment 4: drones no longer gate the
//               win — see checkWin). winnerId = the survivor, or (mutual
//               destruction, RULING) the LATEST-sunk human — unless the last
//               captains standing went down on the SAME tick, which is a
//               genuine DRAW: winnerId '' (Story 5.2, amendment 14).
//               THE TRANSITION IS HELD OPEN FOR SINKING CAPTAINS (Eric veto
//               2026-08-12, reversing amendment 17): the outcome LATCHES the
//               instant ≤1 captain is afloat, but the phase stays 'active' —
//               damage live, the dying hull firing — until no captain is in
//               its sinking window. Only then does finish() land, with the
//               latched winner. See checkWin.
//               Placements set, one 'results' broadcast, damage frozen; after
//               resultsMs the room disconnects (autoDispose). No new matches
//               in this room.

import {
  CONFIG,
  MAP_STOCK_TIMING,
  isAfloat,
  isSinking,
  type ShiftId,
  type HullId,
  type IndexId,
  type LineId,
  type MatchPhase,
  type ResultsMsg,
  type ResultsRow,
} from '@salvo/shared';
import type { ShipRecord, World } from './world.js';
import { isHuman, isParticipant, type ShipRole } from './participants.js';
import type { HandRecord } from './matchRecord.js';

/**
 * BOARDING GRACE (Story 6.1, epic-6 amendment 8) — the backstop under the
 * "wait for the last loader" gate: `boardingGraceMs` after the FIRST captain
 * seats, the countdown arms anyway provided minHumans are aboard, so one client
 * that never finishes loading cannot hold a formed lobby forever.
 *
 * IT MUST EXCEED Colyseus's 15s DEFAULT_SEAT_RESERVATION_TIME. A reservation
 * the matchmaker has already expired is never going to be consumed, so a
 * shorter grace would give up on a captain who is still legitimately
 * connecting, while a much longer one only stares at a seat that can no longer
 * arrive. 20s = that reservation window plus a 5s connect margin.
 *
 * It lives HERE rather than in shared CONFIG deliberately: it is a SERVER
 * lifecycle timing, not a simulation tunable — no client derives anything from
 * it, and it never travels on the wire.
 */
export const BOARDING_GRACE_MS = 20_000;

/** Countdown/results timing. Overridable per-room via the DEV-ONLY matchOverride. */
export interface MatchTimings {
  countdownMs: number;
  resultsMs: number;
  /** Unlocked gathering window at minHumans, before the countdown arms.
   *  <= 0 collapses to the legacy behavior (immediate countdown + lock). */
  joinWindowMs: number;
  /** Humans required to start the countdown. DEV override; defaults to CONFIG. */
  minHumans?: number;
  /**
   * BOARDING (amendment 8): how many captains the QUEUE seated into this room
   * (sanitizeExpectedCaptains clamps it to [1, playerCap] — the floor was
   * CONFIG.match.minHumans until Story 6-5, which needed 1 to be expressible
   * so a Solo vs AI room could exist at all). Set => the
   * room holds, FROZEN, until they are all aboard (or the grace expires), then
   * runs the countdown.
   *
   * UNDEFINED IS THE COMPATIBILITY CONTRACT: no expectedCaptains means the
   * dev/sandbox door (direct joinOrCreate, every headless smoke, every unit
   * test), whose waiting room behaves EXACTLY as it always has — sailable,
   * weapons-hot, damage merely suppressed. Amendment 8 retires that grammar for
   * production play only; it survives there and only there.
   */
  expectedCaptains?: number;
  /** Boarding backstop (see BOARDING_GRACE_MS). Overridable for tests. */
  boardingGraceMs?: number;
  /** THE LOADED GATE's patience with one captain (see `captainLoaded`):
   *  MAP_STOCK_TIMING.slowCaptainMs when absent. Overridable for tests. */
  slowCaptainMs?: number;
  /**
   * DEV SMOKE ARM (Story 8.10, from `matchOverride.mulligan`, HC_DEV_OPTIONS
   * only): perform the level-zero MULLIGAN for every captain on the first
   * update() tick after the countdown arms, through the very same
   * `world.mulligan()` the wire uses. A headless smoke then sees offer A on
   * its first countdown frame and offer B on the next WITHOUT sending
   * anything, and the captain's own later sentinel is the no-op it should be
   * (the one redraw is spent). Never set in production — `sanitizeRoomOptions`
   * strips the whole matchOverride without the dev env.
   */
  autoMulligan?: boolean;
}

export function defaultTimings(): MatchTimings {
  return {
    countdownMs: CONFIG.match.countdown,
    resultsMs: CONFIG.match.resultsSeconds * 1000,
    joinWindowMs: CONFIG.match.joinWindow,
    boardingGraceMs: BOARDING_GRACE_MS,
  };
}

/** The side effects the state machine may trigger — implemented by the room. */
export interface MatchHooks {
  /** Close the room to new joins (countdown start). */
  lock(): void;
  /** Reopen the room (countdown cancelled). */
  unlock(): void;
  // (The drone-fill seam died with the fill itself — Story 5.6, amendment 41.
  // Nothing runs at countdown end but the field reset and the storm anchor;
  // PvE fleets arrive on their own wave clock, in the World.)
  /** Broadcast the one-time end-of-match results message. */
  broadcastResults(msg: ResultsMsg): void;
  /**
   * Tell everyone still aboard to REJOIN THE QUEUE rather than land home
   * (Story 6.3, epic-6 amendment 15). Fired at most once, from one of the two
   * sealed-room collapses — the countdown collapse in notifyRosterChanged, or
   * the boarding grace ending below minHumans (collapseShortBoarding, epic-13
   * amendment 39 m) — and nowhere else, IMMEDIATELY BEFORE disconnect() — the survivor of a 2-captain cohort that lost its
   * partner was one captain short through nobody's fault, and making them pay
   * a full menu trip plus another 2:00 wait for someone else's disconnect is
   * the thing Eric ruled out. The signal is best-effort: if it cannot be
   * delivered the disconnect below still lands, which is exactly today's
   * behaviour.
   */
  requeue(): void;
  /** Gracefully disconnect every client (room disposes via autoDispose). */
  disconnect(): void;
  /**
   * THE NO-SHOWS (epic-13 amendment 39 k). Fired at most once, at the moment
   * the boarding grace arms the countdown over a cohort that is not all
   * aboard: `missing` expected captains never boarded (they left while the
   * match was being made, or never arrived). The room decides what becomes of
   * their berths — a bot each when the match was formed with bot fill on,
   * nothing otherwise; the Match never learns which. Runs BEFORE the countdown
   * starts, so whatever it adds is in the water long before activate()'s
   * participant snapshot. Optional: absent = the berths stay empty.
   */
  fillNoShows?(missing: number): void;
}

/** What the room should do with a non-consented disconnect (story 0.2). */
export type DropPolicy = 'hold' | 'teardown';

/**
 * Drop policy for a non-consented disconnect: offer the reconnect grace window
 * ('hold' — the ship keeps sailing under its last stored input) ONLY when ALL
 * of the following hold:
 *   - the close was a genuine abnormal/network drop the SDK auto-reconnects on
 *     (reconnectableClose — the room maps the WebSocket close code; see
 *     ArenaRoom.RECONNECTABLE_CLOSE_CODES). PUNITIVE closes — rate-limit /
 *     malformed-message kicks (WITH_ERROR 4002), server shutdown, etc. — are
 *     NOT reconnectable and must fall through to teardown, or a kicked client
 *     holding its reconnectionToken could walk right back in (matchMaker.
 *     reconnect() bypasses onAuth) or stall the endgame as a headless ghost.
 *   - the match is active (a ghost must never arm or hold the countdown, and
 *     the results window / sandbox rooms have nothing to hold),
 *   - the session still owns a ship,
 *   - that hull is still afloat (a dead spectator has nothing to resume into).
 * Everything else gets today's immediate leave teardown. Pure so the FULL
 * matrix stays unit-testable without a transport.
 */
export function dropPolicy(
  matchActive: boolean,
  hasShip: boolean,
  shipAlive: boolean,
  reconnectableClose: boolean,
): DropPolicy {
  return matchActive && hasShip && shipAlive && reconnectableClose ? 'hold' : 'teardown';
}

/**
 * Effective consecutive-tick-error tolerance before the room aborts. Parsed from
 * an operator override (a positive integer), clamped to [1, 100] so a fat-finger
 * value like 1e9 can't effectively disable containment (or unthrottle error
 * logging). On a missing/invalid override it defaults to 3 in production and 1
 * elsewhere (dev fails fast, prod rides out a transient blip). Env-independent by
 * design — the caller reads process.env and the prod flag; this stays pure so the
 * policy is unit-testable.
 */
export function resolveTickErrorTolerance(overrideRaw: string | undefined, isProd: boolean): number {
  const n = Number(overrideRaw);
  if (Number.isInteger(n) && n > 0) return Math.min(n, 100);
  return isProd ? 3 : 1;
}

/** Abort decision: the room gives up once consecutive failures reach tolerance. */
export function shouldAbortOnTickError(consecutiveFailures: number, tolerance: number): boolean {
  return consecutiveFailures >= tolerance;
}

/**
 * How a match ended (amendment 53) — the abandonment classification the balance
 * evidence needs, so a quit-out match isn't read as a fought-out one:
 *   lastHumanSunk — NO captain was left standing: mutual destruction, or the
 *                   last captain sinking to storm/combat, or the last captain
 *                   quitting out (which is recorded as a sink-at-leave-time and
 *                   is therefore indistinguishable here BY DESIGN — see below).
 *   fieldCleared  — the winner is alive with everything else gone.
 *
 * `'lastHumanLeft'` IS RETIRED (Story 6.3, epic-6 amendment 16). It was
 * UNREACHABLE through any real socket session: ArenaRoom steps the world and
 * the match synchronously, so a departure can never land between a sink and the
 * next win check, and the only thing that ever produced it was a unit test
 * driving sink-then-leave with no tick between. Removed under the project's
 * standing "no dead knob survives" rule rather than kept as a category only a
 * synthetic test can reach — and the trigger plumbing that fed it went with it
 * (there is no WinTrigger any more; classifyEnd reads the latched winner alone).
 *
 * Telemetry only: this rides the `match.end` log line, never the wire.
 */
export type MatchEndCause = 'lastHumanSunk' | 'fieldCleared';

/**
 * WHAT THE MATCH RESOLVED TO (Story 6.3, amendment 16) — the discriminator
 * `winnerClass` alone cannot carry, because null means BOTH "a genuine draw"
 * and "the winner lookup missed", so no consumer could ever count draws.
 * Authoritative: derived from the LATCHED winner resolution that finish()
 * consumed (`winnerId === ''` is amendment 14's same-tick wipe), never from a
 * roster re-scan.
 */
export type MatchOutcome = 'winner' | 'draw';

/**
 * SAFETY-NET margin over the sinking window for the hard finish deadline —
 * see checkWin. This is a NET, not a mechanism: the window is bounded and
 * founderSinking is a STEP_ORDER row, so every sinking captain founders by
 * construction and the deadline never fires in a healthy sim. It exists
 * because a match that can never finish is catastrophic, and the one thing
 * worse than a truncated window is a room stuck 'active' forever if the
 * founder edge ever breaks. One second ≈ 20 ticks of slack over the widest
 * legitimate hold.
 */
const FINISH_DEADLINE_MARGIN_MS = 1000;

/**
 * Pure, room-agnostic telemetry aggregate for a match, assembled sim-side so the
 * numbers stay unit-testable without a Colyseus room. The room decorates it with
 * identity (matchId, mode) before emitting `match.end`. Safe to call in any
 * phase: everything reads zero/empty/null until a match activates and finishes.
 */
export interface MatchEndSummary {
  /** All combatants captured at activation. */
  rosterSize: number;
  /** hullId -> combatant count. */
  rosterByClass: Record<string, number>;
  /** (finishedAt - activatedAt) in seconds, rounded to 1 decimal; 0 if unfinished. */
  durationS: number;
  /** Winner participant's hull id, or null when there is no winner yet. */
  winnerClass: string | null;
  /** hullId -> summed kills across combatants. */
  killsByClass: Record<string, number>;
  /** Sinks with no attributable killer (storm deaths) observed while active. */
  stormDeaths: number;
  /** How the match ended (amendment 53). Before a finish this reads the
   *  no-survivor default ('lastHumanSunk'); durationS 0 + winnerClass null are
   *  what mark a summary as not-yet-finished. */
  endedBy: MatchEndCause;
  /**
   * WINNER OR DRAW (amendment 16) — the explicit discriminator, so a genuine
   * same-tick wipe is countable instead of hiding inside `winnerClass: null`.
   * Reads 'winner' on an UNFINISHED summary, exactly as `endedBy` reads its own
   * pre-finish default: `durationS === 0` is what marks a summary
   * not-yet-finished, and this field never becomes that flag.
   */
  outcome: MatchOutcome;
}

/**
 * THE win predicate (Story 5.1 AC; amendment 4) — a CAPTAIN still in the fight.
 *
 * One predicate over lifecycle state, expressed once and reused: checkWin() is
 * the only rule, afloatCaptains() its only collector. There is no second,
 * near-identical walk of world.ships deciding who counts.
 *
 * `isAfloat` is the seam — and Story 5.2 RULED it (amendment 14): a SINKING
 * hull is NOT win-eligible. The outcome is decided at sink-entry, exactly as
 * shipped, so this predicate deliberately keeps the isAfloat answer and the
 * five-second window changes nothing about who won (D4's "later sinker wins"
 * clause is dead — with a flat window, sink-entry order IS founder order).
 *
 * THE SEAM (Story 6.3, amendment 13): the win side of the old `isDrone` flag
 * reads `isParticipant` — "does this hull CONTEST the outcome" — so a Story
 * 6.4 AI captain wins, places and holds the finish exactly as a human does,
 * with no edit here. `isHuman` is a DIFFERENT question and gates a different
 * thing (minHumans / countdown arming — see humanCount).
 */
function isAfloatCaptain(s: ShipRecord): boolean {
  return isParticipant(s) && isAfloat(s.lifecycle);
}

/** Snapshot of a participant's identity + tallies (survives their ship's removal). */
export interface Participant {
  name: string;
  /** The hull's ROLE at activation (Story 6.3 — was the `isDrone` boolean).
   *  Read only through participants.ts's predicates. */
  role: ShipRole;
  hullId: HullId;
  kills: number;
  damageDealt: number;
  /** Airdrops this combatant collected (Story 10.9 — `ShipRecord.dropsTaken`;
   *  a wreck pickup counts once), snapshotted exactly as `damageDealt` is. */
  dropsTaken: number;
  /** THE BUILD AND THE HAND LOG (Story 8.21, R3 "leavers yes"): the seat's
   *  Shift (Story 10.4 — was the gun), the fitted card ids (fit order, repeats intact), every hand dealt and
   *  the levels still unspent — snapshotted with the tallies at leave and at
   *  finish, COPIED (hands deep), so `buildMatchRecord` reads a leaver whose
   *  record is long gone. Server-private: never on `ResultsMsg`. */
  shift: ShiftId;
  cards: LineId[];
  hands: HandRecord[];
  bankedLevels: number;
  /** The exhausted hull's bonus points per index (Story 10.7, R5) — part of
   *  the build, snapshotted beside `cards`. */
  indexBonus: Record<IndexId, number>;
}

/** A fresh participant snapshot of `ship` — every field COPIED, never aliased
 *  (the snapshot outlives the record). The one constructor activate(), the
 *  finish backfill and snapshotStats share (Story 8.21). */
function participantOf(ship: ShipRecord): Participant {
  return {
    name: ship.name,
    role: ship.role,
    hullId: ship.hullId,
    kills: ship.kills,
    damageDealt: ship.damageDealt,
    dropsTaken: ship.dropsTaken,
    shift: ship.shift,
    cards: [...ship.cards] as LineId[],
    hands: ship.hands.map((h) => ({ ...h, offered: [...h.offered] })),
    bankedLevels: ship.bankedLevels,
    indexBonus: { ...ship.indexBonus },
  };
}

/** `rec[key] += n` on a tally that starts at 0. */
function addTo(rec: Record<string, number>, key: string, n: number): void {
  rec[key] = (rec[key] ?? 0) + n;
}

export class Match {
  phase: MatchPhase = 'waiting';
  /** CURRENT-PHASE deadline (server ms): the gathering window's end during
   *  'gathering', the countdown's end during 'countdown', 0 otherwise. The
   *  room mirrors it verbatim onto ArenaState.countdownEndT — the phase
   *  string disambiguates which deadline a client is reading. */
  countdownEndT = 0;
  /** Winner's id once finished ('' before). */
  winnerId = '';
  /** Server ms the match went active (0 before activation). Telemetry duration base. */
  activatedAt = 0;
  /** placement per participant id, filled when the match finishes. */
  readonly placements = new Map<string, number>();

  /** Killer-less sinks (storm deaths) observed during the active phase. */
  private stormDeaths = 0;

  /** Server ms the FIRST captain came aboard, null before — the boarding
   *  grace's base (see markBoardingStart). Meaningless in a non-boarding room,
   *  where it is written but never read. */
  private boardingSince: number | null = null;
  /** THE LOADED GATE (the map maker plan, Eric 2026-12-22). A boarding room's
   *  captains who have said their game is built (`captainLoaded`)... */
  private readonly loadedCaptains = new Set<string>();
  /** ...and the server ms each captain was first seen aboard: a captain who
   *  has not said so `slowCaptainMs` after that no longer holds the countdown. */
  private readonly aboardSince = new Map<string, number>();
  /** The no-shows were counted (see reportNoShows): never twice. */
  private noShowsReported = false;
  /** The boarding grace ended with too few captains aboard and the room was
   *  ended (amendment 39 m). Latched: it fires once and never arms after. */
  private boardingCollapsed = false;

  /** Terminal cause, written once in finish(). The pre-finish value is derived
   *  from the same winner-resolution state a sunk-out finish reads (no alive
   *  survivor, no winnerId), never from a clock or the room. */
  private endedBy: MatchEndCause = 'lastHumanSunk';

  /** Participant ids in sink order (earliest first), DRONES INCLUDED — the
   *  order is the raw record; computePlacements() is what filters it to
   *  captains. Later sink = better placement. */
  private readonly sinkOrder: string[] = [];
  /** SINK-ENTRY timestamp (world.now ms) per sinkOrder entry — amendment 14's
   *  draw detector: two captains sharing a stamp went down on the same tick.
   *  Kept beside (not inside) sinkOrder so the ordered record stays the plain
   *  array every existing consumer walks. */
  private readonly sinkTimes = new Map<string, number>();
  /** Ids scuttled by onPlayerLeave (Story 6.7, R3/R4): their killer-less
   *  `sunk` is a departure, not a storm death — consumeSinks reads this to
   *  keep stormDeaths honest. Cleared at activate(). */
  private readonly scuttled = new Set<string>();
  /** Departed captains whose hull is still in its sinking window. The client
   *  is gone, so nothing external will remove the ship — reapDeparted() takes
   *  it at founder, preserving the full Story 5.2 window. */
  private readonly departed = new Set<string>();
  /** Everyone present at activation, drones included (stats refreshed on
   *  exit/finish). Telemetry reads all of it; the results rows read the
   *  captains only. */
  private readonly participants = new Map<string, Participant>();
  /** Captains who left DURING THE COUNTDOWN — dealt the opening hand (maybe
   *  redrawn, maybe spent) and gone before 0:00. The activation roster above
   *  is rebuilt without them, so they live here and reach the match record
   *  with placement 0 and no kills (Eric 2026-09-30, Story 8.21 review gate:
   *  *"If the game starts, I want the player's choices tracked."*). Server-
   *  private; one match per room, so never cleared. */
  private readonly countdownLeavers = new Map<string, Participant>();
  private finishedAt = 0;
  private disconnectFired = false;

  // --- THE OUTCOME LATCH (Eric veto 2026-08-12, REVERSING amendment 17) -------
  //
  // The outcome is still decided at sink-entry (amendment 14 holds verbatim:
  // "sinking does not affect the outcome") — but the TRANSITION to 'finished'
  // now waits for every sinking CAPTAIN's window. The first checkWin() to
  // find ≤1 afloat captain writes ALL THREE fields exactly once; every later
  // check only asks "may we finish yet?". Latched, never re-derived: the
  // loser's revenge shot can sink the pending winner mid-window without
  // moving the result — that hull still wins, and the match then waits for
  // ITS window too.
  /** True once the outcome is decided. Written exactly once per match. */
  private outcomeLatched = false;
  /** The afloat captain at latch time (winner), or undefined on a zero-afloat
   *  latch (wipe/leave). Kept as the ShipRecord for finish()'s P2 backfill
   *  and classifyEnd — it may be sinking, or even removed, by finish time. */
  private latchedWinner: ShipRecord | undefined;
  /** The RESOLVED winner id, frozen at latch time: the afloat captain, else
   *  the latest-sunk human, else '' (the amendment-14 draw). finish() uses
   *  this verbatim — the win determination is never re-run. */
  private latchedWinnerId = '';
  /** Hard finish deadline (server ms) — the safety net, not the mechanism.
   *  Re-armed to now + window + margin at the latch and again at every
   *  post-latch CAPTAIN sink (the revenge case extends the legitimate hold),
   *  so it strictly bounds every window it could ever wait on. Past it the
   *  finish fires regardless of lifecycle state. */
  private finishDeadline = 0;
  /** DEV smoke arm armed for the next tick (MatchTimings.autoMulligan). */
  private autoMulliganPending = false;

  constructor(
    private readonly world: World,
    private readonly timings: MatchTimings,
    private readonly hooks: MatchHooks,
  ) {
    this.applyPolicy();
  }

  /** Humans required to start the countdown (DEV override, else CONFIG). */
  private get minHumans(): number {
    return this.timings.minHumans ?? CONFIG.match.minHumans;
  }

  /** A QUEUE-FORMED room — the only rooms amendment 8's boarding applies to.
   *  Everything conditional on this is exactly what keeps the dev/sandbox door
   *  byte-identical to the shipped ready room. */
  private get boardingRoom(): boolean {
    return this.timings.expectedCaptains !== undefined;
  }

  /**
   * THE BOARDING COUNT (Story 13.5, epic-13 amendment 39 (f), Q5
   * SYNCHRONIZING): `boarded` is the boarding gate's OWN count — real
   * connected captains, never a bot (humanCount) — and `expected` the human
   * captains this match was formed for (0 in a non-boarding room: the
   * dev/sandbox door has no formed cohort). Counts only; the room mirrors
   * them onto the public schema while the match is boarding.
   */
  boardingCount(): { boarded: number; expected: number } {
    // In a formed room the count is of captains whose game is BUILT (the
    // loaded gate): that is what the room is waiting for.
    const boarded = this.boardingRoom ? this.loadedCount() : this.humanCount();
    return { boarded, expected: this.timings.expectedCaptains ?? 0 };
  }

  /**
   * THE LOADED GATE: captain `id`'s browser has built its game (`MSG.loaded`).
   * Counted ONCE per captain and only for a captain who is aboard — a repeat,
   * a stranger's id or a bot's changes nothing. The countdown arms at once if
   * this was the last one waited for. In a room with no formed cohort (the
   * dev/sandbox door) nothing reads it.
   */
  captainLoaded(id: string): void {
    const ship = this.world.ships.get(id);
    if (ship === undefined || !isHuman(ship) || this.loadedCaptains.has(id)) return;
    this.loadedCaptains.add(id);
    // The last one waited for: the gate re-runs now, not a tick later.
    if (this.phase === 'waiting' && this.boardingRoom) this.notifyRosterChanged();
  }

  /** Captains aboard who have loaded. */
  private loadedCount(): number {
    let n = 0;
    for (const s of this.world.ships.values()) if (isHuman(s) && this.loadedCaptains.has(s.id)) n += 1;
    return n;
  }

  /** Has every captain aboard loaded — or been aboard `slowCaptainMs` without
   *  saying so? A slow captain stays seated and comes in late. */
  private captainsLoadedOrSlow(): boolean {
    const patience = this.timings.slowCaptainMs ?? MAP_STOCK_TIMING.slowCaptainMs;
    for (const s of this.world.ships.values()) {
      if (!isHuman(s) || this.loadedCaptains.has(s.id)) continue;
      if (this.world.now < (this.aboardSince.get(s.id) ?? this.world.now) + patience) return false;
    }
    return true;
  }

  /** Call after any join (and after onPlayerLeave): opens/cancels the
   *  gathering window and starts/cancels the countdown. Joins during
   *  gathering deliberately change nothing — the window timer never resets. */
  notifyRosterChanged(): void {
    this.markBoardingStart();
    const enough = this.humanCount() >= this.minHumans;
    if (this.phase === 'waiting' && enough) {
      this.armFromWaiting();
    } else if (this.phase === 'gathering' && !enough) {
      // Back to waiting WITHOUT unlock(): the gathering room was never locked.
      this.phase = 'waiting';
      this.countdownEndT = 0;
      this.applyPolicy();
    } else if (this.phase === 'countdown' && !enough) {
      this.phase = 'waiting';
      this.countdownEndT = 0;
      // The start line stands down with the countdown (Story 8.10): no
      // mulligan while the room waits. The banked level and the hand STAY —
      // the room is still pre-live, and a re-arm grants nothing more to a hull
      // that already holds its opening (World's per-ship `openingGranted`),
      // while a captain who joins during the wait gets one at their own
      // re-arm.
      this.world.countdownOpen = false;
      this.autoMulliganPending = false;
      this.applyPolicy();
      // A QUEUE-FORMED room is never unlocked (Eric ruling 2026-08-15: "No more
      // late arrivals"). Its cohort was fixed the moment the queue formed it, so
      // re-opening the door here would let a stranger join a lobby that had
      // already closed. The dev/sandbox ready room keeps unlocking exactly as it
      // always has.
      if (!this.boardingRoom) {
        this.hooks.unlock();
      } else {
        // ...but a SEALED room that has fallen below minHumans can never refill,
        // so returning it to `waiting` would strand the survivor in a frozen
        // ocean with no exit but a page reload. It is only reachable by a
        // 2-captain lobby losing one during the countdown (any larger cohort
        // still has `enough`). Collapse the room instead: the survivor lands
        // home and can re-queue. RULED SINCE (epic-6 amendment 15): the
        // survivor goes back to the QUEUE rather than home — Eric took a third
        // option amendment 10 never offered. requeue() is the signal, and it
        // fires IMMEDIATELY BEFORE the collapse it annotates; the disconnect is
        // unchanged, so an undelivered signal is no worse than today. Only a
        // BOT-LESS arena reaches this: a bot-filled one (solo, a bot-filled
        // private lobby, or the standard queue with its bot fill on — Story
        // 10.11, epic-10 amendment 20) runs at minHumans 1, so its lone
        // survivor still has `enough` and plays on against the bots.
        this.hooks.requeue();
        this.hooks.disconnect();
      }
    }
  }

  /**
   * A client left. Owns the departure so a mid-match leave is snapshotted
   * first: it counts as sunk-at-leave-time for placement, then the win check
   * runs against the post-departure roster.
   *
   * THE SCUTTLE (Story 6.7, Eric rulings R3/R4/R5, 2026-08-18): a mid-match
   * departure of a still-afloat participant is a REAL SINKING, not a silent
   * deletion. `world.sinkShip(id)` with no killer produces the proper `sunk`
   * event (public via the register's combatant clause), the kill-feed line and
   * the plume, credits NOBODY by construction (creditKill bails on an
   * undefined `by` — no kill tally, no XP, no bounty bonus), and leaves the
   * hull `sinking`, so an abandoning captain can never be the last one afloat.
   * Grace expiry and a consented ABANDON MATCH both arrive here through the
   * room's one teardown, so they are IDENTICAL by construction (R4), and the
   * departure reads as an ordinary sinking with no new copy (R5).
   *
   * Placement is booked ONCE: recordSink here stamps the leave tick (today's
   * value), and consumeSinks' later read of the scuttle's `sunk` event is a
   * no-op against sinkOrder's dedupe. The hull is NOT removed at leave —
   * removing it would truncate the Story 5.2 sinking window (and would delete
   * the wreck record the sunk row's public clause gates on before the event is
   * even framed). reapDeparted() removes it at founder; nothing external can,
   * because the client is gone. A hull already sinking (or already a wreck)
   * when its captain leaves keeps the shipped immediate removal — its `sunk`
   * already went out, and the sinkingWindow suite pins the prompt finish.
   */
  onPlayerLeave(id: string): void {
    const ship = this.world.ships.get(id);
    const contests = ship && this.phase === 'active' && this.participants.has(id);
    if (contests) {
      this.snapshotStats(ship);
      this.recordSink(id);
    }
    if (contests && isAfloat(ship.lifecycle)) {
      this.scuttled.add(id); // consumeSinks: this killer-less sunk is no storm death
      this.departed.add(id); // reapDeparted: remove at founder, not before
      // No killer — credits nobody by construction. `scuttle`: the wreck crate
      // is left only if the hull was in combat (Eric 2026-11-09, world.inCombat).
      this.world.sinkShip(id, undefined, { scuttle: true });
    } else if (!this.departed.has(id)) {
      this.keepCountdownLeaver(id, ship); // before the hull goes (Story 8.21)
      // Not the repeat-leave case: core can route onLeave twice (the
      // drop -> failed-reconnect path), and a second call for a hull we
      // already scuttled must not truncate the deferred window.
      this.world.removeShip(id);
    }
    this.notifyRosterChanged();
    if (this.phase === 'active') this.checkWin();
  }

  /** A captain leaving DURING THE COUNTDOWN keeps its choices for the record
   *  (see countdownLeavers): snapshotted here, before onPlayerLeave removes
   *  the hull. Any other phase, or a non-participant, keeps nothing. */
  private keepCountdownLeaver(id: string, ship: ShipRecord | undefined): void {
    if (ship === undefined || this.phase !== 'countdown' || !isParticipant(ship)) return;
    this.countdownLeavers.set(id, participantOf(ship));
  }

  /**
   * Remove departed hulls whose sinking window has run out (Story 6.7). The
   * scuttle leaves the ship in the world so the window plays in full; once
   * founderSinking has taken the `founder` edge (lifecycle 'sunk'), nothing
   * else will ever remove it — the client is gone — so the match reaps it
   * here. Runs every update() in every phase: a match can finish while a
   * departed hull is still mid-window, and the wreck must still be reaped.
   */
  private reapDeparted(): void {
    for (const id of this.departed) {
      const ship = this.world.ships.get(id);
      if (ship !== undefined && isSinking(ship.lifecycle)) continue; // window still open
      this.departed.delete(id);
      if (ship === undefined) continue;
      // Story 8.21 (review gate, both hunters): the scuttled hull stays on the
      // water for its window and can still be CREDITED there — a torpedo it
      // launched sinks someone, the kill banks a level, a hand is dealt. The
      // leave-time snapshot predates that; refreshing it here, at the hull's
      // last moment, makes the leaver's record the same whether the match
      // finished during the window (finish re-snapshots) or after it.
      this.snapshotStats(ship);
      this.world.removeShip(id);
    }
  }

  /**
   * THE BOARDING GATE (amendment 8): may the countdown arm yet? True the
   * instant every seated captain is aboard AND has loaded (or has been aboard
   * `slowCaptainMs` — the loaded gate), and true again once the grace has
   * run out — that second clause is the backstop, not the mechanism, and it
   * still needs `enough` from notifyRosterChanged (a grace expiry below
   * minHumans arms nothing; update()'s collapseShortBoarding ends that room).
   *
   * Without expectedCaptains this is a constant `true`, which is precisely why
   * the dev/sandbox path through notifyRosterChanged is unchanged.
   */
  private boardingReady(): boolean {
    const expected = this.timings.expectedCaptains;
    if (expected === undefined) return true;
    if (this.boardingCollapsed) return false; // an ended room starts nothing
    if (this.humanCount() >= expected && this.captainsLoadedOrSlow()) return true;
    return this.boardingGraceOver();
  }

  /** Has the boarding grace run out (it runs from the first captain aboard)? */
  private boardingGraceOver(): boolean {
    return (
      this.boardingSince !== null &&
      this.world.now >= this.boardingSince + (this.timings.boardingGraceMs ?? BOARDING_GRACE_MS)
    );
  }

  /**
   * TOO FEW ABOARD WHEN THE GRACE ENDS (epic-13 amendment 39 m, Eric: "Back to
   * matchmaking"). The cohort is sealed, so a boarding room still below
   * minHumans when its grace runs out can never start: it ends, and the
   * captains aboard go back to the queue they came from — the same
   * requeue-then-disconnect pair, in the same order, as the countdown collapse
   * in notifyRosterChanged. Once. A bot-filled room runs at minHumans 1, so
   * any captain aboard is enough and it never comes here; with nobody aboard
   * there is nobody to send back. True when the room is (already) ended.
   */
  private collapseShortBoarding(): boolean {
    if (this.boardingCollapsed) return true;
    const aboard = this.humanCount();
    if (aboard === 0 || aboard >= this.minHumans || !this.boardingGraceOver()) return false;
    this.boardingCollapsed = true;
    this.hooks.requeue();
    this.hooks.disconnect();
    return true;
  }

  /** A waiting boarding room's own clock: end it when the grace ran out with
   *  too few aboard (39 m), else re-run the one gate that arms. */
  private tickBoarding(): void {
    if (this.phase !== 'waiting' || !this.boardingRoom) return;
    if (!this.collapseShortBoarding()) this.notifyRosterChanged();
  }

  /** Stamp the boarding grace's base the first time ANY captain is aboard.
   *  Written once and NEVER moved by a later join, leave or rejoin — the same
   *  anti-hostage posture the queue's armedAtMs takes (amendment 3). Nullable
   *  rather than 0-sentinelled because a room's clock legitimately reads 0 at
   *  the tick the first captain seats. */
  private markBoardingStart(): void {
    for (const s of this.world.ships.values()) {
      if (isHuman(s) && !this.aboardSince.has(s.id)) this.aboardSince.set(s.id, this.world.now);
    }
    if (this.boardingSince === null && this.aboardSince.size > 0) this.boardingSince = this.world.now;
  }

  /** The boarding gate opened: tell the room, ONCE, how many expected captains
   *  are not aboard (amendment 39 k). Zero — the whole cohort boarded, or the
   *  room has no expected cohort — says nothing. */
  private reportNoShows(): void {
    if (this.noShowsReported) return;
    this.noShowsReported = true;
    const missing = (this.timings.expectedCaptains ?? 0) - this.humanCount();
    if (missing > 0) this.hooks.fillNoShows?.(missing);
  }

  /** waiting + minHumans: hold for boarding, else take the shipped arm path. */
  private armFromWaiting(): void {
    if (!this.boardingReady()) return; // BOARDING HOLD — the last loader isn't in yet
    this.reportNoShows();
    // joinWindowMs <= 0 collapses synchronously to the legacy behavior:
    // straight to countdown + lock (smokes/tests/batch-sim fast path).
    if (this.timings.joinWindowMs > 0) this.openGathering();
    else this.startCountdown();
  }

  /** Advance the state machine one tick. Call right after world.step(). */
  update(): void {
    this.reapDeparted(); // scuttled leavers whose window ran out (Story 6.7)
    this.tickAutoMulligan(); // DEV smoke arm only — a no-op on every other path
    // THE BOARDING BACKSTOP'S CLOCK (amendment 8). boardingReady() turns true
    // on its own timer with no roster event to announce it, so a waiting
    // boarding room re-runs the one gate that arms. Confined to queue-formed
    // rooms so a dev/sandbox room's update() is byte-identical.
    this.tickBoarding();
    if (this.phase === 'gathering' && this.world.now >= this.countdownEndT) {
      this.startCountdown();
      // Return so 'countdown' is synced to clients for at least one tick even
      // under degenerate dev timings (countdownMs <= 0 would otherwise cascade
      // gathering -> countdown -> active inside a single update).
      return;
    }
    if (this.phase === 'countdown' && this.world.now >= this.countdownEndT) this.activate();
    if (this.phase === 'active') {
      this.consumeSinks();
      this.checkWin();
    }
    if (this.phase === 'finished') this.maybeDisconnect();
  }

  // --- transitions -----------------------------------------------------------

  /** minHumans reached with a real join window: hold the room OPEN so more
   *  captains can gather. No lock — that fires at the countdown transition. */
  private openGathering(): void {
    this.phase = 'gathering';
    this.countdownEndT = this.world.now + this.timings.joinWindowMs;
    this.applyPolicy();
  }

  /** Arm the countdown and LOCK the room — from waiting (joinWindowMs <= 0
   *  legacy path) or from a gathering window that just expired. The one place
   *  lock() ever fires. */
  private startCountdown(): void {
    this.phase = 'countdown';
    this.countdownEndT = this.world.now + this.timings.countdownMs;
    // THE OPENING (Story 8.10, FR48): the sim learns the phase through ONE
    // flag — it holds no Match reference — and every participant banks its
    // level-zero offer BEFORE the policy and the lock, so the very first
    // countdown frame a client receives already carries `pts 1 / lvl 0 /
    // offer[4]`. Called on EVERY arming: `World.grantOpening()` is idempotent
    // per hull (the 8.10 review, P2), so a countdown that cancelled back to
    // `waiting` and re-armed banks nothing extra for the hulls that stayed and
    // a full opening for whoever joined in between.
    this.world.countdownOpen = true;
    this.world.grantOpening();
    this.applyPolicy();
    this.hooks.lock();
    // The dev smoke arm redraws on the NEXT tick, not this one (see
    // MatchTimings.autoMulligan): a smoke must be able to see offer A first.
    this.autoMulliganPending = this.timings.autoMulligan === true;
  }

  /**
   * The dev smoke arm (MatchTimings.autoMulligan), run unconditionally from
   * update() so the state machine's own branch count does not move. Fires at
   * most once per countdown: the first tick after the arm, for every captain,
   * through the public wire path. A bot is deliberately skipped — bots never
   * redraw (amendment 60).
   */
  private tickAutoMulligan(): void {
    if (!this.autoMulliganPending) return;
    this.autoMulliganPending = false;
    for (const s of this.world.ships.values()) {
      if (s.role === 'captain') this.world.mulligan(s);
    }
  }

  /** Countdown end → active. Field reset, THEN the storm anchors — which is
   *  also the PvE wave clock's zero (Story 5.6: waves fire off zone start).
   *
   *  A QUEUE-FORMED room HOLDS THE START LINE (Eric ruling 2026-08-16): its
   *  captains were placed on the ring at boarding and have been looking at that
   *  spot ever since (epic-6 amendment 8 point 3), so the reset must not re-roll
   *  it out from under them. The dev/sandbox ready room passes false and keeps
   *  the shipped re-roll, which is load-bearing there — captains really sail
   *  away and fire during its waiting phase. */
  private activate(): void {
    // THE START LINE IS GONE FIRST (Story 8.10): the mulligan window shuts
    // before anything else moves, so nothing inside this transition can
    // redraw a hand on live water.
    this.world.countdownOpen = false;
    this.autoMulliganPending = false;
    this.world.resetForMatchStart(this.boardingRoom);
    this.world.startZone(this.world.now);
    this.phase = 'active';
    this.countdownEndT = 0;
    this.activatedAt = this.world.now;
    this.stormDeaths = 0;
    this.participants.clear();
    this.sinkOrder.length = 0;
    this.sinkTimes.clear();
    this.scuttled.clear();
    this.departed.clear();
    // Every hull aboard is a combatant for the KILL FEED, the contact stream
    // and the operator telemetry (endSummary reads this Map, and
    // rosterSize/rosterByClass/killsByClass must count every hull).
    // (The tallies read 0 here: resetForMatchStart's redeploy just zeroed
    // kills/damageDealt. The build and hand log carry through — the
    // countdown's opening hand is part of the record, Story 8.21.)
    for (const s of this.world.ships.values()) this.participants.set(s.id, participantOf(s));
    this.applyPolicy();
  }

  /** Land the LATCHED outcome (checkWin is the only caller, and only once the
   *  hold has cleared). Reads the latch fields verbatim — nothing here decides
   *  anything about who won. */
  private finish(): void {
    const aliveWinner = this.latchedWinner;
    for (const s of this.world.ships.values()) {
      if (this.participants.has(s.id)) this.snapshotStats(s);
    }
    // FINDING P2 (hardening): participants is snapshotted once at activate();
    // currently unreachable in practice because the room locks at countdown
    // (no ship can join mid-match), but if that ever changes a late-joining
    // winner would be absent from participants and resultsMsg() would silently
    // drop their row despite winnerId pointing at them. Backfill a minimal
    // participant record from the ship itself rather than special-casing
    // resultsMsg()/computePlacements() — simplest option that keeps every
    // downstream read (snapshotStats, resultsMsg) correct with no other change.
    if (aliveWinner && !this.participants.has(aliveWinner.id)) {
      this.participants.set(aliveWinner.id, participantOf(aliveWinner));
    }
    // RULING (Story 5.2, amendment 14): with 0 captains afloat the winner is
    // the latest-sunk PARTICIPANT — UNLESS every captain left standing went down on the
    // SAME tick, which is a genuine DRAW: winnerId stays '' deliberately and
    // the client renders it as one. A flat sinking window preserves exact
    // ties exactly (sink-entry order IS founder order), so the same-tick wipe
    // is the one shape where "latest sunk" cannot name a winner without lying.
    // That resolution ran AT LATCH TIME (latchOutcome) and is consumed here
    // verbatim: re-running it now would read a sink order that grew during
    // the hold (the revenge sink, a late-consumed leave-tick event) and could
    // move a result amendment 14 froze at sink-entry.
    this.winnerId = this.latchedWinnerId;
    this.endedBy = this.classifyEnd(aliveWinner);
    this.computePlacements();
    this.phase = 'finished';
    this.finishedAt = this.world.now;
    this.applyPolicy(); // freeze the outcome: damage suppressed during results
    this.hooks.broadcastResults(this.resultsMsg());
  }

  /**
   * endedBy classification (amendment 53, collapsed by amendment 16). A
   * survivor means the field was cleared regardless of what tripped the check —
   * in a 2-captain room one departure leaves the other standing on an empty
   * ocean, which is a victory, not an abandonment. With NO captain alive the
   * cause is always 'lastHumanSunk': a mid-match departure is recorded as a
   * SINK at leave time (onPlayerLeave → recordSink), so the last hull leaving
   * and the last hull going down are the same event in the sink order, and the
   * `'lastHumanLeft'` category that tried to tell them apart could only ever be
   * produced by a synthetic test (see MatchEndCause).
   */
  private classifyEnd(aliveWinner: ShipRecord | undefined): MatchEndCause {
    return aliveWinner ? 'fieldCleared' : 'lastHumanSunk';
  }

  // --- per-phase bookkeeping ---------------------------------------------------

  /**
   * World policy per phase — THE single derivation point (the effectiveStats()
   * tradition): every phase-derived gate is written on these few lines and
   * nothing downstream re-asks what phase it is.
   *
   * Historic rows: the ready room is weapons-hot but harmless (damageEnabled),
   * and Story 2.6 hung the XP policy on the same seam (amendment 34) — passive
   * XP accrues in the ACTIVE phase only, so the ready room and the post-match
   * freeze bank nothing. Kill credit is deliberately not policy-gated.
   *
   * THE BOARDING FREEZE (Story 6.1, amendment 8) joins them rather than
   * scattering phase checks into the World: in a QUEUE-FORMED room the
   * pre-active phases are a held start line, so the helm is dead, nothing
   * activates and the radar sensor is off. TRUESIGHT AND CONTACTS ARE
   * UNTOUCHED — "radar off" is the sweep, not blindness; a hull inside the
   * sight bubble is still visible, and spawn placement is disclosed on purpose
   * (amendment 8, point 3).
   *
   * All five gates therefore flip on the SAME tick activate() runs (pinned by
   * test): damage, xp, helm, weapons and radar. And in a room with no
   * expectedCaptains — the dev/sandbox door — `frozen` is constantly false, so
   * this function's output is byte-identical to the shipped one.
   */
  private applyPolicy(): void {
    const w = this.world;
    const live = this.phase === 'active';
    const preActive = this.phase === 'waiting' || this.phase === 'gathering' || this.phase === 'countdown';
    w.damageEnabled = live;
    w.respawnEnabled = preActive;
    w.xpEnabled = live;
    // Pre-active ONLY, never re-applied at 'finished': amendment 8 rules the
    // pre-live state and says nothing about the results window, which keeps
    // today's behavior (the survivor may sail; damage is already off).
    const frozen = this.boardingRoom && preActive;
    w.helmEnabled = !frozen;
    w.weaponsEnabled = !frozen;
    w.radarEnabled = !frozen;
  }

  /** Record this tick's sink events (every participant) into the sink order. */
  private consumeSinks(): void {
    for (const e of this.world.tickEvents) {
      if (e.k !== 'sunk') continue;
      this.recordSink(e.id);
      // A sunk event with no killer is a storm death (world.applyStorm) — or,
      // since Story 6.7, a departure scuttle. Only the storm case is tallied
      // for match.end telemetry; the scuttled set keeps the two apart.
      if (e.by === undefined && !this.scuttled.has(e.id)) this.stormDeaths += 1;
    }
  }

  private recordSink(id: string): void {
    if (!this.participants.has(id) || this.sinkOrder.includes(id)) return;
    this.sinkOrder.push(id);
    // Amendment 14's raw material: world.now is the ONE clock and consumeSinks
    // runs inside the same update() as the events it reads, so every sink of
    // one tick stamps identically — exact ties are preserved exactly. (A
    // mid-match leave stamps its leave tick; the first record wins, since a
    // hull already in sinkOrder never re-records.)
    this.sinkTimes.set(id, this.world.now);
    // A CAPTAIN sinking after the latch is the revenge case: the match now
    // legitimately waits for THEIR window too, so the safety net stretches to
    // cover it. Bounded by construction — each captain sinks at most once, so
    // the deadline can move at most (captain count) times, each to a fixed
    // offset from a sink-entry stamp, never sliding with the clock.
    if (this.outcomeLatched && this.participantAt(id)) this.armFinishDeadline();
  }

  /**
   * Post-step / post-leave win check — ONE predicate (isAfloatCaptain) over
   * lifecycle state, counting CAPTAINS ONLY. The match ends when at most one
   * captain is still afloat:
   *   - one afloat captain  → that captain won, however many drones remain,
   *   - zero afloat captains → mutual destruction; winner = latest-sunk human.
   *
   * DRONES NO LONGER GATE THE WIN (Eric ruling 2026-08-11, amendment 4:
   * *"Drones should stop gating the win, the game cant even fucking start
   * without two or more live players right now"*), partially superseding the
   * epic-4 amendment 31 defer. The old `aliveDroneCount() > 0` guard existed
   * because "≤1 human afloat" is already true at activation for a SOLO human +
   * fill drones, which would insta-finish. That hazard is confined to
   * configurations overriding CONFIG.match.minHumans (2) down to 1 — which only
   * dev tooling can do, since sanitizeRoomOptions gates matchOverride behind
   * HC_DEV_OPTIONS. Production can never start a live match with one captain,
   * so the guard bought nothing and cost a lone survivor a fight against hulls
   * that can never win.
   *
   * LEFT OPEN, RECORDED HERE: Story 6-5 (Solo vs AI) owes a termination rule
   * for a human-versus-drones match. Drones can never win (finish() skips past
   * them in the sink order) and a lone human can no longer lose to them by
   * attrition — with minHumans overridden to 1 such a match now finishes the
   * instant it activates, and Solo vs AI needs a real answer rather than this
   * one (amendment 4).
   *
   * THE MATCH IS HELD OPEN FOR SINKING CAPTAINS (Eric veto 2026-08-12,
   * REVERSING amendment 17). That amendment reasoned from a 20-player lobby (the cap then)
   * — "the last kill is one death out of nineteen", the omniscient reveal a
   * better payoff than a truncated window — and missed that in a 1v1 EVERY
   * death is the match-ending death, so the entire Story 5.2 window was
   * invisible in every duel and in the most common way the game is tested.
   * Eric played a 1v1 and reported it verbatim: *"No sinking window, the
   * game just immediately ends."* He is right; the results flow no longer
   * supersedes anyone's window.
   *
   * The shape is LATCH-then-HOLD, two separable halves:
   *   - LATCH (latchOutcome, exactly once): the instant ≤1 captain is afloat
   *     the winner, its resolved id, and the trigger are frozen. This keeps
   *     amendment 14 verbatim — the outcome is decided at sink-entry and the
   *     window changes nothing about who won, INCLUDING when the loser's
   *     revenge shot sinks the pending winner mid-window (the entire point
   *     of the story): that hull still wins, sinking or not.
   *   - HOLD (holdsForSinkingCaptain): while any CAPTAIN is in its window the
   *     phase stays 'active' and finish() is deferred — damage stays live,
   *     the dying hull keeps firing. Drones never hold (they are not
   *     combatants — epic-4 amendments 29-34, epic-5 amendment 4), so a
   *     finish can still land with a drone mid-window. A captain ALREADY
   *     sinking when they leave stops holding the moment removeShip takes the
   *     hull, and the leave's own checkWin lands the finish promptly — but an
   *     AFLOAT captain who leaves is SCUTTLED (Story 6.7) and holds exactly
   *     like any other sinking captain until reapDeparted takes the wreck at
   *     founder.
   *
   * RE-ENTRANCY: this runs every active tick (update) and from onPlayerLeave.
   * The latch is guarded by outcomeLatched (written once); double-finish is
   * impossible because finish() flips the phase and every caller gates on
   * phase === 'active'. The finishDeadline term is the bounded safety net —
   * see FINISH_DEADLINE_MARGIN_MS.
   */
  private checkWin(): void {
    if (!this.outcomeLatched && !this.latchOutcome()) return;
    if (this.holdsForSinkingCaptain()) return;
    this.finish();
  }

  /** Decide + freeze the outcome. False while >1 captain is afloat (nothing
   *  to decide yet); true means the latch is written and the match WILL
   *  finish with exactly these values. */
  private latchOutcome(): boolean {
    const captains = this.afloatCaptains();
    if (captains.length > 1) return false;
    this.outcomeLatched = true;
    this.latchedWinner = captains[0];
    // Zero afloat: resolve latest-sunk-human / the amendment-14 draw NOW, on
    // the exact sink order the shipped sink-tick finish would have read.
    this.latchedWinnerId = captains[0]?.id ?? this.mutualDestructionWinner() ?? '';
    this.armFinishDeadline();
    return true;
  }

  /** The hold: any CAPTAIN still in its sinking window defers the finish —
   *  until the safety-net deadline, past which the finish fires regardless. */
  private holdsForSinkingCaptain(): boolean {
    if (this.world.now >= this.finishDeadline) return false; // safety net
    for (const s of this.world.ships.values()) {
      if (isParticipant(s) && isSinking(s.lifecycle)) return true;
    }
    return false;
  }

  /** (Re-)arm the safety net: one full window plus margin from now. Monotonic
   *  (max), so a later legitimate extension can never SHORTEN the net. */
  private armFinishDeadline(): void {
    this.finishDeadline = Math.max(
      this.finishDeadline,
      this.world.now + CONFIG.ship.sinkingWindowMs + FINISH_DEADLINE_MARGIN_MS,
    );
  }

  private maybeDisconnect(): void {
    if (this.disconnectFired || this.world.now < this.finishedAt + this.timings.resultsMs) return;
    this.disconnectFired = true;
    this.hooks.disconnect();
  }

  // --- results ----------------------------------------------------------------

  /**
   * PLACEMENT IS CAPTAIN-RELATIVE (Eric ruling 2026-08-11: *"just don't show
   * the drones in the match results. problem solved."* — supersedes amendment
   * 8's survivors tier). Winner = 1; then the sunk CAPTAINS by reverse sink
   * order (later sink places higher) — the ORIGINAL shipped rule, now
   * restricted to captains.
   *
   * WHY THE FILTER IS HERE AND NOT ONLY IN resultsMsg(): drones are excluded
   * from the results ROWS, so leaving them in the placement numbering would
   * render a 2-captain match as "1st" and "20th" — the table would still look
   * broken. Placing captains only is what makes the surviving filter honest.
   *
   * AMENDMENT 8's SURVIVOR TIER IS DELETED, not kept as defensive code: it is
   * UNREACHABLE once drones are excluded. checkWin() latches only when at
   * most ONE captain is afloat, and finish() takes exactly that captain as
   * the winner — so every OTHER captain is not afloat at the latch, none can
   * BECOME afloat during the sinking-window hold (respawn is disabled in
   * 'active' and the room is locked), and every not-afloat captain is in
   * `sinkOrder`. That last step's argument
   * moved in Story 5.2 and is restated here in full: a not-afloat captain is
   * either `sinking` or `sunk`, and BOTH states are entered only through
   * world.sinkShip — the sole edge out of `alive` (the `sink` edge into the
   * window), which always pushes the public `sunk` EVENT at sink-entry
   * (amendment 11) before returning; the later `founder` edge
   * (world.founderSinking, `sinking -> sunk`) is bookkeeping-free and emits
   * nothing, so it can neither add nor drop a sink record. consumeSinks
   * records the event BEFORE checkWin in the same update, a mid-match
   * departure is recorded by onPlayerLeave before its own check, and
   * activate() redeploys every hull alive so nobody enters the match already
   * down.
   *
   * INVARIANT: every CAPTAIN participant gets a placement >= 1, so
   * `placement: 0` is unreachable for any results row. The two tiers partition
   * the captains: captain sinks ⊆ participants (recordSink's guard) and the
   * winner is a captain participant (finish() backfills a late-joining one).
   * Captain placements are the dense range 1..(captain count). A DRAW
   * (winnerId '' on a same-tick wipe, amendment 14) moves only the numbering's
   * starting point: with no winner row, every captain places by reverse sink
   * order from 1 — within the fatal tick that order is event order, a
   * stable-but-arbitrary tiebreak the DRAW banner supersedes on the client.
   *
   * Drones keep NO placement at all — `ArenaRoom.syncRoster()` mirrors 0 onto
   * their PlayerMeta.placement, which no client reads (the results table is
   * built from ResultsMsg rows, and the provisional number from the roster's
   * `alive` count).
   */
  private computePlacements(): void {
    this.placements.clear();
    let next = 1;
    if (this.winnerId) this.placements.set(this.winnerId, next++);
    for (let i = this.sinkOrder.length - 1; i >= 0; i--) {
      const id = this.sinkOrder[i];
      // Skip any already-placed winner — the mutual-destruction winner, and
      // (since the amendment-17 reversal) a latched winner the loser's revenge
      // shot put into the sink order mid-hold: they placed 1st above, sunk or
      // not. Also skip every NON-PARTICIPANT (none since Story 10.8 retired
      // the PvE fleet; the guard keeps the rule in one place).
      if (this.placements.has(id) || !this.participantAt(id)) continue;
      this.placements.set(id, next++);
    }
  }

  /**
   * The results rows are CAPTAINS ONLY (Eric ruling 2026-08-11). Drones are not
   * combatants — the same position the Public Register took for `sunk` and the
   * bounty throne took for `captainKills` — and the project docs have described
   * placement/results as humans-only since the AFLOAT ruling. Telemetry is
   * unaffected: endSummary() still counts every hull, drones included.
   */
  private resultsMsg(): ResultsMsg {
    const rows: ResultsRow[] = [];
    for (const [id, p] of this.participants) {
      if (!isParticipant(p)) continue;
      rows.push({
        id,
        name: p.name,
        placement: this.placementOf(id), // the fallback's WHY lives on placementOf
        kills: p.kills,
        damageDealt: p.damageDealt,
      });
    }
    rows.sort((a, b) => a.placement - b.placement);
    return { winnerId: this.winnerId, rows };
  }

  /**
   * Pure end-of-match telemetry aggregate (no identity, no I/O). Reads the
   * participant snapshot (populated at activate(), stats refreshed at finish()/
   * leave), so kills reflect the freshest values available at finish time.
   * Returns zeros/empty/null before activation. The room adds matchId/mode.
   */
  endSummary(): MatchEndSummary {
    const rosterByClass: Record<string, number> = {};
    const killsByClass: Record<string, number> = {};
    for (const p of this.participants.values()) {
      addTo(rosterByClass, p.hullId, 1);
      addTo(killsByClass, p.hullId, p.kills);
    }
    const finished = this.finishedAt > 0 && this.activatedAt > 0;
    const durationS = finished ? Math.round((this.finishedAt - this.activatedAt) / 100) / 10 : 0;
    return {
      rosterSize: this.participants.size,
      rosterByClass,
      durationS,
      winnerClass: this.participants.get(this.winnerId)?.hullId ?? null,
      killsByClass,
      stormDeaths: this.stormDeaths,
      endedBy: this.endedBy,
      outcome: this.outcomeOf(finished),
    };
  }

  /**
   * The outcome discriminator (amendment 16). Reads the LATCHED resolution
   * verbatim — finish() copies `latchedWinnerId` into `winnerId`, and '' is
   * amendment 14's same-tick wipe. Gated on `finished` so an unfinished match
   * (whose `winnerId` is '' because nothing has resolved yet) is never
   * mis-reported as a drawn one.
   */
  private outcomeOf(finished: boolean): MatchOutcome {
    if (!finished) return 'winner';
    return this.winnerId === '' ? 'draw' : 'winner';
  }

  /**
   * A participant's placement — the results row and the match record read the
   * SAME rule (Story 8.21: one truth). The fallback is UNREACHABLE by
   * computePlacements()' partition invariant (every captain participant is the
   * winner or in the sink order); it sorts LAST rather than first so that if
   * that invariant is ever broken, an unplaced hull can never be seated above
   * the winner — the exact shape of the defect this replaced.
   */
  placementOf(id: string): number {
    return this.placements.get(id) ?? this.participants.size + 1;
  }

  /** The participant snapshots (activation roster, leavers included, FLEET
   *  HULLS INCLUDED — filter with isParticipant), read-only, for the
   *  server-private match record (Story 8.21). */
  participantRecords(): ReadonlyMap<string, Readonly<Participant>> {
    return this.participants;
  }

  /** The captains who left during the countdown (see countdownLeavers) —
   *  for the record only; they are in no placement and no results row. */
  countdownLeaverRecords(): ReadonlyMap<string, Readonly<Participant>> {
    return this.countdownLeavers;
  }

  /** Refresh a participant's snapshot from its live record — at leave and at
   *  finish. Everything is COPIED, never aliased (the record outlives the
   *  ship); identity (name/role/hull) stays the activation value. */
  private snapshotStats(ship: ShipRecord): void {
    const p = this.participants.get(ship.id);
    if (!p) return;
    const fresh = participantOf(ship);
    p.kills = fresh.kills;
    p.damageDealt = fresh.damageDealt;
    p.dropsTaken = fresh.dropsTaken;
    p.shift = fresh.shift;
    p.cards = fresh.cards;
    p.hands = fresh.hands;
    p.bankedLevels = fresh.bankedLevels;
    p.indexBonus = fresh.indexBonus;
  }

  /**
   * PEOPLE, not participants (Story 6.3, amendment 13). This is the ONE count
   * that gates `minHumans` — the gathering window, the countdown arm/cancel and
   * the boarding gate all read it — so it must mean *real connected captains*.
   * A Story 6.4 AI captain contests the match but MUST NEVER count here: a
   * lobby that "reached 2" on a bot would start a match nobody asked for. Bots
   * fill empty seats (Story 10.11, epic-10 amendment 20, does so for the
   * standard queue) — they never stand in for the people a countdown needs.
   */
  private humanCount(): number {
    let n = 0;
    for (const s of this.world.ships.values()) if (isHuman(s)) n += 1;
    return n;
  }

  /**
   * Does the ACTIVATION SNAPSHOT for `id` contest the outcome? An id with no
   * snapshot reads TRUE, preserving the shipped `!participants.get(id)?.isDrone`
   * semantics to the byte — an unknown id was never treated as a fleet hull.
   * The single lookup every sink-order walk goes through.
   */
  private participantAt(id: string): boolean {
    const p = this.participants.get(id);
    return p === undefined || isParticipant(p);
  }

  /** Every captain still afloat — the ONLY collector over the win predicate. */
  private afloatCaptains(): ShipRecord[] {
    const out: ShipRecord[] = [];
    for (const s of this.world.ships.values()) if (isAfloatCaptain(s)) out.push(s);
    return out;
  }

  /** Latest-sunk human id (scanning the sink order from the end), or undefined. */
  private latestSunkHuman(): string | undefined {
    for (let i = this.sinkOrder.length - 1; i >= 0; i--) {
      const id = this.sinkOrder[i];
      if (this.participantAt(id)) return id;
    }
    return undefined;
  }

  /**
   * Winner resolution for a ZERO-AFLOAT latch (Story 5.2, amendment 14): a
   * SAME-TICK WIPE is a DRAW. When the latest-sunk human shares its sink-entry
   * stamp with any other captain, every captain still standing at that tick
   * went down together, so no "later sinker" exists and the answer is nobody
   * (undefined → winnerId ''). Drones are skipped on both sides of the
   * comparison — a drone sharing the fatal tick neither claims nor breaks the
   * draw.
   *
   * CALLED AT LATCH TIME, NEVER AT FINISH TIME (the amendment-17 reversal):
   * latchOutcome() runs this the instant zero captains are afloat and freezes
   * the answer into latchedWinnerId. That is deliberate and load-bearing —
   * during the sinking-window hold the sink order keeps growing (a sinking
   * hull whose `sunk` event was un-consumed at a leave-triggered latch lands
   * in consumeSinks a tick later), so a finish-time evaluation could read a
   * DIFFERENT latest-sunk human than the one the outcome was decided on.
   * Amendment 14 fixes the outcome at sink-entry; evaluating here, once, at
   * the latch is what enforces that. The zero-afloat latch is reached by the
   * same-tick wipe (its events consumed before this runs, so both stamps are
   * present and the draw resolves) and by the leave alias below.
   *
   * ONE ALIASING HAZARD, DOCUMENTED RATHER THAN DESIGNED AROUND: `recordSink`
   * stamps a mid-match LEAVE with `world.now` — the same clock and the same
   * tick granularity a real sinking uses — so a captain quitting on the tick
   * another captain sinks is indistinguishable here and reads as a draw. The
   * behaviour is deliberately left as-is (a leave IS a loss, and a draw between
   * a quitter and a casualty is defensible); what is not acceptable is
   * discovering the aliasing while debugging it, so it is written down.
   */
  private mutualDestructionWinner(): string | undefined {
    const last = this.latestSunkHuman();
    if (last === undefined) return undefined;
    const lastAt = this.sinkTimes.get(last);
    for (const [id, at] of this.sinkTimes) {
      if (id !== last && at === lastAt && this.participantAt(id)) return undefined;
    }
    return last;
  }
}
