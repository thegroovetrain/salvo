// THE QUEUE'S OPEN STREAMS (Story 13.3; epic-13 amendments 13 and 15) — the
// queue's push rule over this copy's open streams (streamHub.ts holds the
// streams, the once-a-second re-read and the "something changed" channel).
//
//   pooled    `status` — phase `finding`
//   forming   `status` — phase `finalizing`: the players are found and the
//             match is being made, or is waiting for a game server with room.
//             A Solo vs AI ticket starts here.
//   outcome   `seat` or `failed`, then the stream ends
//   gone      `gone`, then the stream ends
//
// A status is pushed when the stream opens and each time the PHASE changes —
// nothing else about the wait is sent (amendment 15 d). The once-a-second
// re-read is still what keeps every waiting captain "seen".

import {
  FORM_FAILED_ERROR,
  QUEUE_EVENT,
  type QueueFailedEvent,
  type QueuePhase,
  type QueueSeatEvent,
  type QueueStatusMsg,
} from '@salvo/shared';
import type { PushPort } from './pushPort.js';
import { QUEUE_KEYS, type QueuePort, type TicketState } from './queuePort.js';
import type { QueueLog } from './queueService.js';
import type { SseStream } from './sse.js';
import { STREAM_HEARTBEAT_MS, StreamHub } from './streamHub.js';

export { STREAM_HEARTBEAT_MS };

export interface StreamsDeps {
  store: QueuePort;
  push: PushPort;
  log: QueueLog;
  /** Test seams; the defaults are the queue's 1 Hz and the heartbeat. */
  tickMs?: number;
  heartbeatMs?: number;
}

/** The phase a waiting ticket is in; undefined once the wait is over. Pure. */
export function phaseOf(state: TicketState): QueuePhase | undefined {
  if (state.kind === 'pooled') return 'finding';
  return state.kind === 'forming' ? 'finalizing' : undefined;
}

export class QueueStreams {
  private readonly hub: StreamHub;
  /** The phase each open stream was last told. */
  private readonly told = new Map<string, QueuePhase>();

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

  /** Ask for a re-read of every open stream now. */
  request(): void {
    this.hub.request(true);
  }

  /** Resolves once no refresh is running or wanted (the tests). */
  settled(): Promise<void> {
    return this.hub.settled();
  }

  private async refresh(tickets: string[]): Promise<void> {
    const { states } = await this.deps.store.attend(tickets);
    for (const [i, ticket] of tickets.entries()) {
      const stream = this.hub.get(ticket);
      if (stream !== undefined) this.push(ticket, stream, states[i] ?? { kind: 'gone' });
    }
  }

  private push(ticket: string, stream: SseStream, state: TicketState): void {
    const phase = phaseOf(state);
    if (phase !== undefined) {
      if (this.told.get(ticket) === phase) return;
      this.told.set(ticket, phase);
      const status: QueueStatusMsg = { phase };
      stream.send(QUEUE_EVENT.status, status);
      return;
    }
    if (state.kind === 'outcome' && state.outcome.k === 'seat') {
      const seat: QueueSeatEvent = { seat: state.outcome.seat };
      stream.send(QUEUE_EVENT.seat, seat);
    } else if (state.kind === 'outcome') {
      const failed: QueueFailedEvent = { error: FORM_FAILED_ERROR };
      stream.send(QUEUE_EVENT.failed, failed);
    } else {
      stream.send(QUEUE_EVENT.gone, {});
    }
    this.told.delete(ticket);
    this.hub.end(ticket);
  }
}
