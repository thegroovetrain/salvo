// THE QUEUE, FROM THE BROWSER (Story 13.3, AC 18; epic-13 amendment 13). The
// standard queue lives in the Meta API: the browser joins it with a POST, then
// holds ONE pushed stream on which the Meta API sends the pool's status as it
// changes and, when a match forms, the captain's seat.
//
//   POST /queue/join            → a ticket: who this captain is to the queue
//   GET  /queue/stream?ticket=  → server-sent events: status / seat / failed / gone
//   POST /queue/leave           → CANCEL
//
// The stream is read with `fetch`, not `EventSource`, so a header can ride it
// (the dev key, AC 19).
//
// A CAPTAIN IS "HERE" WHILE THEIR STREAM IS OPEN. If it drops, the Meta API
// keeps their place for a short grace and this module reconnects with the SAME
// ticket — to whichever Meta API copy answers; a seat formed meanwhile is
// waiting under the ticket. If it cannot get back in time, the wait ends the
// way a dropped queue socket always has: a `QueueError`.
//
// What the player sees is unchanged: the same hooks drive the same queue
// window (`onQueue` the count, `onQueued` the CANCEL affordance), and every
// way out maps to the line it always did (`connectErrorStatus`).

import {
  QUEUE_EVENT,
  drainSse,
  isQueueTicket,
  type LinkSeat,
  type QueueJoinResponse,
  type QueueSeatEvent,
  type QueueStatusMsg,
  type SseEvent,
} from '@salvo/shared';
import { MetaError, isSeat, metaFetch, metaPost } from './meta.js';

/**
 * A failure (or deliberate exit) that happened AFTER the queue was joined — so
 * it is NOT a "can the client reach the server" problem and must not report as
 * one. `cancelled` marks the player's own CANCEL, which is not a failure at
 * all: the caller un-busies the home and stays in port, with no reload.
 */
export class QueueError extends Error {
  readonly cancelled: boolean;
  constructor(message: string, cancelled = false) {
    super(message);
    this.name = 'QueueError';
    this.cancelled = cancelled;
  }
}

/**
 * Callbacks the connect flow drives while the player is POOLED in the queue.
 * Both are optional so the staged/dev callers can ignore the queue entirely.
 *
 * `onQueued` is handed the canceller the moment the queue is joined, and `null`
 * the moment the wait ends by ANY route (seat, error, cancel) — so the home's
 * CANCEL affordance is on screen exactly while cancelling is meaningful.
 */
export interface ConnectHooks {
  onQueue?: (status: QueueStatusMsg) => void;
  onQueued?: (cancel: (() => void) | null) => void;
}

/**
 * THE STREAM'S CLOCKS, in ms. Transport only — the queue's hold is the
 * server's.
 *
 * `giveUpAfter` is how long a dropped stream is retried before the wait fails.
 * It sits INSIDE the Meta API's presence grace (10 s — meta/src/queueService.ts
 * `presenceGraceMs`), so a reconnect that succeeds always finds the captain
 * still in their place; past it the place is gone anyway.
 */
export const QUEUE_STREAM = {
  /** The stream must answer (its headers) this soon. */
  connectTimeout: 5000,
  /** An open stream that goes this long without a byte is treated as dropped.
   *  The Meta API sends a heartbeat every 5 s. */
  stallTimeout: 20_000,
  /** The first retry waits this long; each one after waits twice as long... */
  retryFirst: 250,
  /** ...up to this. */
  retryMax: 2000,
  giveUpAfter: 6000,
} as const;

type Bag = Record<string, unknown>;

function parse(data: string): Bag | undefined {
  try {
    const v: unknown = JSON.parse(data);
    return typeof v === 'object' && v !== null ? (v as Bag) : undefined;
  } catch {
    return undefined;
  }
}

function isStatus(v: Bag | undefined): v is Bag & QueueStatusMsg {
  if (v === undefined) return false;
  const counts = [v.n, v.min, v.cap].every((f) => typeof f === 'number');
  return counts && (v.startsInMs === null || typeof v.startsInMs === 'number');
}

/**
 * One event off the stream: a status goes to the hook; a seat is returned; a
 * `failed` or `gone` ends the wait with a QueueError. Anything else is ignored.
 */
function handleEvent(e: SseEvent, hooks: ConnectHooks): LinkSeat | undefined {
  const data = parse(e.data);
  if (e.event === QUEUE_EVENT.status) {
    if (isStatus(data)) hooks.onQueue?.(data);
    return undefined;
  }
  if (e.event === QUEUE_EVENT.seat) return seatFrom(data);
  if (e.event === QUEUE_EVENT.failed) throw new QueueError(`queue error: ${failureText(data)}`);
  if (e.event === QUEUE_EVENT.gone) throw new QueueError('queue closed');
  return undefined;
}

function seatFrom(data: Bag | undefined): LinkSeat {
  const seat = (data as Partial<QueueSeatEvent> | undefined)?.seat;
  if (!isSeat(seat)) throw new QueueError('queue error: the seat could not be read');
  return seat;
}

function failureText(data: Bag | undefined): string {
  return typeof data?.error === 'string' ? data.error : '';
}

/** Read events until the seat arrives (returned) or the stream ends (null).
 *  `alive` is called on every chunk, heartbeats included. */
async function readEvents(body: ReadableStream<Uint8Array>, hooks: ConnectHooks, alive: () => void): Promise<LinkSeat | null> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return null;
    alive();
    const drained = drainSse(buffer + decoder.decode(value, { stream: true }));
    buffer = drained.rest;
    for (const event of drained.events) {
      const seat = handleEvent(event, hooks);
      if (seat !== undefined) return seat;
    }
  }
}

/**
 * Open the stream once and follow it. Resolves the seat, or NULL when the
 * stream dropped (could not open, ended, errored, stalled) and may be retried.
 * Throws a QueueError when the wait is over: `failed`, `gone`, or a ticket the
 * Meta API no longer knows.
 */
async function followOnce(ticket: string, outer: AbortSignal, hooks: ConnectHooks, alive: () => void): Promise<LinkSeat | null> {
  const ctrl = new AbortController();
  const abort = (): void => ctrl.abort();
  outer.addEventListener('abort', abort);
  let watchdog = setTimeout(abort, QUEUE_STREAM.connectTimeout);
  const beat = (): void => {
    clearTimeout(watchdog);
    watchdog = setTimeout(abort, QUEUE_STREAM.stallTimeout);
    alive();
  };
  try {
    const res = await metaFetch(`/queue/stream?ticket=${encodeURIComponent(ticket)}`, { signal: ctrl.signal });
    if (res.status === 404 || res.status === 400) throw new QueueError('queue closed');
    if (!res.ok || res.body === null) return null;
    beat(); // the stream answered: it is open
    return await readEvents(res.body, hooks, beat);
  } catch (err) {
    if (err instanceof QueueError) throw err;
    return null;
  } finally {
    clearTimeout(watchdog);
    outer.removeEventListener('abort', abort);
    ctrl.abort(); // whatever is left of the response is not wanted
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}

/**
 * Wait on the stream until the seat arrives, reconnecting with the same ticket
 * when it drops. No timeout on the wait itself, deliberately: a pooled captain
 * waits out the queue's hold — indefinitely, while the pool is below its arm
 * minimum. The exits are the seat, a QueueError from the stream, the player's
 * CANCEL (`signal`), and a stream that cannot be got back.
 */
async function awaitSeat(ticket: string, signal: AbortSignal, hooks: ConnectHooks): Promise<LinkSeat> {
  let lostAt: number | null = null;
  let delay: number = QUEUE_STREAM.retryFirst;
  const alive = (): void => {
    lostAt = null;
    delay = QUEUE_STREAM.retryFirst;
  };
  for (;;) {
    const seat = await followOnce(ticket, signal, hooks, alive);
    if (seat !== null) return seat;
    if (signal.aborted) throw new QueueError('cancelled', true);
    const now = Date.now();
    lostAt ??= now;
    if (now - lostAt + delay > QUEUE_STREAM.giveUpAfter) throw new QueueError('queue closed (the stream was lost)');
    await sleep(delay, signal);
    delay = Math.min(delay * 2, QUEUE_STREAM.retryMax);
  }
}

/** Tell the Meta API this captain is no longer waiting. Best effort: if it
 *  never arrives, the closed stream drops them after the grace anyway. */
function leaveQueue(ticket: string): void {
  void metaFetch('/queue/leave', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ticket }),
    keepalive: true,
  }).catch(() => undefined);
}

/**
 * Queue up and wait for the seat. `opts` are the join options, `pv` included.
 *
 * A failure to JOIN (the Meta API unreachable, or the protocol gate's refusal)
 * is thrown as it came — a real "cannot reach the server" failure, and the
 * version refusal keeps its code. Everything AFTER the join is a `QueueError`,
 * the player's own CANCEL included (`cancelled`).
 */
export async function queueForSeat(opts: Record<string, unknown>, hooks: ConnectHooks): Promise<LinkSeat> {
  const ticket = ((await metaPost('/queue/join', opts)) as Partial<QueueJoinResponse> | undefined)?.ticket;
  if (!isQueueTicket(ticket)) throw new MetaError('the queue returned no ticket');
  const ctrl = new AbortController();
  let cancelled = false;
  hooks.onQueued?.(() => {
    cancelled = true;
    ctrl.abort();
  });
  try {
    return await awaitSeat(ticket, ctrl.signal, hooks);
  } catch (err) {
    leaveQueue(ticket);
    if (cancelled) throw new QueueError('cancelled', true);
    throw err instanceof QueueError ? err : new QueueError('queue closed');
  } finally {
    hooks.onQueued?.(null); // cancelling is no longer meaningful, by any route
  }
}
