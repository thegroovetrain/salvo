// THE SITE'S QUEUE (Story 13.5, R5/R6/R11). It lives in the bar's module, which
// the page swap keeps up, so a queue runs while the captain reads any page.
//
//   join     one ticket per picked queue (R6: a list, Solo today). Any refusal
//            leaves the tickets already taken and throws, so the dialog shows
//            the words and nothing is queued. One join at a time: a start
//            while one is in flight (or a queue runs) is refused.
//   follow   each ticket's pushed stream; the FIRST seat wins and every other
//            ticket is left. The queue's state is the furthest of its tickets'
//            latest `state` events (amendment 39; `QUEUE_JOINING` until the
//            first on a fresh join, unknown — no X — on a re-attached one); the
//            match-found cue rings once per match found (a waiting match that
//            came apart puts the queue back in SEARCHING — amendment 39 i —
//            and the next one found rings again). A ticket whose stream ends
//            without a seat (gone, unknown, failed) drops out; when none is
//            left the queue is over (failed, if a `failed` event came). A LOST
//            ticket (the transport could not be got back) is left first: the
//            Meta API may still hold it — answered `locked`, it is followed
//            again.
//   store    { tickets, picks, startedAt } in sessionStorage; a reload or a
//            real navigation re-attaches the same tickets (an unknown one is
//            simply over). Nothing is sent on `pagehide`: the Meta API's
//            presence grace drops a closed tab.
//   leave    X: every ticket left at once, no confirm — in every queue state
//            (QUEUE_CANCELLABLE, amendment 39 j: the Meta API never refuses a
//            leave; an older one's `locked` answer is still understood). The
//            answers
//            are read: until they are back the queue stays (no X); a ticket
//            answered `locked` (its match was found in the meantime) is kept
//            and followed to its seat; all left → idle. A leave (or a stop)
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
  type LeaveAnswer,
  type SeatDoor,
  type SeatWithBuild,
} from '../../net/queue.js';
import { clearQueue, loadQueue, saveQueue, type StoredQueue } from './storage.js';
import { LAZY_CLAIMS } from './claims.js';
import type { Claims } from './tabClaim.js';

export type { LeaveAnswer } from '../../net/queue.js';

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
  /** Leave a ticket; the Meta API's answer (no answer: taken as left). */
  leave(ticket: string): Promise<LeaveAnswer> | void;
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
  /** A `state` event: the queue's state changed (`s`: the state shown). */
  onState?(s: QueueStateEvent): void;
  /** The queue's face changed without a state event: a leave was answered
   *  with a ticket kept, or one of several tickets dropped out. */
  onChange?(): void;
  /** The queue moved INTO MATCH_FOUND from another state it was seen in
   *  (amendment 39 g′: the match-found cue). Once per match found: a repeat,
   *  or a re-attached queue whose first event is already MATCH_FOUND, is not
   *  one; a queue sent back to searching rings again for its next match. */
  onMatchFound?(): void;
  /** The queue is over without a seat (left, gone, failed). `failed`: a
   *  `failed` event came (the match could not be formed: QUEUE_ERROR). */
  onIdle(failed?: boolean): void;
  /** A seat: the queue is over and the game should load. */
  onSeat(seat: QueueSeat): void;
}

interface Running {
  q: StoredQueue;
  /** Each live ticket's stream (one controller per ticket: a ticket that left
   *  is let go while one the Meta API kept is still followed). */
  ctrls: Map<string, AbortController>;
  live: Set<string>;
  /** A `failed` event came on any of its tickets. */
  failed: boolean;
  /** Each live ticket's latest `state` event. */
  states: Map<string, QueueStateEvent>;
  /** The queue's state: the most advanced of `states` (null: none yet). */
  state: QueueStateEvent | null;
  /** Joined on this page (its state before the first event is
   *  QUEUE_JOINING), not re-attached (its state before the reload unknown). */
  fresh: boolean;
  /** When the wait began, on this tab's clock: the stored start, moved only
   *  ever EARLIER by a searching event's `elapsedSeconds` (whole seconds, so
   *  a later event could otherwise step the timer back; the slot's timer
   *  ticks locally from it, amendment 39 Q3). */
  since: number;
  /** A leave of every ticket is out; its answers are awaited (no X). */
  leaving: boolean;
  /** The queue is at or past MATCH_FOUND (the cue rang, or a re-attached
   *  queue was first seen there): it does not ring again for this match.
   *  Cleared when a state event puts the queue back in searching (its
   *  waiting match came apart, amendment 39 i). */
  cued: boolean;
}

/** How far along a sent state is (amendment 39: the order the Meta API moves a
 *  ticket through); several tickets show the furthest. */
const STATE_ORDER: readonly QueueState[] = [
  QUEUE_STATE.searching,
  QUEUE_STATE.expanding,
  QUEUE_STATE.finalizing,
  QUEUE_STATE.matchFound,
  QUEUE_STATE.waitingForServer,
  QUEUE_STATE.allocating,
];
const rank = (s: QueueState): number => STATE_ORDER.indexOf(s);
const FOUND_RANK = rank(QUEUE_STATE.matchFound);

/** The most advanced state of the live tickets; `latest` (the event just
 *  received) wins a tie. */
function furthest(r: Running, latest: QueueStateEvent | null): QueueStateEvent | null {
  let best: QueueStateEvent | null = null;
  for (const ev of r.states.values()) if (best === null || rank(ev.state) > rank(best.state)) best = ev;
  return latest !== null && best !== null && rank(latest.state) === rank(best.state) ? latest : best;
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

  /** The running queue's shown `state` event — the furthest of its tickets'
   *  latest (null: none yet, or no queue). */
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
   *  in flight is already being cancelled, not while a leave awaits its
   *  answers, and not on a re-attached queue before its first state event
   *  (its state is unknown: it may be past cancelling). */
  get cancellable(): boolean {
    const st = this.state;
    if (st === null || (this.joining && this.cancelled) || !this.runningMayLeave()) return false;
    return QUEUE_CANCELLABLE.includes(st);
  }

  private runningMayLeave(): boolean {
    const r = this.running;
    return r === null || (!r.leaving && (r.state !== null || r.fresh));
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
    for (const t of tickets) void this.ask(t);
    this.setJoining(false);
  }

  /** Leave `ticket`; the Meta API's answer (a net with no answer: left). */
  private ask(ticket: string): Promise<LeaveAnswer> {
    return Promise.resolve<LeaveAnswer>(this.net.leave(ticket) ?? 'left').catch((): LeaveAnswer => 'unsent');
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

  /** X: leave every queue at once (amendment 39 j: in every state). While a
   *  join is in flight it is cancelled: its tickets are left as soon as they
   *  are back.
   *  The queue stays as it is (no X) until every answer is back. */
  leaveAll(): void {
    if (this.joining) this.cancelled = true;
    const r = this.running;
    if (r === null || !this.cancellable) return;
    r.leaving = true;
    void this.leaveEach(r);
  }

  /** Every ticket's answer: all left → idle; a ticket the Meta API kept
   *  (`locked`: its match was found) is still followed, the rest let go.
   *  A leave that could not be sent counts as left: the stream is closed
   *  then, and the Meta API's presence grace drops the ticket. */
  private async leaveEach(r: Running): Promise<void> {
    const tickets = [...r.live];
    const answers = await Promise.all(tickets.map((t) => this.ask(t)));
    if (this.running !== r) return; // a seat came, or every stream ended meanwhile
    r.leaving = false;
    const kept = tickets.filter((t, i) => answers[i] === 'locked' && r.live.has(t));
    if (kept.length === 0) {
      this.finish(r);
      return;
    }
    for (const t of tickets) if (!kept.includes(t)) this.forget(r, t);
    this.hooks.onChange?.();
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

  /** The queue is over without a seat. */
  private finish(r: Running, failed = false): void {
    this.end(r);
    for (const c of r.ctrls.values()) c.abort();
    clearQueue();
    this.hooks.onIdle(failed);
  }

  /** One ticket is no longer part of the queue (others still are): its
   *  stream let go, its pick dropped from the stored queue. */
  private forget(r: Running, ticket: string): void {
    r.live.delete(ticket);
    r.states.delete(ticket);
    r.ctrls.get(ticket)?.abort();
    this.net.claims?.release(ticket);
    const keep = r.q.tickets.map((t) => t !== ticket);
    r.q = { ...r.q, tickets: r.q.tickets.filter((_, i) => keep[i]), picks: r.q.picks.filter((_, i) => keep[i]) };
    saveQueue(r.q);
    r.state = furthest(r, null);
  }

  private run(q: StoredQueue, fresh = false): void {
    const r: Running = {
      q,
      ctrls: new Map(),
      live: new Set(q.tickets),
      failed: false,
      states: new Map(),
      state: null,
      fresh,
      since: q.startedAt,
      leaving: false,
      cued: false,
    };
    this.running = r;
    for (const t of q.tickets) this.net.claims?.hold(t);
    this.hooks.onQueued(q);
    for (const t of q.tickets) void this.follow(r, t);
  }

  private async follow(r: Running, ticket: string): Promise<void> {
    const ctrl = new AbortController();
    r.ctrls.set(ticket, ctrl);
    let got: SeatWithBuild;
    try {
      got = await this.net.follow(ticket, ctrl.signal, (st) => this.onState(r, ticket, st));
    } catch (err) {
      this.drop(r, ticket, err);
      return;
    }
    this.seat(r, ticket, got);
  }

  /** A ticket's `state` event: the queue shows the furthest of its tickets'. */
  private onState(r: Running, ticket: string, st: QueueStateEvent): void {
    if (this.running !== r || !r.live.has(ticket)) return;
    const before = r.state?.state ?? (r.fresh ? QUEUE_STATE.joining : null);
    r.states.set(ticket, st);
    r.state = furthest(r, st) ?? st;
    if ('elapsedSeconds' in st) r.since = Math.min(r.since, this.now() - st.elapsedSeconds * 1000);
    this.hooks.onState?.(r.state);
    this.cue(r, before);
  }

  /** Amendment 39 g′: the cue as the queue moves INTO MATCH_FOUND from an
   *  earlier, known state — once per match found. */
  private cue(r: Running, before: QueueState | null): void {
    const now = r.state?.state;
    if (now === undefined) return;
    if (rank(now) < FOUND_RANK) {
      r.cued = false; // searching (again): the next match found is a new one
      return;
    }
    if (r.cued) return;
    r.cued = true;
    if (now === QUEUE_STATE.matchFound && before !== null && rank(before) < FOUND_RANK) this.hooks.onMatchFound?.();
  }

  /** A ticket is over without a seat; the last one ends the queue. A LOST
   *  ticket is left first: answered `locked` (its match was found) it is kept
   *  and followed again, else it drops out. */
  private drop(r: Running, ticket: string, err: unknown): void {
    if (this.running !== r || !r.live.has(ticket)) return;
    const ended = err instanceof QueueEnded ? err : null;
    if (ended?.lost === true) {
      void this.leaveLost(r, ticket);
      return;
    }
    if (ended?.failed === true) r.failed = true;
    if (r.live.size === 1) {
      this.finish(r, r.failed);
      return;
    }
    this.forget(r, ticket);
    this.hooks.onChange?.();
  }

  private async leaveLost(r: Running, ticket: string): Promise<void> {
    const answer = await this.ask(ticket);
    if (this.running !== r || !r.live.has(ticket)) return;
    if (answer === 'locked') void this.follow(r, ticket);
    else this.drop(r, ticket, new QueueEnded(''));
  }

  /** The first seat wins; every other ticket is left. */
  private seat(r: Running, ticket: string, got: SeatWithBuild): void {
    if (this.running !== r || !r.live.has(ticket)) return;
    this.end(r);
    for (const c of r.ctrls.values()) c.abort();
    for (const t of r.live) if (t !== ticket) void this.ask(t);
    clearQueue();
    this.hooks.onSeat({ seat: got.seat, build: got.build, pv: got.pv, picks: r.q.picks });
  }
}
