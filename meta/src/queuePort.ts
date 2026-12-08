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
//   pooled    joined, waiting. "Last seen" is refreshed while a stream is open
//             for it on any copy; a ticket nobody has seen for the grace is
//             dropped from the pool.
//   forming   taken out of the pool for a match that is being formed. NOTHING
//             drops it now — not a closed stream, not a slow one. Its batch
//             carries a deadline: if no outcome is written by then (the copy
//             forming it died), the next step writes `failed`.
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
  /** ZSET batch id → the deadline its outcomes must be written by. */
  forming: 'hc:q:forming',
  /** LIST of the tickets in one forming batch: `hc:q:batch:<batchId>`. */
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

export type TicketOutcome = { k: 'seat'; seat: LinkSeat } | { k: 'failed' };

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

/** One captain taken for a forming match; `captain` is the JSON `join` stored. */
export interface TakenCaptain {
  ticket: string;
  captain: string;
}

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
  /** How long the batch has to produce its outcomes. */
  formDeadlineMs: number;
  /** How long a `forming` mark (and the batch's own record) may live: longer
   *  than the deadline, so the deadline — not an expiry — is what ends it. */
  markTtlMs: number;
}

export type ApplyResult = { applied: false } | { applied: true; taken: TakenCaptain[] };

export interface QueuePort {
  /** Put a new ticket at the back of the pool, seen now. */
  join(ticket: string, captainJson: string): Promise<void>;
  /** Take a ticket out of the pool. False when it was not pooled (already
   *  taken for a match, or gone). */
  leave(ticket: string): Promise<boolean>;
  /** The pool right now and each ticket's state — and, for each ticket still
   *  pooled, "a stream is open for it": its last-seen is set to now. With no
   *  tickets this is a plain read. */
  attend(tickets: readonly string[]): Promise<Attendance>;
  /** Drop every pooled ticket nobody has seen for `graceMs`. Returns them. */
  dropAbsent(graceMs: number): Promise<string[]>;
  /** Write a step's decision — and take its captains — if the pool is still
   *  what `change.expect` says. */
  apply(change: QueueChange): Promise<ApplyResult>;
  /** Write a batch's outcomes. Only a ticket still marked `forming` takes one
   *  (a batch already failed at its deadline keeps that answer). Returns the
   *  tickets that took theirs. */
  settle(batchId: string, outcomes: ReadonlyArray<{ ticket: string; outcome: TicketOutcome }>, ttlMs: number): Promise<string[]>;
  /** Fail every batch whose deadline has passed. Returns the tickets failed. */
  failAbandoned(ttlMs: number): Promise<string[]>;
}

type Bag = Record<string, unknown>;

function seatOf(v: unknown): LinkSeat | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const s = v as Bag;
  const ok = [s.name, s.sessionId, s.roomId, s.processId, s.publicAddress].every((f) => typeof f === 'string' && f !== '');
  return ok ? (v as LinkSeat) : undefined;
}

/** The stored mark for "taken for a match that is being formed". */
export const FORMING_MARK = '{"k":"forming"}';

export function encodeOutcome(outcome: TicketOutcome): string {
  return JSON.stringify(outcome);
}

/** A ticket's state from what is stored under it (`undefined` = nothing).
 *  Anything unreadable is `gone`. Pure. */
export function parseTicketMark(raw: string | undefined): TicketState {
  if (raw === undefined || raw === '') return { kind: 'gone' };
  if (raw === FORMING_MARK) return { kind: 'forming' };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { kind: 'gone' };
  }
  const k = (v as Bag | null)?.k;
  if (k === 'failed') return { kind: 'outcome', outcome: { k: 'failed' } };
  const seat = k === 'seat' ? seatOf((v as Bag).seat) : undefined;
  return seat === undefined ? { kind: 'gone' } : { kind: 'outcome', outcome: { k: 'seat', seat } };
}
