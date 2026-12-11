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
// the wait ends with a `QueueEnded`.
//
// The game no longer waits for a seat itself (Story 13.5): the site does, with
// the helpers below, and hands the game the seat.

import type { LinkSeat } from '@salvo/shared';
import { QUEUE_EVENT, isQueueTicket, type QueueJoinResponse, type SseEvent } from '@salvo/shared/metaApi';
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

type Bag = Record<string, unknown>;

function parse(data: string): Bag | undefined {
  try {
    const v: unknown = JSON.parse(data);
    return typeof v === 'object' && v !== null ? (v as Bag) : undefined;
  } catch {
    return undefined;
  }
}

function failureText(data: Bag | undefined): string {
  return typeof data?.error === 'string' ? data.error : '';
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
// presence grace drops a closed tab). These are the pieces it needs.

/** A seat off a `seat` event, with the build that named the server (R2; '' when
 *  the Meta API could not name it) and the protocol version it speaks (0 when
 *  unknown). */
export interface SeatWithBuild {
  seat: LinkSeat;
  build: string;
  pv: number;
}

/** The seat event's payload, read leniently: the seat must be a real seat; a
 *  missing or non-string build is ''; a missing or non-integer pv is 0. */
export function seatEventOf(data: string): SeatWithBuild | null {
  const bag = parse(data);
  const seat = bag?.seat;
  if (!isSeat(seat)) return null;
  const pv = bag?.pv;
  return {
    seat,
    build: typeof bag?.build === 'string' ? bag.build : '',
    pv: typeof pv === 'number' && Number.isInteger(pv) ? pv : 0,
  };
}

/** Knock on `door` with the join options; resolves the ticket. Throws a
 *  `MetaError` on a refusal (its message is the response's `error`, verbatim)
 *  and whatever `fetch` throws when the Meta API cannot be reached. */
export async function joinQueueTicket(door: SeatDoor, opts: Record<string, unknown>): Promise<string> {
  const ticket = ((await metaPost(door, opts)) as Partial<QueueJoinResponse> | undefined)?.ticket;
  if (!isQueueTicket(ticket)) throw new MetaError('the queue returned no ticket');
  return ticket;
}

/** How a followed queue ticket ended without a seat. `error` carries a
 *  `failed` event's words ('' otherwise). `lost` is a dropped transport that
 *  could not be got back (the Meta API may still hold the ticket, so whoever
 *  gives it up should leave it); every other end — gone, unknown, failed,
 *  aborted — is definitive. */
export class QueueEnded extends Error {
  readonly error: string;
  readonly lost: boolean;
  constructor(error: string, lost = false) {
    super(error === '' ? (lost ? 'queue lost' : 'queue over') : error);
    this.name = 'QueueEnded';
    this.error = error;
    this.lost = lost;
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
    return await followStream({ path: '/queue/stream', ticket, signal, onEvent: siteQueueEvent, giveUpAfter: META_STREAM.outlastGrace });
  } catch (err) {
    if (err instanceof QueueEnded) throw err;
    throw new QueueEnded('', err instanceof StreamOver && err.kind === 'lost');
  }
}

/** Leave the queue under `ticket`. Best effort; a failure is ignored (the
 *  ticket lapses in the presence grace). */
export function leaveQueueTicket(ticket: string): void {
  leaveQueue(ticket);
}
