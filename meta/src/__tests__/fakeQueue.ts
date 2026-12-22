// In-memory stand-ins for the queue's Redis (queuePort.ts) and for the lock and
// fan-out (pushPort.ts), for the tests. Several Meta API copies share ONE of
// each exactly as they share one Redis, and one clock stands in for Redis's
// own — a test moves it by hand, so a hold, a grace or a lock's expiry passes
// without a real wait.
//
// They keep the semantics the queue leans on and nothing else of Redis: every
// method is one atomic step; a published message reaches only the handlers
// subscribed at that instant; a lock is released only by its owner's token.
// The store follows queueRedis.ts script for script — a ready match is HELD or
// being ASKED for, and is put in the line (fakeLine.ts) in the step that makes
// it ready.

import type { LinkSeat } from '@salvo/shared';
import { lineMember } from '../linePort.js';
import type { PushPort } from '../pushPort.js';
import {
  encodeOutcome,
  formingMark,
  parseTicketMark,
  type ApplyResult,
  type Attendance,
  type FreezeResult,
  type LeaveResult,
  type QueueChange,
  type QueuePort,
  type SoloEntry,
  type StoredBatch,
  type AbandonedMatch,
  type TicketOutcome,
  type TicketState,
} from '../queuePort.js';
import type { SseStream } from '../sse.js';
import { FakeLine } from './fakeLine.js';

export class FakeClock {
  now = 1_700_000_000_000;
  advance(ms: number): void {
    this.now += ms;
  }
}

interface Expiring {
  value: string;
  until: number;
}

export class FakePush implements PushPort {
  /** Set to make every call fail, as a Redis outage does. */
  down = false;
  /** Set to lose every published message (publish / subscribe promises
   *  nothing to a listener that was away). */
  lossy = false;
  /** Set to model a lock that no longer excludes (its holder stalled past the
   *  expiry): every taker is told it holds it. */
  broken = false;
  published = 0;
  private readonly locks = new Map<string, Expiring>();
  private readonly handlers = new Map<string, Array<(message: string) => void>>();

  constructor(private readonly clock: FakeClock) {}

  private check(): void {
    if (this.down) throw new Error('redis is down');
  }

  private holder(key: string): string | undefined {
    const lock = this.locks.get(key);
    return lock !== undefined && lock.until > this.clock.now ? lock.value : undefined;
  }

  async acquire(key: string, owner: string, ttlMs: number): Promise<boolean> {
    this.check();
    if (this.broken) return true;
    if (this.holder(key) !== undefined) return false;
    this.locks.set(key, { value: owner, until: this.clock.now + ttlMs });
    return true;
  }

  async release(key: string, owner: string): Promise<boolean> {
    this.check();
    if (this.holder(key) !== owner) return false;
    this.locks.delete(key);
    return true;
  }

  async renew(key: string, owner: string, ttlMs: number): Promise<boolean> {
    this.check();
    if (this.broken) return true; // every taker still believes it holds it
    if (this.holder(key) !== owner) return false;
    this.locks.set(key, { value: owner, until: this.clock.now + ttlMs });
    return true;
  }

  async publish(channel: string, message: string): Promise<void> {
    this.check();
    this.published++;
    if (this.lossy) return;
    for (const handler of this.handlers.get(channel) ?? []) queueMicrotask(() => handler(message));
  }

  async subscribe(channel: string, handler: (message: string) => void): Promise<void> {
    this.check();
    const list = this.handlers.get(channel) ?? [];
    list.push(handler);
    this.handlers.set(channel, list);
  }

  close(): void {
    /* nothing to hang up */
  }
}

/** A ready match as `hold` stores it (queuePort.ts `StoredBatch`), with the
 *  expiry a freeze puts on it. */
interface Batch extends StoredBatch {
  until: number;
}

const BATCH_OF = /^\{"k":"forming","b":"([\w-]+)"\}$/;

/**
 * The queue's Redis, script for script (queueRedis.ts): the pool, the READY
 * MATCHES — held or being asked for — and each ticket's mark. It shares the
 * line with the lobbies' stand-in, as the real scripts share `hc:line`.
 */
export class FakeQueueStore implements QueuePort {
  /** Set to make every call fail, as a Redis outage does. */
  down = false;
  /** The pool, in join order. */
  readonly pool: string[] = [];
  readonly seen = new Map<string, number>();
  readonly captains = new Map<string, string>();
  armedAtMs: number | null = null;
  readonly marks = new Map<string, Expiring>();
  readonly batches = new Map<string, Batch>();
  /** The batch ids that are HELD (waiting for room). */
  readonly held = new Set<string>();
  /** Batch id → its deadline: the batches being ASKED for. */
  readonly forming = new Map<string, number>();
  /** Ticket → last seen, for the tickets of HELD batches. */
  readonly heldSeen = new Map<string, number>();
  /** Ticket → when it joined the pool. */
  readonly joined = new Map<string, number>();
  /** The armed stamp the pool is finalizing under. */
  fin: number | null = null;
  /** The held batch ids the line found no room for. */
  readonly waiting = new Set<string>();
  /** Every batch ever made ready, in order — what a test checks for a captain
   *  appearing twice. */
  readonly taken: string[][] = [];
  private joins = 0;
  /** Ticket → the join sequence it holds in the pool. */
  private readonly order = new Map<string, number>();

  constructor(private readonly clock: FakeClock, readonly line: FakeLine = new FakeLine()) {}

  private check(): void {
    if (this.down) throw new Error('redis is down');
  }

  private mark(ticket: string): string | undefined {
    const m = this.marks.get(ticket);
    return m !== undefined && m.until > this.clock.now ? m.value : undefined;
  }

  private batch(id: string): Batch | undefined {
    const b = this.batches.get(id);
    if (b !== undefined && b.until <= this.clock.now) this.batches.delete(id);
    return this.batches.get(id);
  }

  /** The id of the ready match a ticket is in, held or asking (the tests). */
  batchOf(ticket: string): string | undefined {
    return BATCH_OF.exec(this.mark(ticket) ?? '')?.[1];
  }

  /** The tickets a ready match holds right now, in join order (the tests). */
  membersOf(batchId: string): string[] {
    return (this.batch(batchId)?.m ?? []).map((m) => m.t);
  }

  private pooled(ticket: string, seq: number, captainJson: string, joinedAtMs = this.clock.now): void {
    this.order.set(ticket, seq);
    this.pool.push(ticket);
    this.pool.sort((a, b) => (this.order.get(a) ?? 0) - (this.order.get(b) ?? 0));
    this.seen.set(ticket, this.clock.now);
    this.captains.set(ticket, captainJson);
    this.joined.set(ticket, joinedAtMs);
  }

  private remove(ticket: string): boolean {
    const at = this.pool.indexOf(ticket);
    if (at < 0) return false;
    this.pool.splice(at, 1);
    this.seen.delete(ticket);
    this.captains.delete(ticket);
    this.joined.delete(ticket);
    return true;
  }

  /** The script's `hold`: a new batch, HELD, its tickets marked, in line. */
  private hold(id: string, batch: StoredBatch): void {
    this.batches.set(id, { ...batch, until: Infinity });
    this.held.add(id);
    for (const m of batch.m) {
      this.marks.set(m.t, { value: formingMark(id), until: Infinity });
      this.heldSeen.set(m.t, this.clock.now);
    }
    this.line.enqueue(lineMember('q', id));
    this.taken.push(batch.m.map((m) => m.t));
  }

  private endBatch(id: string): void {
    this.batches.delete(id);
    this.held.delete(id);
    this.forming.delete(id);
    this.waiting.delete(id);
    this.line.drop(lineMember('q', id));
  }

  private unmark(ticket: string): void {
    this.marks.delete(ticket);
    this.heldSeen.delete(ticket);
  }

  /** The script's `watch`: a batch is HELD again — the tickets still in it
   *  are tracked as seen from now. */
  private watch(id: string): void {
    for (const { t } of this.batch(id)?.m ?? []) {
      if (this.mark(t) === formingMark(id)) this.heldSeen.set(t, this.clock.now);
    }
  }

  /** The script's `drop_held`: one captain out of a HELD batch — it ends,
   *  and the rest of it goes back to the pool. */
  private dropHeld(ticket: string): boolean {
    const id = this.batchOf(ticket);
    if (id === undefined || !this.held.has(id)) return false;
    for (const m of this.batch(id)?.m ?? []) {
      if (m.t === ticket || this.mark(m.t) !== formingMark(id)) continue;
      this.unmark(m.t);
      this.pooled(m.t, m.s, m.c, m.j === undefined ? this.clock.now : Number(m.j));
    }
    this.unmark(ticket);
    this.endBatch(id);
    return true;
  }

  /** The script's `leave_mark`: one captain out of a batch being asked for —
   *  only their mark goes. */
  private leaveMark(ticket: string): boolean {
    if (this.batchOf(ticket) === undefined) return false;
    this.unmark(ticket);
    return true;
  }

  /** The script's `standing`: a forming ticket's mark with where its batch
   *  stands, as `attend` returns it. */
  private standing(id: string): string {
    const batch = this.batch(id);
    const waiting = this.waiting.has(id);
    const ph = !this.held.has(id) ? 'A' : waiting ? 'W' : 'F';
    const at = this.line.order().indexOf(lineMember('q', id));
    const pos = ph === 'W' && at >= 0 ? { pos: at + 1 } : {};
    return JSON.stringify({ k: 'forming', b: id, ph, solo: batch?.mode === 'soloVsAi', pad: batch?.pad === true, ...pos });
  }

  async join(ticket: string, captainJson: string): Promise<void> {
    this.check();
    this.pooled(ticket, ++this.joins, captainJson);
  }

  async ready({ ticket, captainJson, batchId }: SoloEntry): Promise<void> {
    this.check();
    this.hold(batchId, { mode: 'soloVsAi', min: 1, m: [{ t: ticket, c: captainJson, s: 0 }] });
  }

  async leave(ticket: string): Promise<LeaveResult> {
    this.check();
    return this.remove(ticket) || this.dropHeld(ticket) || this.leaveMark(ticket) ? 'left' : 'gone';
  }

  async wait(batchIds: readonly string[]): Promise<number> {
    this.check();
    const fresh = batchIds.filter((id) => this.held.has(id) && !this.waiting.has(id));
    for (const id of fresh) this.waiting.add(id);
    return fresh.length;
  }

  async attend(tickets: readonly string[]): Promise<Attendance> {
    this.check();
    const finalizing = this.armedAtMs !== null && this.fin === this.armedAtMs;
    const snapshot = { nowMs: this.clock.now, pooled: this.pool.length, armedAtMs: this.armedAtMs, finalizing };
    const states = tickets.map((ticket): TicketState => {
      if (this.pool.includes(ticket)) {
        this.seen.set(ticket, this.clock.now);
        return { kind: 'pooled', joinedAtMs: this.joined.get(ticket) ?? this.clock.now };
      }
      if (this.heldSeen.has(ticket)) this.heldSeen.set(ticket, this.clock.now);
      const id = this.batchOf(ticket);
      return parseTicketMark(id === undefined ? this.mark(ticket) : this.standing(id));
    });
    return { snapshot, states };
  }

  async dropAbsent(graceMs: number): Promise<string[]> {
    this.check();
    const cutoff = this.clock.now - graceMs;
    const dropped = this.pool.filter((t) => (this.seen.get(t) ?? 0) <= cutoff);
    for (const ticket of dropped) this.remove(ticket);
    for (const ticket of [...this.heldSeen].filter(([, at]) => at <= cutoff).map(([t]) => t)) {
      if (!this.heldSeen.has(ticket)) continue; // back in the pool with a cohort mate dropped just above
      if (this.dropHeld(ticket)) dropped.push(ticket);
      else this.heldSeen.delete(ticket);
    }
    return dropped;
  }

  async apply(change: QueueChange): Promise<ApplyResult> {
    this.check();
    if (this.pool.length !== change.expect.pooled || this.armedAtMs !== change.expect.armedAtMs) return { applied: false };
    this.armedAtMs = change.armedAtMs;
    if (change.finalize && change.armedAtMs !== null) this.fin = change.armedAtMs;
    else if (change.formCount > 0 || this.fin !== change.armedAtMs) this.fin = null;
    const taken = this.pool.slice(0, Math.max(0, change.formCount));
    const m = taken.map((t) => ({ t, c: this.captains.get(t) ?? '', s: this.order.get(t) ?? 0, j: String(this.joined.get(t) ?? this.clock.now) }));
    for (const ticket of taken) this.remove(ticket);
    if (m.length > 0) this.hold(change.batchId, { mode: 'standard', min: change.min, pad: change.padded, m });
    return { applied: true, taken };
  }

  async freeze(batchId: string, formDeadlineMs: number, markTtlMs: number): Promise<FreezeResult> {
    this.check();
    if (!this.held.has(batchId)) {
      if (this.forming.has(batchId)) return { kind: 'asking' };
      this.line.drop(lineMember('q', batchId));
      return { kind: 'gone' };
    }
    const batch = this.batch(batchId);
    if (batch === undefined) {
      this.endBatch(batchId);
      return { kind: 'gone' };
    }
    const until = this.clock.now + markTtlMs;
    this.held.delete(batchId);
    this.forming.set(batchId, this.clock.now + formDeadlineMs);
    batch.until = until;
    for (const { t } of batch.m) {
      this.heldSeen.delete(t);
      const mark = this.marks.get(t);
      if (mark !== undefined) mark.until = until;
    }
    return { kind: 'frozen', batch: { mode: batch.mode, members: batch.m.map((x) => ({ ticket: x.t, captain: x.c })) } };
  }

  async release(batchId: string): Promise<boolean> {
    this.check();
    const batch = this.batch(batchId);
    if (!this.forming.has(batchId) || batch === undefined) return false;
    batch.m = batch.m.filter((m) => this.mark(m.t) === formingMark(batchId));
    if (batch.m.length === 0) {
      this.endBatch(batchId);
      return false;
    }
    for (const { t } of batch.m) this.marks.set(t, { value: formingMark(batchId), until: Infinity });
    this.forming.delete(batchId);
    this.held.add(batchId);
    this.waiting.add(batchId);
    batch.until = Infinity;
    this.watch(batchId);
    return true;
  }

  async settle(batchId: string, outcomes: ReadonlyArray<{ ticket: string; outcome: TicketOutcome }>, ttlMs: number): Promise<string[]> {
    this.check();
    const settled: string[] = [];
    for (const { ticket, outcome } of outcomes) {
      if (this.mark(ticket) !== formingMark(batchId)) continue;
      this.marks.set(ticket, { value: encodeOutcome(outcome), until: this.clock.now + ttlMs });
      this.heldSeen.delete(ticket);
      settled.push(ticket);
    }
    this.endBatch(batchId);
    return settled;
  }

  async failAbandoned(ttlMs: number): Promise<AbandonedMatch[]> {
    this.check();
    const failed: AbandonedMatch[] = [];
    for (const [id, deadline] of [...this.forming]) {
      if (deadline > this.clock.now) continue;
      const told = (this.batch(id)?.m ?? []).filter(({ t }) => this.mark(t) === formingMark(id));
      for (const { t } of told) this.marks.set(t, { value: encodeOutcome({ k: 'failed' }), until: this.clock.now + ttlMs });
      if (told.length > 0) failed.push({ id, captains: told.length });
      this.endBatch(id);
    }
    return failed;
  }
}

export interface SentEvent {
  event: string;
  data: unknown;
}

/** A stream that keeps what was pushed down it. */
export class FakeStream implements SseStream {
  readonly events: SentEvent[] = [];
  comments = 0;
  closed = false;
  private readonly listeners: Array<() => void> = [];

  send(event: string, data: unknown): void {
    if (!this.closed) this.events.push({ event, data });
  }

  comment(): void {
    if (!this.closed) this.comments++;
  }

  /** Either side ending the stream. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const listener of this.listeners) listener();
  }

  onClose(listener: () => void): void {
    this.listeners.push(listener);
  }

  named(event: string): unknown[] {
    return this.events.filter((e) => e.event === event).map((e) => e.data);
  }
}

/** A seat as a game server would issue it for captain `i`. */
export function seat(i: number, address = 'game-1.test:2567'): LinkSeat {
  return { name: 'arena', sessionId: `s${i}`, roomId: 'room-1', processId: 'gs1', publicAddress: address };
}
