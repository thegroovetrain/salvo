// THE SITE'S QUEUE (Story 13.5, R5/R6/R11). It lives in the bar's module, which
// the page swap keeps up, so a queue runs while the captain reads any page.
//
//   join     one ticket per picked queue (R6: a list, Solo today). Any refusal
//            leaves the tickets already taken and throws, so the dialog shows
//            the words and nothing is queued.
//   follow   each ticket's pushed stream; the FIRST seat wins and every other
//            ticket is left. A ticket whose stream ends without a seat (gone,
//            unknown, failed, lost) drops out; when none is left the queue is over.
//   store    { tickets, picks, startedAt } in sessionStorage; a reload or a
//            real navigation re-attaches the same tickets (an unknown one is
//            simply over). Nothing is sent on `pagehide`: the Meta API's
//            presence grace drops a closed tab.
//   leave    X: every ticket left at once, no confirm.

import type { LinkSeat } from '@salvo/shared';
import type { QueuePick } from '../../play/mountContract.js';
import { SEAT_DOOR, followQueueTicket, joinQueueTicket, leaveQueueTicket, type SeatDoor, type SeatWithBuild } from '../../net/queue.js';
import { clearQueue, loadQueue, saveQueue, type StoredQueue } from './storage.js';

/** The door a queue knocks on: Vs AI is Solo vs AI's ready-match door. */
export function doorOf(pick: QueuePick): SeatDoor {
  return pick.kind === 'vsai' ? SEAT_DOOR.solo : SEAT_DOOR.queue;
}

export interface QueueSeat {
  seat: LinkSeat;
  build: string;
  picks: QueuePick[];
}

/** The network the queue uses; injected in tests. */
export interface QueueNet {
  join(door: SeatDoor, opts: Record<string, unknown>): Promise<string>;
  follow(ticket: string, signal: AbortSignal): Promise<SeatWithBuild>;
  leave(ticket: string): void;
}

export const REAL_QUEUE_NET: QueueNet = {
  join: joinQueueTicket,
  follow: followQueueTicket,
  leave: leaveQueueTicket,
};

export interface QueueHooks {
  /** The queue started or re-attached (`startedAt` is the stored start). */
  onQueued(q: StoredQueue): void;
  /** The queue is over without a seat (left, gone, failed). */
  onIdle(): void;
  /** A seat: the queue is over and the game should load. */
  onSeat(seat: QueueSeat): void;
}

interface Running {
  q: StoredQueue;
  ctrl: AbortController;
  live: Set<string>;
}

export class QueueClient {
  private running: Running | null = null;

  constructor(
    private readonly hooks: QueueHooks,
    private readonly net: QueueNet = REAL_QUEUE_NET,
    private readonly now: () => number = Date.now,
  ) {}

  /** Whether a queue is running. */
  get queued(): boolean {
    return this.running !== null;
  }

  /** The running queue, if any. */
  get current(): StoredQueue | null {
    return this.running?.q ?? null;
  }

  /**
   * Join a queue for every pick (with `opts`, the join options). Throws the
   * refusal (or the unreachable Meta API) after leaving any ticket it took;
   * nothing is queued then.
   */
  async start(picks: readonly QueuePick[], opts: Record<string, unknown>): Promise<void> {
    if (this.running !== null || picks.length === 0) return;
    const tickets: string[] = [];
    try {
      for (const pick of picks) tickets.push(await this.net.join(doorOf(pick), opts));
    } catch (err) {
      for (const t of tickets) this.net.leave(t);
      throw err;
    }
    const q: StoredQueue = { tickets, picks: picks.map((p) => ({ ...p })), startedAt: this.now() };
    saveQueue(q);
    this.run(q);
  }

  /** Re-attach a stored queue (boot, or after a real navigation). */
  reattach(): boolean {
    if (this.running !== null) return true;
    const q = loadQueue();
    if (q === null) return false;
    this.run(q);
    return true;
  }

  /** X: leave every queue at once. */
  leaveAll(): void {
    const r = this.running;
    if (r === null) return;
    this.running = null;
    r.ctrl.abort();
    for (const t of r.q.tickets) this.net.leave(t);
    clearQueue();
    this.hooks.onIdle();
  }

  private run(q: StoredQueue): void {
    const r: Running = { q, ctrl: new AbortController(), live: new Set(q.tickets) };
    this.running = r;
    this.hooks.onQueued(q);
    for (const t of q.tickets) void this.follow(r, t);
  }

  private async follow(r: Running, ticket: string): Promise<void> {
    let got: SeatWithBuild;
    try {
      got = await this.net.follow(ticket, r.ctrl.signal);
    } catch {
      this.drop(r, ticket);
      return;
    }
    this.seat(r, ticket, got);
  }

  /** A ticket is over without a seat; the last one ends the queue. */
  private drop(r: Running, ticket: string): void {
    r.live.delete(ticket);
    if (this.running !== r || r.live.size > 0) return;
    this.running = null;
    clearQueue();
    this.hooks.onIdle();
  }

  /** The first seat wins; every other ticket is left. */
  private seat(r: Running, ticket: string, got: SeatWithBuild): void {
    if (this.running !== r) return;
    this.running = null;
    r.ctrl.abort();
    for (const t of r.q.tickets) if (t !== ticket) this.net.leave(t);
    clearQueue();
    this.hooks.onSeat({ seat: got.seat, build: got.build, picks: r.q.picks });
  }
}
