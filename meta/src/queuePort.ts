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
// A TICKET'S LIFE
//   pooled    joined, waiting for players. "Last seen" is refreshed while a
//             stream is open for it on any copy; a ticket nobody has seen for
//             the grace is dropped from the pool.
//   forming   taken out of the pool into a READY MATCH (a batch) — or put
//             straight into one: Solo vs AI is a ready match of one. The batch
//             is in the line (linePort.ts) and is in one of two states:
//               HELD     waiting for a game server with room (epic-13
//                        amendment 15 c). Nothing is being asked of anybody, so
//                        the captain can still leave — by CANCEL, or by not
//                        being seen for the grace — and the batch simply holds
//                        fewer captains. A batch nobody is left in is gone. A
//                        batch left with fewer captains than the queue's arm
//                        minimum is not a match any more: those captains go
//                        back to the FRONT of the pool, in their old order,
//                        and wait for players again.
//               ASKING   a game server is being asked for it. NOTHING drops a
//                        captain now. The batch carries a deadline: if no
//                        outcome is written by then (the copy asking died), the
//                        next step writes `failed` — never "held again",
//                        because the match may exist on the game server.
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
  /** ZSET ticket → when a stream last vouched for it: the tickets in HELD
   *  batches, exactly. */
  heldSeen: 'hc:q:hseen',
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
}

/** A seat's `build` and `pv` are the chosen game server's announced commit and
 *  protocol version (Story 13.5, R2); '' / 0 when they cannot be named — a mark
 *  written before the field existed — and the site then loads its current game
 *  build. */
export type TicketOutcome = { k: 'seat'; seat: LinkSeat; build: string; pv: number } | { k: 'failed' };

export type TicketState =
  | { kind: 'pooled' }
  | { kind: 'forming' }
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
  /** The arm minimum the batch was taken under: held with fewer captains than
   *  this, it is no longer a match and they go back to the pool. */
  min: number;
}

/** `taken` = the tickets now in the new batch, in join order. */
export type ApplyResult = { applied: false } | { applied: true; taken: string[] };

export interface QueuePort {
  /** Put a new ticket at the back of the pool, seen now. */
  join(ticket: string, captainJson: string): Promise<void>;
  /** A Solo vs AI: a ready match of one, held and in line, seen now. */
  ready(entry: SoloEntry): Promise<void>;
  /** Take a ticket out of the pool, or out of a HELD batch. False when it was
   *  in neither (being asked for, seated, or gone). */
  leave(ticket: string): Promise<boolean>;
  /** The pool right now and each ticket's state — and, for each ticket pooled
   *  or in a held batch, "a stream is open for it": its last-seen is set to
   *  now. With no tickets this is a plain read. */
  attend(tickets: readonly string[]): Promise<Attendance>;
  /** Drop every ticket — pooled, or in a held batch — nobody has seen for
   *  `graceMs`. Returns them. */
  dropAbsent(graceMs: number): Promise<string[]>;
  /** Write a step's decision if the pool is still what `change.expect` says —
   *  and take its captains into a new batch, HELD and in line, in the same
   *  step. */
  apply(change: QueueChange): Promise<ApplyResult>;
  /** HELD → ASKING: the batch must have its outcomes within `formDeadlineMs`;
   *  its marks and record may live `markTtlMs` (longer, so the deadline — not
   *  an expiry — is what ends it). */
  freeze(batchId: string, formDeadlineMs: number, markTtlMs: number): Promise<FreezeResult>;
  /** ASKING → HELD: the ask found no room. False when the batch is no longer
   *  being asked for (its deadline already failed it). */
  release(batchId: string): Promise<boolean>;
  /** Write a batch's outcomes and take it out of line. Only a ticket still
   *  marked `forming` for this batch takes one (a batch already failed at its
   *  deadline keeps that answer). Returns the tickets that took theirs. */
  settle(batchId: string, outcomes: ReadonlyArray<{ ticket: string; outcome: TicketOutcome }>, ttlMs: number): Promise<string[]>;
  /** Fail every batch being asked for whose deadline has passed. Returns the
   *  tickets failed. */
  failAbandoned(ttlMs: number): Promise<string[]>;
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
  return { k: 'seat', seat, build: buildOf(bag.build), pv: pvOf(bag.pv) };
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
 *  captain held (`s`), and the arm minimum it was taken under. */
export interface StoredBatch {
  mode: BatchMode;
  min: number;
  m: Array<{ t: string; c: string; s: number }>;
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
  if (k === 'forming') return { kind: 'forming' };
  if (k === 'failed') return { kind: 'outcome', outcome: { k: 'failed' } };
  const seat = k === 'seat' ? seatOf((v as Bag).seat) : undefined;
  return seat === undefined ? { kind: 'gone' } : { kind: 'outcome', outcome: seatOutcomeOf(seat, v as Bag) };
}
