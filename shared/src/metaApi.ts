// THE META API'S HTTP SHAPES (Story 13.3, AC 18) — what the browser and the
// Meta API say to each other. Types and pure helpers only. The lobby's shapes
// join this file with its routes.
//
// THE QUEUE (AC 8; epic-13 amendment 13 — pushed, not polled):
//   POST /queue/join    body: the join options, `pv` included → QueueJoinResponse
//   POST /queue/leave   body: QueueLeaveRequest                → QueueLeaveResponse
//   GET  /queue/stream?ticket=…   a server-sent-events stream (QUEUE_EVENT),
//                       read with `fetch` so a header can ride the request
// Every refusal is a PlayErrorResponse.

import type { LinkSeat } from './link.js';
import type { QueueStatusMsg } from './types.js';

/** `POST /play/solo` (and, later, every route that ends in a seat): the seat
 *  the game server issued. It names the game server; the browser connects
 *  straight to it. */
export interface PlaySeatResponse {
  seat: LinkSeat;
}

/**
 * Why a play request was refused.
 *   version      the bundle's protocol version is not this stack's — refresh
 *   unavailable  no match could be formed
 *   bad-request  the body was not a play request at all
 *   gone         the queue ticket names no captain: never issued, left,
 *                dropped after its stream stayed closed, or long since seated
 */
export type PlayErrorKind = 'version' | 'unavailable' | 'bad-request' | 'gone';

/** The body of every refused play request. `error` is the sentence the old
 *  doors already used for the same refusal. */
export interface PlayErrorResponse {
  error: string;
  kind: PlayErrorKind;
}

// --- the queue -----------------------------------------------------------------

/** `POST /queue/join`: the captain is pooled. The ticket is unguessable and is
 *  the captain's whole identity to the queue — it names them on the stream and
 *  on leave. */
export interface QueueJoinResponse {
  ticket: string;
}

export interface QueueLeaveRequest {
  ticket: string;
}

/** `POST /queue/leave`. `left` is false when the ticket was no longer pooled
 *  (already seated, already gone) — leaving twice is not an error. */
export interface QueueLeaveResponse {
  left: boolean;
}

const QUEUE_TICKET = /^[A-Za-z0-9_-]{16,64}$/;

/** True for a string shaped like a queue ticket (safe to splice into a key or
 *  a URL). Says nothing about whether the ticket is live. */
export function isQueueTicket(v: unknown): v is string {
  return typeof v === 'string' && QUEUE_TICKET.test(v);
}

/**
 * The events on `GET /queue/stream`.
 *   status  QueueStatusMsg — the pool's count and countdown, pushed when it
 *           changes and once a second while the timer counts
 *   seat    QueueSeatEvent — the match formed; the stream then ends
 *   failed  QueueFailedEvent — the match could not be formed; the stream ends
 *   gone    the ticket is no longer in the queue; the stream ends
 */
export const QUEUE_EVENT = {
  status: 'status',
  seat: 'seat',
  failed: 'failed',
  gone: 'gone',
} as const;

export type QueueEventName = (typeof QUEUE_EVENT)[keyof typeof QUEUE_EVENT];

export type QueueStatusEvent = QueueStatusMsg;

export interface QueueSeatEvent {
  seat: LinkSeat;
}

export interface QueueFailedEvent {
  /** The sentence the old queue door sent for the same failure. */
  error: string;
}

// --- server-sent events, as both ends write and read them -----------------------

/** One event off a stream. */
export interface SseEvent {
  event: string;
  data: string;
}

/** One event as it travels: `event:` + one `data:` line + a blank line. `data`
 *  is JSON, which never contains a raw line break. Pure. */
export function encodeSseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** A comment line: bytes that keep a proxy from idling the stream out and that
 *  a reader ignores. */
export const SSE_HEARTBEAT = ': hb\n\n';

function parseSseBlock(block: string): SseEvent | undefined {
  let event = 'message';
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
  }
  return data.length === 0 ? undefined : { event, data: data.join('\n') };
}

/**
 * Feed a stream's text through this as it arrives: `buffer` is what was left
 * over last time plus the new chunk. Returns every complete event and the new
 * leftover. Comment lines (heartbeats) produce nothing. Pure.
 */
export function drainSse(buffer: string): { events: SseEvent[]; rest: string } {
  const blocks = buffer.replace(/\r\n/g, '\n').split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: SseEvent[] = [];
  for (const block of blocks) {
    const parsed = parseSseBlock(block);
    if (parsed !== undefined) events.push(parsed);
  }
  return { events, rest };
}
