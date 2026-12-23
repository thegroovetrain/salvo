// THE LOBBY ROUTES (Story 13.3, AC 9 / AC 18; epic-13 amendment 13).
//
//   POST /lobby/create    body: today's join options, `pv` included
//                         → { ticket, you }
//   POST /lobby/join      body: { code } + the join options, `pv` included
//                         → { ticket, you }, or a refusal whose `error` is the
//                         words the join window shows (kind `lobby`). With the
//                         caller's own `ticket` for that open lobby: a RE-JOIN,
//                         the seat's join options replaced in place (amend. 47).
//                         A caller the host removed is refused (403): by the
//                         body's `browser` id (also read on create), or by
//                         the removed ticket they present
//   POST /lobby/ready     body: { ticket, ready }      → { applied }
//   POST /lobby/seed      body: { ticket, text }       → { applied }  (host)
//   POST /lobby/bot/fill  body: { ticket, tier }       → { applied }  (host)
//   POST /lobby/bot/add   body: { ticket, slot, tier } → { applied }  (host)
//   POST /lobby/bot/tier  body: { ticket, bot, tier }  → { applied }  (host)
//   POST /lobby/remove    body: { ticket, id }         → { applied }  (host;
//                         a bot, or a captain — never the host — who is
//                         then refused if they try to join again)
//   POST /lobby/start     body: { ticket }             → { applied }  (host)
//   POST /lobby/leave     body: { ticket }             → { left }
//   GET  /lobby/stream    header TICKET_HEADER: the ticket (never the URL)
//                         → server-sent events: `state`, `seat`, `failed`,
//                         `removed`, `gone` (shared/src/metaApi.ts)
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
// through `normalizeCode`, the seed text through `cleanSeedText`, a bot tier
// through `isBotDifficulty`.
//
// THE BROWSER ID (`browser` on the create/join body, Eric 2026-12-14: "Block
// the browser") is handed to create and join as it came, only so a removal can
// ban it; the service keeps the hash of a well-formed one and ignores anything
// else. Nothing address-based is kept for the ban.

import type { RequestHandler, Router } from 'express';
import express from 'express';
import {
  LOBBY_REFUSAL,
  isBotDifficulty,
  isLobbyTicket,
  type BotDifficulty,
  type HostCaptain,
  type LobbyRefusal,
  type LobbyActionResponse,
  type LobbyEnterResponse,
  type LobbyLeaveResponse,
} from '@salvo/shared';
import type { LobbyActionResult, LobbyJoinResult } from './lobbyService.js';
import type { CreateGate } from './createThrottle.js';
import { admitCreate, captainFrom, enterBody, refuse } from './play.js';
import { guarded, isBag, streamTicket, type Bag, type DoorLog, type Handler } from './queueRoutes.js';
import { openSse, type SseStream } from './sse.js';

/** The slice of LobbyService the routes use. */
export interface LobbyDoor {
  create(captain: HostCaptain, browser?: unknown): Promise<LobbyEnterResponse>;
  join(code: unknown, captain: HostCaptain, held?: string, browser?: unknown): Promise<LobbyJoinResult>;
  ready(ticket: string, ready: boolean): Promise<LobbyActionResult>;
  seed(ticket: string, text: unknown): Promise<LobbyActionResult>;
  fillBots(ticket: string, tier: BotDifficulty): Promise<LobbyActionResult>;
  addBot(ticket: string, slot: number, tier: BotDifficulty): Promise<LobbyActionResult>;
  setBotTier(ticket: string, bot: string, tier: BotDifficulty): Promise<LobbyActionResult>;
  remove(ticket: string, id: string): Promise<LobbyActionResult>;
  startNow(ticket: string): Promise<LobbyActionResult>;
  leave(ticket: string): Promise<boolean>;
}

/** The slice of LobbyStreams the routes use. */
export interface LobbyStreamHolder {
  lookup(ticket: string): Promise<boolean>;
  attach(ticket: string, stream: SseStream): Promise<void>;
}

export interface LobbyRouteDeps {
  log: DoorLog;
  lobbies: LobbyDoor;
  streams: LobbyStreamHolder;
  /** THE DOOR (AC 7) — runs before every lobby route, the stream included. */
  door: RequestHandler;
  /** THE PER-IP CREATE THROTTLE: a lobby create shares the solo door's bucket
   *  (ruling 8 of 2026-10-02). A join by code is not metered. */
  admitCreate: CreateGate;
}

/** What a request about a ticket that names nobody is told. Never shown: the
 *  client reads the `kind`. */
const NO_TICKET = 'no such lobby ticket';
const NOT_A_REQUEST = 'not a lobby request';

function createHandler(lobbies: LobbyDoor, gate: CreateGate): Handler {
  return async (req, res) => {
    // The protocol gate, then the create throttle (play.ts).
    const body = await admitCreate(req, res, gate, NOT_A_REQUEST);
    if (body !== undefined) res.json(await lobbies.create(captainFrom(body), body.browser));
  };
}

/** A join refusal's HTTP status: no such lobby 404, removed 403, else 409. */
function refusalStatus(refusal: LobbyRefusal): number {
  if (refusal === LOBBY_REFUSAL.none) return 404;
  return refusal === LOBBY_REFUSAL.removed ? 403 : 409;
}

function joinHandler(lobbies: LobbyDoor): Handler {
  return async (req, res) => {
    const body = enterBody(req.body, res, NOT_A_REQUEST);
    if (body === undefined) return;
    // A member's own ticket beside the code is a re-join: their seat's join
    // options are updated in place (epic-13 amendment 47).
    const held = isLobbyTicket(body.ticket) ? body.ticket : undefined;
    const joined = await lobbies.join(body.code, captainFrom(body), held, body.browser);
    if (!joined.ok) return refuse(res, refusalStatus(joined.refusal), 'lobby', joined.refusal);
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

const tierAt = (body: Bag): BotDifficulty | undefined => (isBotDifficulty(body.tier) ? body.tier : undefined);

/** A bot add: a numeric `slot` (the policy decides whether it is an empty
 *  berth) and a tier. */
const slotAndTier = (body: Bag): { slot: number; tier: BotDifficulty } | undefined => {
  const tier = tierAt(body);
  return typeof body.slot === 'number' && tier !== undefined ? { slot: body.slot, tier } : undefined;
};

const botAndTier = (body: Bag): { bot: string; tier: BotDifficulty } | undefined => {
  const tier = tierAt(body);
  return typeof body.bot === 'string' && tier !== undefined ? { bot: body.bot, tier } : undefined;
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
    const ticket = streamTicket(req);
    if (!isLobbyTicket(ticket)) return refuse(res, 400, 'bad-request', NOT_A_REQUEST);
    // A ticket that names nobody is refused as an ordinary answer, before any
    // stream is opened.
    if (!(await streams.lookup(ticket))) return refuse(res, 404, 'gone', NO_TICKET);
    await streams.attach(ticket, openSse(res));
  };
}

export function lobbyRouter(deps: LobbyRouteDeps): Router {
  const { lobbies, streams, log } = deps;
  const router = express.Router();
  router.use(deps.door);
  // A lobby request is a handful of short strings.
  router.use(express.json({ limit: '4kb' }));
  router.post('/create', guarded(log, 'lobby/create', createHandler(lobbies, deps.admitCreate)));
  router.post('/join', guarded(log, 'lobby/join', joinHandler(lobbies)));
  router.post('/ready', guarded(log, 'lobby/ready', actionHandler(booleanAt('ready'), (ticket, ready) => lobbies.ready(ticket, ready))));
  router.post('/seed', guarded(log, 'lobby/seed', actionHandler(textAt('text'), (ticket, text) => lobbies.seed(ticket, text))));
  router.post('/bot/fill', guarded(log, 'lobby/bot/fill', actionHandler(tierAt, (ticket, tier) => lobbies.fillBots(ticket, tier))));
  router.post('/bot/add', guarded(log, 'lobby/bot/add', actionHandler(slotAndTier, (ticket, v) => lobbies.addBot(ticket, v.slot, v.tier))));
  router.post('/bot/tier', guarded(log, 'lobby/bot/tier', actionHandler(botAndTier, (ticket, v) => lobbies.setBotTier(ticket, v.bot, v.tier))));
  router.post('/remove', guarded(log, 'lobby/remove', actionHandler(textAt('id'), (ticket, id) => lobbies.remove(ticket, id))));
  router.post('/start', guarded(log, 'lobby/start', actionHandler(() => true, (ticket) => lobbies.startNow(ticket))));
  router.post('/leave', guarded(log, 'lobby/leave', leaveHandler(lobbies)));
  router.get('/stream', guarded(log, 'lobby/stream', streamHandler(streams)));
  return router;
}
