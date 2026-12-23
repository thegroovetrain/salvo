// THE QUEUE'S OPEN STREAMS (Story 13.3; epic-13 amendments 13, 15 c, 16, 37 and
// 39) — the queue's push rule over this copy's open streams (streamHub.ts holds
// the streams, the once-a-second re-read and the "something changed" channel).
//
// THE QUEUE IS A STATE MACHINE AND THE STREAM SAYS ITS STATES (amendment 39):
// each ticket's state is READ FROM REDIS, so whichever copy holds the stream
// says the same thing, and a stream that opens late is told the ticket's
// CURRENT state at once.
//
//   pooled    SEARCHING {elapsedSeconds, humanCount, maxPlayers} — on open and
//             whenever the pool's count changes. NEVER on a timer: the browser
//             ticks the clock itself from the last `elapsedSeconds` (amendment
//             37). FINALIZING_LOBBY once the hold ran out over a cohort that is
//             being padded with bots.
//   forming   the match is found: MATCH_FOUND {matchId}; then
//             WAITING_FOR_SERVER {queuePosition?} if the line found no room
//             for it; ALLOCATING_SERVER while a game server is being asked. A
//             Solo vs AI was never searched for: it is told only the last two.
//             A captain whose found or waiting match came apart (another
//             captain left it — amendment 39 i) is pooled again and told
//             SEARCHING; the
//             match found after that is a NEW one, and is said in full.
//   outcome   `seat` or `failed`, then the stream ends
//   gone      `gone`, then the stream ends
//
// A STREAM THAT WATCHED THE SEARCH NEVER SKIPS A STEP. Its reads can land
// after several states have passed (the steps run on other copies, a few
// milliseconds apart), so before a later state it is first told the ones it
// missed: FINALIZING_LOBBY (a padded cohort), MATCH_FOUND, and — before a seat
// — ALLOCATING_SERVER. A stream that opens late is told only where the ticket
// stands now. EXPANDING_SEARCH is never sent (amendment 39 d).

import {
  FORM_FAILED_ERROR,
  QUEUE_EVENT,
  QUEUE_STATE,
  type QueueFailedEvent,
  type QueueSeatEvent,
  type QueueState,
  type QueueStateEvent,
} from '@salvo/shared';
import type { PushPort } from './pushPort.js';
import type { QueueConfig } from './queue.js';
import { QUEUE_KEYS, type FormingState, type QueuePort, type QueueSnapshot, type SeatVia, type TicketState } from './queuePort.js';
import type { QueueLog } from './queueService.js';
import type { SseStream } from './sse.js';
import { STREAM_HEARTBEAT_MS, StreamHub } from './streamHub.js';

export { STREAM_HEARTBEAT_MS };

export interface StreamsDeps {
  store: QueuePort;
  push: PushPort;
  /** The queue's policy bounds (QueueService.cfg). */
  cfg: QueueConfig;
  log: QueueLog;
  /** Test seams; the defaults are the 1 Hz re-read and the heartbeat. */
  tickMs?: number;
  heartbeatMs?: number;
}

/** The states one open stream has been told, and the last thing it was told. */
interface Told {
  states: Set<QueueState>;
  last: string;
}

/** The states of a found match. */
const FOUND_STATES: readonly QueueState[] = [QUEUE_STATE.matchFound, QUEUE_STATE.waitingForServer, QUEUE_STATE.allocating];

/** What makes two events the same word. A SEARCHING's `elapsedSeconds` is not
 *  part of it: the clock alone is never a reason to push. */
function keyOf(event: QueueStateEvent): string {
  return 'humanCount' in event ? `${event.state}:${event.humanCount}/${event.maxPlayers}` : JSON.stringify(event);
}

/** What a pooled captain is told, from the pool as it stands. Pure. */
export function pooledEvent(snapshot: QueueSnapshot, joinedAtMs: number, cap: number): QueueStateEvent {
  if (snapshot.finalizing) return { state: QUEUE_STATE.finalizing };
  const waited = Number.isFinite(joinedAtMs) ? snapshot.nowMs - joinedAtMs : 0;
  return {
    state: QUEUE_STATE.searching,
    elapsedSeconds: Math.max(0, Math.floor(waited / 1000)),
    humanCount: snapshot.pooled,
    maxPlayers: cap,
  };
}

/** The steps a stream that watched the search has not been told on the way to
 *  a found match. Nothing for a stream that never watched it. Pure. */
function missedFound(told: ReadonlySet<QueueState>, via: SeatVia): QueueStateEvent[] {
  const watched = told.has(QUEUE_STATE.searching) || told.has(QUEUE_STATE.finalizing);
  if (!watched || told.has(QUEUE_STATE.matchFound)) return [];
  const found: QueueStateEvent = { state: QUEUE_STATE.matchFound, matchId: via.matchId };
  return via.padded && !told.has(QUEUE_STATE.finalizing) ? [{ state: QUEUE_STATE.finalizing }, found] : [found];
}

function standingEvent(state: FormingState): QueueStateEvent[] {
  if (state.phase === 'asking') return [{ state: QUEUE_STATE.allocating }];
  if (state.phase === 'waiting') {
    return [state.position === undefined ? { state: QUEUE_STATE.waitingForServer } : { state: QUEUE_STATE.waitingForServer, queuePosition: state.position }];
  }
  return state.solo ? [] : [{ state: QUEUE_STATE.matchFound, matchId: state.matchId }];
}

/** What a captain in a ready match is told: the steps they missed, then where
 *  the match stands. Pure. */
export function formingEvents(told: ReadonlySet<QueueState>, state: FormingState): QueueStateEvent[] {
  const missed = state.solo ? [] : missedFound(told, state);
  return [...missed, ...standingEvent(state)];
}

/** What a stream is told just before its seat: the steps it missed. Nothing
 *  for a stream that opens onto a seat already there. Pure. */
export function beforeSeat(told: ReadonlySet<QueueState>, via: SeatVia | undefined): QueueStateEvent[] {
  if (told.size === 0) return [];
  const missed = via === undefined ? [] : missedFound(told, via);
  return told.has(QUEUE_STATE.allocating) ? missed : [...missed, { state: QUEUE_STATE.allocating }];
}

export class QueueStreams {
  private readonly hub: StreamHub;
  /** What each open stream has been told. */
  private readonly told = new Map<string, Told>();

  constructor(private readonly deps: StreamsDeps) {
    this.hub = new StreamHub({
      push: deps.push,
      channel: QUEUE_KEYS.channel,
      name: 'queue',
      log: deps.log,
      tickMs: deps.tickMs,
      heartbeatMs: deps.heartbeatMs,
      refresh: (tickets) => this.refresh(tickets),
      onDetach: (ticket) => {
        this.told.delete(ticket);
        // The grace runs from NOW: one last "seen", so a captain whose
        // connection dropped has the whole grace to come back.
        void deps.store.attend([ticket]).catch(() => undefined);
      },
    });
  }

  start(): Promise<void> {
    return this.hub.start();
  }

  stop(): Promise<void> {
    return this.hub.stop();
  }

  /** How many streams this copy holds. */
  get size(): number {
    return this.hub.size;
  }

  /** A ticket's state right now. (Asking also counts as seeing it.) */
  async lookup(ticket: string): Promise<TicketState> {
    const { states } = await this.deps.store.attend([ticket]);
    return states[0] ?? { kind: 'gone' };
  }

  /** Hold `stream` for `ticket` and push its state at once. */
  attach(ticket: string, stream: SseStream): Promise<void> {
    this.told.delete(ticket);
    return this.hub.attach(ticket, stream);
  }

  /** Ask for a refresh of every open stream (true = something changed). */
  request(always: boolean): void {
    this.hub.request(always);
  }

  /** Resolves once no refresh is running or wanted (the tests). */
  settled(): Promise<void> {
    return this.hub.settled();
  }

  private async refresh(tickets: string[]): Promise<void> {
    const { snapshot, states } = await this.deps.store.attend(tickets);
    for (const [i, ticket] of tickets.entries()) {
      const stream = this.hub.get(ticket);
      if (stream !== undefined) this.push(ticket, stream, states[i] ?? { kind: 'gone' }, snapshot);
    }
  }

  /** Back in the pool out of a match that came apart: what the stream was
   *  told about THAT match says nothing about the next one. */
  private searchAgain(ticket: string): void {
    const told = this.told.get(ticket);
    if (told !== undefined && FOUND_STATES.some((s) => told.states.has(s))) told.states = new Set();
  }

  private push(ticket: string, stream: SseStream, state: TicketState, snapshot: QueueSnapshot): void {
    if (state.kind === 'pooled') {
      this.searchAgain(ticket);
      this.tell(ticket, stream, [pooledEvent(snapshot, state.joinedAtMs, this.deps.cfg.cap)]);
      return;
    }
    if (state.kind === 'forming') {
      this.tell(ticket, stream, formingEvents(this.heard(ticket), state));
      return;
    }
    this.finish(ticket, stream, state);
  }

  /** The stream's last word, and its end. */
  private finish(ticket: string, stream: SseStream, state: Exclude<TicketState, { kind: 'pooled' } | FormingState>): void {
    if (state.kind === 'gone') {
      // Usually the captain's own leave reaching their stream, which looks the
      // same from here as a wait Redis lost: hence info, and how far it got.
      this.deps.log.info('queue.stream.gone', { told: [...this.heard(ticket)].at(-1) });
      stream.send(QUEUE_EVENT.gone, {});
    } else if (state.outcome.k === 'seat') {
      this.tell(ticket, stream, beforeSeat(this.heard(ticket), state.outcome.via));
      const seat: QueueSeatEvent = { seat: state.outcome.seat, build: state.outcome.build, pv: state.outcome.pv };
      stream.send(QUEUE_EVENT.seat, seat);
    } else {
      const failed: QueueFailedEvent = { error: FORM_FAILED_ERROR };
      stream.send(QUEUE_EVENT.failed, failed);
    }
    this.told.delete(ticket);
    this.hub.end(ticket);
  }

  private heard(ticket: string): ReadonlySet<QueueState> {
    return this.told.get(ticket)?.states ?? new Set();
  }

  /** Push each event the stream was not just told. */
  private tell(ticket: string, stream: SseStream, events: QueueStateEvent[]): void {
    const told = this.told.get(ticket) ?? { states: new Set<QueueState>(), last: '' };
    this.told.set(ticket, told);
    for (const event of events) {
      const key = keyOf(event);
      if (key === told.last) continue;
      told.last = key;
      told.states.add(event.state);
      stream.send(QUEUE_EVENT.state, event);
    }
  }
}
