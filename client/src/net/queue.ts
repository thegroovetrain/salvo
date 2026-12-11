// THE WAIT FOR A SEAT, FROM THE BROWSER (Story 13.3, AC 18; epic-13 amendments
// 13, 15 c and 16). The standard queue lives in the Meta API: the browser joins
// it with a POST, then holds ONE pushed stream on which the Meta API sends the
// pool's status as it changes and, when a match forms, the captain's seat.
// SOLO VS AI waits the same way behind the screen (amendment 15 c): it is a
// ready match of one, and a ready match waits for a game server with room. The
// two differ only in the door they knock on — `SEAT_DOOR`.
//
//   POST /queue/join | /play/solo → a ticket: who this captain is to the wait
//   GET  /queue/stream            → server-sent events: status / seat / failed / gone
//                                   (the ticket rides a header, never the URL)
//   POST /queue/leave             → CANCEL, or the page closing
//
// A CAPTAIN IS "HERE" WHILE THEIR STREAM IS OPEN. If it drops, the Meta API
// keeps their place for a short grace and the stream loop (net/metaStream.ts)
// reconnects with the SAME ticket — to whichever Meta API copy answers; a seat
// formed meanwhile is waiting under the ticket. If it cannot get back in time,
// the wait ends the way a dropped queue socket always has: a `QueueError`.
//
// What the player sees is unchanged (amendment 16): the same hooks drive the
// same queue window (`onQueue` the count, `onQueued` the CANCEL affordance),
// Solo vs AI is handed none, and every way out maps to the line it always did
// (`connectErrorStatus`).

import {
  QUEUE_EVENT,
  isQueueTicket,
  type LinkSeat,
  type QueueJoinResponse,
  type QueueSeatEvent,
  type QueueStatusMsg,
  type SseEvent,
} from '@salvo/shared';
import { MetaError, isSeat, metaFetch, metaPost } from './meta.js';
import { META_STREAM, StreamOver, followStream } from './metaStream.js';

/** The route that hands out the ticket a captain waits on. */
export const SEAT_DOOR = {
  /** The standard queue: pooled, waiting for players. */
  queue: '/queue/join',
  /** Solo vs AI: the match is ready at once and waits only for a server. */
  solo: '/play/solo',
} as const;

export type SeatDoor = (typeof SEAT_DOOR)[keyof typeof SEAT_DOOR];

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
 * Both are optional so the staged/dev callers — and Solo vs AI, which has no
 * queue window — can ignore the queue entirely.
 *
 * `onQueued` is handed the canceller the moment the queue is joined, and `null`
 * the moment the wait ends by ANY route (seat, error, cancel) — so the home's
 * CANCEL affordance is on screen exactly while cancelling is meaningful.
 */
export interface ConnectHooks {
  onQueue?: (status: QueueStatusMsg) => void;
  onQueued?: (cancel: (() => void) | null) => void;
}

/** The stream's clocks (net/metaStream.ts), under the name the queue's callers know. */
export const QUEUE_STREAM = META_STREAM;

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

/** What a stream that is over without a seat means to the queue's caller. */
function queueErrorOf(over: StreamOver): QueueError {
  if (over.kind === 'aborted') return new QueueError('cancelled', true);
  return new QueueError(over.kind === 'lost' ? 'queue closed (the stream was lost)' : 'queue closed');
}

/**
 * Wait on the stream until the seat arrives, reconnecting with the same ticket
 * when it drops (net/metaStream.ts). No timeout on the wait itself,
 * deliberately: a pooled captain waits out the queue's hold — indefinitely,
 * while the pool is below its arm minimum — and a ready match waits for a game
 * server with room for as long as that takes. The exits are the seat, a
 * QueueError from the stream, the player's CANCEL (`signal`), and a stream
 * that cannot be got back.
 */
async function awaitSeat(ticket: string, signal: AbortSignal, hooks: ConnectHooks): Promise<LinkSeat> {
  try {
    return await followStream({
      path: '/queue/stream',
      ticket,
      signal,
      onEvent: (event) => handleEvent(event, hooks),
    });
  } catch (err) {
    throw err instanceof StreamOver ? queueErrorOf(err) : err;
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

// --- the website's queue (Story 13.5, R5/R6/R7) ---------------------------------
// The site holds its queue across page swaps and reloads: it asks for a ticket,
// keeps it in sessionStorage, follows the ticket's stream (re-attaching after a
// reload with the same ticket) and never leaves on `pagehide` (the Meta API's
// presence grace drops a closed tab). These are the pieces it needs, apart from
// `waitForSeat` (the game's own one-shot wait), which they leave unchanged.

/** A seat off a `seat` event, with the build that named the server (R2; '' when
 *  the Meta API could not name it). */
export interface SeatWithBuild {
  seat: LinkSeat;
  build: string;
}

/** The seat event's payload, read leniently: the seat must be a real seat; a
 *  missing or non-string build is ''. */
export function seatEventOf(data: string): SeatWithBuild | null {
  const bag = parse(data);
  const seat = bag?.seat;
  if (!isSeat(seat)) return null;
  return { seat, build: typeof bag?.build === 'string' ? bag.build : '' };
}

/** Knock on `door` with the join options; resolves the ticket. Throws a
 *  `MetaError` on a refusal (its message is the response's `error`, verbatim)
 *  and whatever `fetch` throws when the Meta API cannot be reached. */
export async function joinQueueTicket(door: SeatDoor, opts: Record<string, unknown>): Promise<string> {
  const ticket = ((await metaPost(door, opts)) as Partial<QueueJoinResponse> | undefined)?.ticket;
  if (!isQueueTicket(ticket)) throw new MetaError('the queue returned no ticket');
  return ticket;
}

/** How a followed queue ticket ended without a seat. `failed` carries the
 *  event's `error` words; `over` is a gone / unknown / lost / aborted stream. */
export class QueueEnded extends Error {
  readonly error: string;
  constructor(error: string) {
    super(error === '' ? 'queue over' : error);
    this.name = 'QueueEnded';
    this.error = error;
  }
}

function siteQueueEvent(e: SseEvent): SeatWithBuild | undefined {
  if (e.event === QUEUE_EVENT.seat) {
    const got = seatEventOf(e.data);
    if (got === null) throw new QueueEnded('');
    return got;
  }
  if (e.event === QUEUE_EVENT.failed) throw new QueueEnded(failureText(parse(e.data)));
  if (e.event === QUEUE_EVENT.gone) throw new QueueEnded('');
  return undefined;
}

/** Follow a queue ticket's stream until its seat. Rejects with `QueueEnded`
 *  for every other end (the stream's own `StreamOver` folded in). */
export async function followQueueTicket(ticket: string, signal: AbortSignal): Promise<SeatWithBuild> {
  try {
    return await followStream({ path: '/queue/stream', ticket, signal, onEvent: siteQueueEvent });
  } catch (err) {
    throw err instanceof QueueEnded ? err : new QueueEnded('');
  }
}

/** Leave the queue under `ticket`. Best effort; a failure is ignored (the
 *  ticket lapses in the presence grace). */
export function leaveQueueTicket(ticket: string): void {
  leaveQueue(ticket);
}

/**
 * Knock on `door` and wait for the seat. `opts` are the join options, `pv`
 * included.
 *
 * A failure to GET THE TICKET (the Meta API unreachable, or a refusal: the
 * protocol gate, the throttle, the dev-key door) is thrown as it came — a real
 * "cannot reach the server" failure, and the version refusal keeps its code.
 * Everything AFTER the ticket is a `QueueError`, the player's own CANCEL
 * included (`cancelled`).
 */
export async function waitForSeat(
  door: SeatDoor,
  opts: Record<string, unknown>,
  hooks: ConnectHooks,
): Promise<LinkSeat> {
  const ticket = ((await metaPost(door, opts)) as Partial<QueueJoinResponse> | undefined)?.ticket;
  if (!isQueueTicket(ticket)) throw new MetaError('the queue returned no ticket');
  const ctrl = new AbortController();
  let cancelled = false;
  hooks.onQueued?.(() => {
    cancelled = true;
    ctrl.abort();
  });
  // A tab that closes leaves at once, as its queue socket closing did.
  const onPageHide = (): void => leaveQueue(ticket);
  globalThis.addEventListener?.('pagehide', onPageHide);
  try {
    return await awaitSeat(ticket, ctrl.signal, hooks);
  } catch (err) {
    leaveQueue(ticket);
    if (cancelled) throw new QueueError('cancelled', true);
    throw err instanceof QueueError ? err : new QueueError('queue closed');
  } finally {
    globalThis.removeEventListener?.('pagehide', onPageHide);
    hooks.onQueued?.(null); // cancelling is no longer meaningful, by any route
  }
}
