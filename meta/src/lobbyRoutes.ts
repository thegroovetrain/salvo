// THE LOBBY ROUTES (Story 13.3, AC 9 / AC 18; epic-13 amendment 13).
//
//   POST /lobby/create    body: today's join options, `pv` included
//                         → { ticket, you }
//   POST /lobby/join      body: { code } + the join options, `pv` included
//                         → { ticket, you }, or a refusal whose `error` is the
//                         words the join window shows (kind `lobby`)
//   POST /lobby/ready     body: { ticket, ready }      → { applied }
//   POST /lobby/seed      body: { ticket, text }       → { applied }  (host)
//   POST /lobby/botfill   body: { ticket, on }         → { applied }  (host)
//   POST /lobby/start     body: { ticket }             → { applied }  (host)
//   POST /lobby/leave     body: { ticket }             → { left }
//   GET  /lobby/stream?ticket=…   server-sent events: `state`, `seat`,
//                         `failed`, `gone` (shared/src/metaApi.ts)
//
// Any copy answers any of them: nothing here is kept in this process but the
// open stream itself (lobbyStreams.ts).
//
// THE TICKET IS THE CAPTAIN. It is unguessable, handed only to the captain it
// names, and every action is taken as whoever holds it. WHO THE HOST IS is the
// lobby's own record in Redis: a host control from any other ticket is ignored
// (`applied: false`), exactly as the old room dropped it — it is not an error
// and nothing is shown for it.
//
// NOTHING A BROWSER SENDS REACHES A LOBBY AS IT CAME: the join options go
// through the same sanitizers as every other door (`captainFrom`), the code
// through `normalizeCode`, the seed text through `cleanSeedText`.

import type { RequestHandler, Response, Router } from 'express';
import express from 'express';
import {
  LOBBY_REFUSAL,
  isLobbyTicket,
  protocolVersionError,
  type HostCaptain,
  type LobbyActionResponse,
  type LobbyEnterResponse,
  type LobbyLeaveResponse,
} from '@salvo/shared';
import type { LobbyActionResult, LobbyJoinResult } from './lobbyService.js';
import { captainFrom } from './play.js';
import { guarded, isBag, refuse, type Bag, type Handler } from './queueRoutes.js';
import { openSse, type SseStream } from './sse.js';

/** The slice of LobbyService the routes use. */
export interface LobbyDoor {
  create(captain: HostCaptain): Promise<LobbyEnterResponse>;
  join(code: unknown, captain: HostCaptain): Promise<LobbyJoinResult>;
  ready(ticket: string, ready: boolean): Promise<LobbyActionResult>;
  seed(ticket: string, text: unknown): Promise<LobbyActionResult>;
  botFill(ticket: string, on: boolean): Promise<LobbyActionResult>;
  startNow(ticket: string): Promise<LobbyActionResult>;
  leave(ticket: string): Promise<boolean>;
}

/** The slice of LobbyStreams the routes use. */
export interface LobbyStreamHolder {
  lookup(ticket: string): Promise<boolean>;
  attach(ticket: string, stream: SseStream): Promise<void>;
}

export interface LobbyRouteDeps {
  lobbies: LobbyDoor;
  streams: LobbyStreamHolder;
  /** THE DOOR (AC 7) — runs before every lobby route, the stream included. */
  door: RequestHandler;
}

/** What a request about a ticket that names nobody is told. Never shown: the
 *  client reads the `kind`. */
const NO_TICKET = 'no such lobby ticket';
const NOT_A_REQUEST = 'not a lobby request';

/** The join options of a create or a join, past the protocol gate — or
 *  undefined once the request has been refused. */
function entering(body: unknown, res: Response): Bag | undefined {
  if (!isBag(body)) {
    refuse(res, 400, 'bad-request', NOT_A_REQUEST);
    return undefined;
  }
  // The protocol gate runs FIRST, as it does on every door.
  const stale = protocolVersionError(body.pv);
  if (stale !== null) {
    refuse(res, 409, 'version', stale);
    return undefined;
  }
  return body;
}

function createHandler(lobbies: LobbyDoor): Handler {
  return async (req, res) => {
    const body = entering(req.body, res);
    if (body !== undefined) res.json(await lobbies.create(captainFrom(body)));
  };
}

function joinHandler(lobbies: LobbyDoor): Handler {
  return async (req, res) => {
    const body = entering(req.body, res);
    if (body === undefined) return;
    const joined = await lobbies.join(body.code, captainFrom(body));
    if (!joined.ok) return refuse(res, joined.refusal === LOBBY_REFUSAL.none ? 404 : 409, 'lobby', joined.refusal);
    const aboard: LobbyEnterResponse = { ticket: joined.ticket, you: joined.you };
    res.json(aboard);
  };
}

/**
 * One member's action: `read` takes what the action needs off the body (or
 * says the body is not one), `run` hands it to the lobby as the ticket's
 * captain.
 */
function actionHandler<T>(read: (body: Bag) => T | undefined, run: (ticket: string, value: T) => Promise<LobbyActionResult>): Handler {
  return async (req, res) => {
    const body: unknown = req.body;
    const ticket: unknown = isBag(body) ? body.ticket : undefined;
    const value = isBag(body) ? read(body) : undefined;
    if (!isLobbyTicket(ticket) || value === undefined) return refuse(res, 400, 'bad-request', NOT_A_REQUEST);
    const result = await run(ticket, value);
    if (result === 'gone') return refuse(res, 404, 'gone', NO_TICKET);
    const answer: LobbyActionResponse = { applied: result };
    res.json(answer);
  };
}

const booleanAt = (key: string) => (body: Bag): boolean | undefined => {
  const v = body[key];
  return typeof v === 'boolean' ? v : undefined;
};

const textAt = (key: string) => (body: Bag): string | undefined => {
  const v = body[key];
  return typeof v === 'string' ? v : undefined;
};

function leaveHandler(lobbies: LobbyDoor): Handler {
  return async (req, res) => {
    const ticket: unknown = isBag(req.body) ? req.body.ticket : undefined;
    if (!isLobbyTicket(ticket)) return refuse(res, 400, 'bad-request', NOT_A_REQUEST);
    const answer: LobbyLeaveResponse = { left: await lobbies.leave(ticket) };
    res.json(answer);
  };
}

function streamHandler(streams: LobbyStreamHolder): Handler {
  return async (req, res) => {
    const ticket: unknown = req.query.ticket;
    if (!isLobbyTicket(ticket)) return refuse(res, 400, 'bad-request', NOT_A_REQUEST);
    // A ticket that names nobody is refused as an ordinary answer, before any
    // stream is opened.
    if (!(await streams.lookup(ticket))) return refuse(res, 404, 'gone', NO_TICKET);
    await streams.attach(ticket, openSse(res));
  };
}

export function lobbyRouter(deps: LobbyRouteDeps): Router {
  const { lobbies, streams } = deps;
  const router = express.Router();
  router.use(deps.door);
  // A lobby request is a handful of short strings.
  router.use(express.json({ limit: '4kb' }));
  router.post('/create', guarded(createHandler(lobbies)));
  router.post('/join', guarded(joinHandler(lobbies)));
  router.post('/ready', guarded(actionHandler(booleanAt('ready'), (ticket, ready) => lobbies.ready(ticket, ready))));
  router.post('/seed', guarded(actionHandler(textAt('text'), (ticket, text) => lobbies.seed(ticket, text))));
  router.post('/botfill', guarded(actionHandler(booleanAt('on'), (ticket, on) => lobbies.botFill(ticket, on))));
  router.post('/start', guarded(actionHandler(() => true, (ticket) => lobbies.startNow(ticket))));
  router.post('/leave', guarded(leaveHandler(lobbies)));
  router.get('/stream', guarded(streamHandler(streams)));
  return router;
}
