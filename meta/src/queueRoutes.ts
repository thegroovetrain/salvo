// THE QUEUE ROUTES (Story 13.3, AC 8 / AC 18; epic-13 amendment 13).
//
//   POST /queue/join     body: today's join options, `pv` included, and
//                        `kind` ('casual' | 'vsai', QUEUE_KIND) → { ticket }
//   POST /queue/leave    body: { ticket } → { left }; never refused (epic-13
//                        amendment 39 j)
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
// ONE JOIN, THE KIND WITH THE REQUEST (Eric 2026-12-11). The body's `kind`
// says which wait: 'casual' pools the captain; 'vsai' puts a Solo vs AI — a
// ready match of one — in the line for a game server with room. A missing or
// unknown kind is a bad request (there is no default). Both tickets wait on
// this same stream and leave by this same leave.
//
// THE LIMITS (createThrottle.ts), asked AFTER the protocol gate and the kind so
// a refused request spends nothing: a casual join is metered in the join's OWN
// bucket (epic-13 amendment 14 b); a Vs AI join starts a match, so it spends
// the match-start bucket it shares with `POST /lobby/create`. The stream and
// the leave are not metered.
//
// EVERY START THAT ENDS HERE LEAVES A LINE (`guarded`): an error behind a route
// (`door.error`), or a request this door cannot take (`door.refused`). A
// captain over the limit has the throttle's own line, and a lobby that is full,
// started or not there is ordinary play.

import type { Request, RequestHandler, Response, Router } from 'express';
import express from 'express';
import {
  FORM_FAILED_ERROR,
  QUEUE_KIND,
  TICKET_HEADER,
  isQueueKind,
  isQueueTicket,
  type BotDifficulty,
  type HostCaptain,
  type PlayErrorKind,
  type QueueJoinResponse,
  type QueueLeaveResponse,
} from '@salvo/shared';
import type { CreateGate } from './createThrottle.js';
import { errorText, type LogFields } from './log.js';
import { REFUSED_KIND, admitCreate, captainFrom, difficultyFrom, enterBody, refuse } from './play.js';
import type { LeaveResult, TicketState } from './queuePort.js';
import { openSse, type SseStream } from './sse.js';

/** The slice of QueueService the routes use. */
export interface QueueDoor {
  /** Pool a casual captain; resolves their ticket. */
  join(captain: HostCaptain): Promise<string>;
  /** Put a Solo vs AI for this captain in line, its bots at `difficulty`
   *  (absent = the host request's default); resolves their ticket. */
  solo(captain: HostCaptain, difficulty?: BotDifficulty): Promise<string>;
  leave(ticket: string): Promise<LeaveResult>;
}

/** The slice of QueueStreams the routes use. */
export interface QueueStreamHolder {
  lookup(ticket: string): Promise<TicketState>;
  attach(ticket: string, stream: SseStream): Promise<void>;
}

export interface DoorLog {
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
}

export interface QueueRouteDeps {
  log: DoorLog;
  queue: QueueDoor;
  streams: QueueStreamHolder;
  /** THE DOOR (AC 7) — runs before every queue route, the stream included. */
  door: RequestHandler;
  /** THE JOIN LIMIT — a casual join's; asked after the protocol gate and the
   *  kind; true = this join may go ahead. */
  admitJoin: CreateGate;
  /** THE PER-IP CREATE THROTTLE — a Vs AI join's (it starts a match), the
   *  bucket `POST /lobby/create` shares. */
  admitCreate: CreateGate;
}

/** What a request about a ticket that names nobody is told. Never shown: the
 *  client reads the `kind`. */
const NO_TICKET = 'no such queue ticket';
const NOT_A_REQUEST = 'not a queue request';

export type Bag = Record<string, unknown>;

export function isBag(v: unknown): v is Bag {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export type Handler = (req: Request, res: Response) => Promise<void>;

/** A stream request's ticket: its header, and nowhere else. A ticket is a
 *  bearer capability, so one sent in the URL is not read at all. */
export function streamTicket(req: Request): string | undefined {
  return req.get(TICKET_HEADER);
}

/** The refusals that get a line: a request no page of ours should send, a
 *  stale bundle, and a ticket that names nobody any more. The rest are play,
 *  or have a line of their own (see the header). */
const LOGGED_REFUSALS: readonly PlayErrorKind[] = ['bad-request', 'version', 'gone'];

/** What a door's line says of the request. Nothing a browser typed is copied
 *  but its protocol number; the kind is one of our own two. */
function requestFields(route: string, req: Request): LogFields {
  const body: Bag = isBag(req.body) ? req.body : {};
  return {
    route,
    kind: isQueueKind(body.kind) ? body.kind : undefined,
    clientPv: Number.isInteger(body.pv) ? body.pv : undefined,
  };
}

function logRefusal(log: DoorLog, route: string, req: Request, res: Response): void {
  const refused = LOGGED_REFUSALS.find((k) => k === res.locals[REFUSED_KIND]);
  if (refused !== undefined) log.warn('door.refused', { ...requestFields(route, req), status: res.statusCode, refused });
}

/** Redis being away is "could not start a match", in the API's own shape —
 *  never an unhandled rejection, never Express's HTML page — and one line that
 *  says what really happened. `route` names the route in it. */
export function guarded(log: DoorLog, route: string, handler: Handler): Handler {
  return async (req, res) => {
    try {
      await handler(req, res);
      logRefusal(log, route, req, res);
    } catch (err) {
      // `streaming`: the answer had begun, so the browser saw its stream end
      // rather than this status.
      const streaming = res.headersSent;
      log.error('door.error', { ...requestFields(route, req), status: streaming ? res.statusCode : 503, streaming, message: errorText(err) });
      if (!streaming) refuse(res, 503, 'unavailable', FORM_FAILED_ERROR);
      else res.end();
    }
  };
}

function joinHandler(deps: QueueRouteDeps): Handler {
  return async (req, res) => {
    // The protocol gate runs FIRST, as it does on every door; then the kind.
    const body = enterBody(req.body, res, NOT_A_REQUEST);
    if (body === undefined) return;
    if (!isQueueKind(body.kind)) return refuse(res, 400, 'bad-request', NOT_A_REQUEST);
    const ticket = body.kind === QUEUE_KIND.vsai ? await vsaiTicket(req, res, deps) : await casualTicket(req, res, deps);
    if (ticket === undefined) return;
    const joined: QueueJoinResponse = { ticket };
    res.json(joined);
  };
}

/** A Vs AI join: a match start — the create throttle, its own refusal — then
 *  the solo in line, with the body's bot difficulty if it names a tier (a
 *  casual join never reads it). Undefined once refused. */
async function vsaiTicket(req: Request, res: Response, deps: QueueRouteDeps): Promise<string | undefined> {
  const body = await admitCreate(req, res, deps.admitCreate, NOT_A_REQUEST);
  return body === undefined ? undefined : deps.queue.solo(captainFrom(body), difficultyFrom(body));
}

/** A casual join: the join's own limit — its refusal has the throttle's shape
 *  (429, `throttled`) and the sentence every failed queue join already shows
 *  (the create throttle's own sentence speaks of matches STARTED, which a join
 *  is not) — then the pool. Undefined once refused. */
async function casualTicket(req: Request, res: Response, deps: QueueRouteDeps): Promise<string | undefined> {
  if (!(await deps.admitJoin(req))) {
    refuse(res, 429, 'throttled', FORM_FAILED_ERROR);
    return undefined;
  }
  return deps.queue.join(captainFrom(req.body as Bag));
}

function leaveHandler(queue: QueueDoor): Handler {
  return async (req, res) => {
    const ticket: unknown = isBag(req.body) ? req.body.ticket : undefined;
    if (!isQueueTicket(ticket)) return refuse(res, 400, 'bad-request', NOT_A_REQUEST);
    const answer: QueueLeaveResponse = { left: (await queue.leave(ticket)) === 'left' };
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
  const { log } = deps;
  const router = express.Router();
  router.use(deps.door);
  // A queue request is a handful of short strings.
  router.use(express.json({ limit: '4kb' }));
  router.post('/join', guarded(log, 'queue/join', joinHandler(deps)));
  router.post('/leave', guarded(log, 'queue/leave', leaveHandler(deps.queue)));
  router.get('/stream', guarded(log, 'queue/stream', streamHandler(deps.streams)));
  return router;
}
