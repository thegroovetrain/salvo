// In-memory stand-ins for the queue's Redis (queuePort.ts) and for the lock and
// fan-out (pushPort.ts), for the tests. Several Meta API copies share ONE of
// each exactly as they share one Redis, and one clock stands in for Redis's
// own — a test moves it by hand, so a hold, a grace or a lock's expiry passes
// without a real wait.
//
// They keep the semantics the queue leans on and nothing else of Redis: every
// method is one atomic step; a published message reaches only the handlers
// subscribed at that instant; a lock is released only by its owner's token.

import type { LinkSeat } from '@salvo/shared';
import type { PushPort } from '../pushPort.js';
import {
  FORMING_MARK,
  encodeOutcome,
  parseTicketMark,
  type ApplyResult,
  type Attendance,
  type QueueChange,
  type QueuePort,
  type TicketOutcome,
  type TicketState,
} from '../queuePort.js';
import type { SseStream } from '../sse.js';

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

interface Batch {
  tickets: string[];
  deadline: number;
}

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
  /** Every batch ever taken, in order — what a test checks for a captain
   *  appearing twice. */
  readonly taken: string[][] = [];

  constructor(private readonly clock: FakeClock) {}

  private check(): void {
    if (this.down) throw new Error('redis is down');
  }

  private mark(ticket: string): string | undefined {
    const m = this.marks.get(ticket);
    return m !== undefined && m.until > this.clock.now ? m.value : undefined;
  }

  private stateOf(ticket: string): TicketState {
    if (this.pool.includes(ticket)) {
      this.seen.set(ticket, this.clock.now);
      return { kind: 'pooled' };
    }
    return parseTicketMark(this.mark(ticket));
  }

  private remove(ticket: string): boolean {
    const at = this.pool.indexOf(ticket);
    if (at < 0) return false;
    this.pool.splice(at, 1);
    this.seen.delete(ticket);
    this.captains.delete(ticket);
    return true;
  }

  async join(ticket: string, captainJson: string): Promise<void> {
    this.check();
    this.pool.push(ticket);
    this.seen.set(ticket, this.clock.now);
    this.captains.set(ticket, captainJson);
  }

  async leave(ticket: string): Promise<boolean> {
    this.check();
    return this.remove(ticket);
  }

  async attend(tickets: readonly string[]): Promise<Attendance> {
    this.check();
    return {
      snapshot: { nowMs: this.clock.now, pooled: this.pool.length, armedAtMs: this.armedAtMs },
      states: tickets.map((t) => this.stateOf(t)),
    };
  }

  async dropAbsent(graceMs: number): Promise<string[]> {
    this.check();
    const stale = this.pool.filter((t) => (this.seen.get(t) ?? 0) <= this.clock.now - graceMs);
    for (const ticket of stale) this.remove(ticket);
    return stale;
  }

  async apply(change: QueueChange): Promise<ApplyResult> {
    this.check();
    if (this.pool.length !== change.expect.pooled || this.armedAtMs !== change.expect.armedAtMs) return { applied: false };
    this.armedAtMs = change.armedAtMs;
    const tickets = this.pool.slice(0, change.formCount);
    const taken = tickets.map((ticket) => ({ ticket, captain: this.captains.get(ticket) ?? '' }));
    for (const ticket of tickets) {
      this.remove(ticket);
      this.marks.set(ticket, { value: FORMING_MARK, until: this.clock.now + change.markTtlMs });
    }
    if (tickets.length > 0) {
      this.batches.set(change.batchId, { tickets, deadline: this.clock.now + change.formDeadlineMs });
      this.taken.push(tickets);
    }
    return { applied: true, taken };
  }

  async settle(batchId: string, outcomes: ReadonlyArray<{ ticket: string; outcome: TicketOutcome }>, ttlMs: number): Promise<string[]> {
    this.check();
    const settled: string[] = [];
    for (const { ticket, outcome } of outcomes) {
      if (this.mark(ticket) !== FORMING_MARK) continue;
      this.marks.set(ticket, { value: encodeOutcome(outcome), until: this.clock.now + ttlMs });
      settled.push(ticket);
    }
    this.batches.delete(batchId);
    return settled;
  }

  async failAbandoned(ttlMs: number): Promise<string[]> {
    this.check();
    const failed: string[] = [];
    for (const [id, batch] of [...this.batches]) {
      if (batch.deadline > this.clock.now) continue;
      for (const ticket of batch.tickets) {
        if (this.mark(ticket) !== FORMING_MARK) continue;
        this.marks.set(ticket, { value: encodeOutcome({ k: 'failed' }), until: this.clock.now + ttlMs });
        failed.push(ticket);
      }
      this.batches.delete(id);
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
