// THE QUEUE'S OPEN STREAMS (Story 13.3; epic-13 amendment 13) — the one thing a
// Meta API copy holds that is not in Redis: which waiting browsers are
// connected to IT. Nothing is decided from this map; it only says where to
// push.
//
// ONE RULE DRIVES EVERY PUSH: read each open stream's ticket from Redis and
// push what its state says.
//
//   pooled    the status (count + countdown)
//   forming   nothing yet — the captain has left the pool and must not be told
//             about the next cohort's count
//   outcome   `seat` or `failed`, then the stream ends
//   gone      `gone`, then the stream ends
//
// It runs once a second (which is also what keeps each pooled captain "seen" —
// the read vouches for every ticket it asks about), and at once whenever any
// copy says the queue changed. A captain's POSTs land on OTHER copies, so that
// word arrives over the queue's channel; and because a published message
// reaches only whoever is listening at that instant, it carries NO state. A
// missed one costs a second, never a seat: the seat is in Redis under the
// ticket, and the next read finds it.

import { FORM_FAILED_ERROR, QUEUE_EVENT, type QueueFailedEvent, type QueueSeatEvent, type QueueStatusMsg } from '@salvo/shared';
import type { PushPort } from './pushPort.js';
import type { QueueConfig } from './queue.js';
import { QUEUE_KEYS, type QueuePort, type TicketState } from './queuePort.js';
import { queueStatus, type QueueLog } from './queueService.js';
import type { SseStream } from './sse.js';

/** How often an open stream gets a comment line, so no proxy idles it out
 *  while the pool is quiet (an unarmed pool pushes nothing for minutes). */
export const STREAM_HEARTBEAT_MS = 5000;

export interface StreamsDeps {
  store: QueuePort;
  push: PushPort;
  /** The queue's policy bounds (QueueService.cfg). */
  cfg: QueueConfig;
  log: QueueLog;
  /** Test seams; the defaults are the queue's 1 Hz and the heartbeat above. */
  tickMs?: number;
  heartbeatMs?: number;
}

const DEFAULT_TICK_MS = 1000;

export class QueueStreams {
  private readonly open = new Map<string, SseStream>();
  private ticker: ReturnType<typeof setInterval> | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private subscribed = false;
  /** A refresh that is wanted: null = none; true = push the status to everyone
   *  (the pool changed), false = only where the countdown is running. */
  private wanted: boolean | null = null;
  private refreshing: Promise<void> | undefined;
  private down = false;

  constructor(private readonly deps: StreamsDeps) {}

  async start(): Promise<void> {
    this.ticker ??= setInterval(() => this.request(false), this.deps.tickMs ?? DEFAULT_TICK_MS);
    this.heartbeat ??= setInterval(() => this.beat(), this.deps.heartbeatMs ?? STREAM_HEARTBEAT_MS);
    if (this.subscribed) return;
    this.subscribed = true;
    await this.deps.push.subscribe(QUEUE_KEYS.channel, () => this.request(true));
  }

  /** End every stream (their browsers reconnect to another copy, inside the
   *  presence grace) and stop the tickers. */
  async stop(): Promise<void> {
    clearInterval(this.ticker);
    clearInterval(this.heartbeat);
    this.ticker = undefined;
    this.heartbeat = undefined;
    for (const stream of [...this.open.values()]) stream.close();
    await this.refreshing;
  }

  /** How many streams this copy holds. */
  get size(): number {
    return this.open.size;
  }

  /** A ticket's state right now. (Asking also counts as seeing it.) */
  async lookup(ticket: string): Promise<TicketState> {
    const { states } = await this.deps.store.attend([ticket]);
    return states[0] ?? { kind: 'gone' };
  }

  /**
   * Hold `stream` for `ticket` and push its state at once. The stream is
   * registered BEFORE the read, so an outcome written in between is found
   * either by the read or by the nudge that follows it — never by neither.
   * A second stream for the same ticket (a reconnect that beat the old
   * socket's close) replaces the first.
   */
  async attach(ticket: string, stream: SseStream): Promise<void> {
    this.open.get(ticket)?.close();
    this.open.set(ticket, stream);
    stream.onClose(() => this.detach(ticket, stream));
    this.request(true);
    await this.settled();
  }

  private detach(ticket: string, stream: SseStream): void {
    if (this.open.get(ticket) !== stream) return;
    this.open.delete(ticket);
    // The grace runs from NOW: one last "seen", so a captain whose connection
    // dropped has the whole grace to come back.
    void this.deps.store.attend([ticket]).catch(() => undefined);
  }

  /** Ask for a refresh of every open stream. Coalesced and serialized: one
   *  runs at a time (so a later read's push is never overtaken by an earlier
   *  one's), and any number of asks meanwhile become one more. */
  request(always: boolean): void {
    this.wanted = this.wanted === true ? true : always;
    if (this.refreshing !== undefined) return;
    this.refreshing = this.drain().finally(() => {
      this.refreshing = undefined;
      if (this.wanted !== null) this.request(this.wanted);
    });
  }

  /** Resolves once no refresh is running or wanted (the tests). */
  async settled(): Promise<void> {
    while (this.refreshing !== undefined) await this.refreshing;
  }

  private async drain(): Promise<void> {
    while (this.wanted !== null) {
      const always = this.wanted;
      this.wanted = null;
      try {
        await this.refresh(always);
        this.down = false;
      } catch (err) {
        // One line per outage; the streams stay open and the next tick retries.
        if (!this.down) this.deps.log.warn('queue.streams', { state: 'failed', message: err instanceof Error ? err.message : 'unknown' });
        this.down = true;
      }
    }
  }

  private async refresh(always: boolean): Promise<void> {
    const tickets = [...this.open.keys()];
    if (tickets.length === 0) return;
    const { snapshot, states } = await this.deps.store.attend(tickets);
    const status = queueStatus(snapshot, this.deps.cfg);
    for (const [i, ticket] of tickets.entries()) {
      const stream = this.open.get(ticket);
      if (stream !== undefined) this.push(ticket, stream, states[i] ?? { kind: 'gone' }, status, always);
    }
  }

  private push(ticket: string, stream: SseStream, state: TicketState, status: QueueStatusMsg, always: boolean): void {
    if (state.kind === 'forming') return;
    if (state.kind === 'pooled') {
      // The old room's rule: a change of the pool is always pushed; the tick
      // pushes only while armed, the one state whose countdown moves.
      if (always || status.startsInMs !== null) stream.send(QUEUE_EVENT.status, status);
      return;
    }
    if (state.kind === 'gone') {
      stream.send(QUEUE_EVENT.gone, {});
    } else if (state.outcome.k === 'seat') {
      const seat: QueueSeatEvent = { seat: state.outcome.seat };
      stream.send(QUEUE_EVENT.seat, seat);
    } else {
      const failed: QueueFailedEvent = { error: FORM_FAILED_ERROR };
      stream.send(QUEUE_EVENT.failed, failed);
    }
    this.open.delete(ticket);
    stream.close();
  }

  private beat(): void {
    for (const stream of this.open.values()) stream.comment();
  }
}
