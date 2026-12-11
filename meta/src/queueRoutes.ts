// THE QUEUE ROUTES (Story 13.3, AC 8 / AC 18; epic-13 amendment 13).
//
//   POST /queue/join     body: today's queue join options, `pv` included
//                        → { ticket }
//   POST /queue/leave    body: { ticket } → { left }; 409 `locked` once the
//                        captain's match is found (epic-13 amendment 39 a)
//   GET  /queue/stream   header TICKET_HEADER: the ticket (never the URL)
//                        → server-sent events: `state`, `seat`, `failed`,
//                        `gone` (shared/src/metaApi.ts)
//
// Any copy answers any of them: a captain's stream and their POSTs land on
// different copies, and nothing here is kept in this process but the open
// stream itself (queueStreams.ts).
//
// NOTHING A BROWSER SENDS REACHES THE POOL AS IT CAME — the join body goes
// through the same sanitizers as the solo door (`captainFrom`): a captain is
// exactly { name?, cls, horn, shift }. Nothing at this door can refuse a
// captain over their options; only a stale bundle (`pv`) and an address over
// the join limit are turned away.
//
// THE JOIN LIMIT (epic-13 amendment 14 b): `POST /queue/join` is metered per
// address in its OWN bucket (createThrottle.ts), asked AFTER the protocol gate
// so a refused request spends nothing. The stream and the leave are not
// metered. A Solo vs AI ticket (play.ts) waits on this same stream and leaves
// by this same leave.

import type { Request, RequestHandler, Response, Router } from 'express';
import express from 'express';
import {
  FORM_FAILED_ERROR,
  TICKET_HEADER,
  isQueueTicket,
  type HostCaptain,
  type PlayErrorKind,
  type PlayErrorResponse,
  type QueueJoinResponse,
  type QueueLeaveResponse,
} from '@salvo/shared';
import type { CreateGate } from './createThrottle.js';
import { captainFrom, enterBody } from './play.js';
import type { LeaveResult, TicketState } from './queuePort.js';
import { openSse, type SseStream } from './sse.js';

/** The slice of QueueService the routes use. */
export interface QueueDoor {
  join(captain: HostCaptain): Promise<string>;
  leave(ticket: string): Promise<LeaveResult>;
}

/** The slice of QueueStreams the routes use. */
export interface QueueStreamHolder {
  lookup(ticket: string): Promise<TicketState>;
  attach(ticket: string, stream: SseStream): Promise<void>;
}

export interface QueueRouteDeps {
  queue: QueueDoor;
  streams: QueueStreamHolder;
  /** THE DOOR (AC 7) — runs before every queue route, the stream included. */
  door: RequestHandler;
  /** THE JOIN LIMIT — asked after the protocol gate; true = this join may go
   *  ahead. */
  admitJoin: CreateGate;
}

/** What a request about a ticket that names nobody is told. Never shown: the
 *  client reads the `kind`. */
const NO_TICKET = 'no such queue ticket';
const NOT_A_REQUEST = 'not a queue request';
/** What a cancel is told once the captain's match is found: the cohort is
 *  locked and they stay in it. Never shown: the client reads the `kind`. */
const MATCH_FOUND = 'match found';

export type Bag = Record<string, unknown>;

export function isBag(v: unknown): v is Bag {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function refuse(res: Response, status: number, kind: PlayErrorKind, error: string): void {
  const body: PlayErrorResponse = { error, kind };
  res.status(status).json(body);
}

export type Handler = (req: Request, res: Response) => Promise<void>;

/** A stream request's ticket: its header, and nowhere else. A ticket is a
 *  bearer capability, so one sent in the URL is not read at all. */
export function streamTicket(req: Request): string | undefined {
  return req.get(TICKET_HEADER);
}

/** Redis being away is "could not start a match", in the API's own shape —
 *  never an unhandled rejection, never Express's HTML page. */
export function guarded(handler: Handler): Handler {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch {
      if (!res.headersSent) refuse(res, 503, 'unavailable', FORM_FAILED_ERROR);
      else res.end();
    }
  };
}

function joinHandler(queue: QueueDoor, admitJoin: CreateGate): Handler {
  return async (req, res) => {
    // The protocol gate runs FIRST, as it does on every door; then the join's
    // own limit. Its refusal has the throttle's shape (429, `throttled`) and
    // the sentence every failed queue join already shows — the create
    // throttle's own sentence speaks of matches STARTED, which a join is not.
    const body = enterBody(req.body, res, NOT_A_REQUEST);
    if (body === undefined) return;
    if (!(await admitJoin(req))) return refuse(res, 429, 'throttled', FORM_FAILED_ERROR);
    const joined: QueueJoinResponse = { ticket: await queue.join(captainFrom(body)) };
    res.json(joined);
  };
}

function leaveHandler(queue: QueueDoor): Handler {
  return async (req, res) => {
    const ticket: unknown = isBag(req.body) ? req.body.ticket : undefined;
    if (!isQueueTicket(ticket)) return refuse(res, 400, 'bad-request', NOT_A_REQUEST);
    const result = await queue.leave(ticket);
    if (result === 'locked') return refuse(res, 409, 'locked', MATCH_FOUND);
    const answer: QueueLeaveResponse = { left: result === 'left' };
    res.json(answer);
  };
}

function streamHandler(streams: QueueStreamHolder): Handler {
  return async (req, res) => {
    const ticket = streamTicket(req);
    if (!isQueueTicket(ticket)) return refuse(res, 400, 'bad-request', NOT_A_REQUEST);
    // A ticket that names nobody is refused as an ordinary answer, before any
    // stream is opened.
    const state = await streams.lookup(ticket);
    if (state.kind === 'gone') return refuse(res, 404, 'gone', NO_TICKET);
    await streams.attach(ticket, openSse(res));
  };
}

export function queueRouter(deps: QueueRouteDeps): Router {
  const router = express.Router();
  router.use(deps.door);
  // A queue request is a handful of short strings.
  router.use(express.json({ limit: '4kb' }));
  router.post('/join', guarded(joinHandler(deps.queue, deps.admitJoin)));
  router.post('/leave', guarded(leaveHandler(deps.queue)));
  router.get('/stream', guarded(streamHandler(deps.streams)));
  return router;
}
