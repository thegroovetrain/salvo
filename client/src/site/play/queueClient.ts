// THE SITE'S QUEUE (Story 13.5, R5/R6/R11). It lives in the bar's module, which
// the page swap keeps up, so a queue runs while the captain reads any page.
//
//   join     one ticket per picked queue (R6: a list, Solo today). Any refusal
//            leaves the tickets already taken and throws, so the dialog shows
//            the words and nothing is queued. One join at a time: a start
//            while one is in flight (or a queue runs) is refused.
//   follow   each ticket's pushed stream; the FIRST seat wins and every other
//            ticket is left. Its `state` events (amendment 39) are the queue's
//            state (the latest of any ticket; `QUEUE_JOINING` until the first).
//            A ticket whose stream ends without a seat (gone, unknown, failed,
//            lost) drops out; when none is left the queue is over (failed, if
//            a `failed` event came). A LOST ticket
//            (the transport could not be got back) is left first: the Meta API
//            may still hold it.
//   store    { tickets, picks, startedAt } in sessionStorage; a reload or a
//            real navigation re-attaches the same tickets (an unknown one is
//            simply over). Nothing is sent on `pagehide`: the Meta API's
//            presence grace drops a closed tab.
//   leave    X: every ticket left at once, no confirm — only while the state
//            is cancellable (from MATCH_FOUND on the match goes ahead and a
//            leave is refused here, as the Meta API refuses it). A leave (or a stop)
//            while a join is still in flight cancels it: every ticket it
//            returns is left as soon as it is back (one place at a time).
//   claims   a stored ticket is asked about before it re-attaches (a
//            duplicated tab carries a copy of its source's storage,
//            `tabClaim.ts`): held by another tab → the copy is dropped
//            without being left; the running queue's tickets answer asks.

import type { LinkSeat } from '@salvo/shared';
import { QUEUE_CANCELLABLE, QUEUE_STATE, type QueueState, type QueueStateEvent } from '@salvo/shared/metaApi';
import type { QueuePick } from '../../play/mountContract.js';
import {
  QueueEnded,
  SEAT_DOOR,
  followQueueTicket,
  joinQueueTicket,
  leaveQueueTicket,
  type SeatDoor,
  type SeatWithBuild,
} from '../../net/queue.js';
import { clearQueue, loadQueue, saveQueue, type StoredQueue } from './storage.js';
import { LAZY_CLAIMS } from './claims.js';
import type { Claims } from './tabClaim.js';

/** The door a queue knocks on: Vs AI is Solo vs AI's ready-match door. */
export function doorOf(pick: QueuePick): SeatDoor {
  return pick.kind === 'vsai' ? SEAT_DOOR.solo : SEAT_DOOR.queue;
}

export interface QueueSeat {
  seat: LinkSeat;
  build: string;
  pv: number;
  picks: QueuePick[];
}

/** The network the queue uses; injected in tests. */
export interface QueueNet {
  join(door: SeatDoor, opts: Record<string, unknown>): Promise<string>;
  follow(ticket: string, signal: AbortSignal, onState: (s: QueueStateEvent) => void): Promise<SeatWithBuild>;
  leave(ticket: string): void;
  /** Which tab holds a ticket (absent: never asked, re-attach at once). */
  claims?: Claims;
}

export const REAL_QUEUE_NET: QueueNet = {
  join: joinQueueTicket,
  follow: followQueueTicket,
  leave: leaveQueueTicket,
  claims: LAZY_CLAIMS,
};

export interface QueueHooks {
  /** The queue started or re-attached (`startedAt` is the stored start). */
  onQueued(q: StoredQueue): void;
  /** A join is in flight (true) or over (false). */
  onStarting?(on: boolean): void;
  /** A `state` event: the queue's state changed. */
  onState?(s: QueueStateEvent): void;
  /** The queue moved INTO MATCH_FOUND from another state it was seen in
   *  (amendment 39 g′: the match-found cue). Once per queue: a repeat, or a
   *  re-attached queue whose first event is already MATCH_FOUND, is not one. */
  onMatchFound?(): void;
  /** The queue is over without a seat (left, gone, failed). `failed`: a
   *  `failed` event came (the match could not be formed: QUEUE_ERROR). */
  onIdle(failed?: boolean): void;
  /** A seat: the queue is over and the game should load. */
  onSeat(seat: QueueSeat): void;
}

interface Running {
  q: StoredQueue;
  ctrl: AbortController;
  live: Set<string>;
  /** A `failed` event came on any of its tickets. */
  failed: boolean;
  /** The latest `state` event of any of its tickets (null: none yet). */
  state: QueueStateEvent | null;
  /** Joined on this page (its state before the first event is
   *  QUEUE_JOINING), not re-attached (its state before the reload unknown). */
  fresh: boolean;
  /** When the wait began, on this tab's clock: the stored start, then now −
   *  the last searching event's `elapsedSeconds` (the slot's timer ticks
   *  locally from it, amendment 39 Q3). */
  since: number;
}

/** A move INTO MATCH_FOUND from a known, different state. */
function enteredMatchFound(before: QueueState | null, now: QueueState): boolean {
  return now === QUEUE_STATE.matchFound && before !== null && before !== QUEUE_STATE.matchFound;
}

export class QueueClient {
  private running: Running | null = null;
  private joining = false;
  /** A leave came while a join (or a re-attach's ask) was in flight. */
  private cancelled = false;
  /** The page is torn down: nothing starts again. */
  private stopped = false;

  constructor(
    private readonly hooks: QueueHooks,
    private readonly net: QueueNet = REAL_QUEUE_NET,
    private readonly now: () => number = Date.now,
  ) {}

  /** Whether a queue is running. */
  get queued(): boolean {
    return this.running !== null;
  }

  /** Whether a join is in flight. */
  get starting(): boolean {
    return this.joining;
  }

  /** The running queue, if any. */
  get current(): StoredQueue | null {
    return this.running?.q ?? null;
  }

  /** The running queue's latest `state` event (null: none yet, or no queue). */
  get stateEvent(): QueueStateEvent | null {
    return this.running?.state ?? null;
  }

  /** The queue's state: `QUEUE_JOINING` while a join is in flight or before
   *  the first `state` event, then the Meta API's; null with no queue. */
  get state(): QueueState | null {
    if (this.running !== null) return this.running.state?.state ?? QUEUE_STATE.joining;
    return this.joining ? QUEUE_STATE.joining : null;
  }

  /** When the wait began (see `Running.since`); null with no queue. */
  get waitFrom(): number | null {
    return this.running?.since ?? null;
  }

  /** Whether the captain may still leave (amendment 39 a): not once a join
   *  in flight is already being cancelled. */
  get cancellable(): boolean {
    const st = this.state;
    if (st === null || (this.joining && this.cancelled)) return false;
    return QUEUE_CANCELLABLE.includes(st);
  }

  /**
   * Join a queue for every pick (with `opts`, the join options). Throws the
   * refusal (or the unreachable Meta API) after leaving any ticket it took;
   * nothing is queued then. Resolves whether THIS call started the queue
   * (false: one was running or being joined already — refused).
   */
  async start(picks: readonly QueuePick[], opts: Record<string, unknown>): Promise<boolean> {
    if (this.running !== null || this.joining || this.stopped || picks.length === 0) return false;
    this.setJoining(true);
    this.cancelled = false;
    const tickets: string[] = [];
    try {
      await this.joinEach(picks, opts, tickets);
    } catch (err) {
      this.giveBack(tickets);
      if (this.cancelled) return false; // left while joining: nothing to say
      throw err;
    }
    if (this.cancelled) {
      this.giveBack(tickets);
      return false;
    }
    this.joining = false;
    const q: StoredQueue = { tickets, picks: picks.map((p) => ({ ...p })), startedAt: this.now() };
    saveQueue(q);
    this.run(q, true);
    this.hooks.onStarting?.(false);
    return true;
  }

  /** One ticket per pick into `tickets`, stopping early once cancelled. */
  private async joinEach(picks: readonly QueuePick[], opts: Record<string, unknown>, tickets: string[]): Promise<void> {
    for (const pick of picks) {
      tickets.push(await this.net.join(doorOf(pick), opts));
      if (this.cancelled) return;
    }
  }

  /** A join that will not be kept: every ticket it took is left. */
  private giveBack(tickets: readonly string[]): void {
    for (const t of tickets) this.net.leave(t);
    this.setJoining(false);
  }

  private setJoining(on: boolean): void {
    this.joining = on;
    this.hooks.onStarting?.(on);
  }

  /** Re-attach a stored queue (boot, or after a real navigation). True when
   *  one was stored (it re-attaches now, or once no other tab claims it). */
  reattach(): boolean {
    if (this.running !== null) return true;
    const q = loadQueue();
    if (q === null || this.joining || this.stopped) return q !== null;
    const asking = this.net.claims?.heldElsewhere(q.tickets) ?? null;
    if (asking === null) {
      this.run(q);
      return true;
    }
    this.cancelled = false;
    this.setJoining(true); // PLAY dims while the other tabs are asked
    void asking.then((elsewhere) => this.afterAsk(q, elsewhere));
    return true;
  }

  /** The other tabs answered about a stored queue. */
  private afterAsk(q: StoredQueue, elsewhere: boolean): void {
    this.joining = false;
    if (elsewhere) {
      clearQueue(); // another tab's: dropped, never left
      this.hooks.onStarting?.(false);
      return;
    }
    if (this.cancelled || this.stopped) {
      this.giveBack(q.tickets);
      clearQueue();
      return;
    }
    this.run(q);
    this.hooks.onStarting?.(false);
  }

  /** X: leave every queue at once. While a join is in flight it is
   *  cancelled: its tickets are left as soon as they are back. From
   *  MATCH_FOUND on nothing is left: the match goes ahead (amendment 39 a). */
  leaveAll(): void {
    if (this.joining) this.cancelled = true;
    const r = this.running;
    if (r === null || !this.cancellable) return;
    this.end(r);
    r.ctrl.abort();
    for (const t of r.q.tickets) this.net.leave(t);
    clearQueue();
    this.hooks.onIdle();
  }

  /** The page is torn down: a join in flight is cancelled (its tickets left
   *  when back); a running queue is kept (a seat already ended it, or the
   *  stored queue re-attaches on the next page). */
  stop(): void {
    this.stopped = true;
    if (this.joining) this.cancelled = true;
  }

  /** The queue is over: its tickets are no longer this tab's. */
  private end(r: Running): void {
    this.running = null;
    for (const t of r.q.tickets) this.net.claims?.release(t);
  }

  private run(q: StoredQueue, fresh = false): void {
    const r: Running = { q, ctrl: new AbortController(), live: new Set(q.tickets), failed: false, state: null, fresh, since: q.startedAt };
    this.running = r;
    for (const t of q.tickets) this.net.claims?.hold(t);
    this.hooks.onQueued(q);
    for (const t of q.tickets) void this.follow(r, t);
  }

  private async follow(r: Running, ticket: string): Promise<void> {
    let got: SeatWithBuild;
    try {
      got = await this.net.follow(ticket, r.ctrl.signal, (st) => this.onState(r, st));
    } catch (err) {
      this.drop(r, ticket, err);
      return;
    }
    this.seat(r, ticket, got);
  }

  /** A ticket's `state` event: the queue's state, while it runs. */
  private onState(r: Running, st: QueueStateEvent): void {
    if (this.running !== r) return;
    const before = r.state?.state ?? (r.fresh ? QUEUE_STATE.joining : null);
    r.state = st;
    if ('elapsedSeconds' in st) r.since = this.now() - st.elapsedSeconds * 1000;
    this.hooks.onState?.(st);
    if (enteredMatchFound(before, st.state)) this.hooks.onMatchFound?.();
  }

  /** A ticket is over without a seat; the last one ends the queue. A lost
   *  ticket is left first (before the stored queue is cleared). */
  private drop(r: Running, ticket: string, err: unknown): void {
    r.live.delete(ticket);
    if (this.running !== r) return;
    if (err instanceof QueueEnded) {
      if (err.lost) this.net.leave(ticket);
      if (err.failed) r.failed = true;
    }
    if (r.live.size > 0) return;
    this.end(r);
    clearQueue();
    this.hooks.onIdle(r.failed);
  }

  /** The first seat wins; every other ticket is left. */
  private seat(r: Running, ticket: string, got: SeatWithBuild): void {
    if (this.running !== r) return;
    this.end(r);
    r.ctrl.abort();
    for (const t of r.q.tickets) if (t !== ticket) this.net.leave(t);
    clearQueue();
    this.hooks.onSeat({ seat: got.seat, build: got.build, pv: got.pv, picks: r.q.picks });
  }
}
