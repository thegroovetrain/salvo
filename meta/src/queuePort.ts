// THE QUEUE'S STATE, AS A PORT (Story 13.3, AC 6 / AC 8). Everything the queue
// knows lives in Redis — a Meta API copy holds only its open streams — and this
// is every way the queue touches it, named by what it means. Each method is ONE
// atomic step in Redis (queueRedis.ts runs each as a single script), which is
// what makes two copies safe: no captain can be in two matches, because taking
// captains out of the pool is one step that no other copy can interleave.
//
// THE CLOCK IS REDIS'S OWN. Join order, "last seen", the armed stamp and every
// deadline are read off the one Redis server, so no two copies' clocks are ever
// compared.
//
// A TICKET'S LIFE (the states a captain is shown are epic-13 amendment 39's)
//   pooled    joined, waiting for players (SEARCHING). "Last seen" is refreshed
//             while a stream is open for it on any copy; a ticket nobody has
//             seen for the grace is dropped from the pool. The captain can
//             leave. With the queue's bot fill on, a hold that ran out over
//             fewer captains than the cap first marks the pool FINALIZING (the
//             cohort is being padded) — the captains are still pooled, so a
//             leave is still a plain leave — and the NEXT step takes them.
//   forming   taken out of the pool into a READY MATCH (a batch) — or put
//             straight into one: Solo vs AI is a ready match of one
//             (MATCH_FOUND). A CAPTAIN CAN LEAVE AT ANY POINT (epic-13
//             amendment 39 j: a leave is never refused); what becomes of the
//             match depends on where it stands. The batch is in the line
//             (linePort.ts) and is in one of two states:
//               HELD     waiting for a game server (epic-13 amendment 15 c);
//                        once the line has found no room for it, it is marked
//                        WAITING (WAITING_FOR_SERVER). A captain who leaves a
//                        held batch ENDS IT: the rest of the cohort goes back
//                        to the pool at the places and with the join times
//                        they had, to be matched again (39 i). A captain
//                        nobody has had a stream open for through the grace
//                        leaves the same way. (A Solo vs AI has no rest: it
//                        just ends.)
//               ASKING   a game server is being asked for it
//                        (ALLOCATING_SERVER). A captain who leaves now is out
//                        — their mark goes, so no seat is ever written for
//                        them — and THE MATCH GOES AHEAD for the rest (the
//                        seat the game server made for them is a no-show's).
//                        Nobody is dropped for a closed stream here. The batch
//                        carries a deadline: if no outcome is written by then
//                        (the copy asking died), the next step writes `failed`
//                        — never "held again", because the match may exist on
//                        the game server. An ask that found no room puts the
//                        batch back to HELD without the captains who left.
//   outcome   `seat` or `failed`, kept under the ticket for a short while so a
//             stream that connects or reconnects just after still receives it.
//   gone      anything else: never issued, left, dropped, or long since over.

import type { LinkSeat } from '@salvo/shared';

/** The keys and the channel. All Meta API-private: no game server reads them. */
export const QUEUE_KEYS = {
  /** ZSET ticket → join sequence: the pool, in join order. */
  pool: 'hc:q:pool',
  /** ZSET ticket → when a stream last vouched for it (Redis ms). Always the
   *  same members as the pool. */
  seen: 'hc:q:seen',
  /** HASH ticket → the captain's sanitized options, JSON. Same members again. */
  captains: 'hc:q:captains',
  /** The join counter. */
  seq: 'hc:q:seq',
  /** When the current cohort armed (Redis ms); absent while unarmed. */
  armed: 'hc:q:armed',
  /** ZSET batch id → the deadline its outcomes must be written by: the
   *  batches being ASKED for. */
  forming: 'hc:q:forming',
  /** SET of the batch ids that are HELD (waiting for room). */
  held: 'hc:q:held',
  /** ZSET ticket → when a stream last vouched for it: the tickets of HELD
   *  batches, exactly. */
  heldSeen: 'hc:q:hseen',
  /** HASH ticket → when it joined (Redis ms). Same members as the pool. */
  joined: 'hc:q:joined',
  /** The armed stamp the pool is FINALIZING under; finalizing only while it
   *  equals `armed`. */
  finalizing: 'hc:q:fin',
  /** SET of the HELD batch ids the line has found no room for. */
  waiting: 'hc:q:waiting',
  /** One ready match, JSON (`StoredBatch`): `hc:q:batch:<batchId>`. */
  batchPrefix: 'hc:q:batch:',
  /** A ticket's state once it has left the pool: `hc:q:ticket:<ticket>`. */
  ticketPrefix: 'hc:q:ticket:',
  /** The lock one queue step is taken under. */
  lock: 'hc:q:lock',
  /** Fan-out: "the queue changed — re-read it". */
  channel: 'hc:q:events',
} as const;

/** The pool, at one instant of Redis's clock. */
export interface QueueSnapshot {
  nowMs: number;
  pooled: number;
  armedAtMs: number | null;
  /** The hold ran out and the cohort is being padded with bots; the next step
   *  takes it. */
  finalizing: boolean;
}

/** A seat's `build` and `pv` are the chosen game server's announced commit and
 *  protocol version (Story 13.5, R2); '' / 0 when they cannot be named — a mark
 *  written before the field existed — and the site then loads its current game
 *  build. */
export type TicketOutcome =
  | { k: 'seat'; seat: LinkSeat; build: string; pv: number; via?: SeatVia }
  | { k: 'failed' };

/** The ready match a queue seat came out of — kept in the seat's mark so a
 *  stream that never saw the match being made can still say it was. */
export interface SeatVia {
  matchId: string;
  padded: boolean;
}

/** Where a ready match stands: just found, waiting (the line found no room),
 *  or being asked for. */
export type FormingPhase = 'found' | 'waiting' | 'asking';

export interface FormingState {
  kind: 'forming';
  /** The batch id: opaque to the captain. */
  matchId: string;
  phase: FormingPhase;
  /** A Solo vs AI: a match of one that was never searched for. */
  solo: boolean;
  /** The cohort was taken short of the cap, to be filled with bots. */
  padded: boolean;
  /** The match's place in the line, 1 = next; only while waiting. */
  position?: number;
}

export type TicketState =
  | { kind: 'pooled'; joinedAtMs: number }
  | FormingState
  | { kind: 'outcome'; outcome: TicketOutcome }
  | { kind: 'gone' };

export interface Attendance {
  snapshot: QueueSnapshot;
  /** Lines up with the tickets asked about. */
  states: TicketState[];
}

/** Which door a ready match came through. */
export type BatchMode = 'standard' | 'soloVsAi';

/** One captain in a ready match; `captain` is the JSON `join` stored. */
export interface BatchMember {
  ticket: string;
  captain: string;
}

/** A ready match, as the line is handed it when it is frozen for an ask. */
export interface ReadyBatch {
  mode: BatchMode;
  /** In join order. */
  members: BatchMember[];
}

/** A Solo vs AI: a ready match of one, straight into the line. */
export interface SoloEntry {
  ticket: string;
  captainJson: string;
  batchId: string;
}

export type FreezeResult = { kind: 'frozen'; batch: ReadyBatch } | { kind: 'asking' } | { kind: 'gone' };

/** A queue step's decision, written only if the pool is still what the
 *  decision was made from. */
export interface QueueChange {
  /** What the deciding copy saw. */
  expect: { pooled: number; armedAtMs: number | null };
  /** The armed stamp after this step. */
  armedAtMs: number | null;
  /** How many captains to take, from the front of the pool; 0 = none. */
  formCount: number;
  /** Names the batch when captains are taken. */
  batchId: string;
  /** The arm minimum the batch was taken under. */
  min: number;
  /** Take nobody: mark the pool FINALIZING under `armedAtMs`. */
  finalize: boolean;
  /** The batch is short of the cap and will be filled with bots. */
  padded: boolean;
}

/** `left` = out of the pool, out of a held match (it ended; the rest of a
 *  cohort is back in the pool), or out of a match being asked for (it goes
 *  ahead without them); `gone` = there was nothing to leave (seated, failed,
 *  or naming nobody). A leave is never refused. */
export type LeaveResult = 'left' | 'gone';

/** `taken` = the tickets now in the new batch, in join order. */
export type ApplyResult = { applied: false } | { applied: true; taken: string[] };

/** A ready match failed because nobody wrote its outcomes in time. */
export interface AbandonedMatch {
  /** The batch id (the queue's), or the lobby id (the lobbies'). */
  id: string;
  /** How many captains were told `failed`; never 0. */
  captains: number;
}

export interface QueuePort {
  /** Put a new ticket at the back of the pool, seen now. */
  join(ticket: string, captainJson: string): Promise<void>;
  /** A Solo vs AI: a ready match of one, held and in line, seen now. */
  ready(entry: SoloEntry): Promise<void>;
  /** Take a ticket out of the pool, or out of the ready match it is in: a
   *  HELD match ends (a cohort's other captains go back to the pool); a match
   *  being asked for goes ahead without it, and no outcome is written for
   *  it. */
  leave(ticket: string): Promise<LeaveResult>;
  /** The pool right now and each ticket's state — and, for each ticket pooled
   *  or in a held match, "a stream is open for it": its last-seen is set to
   *  now. With no tickets this is a plain read. */
  attend(tickets: readonly string[]): Promise<Attendance>;
  /** Drop every ticket — pooled, or in a held match (which ends; the rest of
   *  a cohort goes back to the pool) — nobody has seen for `graceMs`. Returns
   *  them. A match being asked for drops nobody. */
  dropAbsent(graceMs: number): Promise<string[]>;
  /** The line found no room for these batches: mark the HELD ones WAITING.
   *  Returns how many were newly marked. */
  wait(batchIds: readonly string[]): Promise<number>;
  /** Write a step's decision if the pool is still what `change.expect` says —
   *  and take its captains into a new batch, HELD and in line, in the same
   *  step. */
  apply(change: QueueChange): Promise<ApplyResult>;
  /** HELD → ASKING: the batch must have its outcomes within `formDeadlineMs`;
   *  its marks and record may live `markTtlMs` (longer, so the deadline — not
   *  an expiry — is what ends it). */
  freeze(batchId: string, formDeadlineMs: number, markTtlMs: number): Promise<FreezeResult>;
  /** ASKING → HELD and WAITING: the ask found no room. The captains who left
   *  during the ask are no longer in it. False when the batch is no longer
   *  being asked for (its deadline already failed it) or nobody is left in it
   *  (it ended). */
  release(batchId: string): Promise<boolean>;
  /** Write a batch's outcomes and take it out of line. Only a ticket still
   *  marked `forming` for this batch takes one (a batch already failed at its
   *  deadline keeps that answer). Returns the tickets that took theirs. */
  settle(batchId: string, outcomes: ReadonlyArray<{ ticket: string; outcome: TicketOutcome }>, ttlMs: number): Promise<string[]>;
  /** Fail every batch being asked for whose deadline has passed. Returns the
   *  ones that still had a captain to tell. */
  failAbandoned(ttlMs: number): Promise<AbandonedMatch[]>;
}

type Bag = Record<string, unknown>;

/** A stored outcome's build; '' when absent or not text (see TicketOutcome). */
export function buildOf(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/** A stored outcome's protocol version; 0 when absent or not a whole number. */
export function pvOf(v: unknown): number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : 0;
}

/** A stored seat outcome read back (queue and lobby marks alike). */
export function seatOutcomeOf(seat: LinkSeat, bag: Record<string, unknown>): TicketOutcome {
  const via = viaOf(bag.via);
  const outcome: TicketOutcome = { k: 'seat', seat, build: buildOf(bag.build), pv: pvOf(bag.pv) };
  return via === undefined ? outcome : { ...outcome, via };
}

function viaOf(v: unknown): SeatVia | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const { matchId, padded } = v as Bag;
  return typeof matchId === 'string' && matchId !== '' ? { matchId, padded: padded === true } : undefined;
}

function seatOf(v: unknown): LinkSeat | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const s = v as Bag;
  const ok = [s.name, s.sessionId, s.roomId, s.processId, s.publicAddress].every((f) => typeof f === 'string' && f !== '');
  return ok ? (v as LinkSeat) : undefined;
}

/** The stored mark for "in ready match `batchId`" — held or being asked for.
 *  queueRedis.ts builds and reads the same text in its scripts. */
export function formingMark(batchId: string): string {
  return `{"k":"forming","b":"${batchId}"}`;
}

/** A ready match as it is kept in Redis: short keys, the pool sequence each
 *  captain held (`s`) and when they joined (`j`, Redis ms as text) — what puts
 *  them back in the pool where they were — the arm minimum it was taken under,
 *  and whether it is to be filled with bots (`pad`). */
export interface StoredBatch {
  mode: BatchMode;
  min: number;
  pad?: boolean;
  m: Array<{ t: string; c: string; s: number; j?: string }>;
}

/** A stored batch read back, or undefined when it is not one. Pure. */
export function parseStoredBatch(raw: string): ReadyBatch | undefined {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return undefined;
  }
  const bag = v as Partial<StoredBatch> | null;
  if (bag === null || typeof bag !== 'object' || !Array.isArray(bag.m)) return undefined;
  const mode: BatchMode = bag.mode === 'soloVsAi' ? 'soloVsAi' : 'standard';
  const members = bag.m
    .filter((m) => typeof m?.t === 'string' && typeof m?.c === 'string')
    .map((m) => ({ ticket: m.t, captain: m.c }));
  return members.length === 0 ? undefined : { mode, members };
}

const PHASES: Record<string, FormingPhase> = { F: 'found', W: 'waiting', A: 'asking' };

/** A forming ticket as `attend` describes it: the stored mark's batch id
 *  (`b`) plus where the batch stands (`ph`, `solo`, `pad`, `pos`). A bare
 *  stored mark reads as being asked for. */
function formingOf(bag: Bag): TicketState {
  if (typeof bag.b !== 'string' || bag.b === '') return { kind: 'gone' };
  const state: FormingState = {
    kind: 'forming',
    matchId: bag.b,
    phase: PHASES[String(bag.ph)] ?? 'asking',
    solo: bag.solo === true,
    padded: bag.pad === true,
  };
  const position = bag.pos;
  const placed = state.phase === 'waiting' && typeof position === 'number' && Number.isInteger(position) && position > 0;
  return placed ? { ...state, position } : state;
}

export function encodeOutcome(outcome: TicketOutcome): string {
  return JSON.stringify(outcome);
}

/** A ticket's state from what is stored under it (`undefined` = nothing).
 *  Anything unreadable is `gone`. Pure. */
export function parseTicketMark(raw: string | undefined): TicketState {
  if (raw === undefined || raw === '') return { kind: 'gone' };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { kind: 'gone' };
  }
  const k = (v as Bag | null)?.k;
  if (k === 'forming') return formingOf(v as Bag);
  if (k === 'failed') return { kind: 'outcome', outcome: { k: 'failed' } };
  const seat = k === 'seat' ? seatOf((v as Bag).seat) : undefined;
  return seat === undefined ? { kind: 'gone' } : { kind: 'outcome', outcome: seatOutcomeOf(seat, v as Bag) };
}
