// THE WAIT FOR A SEAT, FROM THE BROWSER (Story 13.3, AC 18; epic-13 amendments
// 13, 15 c and 16). The standard queue lives in the Meta API: the browser joins
// it with a POST, then holds ONE pushed stream on which the Meta API sends the
// ticket's matchmaking state as it changes (epic-13 amendment 39: `state`
// events, `QueueStateEvent`) and, when a match forms, the captain's seat.
// SOLO VS AI waits the same way behind the screen (amendment 15 c): it is a
// ready match of one, and a ready match waits for a game server with room. The
// two differ only in the door they knock on — `SEAT_DOOR`.
//
//   POST /queue/join | /play/solo → a ticket: who this captain is to the wait
//   GET  /queue/stream            → server-sent events: state / seat / failed / gone
//                                   (the ticket rides a header, never the URL)
//   POST /queue/leave             → CANCEL — never refused (amendment 39 j).
//                                   (An older Meta API's 409 `locked` is still
//                                   read: the site keeps following the ticket)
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
import {
  QUEUE_EVENT,
  QUEUE_STATE,
  isQueueTicket,
  type QueueJoinResponse,
  type QueueStateEvent,
  type SseEvent,
} from '@salvo/shared/metaApi';
import { isSeat, metaFetch, metaPost } from './meta.js';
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

/** What a queue leave was answered (amendment 39 a). `left`: the ticket is no
 *  longer pooled (or was never there — leaving twice is not an error).
 *  `locked`: 409 `kind:'locked'`, the ticket's match was found and it stays in
 *  it. `unsent`: the Meta API could not be reached (the closed stream drops the
 *  ticket after the presence grace). */
export type LeaveAnswer = 'left' | 'locked' | 'unsent';

async function answerOf(res: Response): Promise<LeaveAnswer> {
  if (res.status !== 409) return 'left';
  let kind: unknown;
  try {
    kind = ((await res.json()) as Bag | undefined)?.kind;
  } catch {
    kind = undefined;
  }
  return kind === 'locked' ? 'locked' : 'left';
}

/** Tell the Meta API this captain is no longer waiting, and read its answer. */
async function leaveQueue(ticket: string): Promise<LeaveAnswer> {
  try {
    const res = await metaFetch('/queue/leave', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket }),
      keepalive: true,
    });
    return await answerOf(res);
  } catch {
    return 'unsent';
  }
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
 *  `MetaError` (net/meta.ts) on a refusal (its message is the response's `error`, verbatim),
 *  whatever `fetch` throws when the Meta API cannot be reached, and a plain
 *  `Error` when the answer carries no ticket (the matchmaking failed). */
export async function joinQueueTicket(door: SeatDoor, opts: Record<string, unknown>): Promise<string> {
  const ticket = ((await metaPost(door, opts)) as Partial<QueueJoinResponse> | undefined)?.ticket;
  if (!isQueueTicket(ticket)) throw new Error('the queue returned no ticket');
  return ticket;
}

const isCount = (v: unknown): boolean => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/** The states the Meta API sends (`QUEUE_JOINING`, `CONNECTING`,
 *  `SYNCHRONIZING` and `QUEUE_ERROR` are never on the wire). */
const SENT_STATES: readonly string[] = [
  QUEUE_STATE.searching,
  QUEUE_STATE.expanding,
  QUEUE_STATE.finalizing,
  QUEUE_STATE.matchFound,
  QUEUE_STATE.waitingForServer,
  QUEUE_STATE.allocating,
];
const SEARCH_STATES: readonly string[] = [QUEUE_STATE.searching, QUEUE_STATE.expanding];

/** A `state` event's payload (amendment 39), read leniently: an unknown
 *  state, or a searching state without its whole-number counts, is null
 *  (ignored). Only `state` and the searching numbers are ever read. */
export function queueStateEventOf(data: string): QueueStateEvent | null {
  const bag = parse(data);
  const state = String(bag?.state);
  if (bag === undefined || !SENT_STATES.includes(state)) return null;
  if (SEARCH_STATES.includes(state) && ![bag.elapsedSeconds, bag.humanCount, bag.maxPlayers].every(isCount)) return null;
  return bag as QueueStateEvent;
}

/** How a followed queue ticket ended without a seat. `failed` is a `failed`
 *  event (the match could not be made: QUEUE_ERROR, amendment 39 Q4), `error`
 *  its words ('' otherwise). `lost` is a dropped transport that could not be
 *  got back (the Meta API may still hold the ticket, so whoever gives it up
 *  should leave it); every other end — gone, unknown, failed, aborted — is
 *  definitive. */
export class QueueEnded extends Error {
  readonly error: string;
  readonly lost: boolean;
  readonly failed: boolean;
  constructor(error: string, lost = false, failed = false) {
    super(error === '' ? (lost ? 'queue lost' : 'queue over') : error);
    this.name = 'QueueEnded';
    this.error = error;
    this.lost = lost;
    this.failed = failed;
  }
}

/** The stream's reader: a seat ends it; a `state` goes to `onState`. */
function siteQueueEvent(onState: (s: QueueStateEvent) => void): (e: SseEvent) => SeatWithBuild | undefined {
  return (e) => {
    if (e.event === QUEUE_EVENT.seat) {
      const got = seatEventOf(e.data);
      if (got === null) throw new QueueEnded('');
      return got;
    }
    if (e.event === QUEUE_EVENT.state) {
      const st = queueStateEventOf(e.data);
      if (st !== null) onState(st);
      return undefined;
    }
    if (e.event === QUEUE_EVENT.failed) throw new QueueEnded(failureText(parse(e.data)), false, true);
    if (e.event === QUEUE_EVENT.gone) throw new QueueEnded('');
    return undefined;
  };
}

/** Follow a queue ticket's stream until its seat, handing each `state` event
 *  to `onState`. Rejects with `QueueEnded` for every other end (the stream's
 *  own `StreamOver` folded in). */
export async function followQueueTicket(
  ticket: string,
  signal: AbortSignal,
  onState: (s: QueueStateEvent) => void = () => undefined,
): Promise<SeatWithBuild> {
  try {
    return await followStream({
      path: '/queue/stream',
      ticket,
      signal,
      onEvent: siteQueueEvent(onState),
      giveUpAfter: META_STREAM.outlastGrace,
    });
  } catch (err) {
    if (err instanceof QueueEnded) throw err;
    throw new QueueEnded('', err instanceof StreamOver && err.kind === 'lost');
  }
}

/** Leave the queue under `ticket`; resolves the Meta API's answer (never
 *  rejects). */
export function leaveQueueTicket(ticket: string): Promise<LeaveAnswer> {
  return leaveQueue(ticket);
}
