// THE WAIT FOR A SEAT, FROM THE BROWSER (Story 13.3, AC 18; epic-13 amendments
// 13 and 15). The standard queue lives in the Meta API: the browser joins it
// with a POST, then holds ONE pushed stream on which the Meta API sends the
// captain's phase as it changes and, when their match is on a game server,
// their seat. SOLO VS AI waits the very same way (amendment 15): it is a ready
// match of one, and a ready match waits for a game server with room. The two
// differ only in the door they knock on and the phase they open at — `SEAT_DOOR`.
//
//   POST /queue/join | /play/solo → a ticket: who this captain is to the wait
//   GET  /queue/stream            → server-sent events: status / seat / failed / gone
//                                   (the ticket rides a header, never the URL)
//   POST /queue/leave             → CANCEL
//
// A CAPTAIN IS "HERE" WHILE THEIR STREAM IS OPEN. If it drops, the Meta API
// keeps their place for a short grace and the stream loop (net/metaStream.ts)
// reconnects with the SAME ticket — to whichever Meta API copy answers; a seat
// formed meanwhile is waiting under the ticket. If it cannot get back in time,
// the wait ends the way a dropped queue socket always has: a `QueueError`.
//
// The hooks drive the waiting window (ui/queueModal.ts): `onQueued` its CANCEL
// affordance, `onQueue` its status line. Every way out maps to an existing
// line (`connectErrorStatus`).

import {
  QUEUE_EVENT,
  QUEUE_PHASES,
  isQueueTicket,
  type LinkSeat,
  type QueueJoinResponse,
  type QueuePhase,
  type QueueSeatEvent,
  type QueueStatusMsg,
  type SseEvent,
} from '@salvo/shared';
import { MetaError, isSeat, metaFetch, metaPost } from './meta.js';
import { META_STREAM, StreamOver, followStream } from './metaStream.js';

/**
 * A DOOR TO A SEAT: the route that hands out the ticket, and the phase the
 * captain is in the moment they hold it (what the waiting window opens on,
 * before the stream's first `status` lands).
 */
export interface SeatDoor {
  path: string;
  opens: QueuePhase;
}

export const SEAT_DOOR = {
  /** The standard queue: pooled, waiting for players. */
  queue: { path: '/queue/join', opens: 'finding' },
  /** Solo vs AI: the match is ready at once and waits only for a server. */
  solo: { path: '/play/solo', opens: 'finalizing' },
} as const satisfies Record<string, SeatDoor>;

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
 * Callbacks the connect flow drives while the player WAITS for a seat — on
 * every door. Both are optional so the staged/dev callers can ignore the wait
 * entirely.
 *
 * `onQueued` is handed the canceller the moment the ticket is held — together
 * with the door's opening phase, so the window never opens on a phase the
 * captain is not in — and `null` the moment the wait ends by ANY route (seat,
 * error, cancel): the home's CANCEL affordance is on screen exactly while
 * cancelling is meaningful.
 *
 * `onQueue` is handed every `status` the stream pushes.
 */
export interface ConnectHooks {
  onQueue?: (status: QueueStatusMsg) => void;
  onQueued?: (cancel: (() => void) | null, opens?: QueuePhase) => void;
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
  return v !== undefined && QUEUE_PHASES.some((phase) => phase === v.phase);
}

/**
 * One event off the stream: a status goes to the hook; a seat is returned; a
 * `failed` or `gone` ends the wait with a QueueError. Anything else is ignored.
 */
function handleEvent(e: SseEvent, hooks: ConnectHooks): LinkSeat | undefined {
  const data = parse(e.data);
  if (e.event === QUEUE_EVENT.status) {
    if (isStatus(data)) hooks.onQueue?.({ phase: data.phase });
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
  const ticket = ((await metaPost(door.path, opts)) as Partial<QueueJoinResponse> | undefined)?.ticket;
  if (!isQueueTicket(ticket)) throw new MetaError('the queue returned no ticket');
  const ctrl = new AbortController();
  let cancelled = false;
  const cancel = (): void => {
    cancelled = true;
    ctrl.abort();
  };
  hooks.onQueued?.(cancel, door.opens);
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
