// THE QUEUE'S OPEN STREAMS (Story 13.3; epic-13 amendments 13, 15 c and 16) —
// the queue's push rule over this copy's open streams (streamHub.ts holds the
// streams, the once-a-second re-read and the "something changed" channel).
//
//   pooled    the status (count + countdown): pushed when the pool changes, and
//             once a second while the timer counts — the old queue room's rule
//   forming   the captain's match is READY: being made, or waiting for a game
//             server with room. They have left the pool and must not be told
//             about the next cohort's count, so they are told ONE thing, once:
//             the count they were last shown, with the countdown cleared — the
//             hold is over, and a match waiting for room has no clock. A Solo
//             vs AI ticket starts here, and (never shown a count) is told
//             nothing.
//   outcome   `seat` or `failed`, then the stream ends
//   gone      `gone`, then the stream ends

import { FORM_FAILED_ERROR, QUEUE_EVENT, type QueueFailedEvent, type QueueSeatEvent, type QueueStatusMsg } from '@salvo/shared';
import type { PushPort } from './pushPort.js';
import type { QueueConfig } from './queue.js';
import { QUEUE_KEYS, type QueuePort, type TicketState } from './queuePort.js';
import { queueStatus, type QueueLog } from './queueService.js';
import type { SseStream } from './sse.js';
import { STREAM_HEARTBEAT_MS, StreamHub } from './streamHub.js';

export { STREAM_HEARTBEAT_MS };

export interface StreamsDeps {
  store: QueuePort;
  push: PushPort;
  /** The queue's policy bounds (QueueService.cfg). */
  cfg: QueueConfig;
  log: QueueLog;
  /** Test seams; the defaults are the queue's 1 Hz and the heartbeat. */
  tickMs?: number;
  heartbeatMs?: number;
}

/** What a captain whose match is ready is told, from what they were last told
 *  while pooled: the same count, no countdown. Undefined when there is nothing
 *  new to say (never told a count, or already told this). Pure. */
export function readyStatus(last: QueueStatusMsg | undefined): QueueStatusMsg | undefined {
  if (last === undefined || last.startsInMs === null) return undefined;
  return { ...last, startsInMs: null };
}

export class QueueStreams {
  private readonly hub: StreamHub;
  /** The status each open stream was last told. */
  private readonly told = new Map<string, QueueStatusMsg>();

  constructor(private readonly deps: StreamsDeps) {
    this.hub = new StreamHub({
      push: deps.push,
      channel: QUEUE_KEYS.channel,
      name: 'queue',
      log: deps.log,
      tickMs: deps.tickMs,
      heartbeatMs: deps.heartbeatMs,
      refresh: (tickets, always) => this.refresh(tickets, always),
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

  /** Ask for a refresh of every open stream (true = the pool changed). */
  request(always: boolean): void {
    this.hub.request(always);
  }

  /** Resolves once no refresh is running or wanted (the tests). */
  settled(): Promise<void> {
    return this.hub.settled();
  }

  private async refresh(tickets: string[], always: boolean): Promise<void> {
    const { snapshot, states } = await this.deps.store.attend(tickets);
    const status = queueStatus(snapshot, this.deps.cfg);
    for (const [i, ticket] of tickets.entries()) {
      const stream = this.hub.get(ticket);
      if (stream !== undefined) this.push(ticket, stream, states[i] ?? { kind: 'gone' }, status, always);
    }
  }

  private push(ticket: string, stream: SseStream, state: TicketState, status: QueueStatusMsg, always: boolean): void {
    if (state.kind === 'forming') {
      this.tell(ticket, stream, readyStatus(this.told.get(ticket)));
      return;
    }
    if (state.kind === 'pooled') {
      // The old room's rule: a change of the pool is always pushed; the tick
      // pushes only while armed, the one state whose countdown moves.
      if (always || status.startsInMs !== null) this.tell(ticket, stream, status);
      return;
    }
    if (state.kind === 'gone') {
      stream.send(QUEUE_EVENT.gone, {});
    } else if (state.outcome.k === 'seat') {
      const seat: QueueSeatEvent = { seat: state.outcome.seat, build: state.outcome.build, pv: state.outcome.pv };
      stream.send(QUEUE_EVENT.seat, seat);
    } else {
      const failed: QueueFailedEvent = { error: FORM_FAILED_ERROR };
      stream.send(QUEUE_EVENT.failed, failed);
    }
    this.told.delete(ticket);
    this.hub.end(ticket);
  }

  private tell(ticket: string, stream: SseStream, status: QueueStatusMsg | undefined): void {
    if (status === undefined) return;
    this.told.set(ticket, status);
    stream.send(QUEUE_EVENT.status, status);
  }
}
