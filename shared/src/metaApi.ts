// THE META API'S HTTP SHAPES (Story 13.3, AC 18) — what the browser and the
// Meta API say to each other. Types and pure helpers only.
//
// THE QUEUE (AC 8; epic-13 amendment 13 — pushed, not polled):
//   POST /queue/join    body: QueueJoinRequest — the join options, `pv`
//                       included, and the queue's `kind`  → QueueJoinResponse
//   POST /queue/leave   body: QueueLeaveRequest                → QueueLeaveResponse
//   GET  /queue/stream  a server-sent-events stream (QUEUE_EVENT), read with
//                       `fetch` so headers can ride the request: the ticket in
//                       TICKET_HEADER (never the URL), the dev key in
//                       Authorization
// Every refusal is a PlayErrorResponse.
//
// ONE JOIN, THE KIND WITH THE REQUEST (Eric 2026-12-11): `kind` 'casual' pools
// the captain; 'vsai' is a Solo vs AI — a ready match of one that waits, out of
// the player's sight, for a game server with room (epic-13 amendments 15 c and
// 16). Both then follow the queue's own stream and leave with their ticket.
//
// THE PRIVATE LOBBY (AC 9) — the same shape: plain POSTs and one pushed stream
// per member.
//   POST /lobby/create   body: the join options, `pv` included  → LobbyEnterResponse
//   POST /lobby/join     body: LobbyJoinRequest (code + options) → LobbyEnterResponse
//   POST /lobby/ready    body: LobbyReadyRequest                 → LobbyActionResponse
//   POST /lobby/seed     body: LobbySeedRequest   (host only)    → LobbyActionResponse
//   POST /lobby/bot/fill body: LobbyBotFillRequest (host only)   → LobbyActionResponse
//   POST /lobby/bot/add  body: LobbyBotAddRequest  (host only)   → LobbyActionResponse
//   POST /lobby/bot/tier body: LobbyBotTierRequest (host only)   → LobbyActionResponse
//   POST /lobby/remove   body: LobbyRemoveRequest  (host only)   → LobbyActionResponse
//   POST /lobby/start    body: LobbyTicketRequest (host only)    → LobbyActionResponse
//   POST /lobby/leave    body: LobbyTicketRequest                → LobbyLeaveResponse
//   GET  /lobby/stream   server-sent events (LOBBY_EVENT); the ticket in
//                        TICKET_HEADER, as on the queue's stream

import type { ShipClassId } from './constants.js';
import type { LinkSeat } from './link.js';

/**
 * Private lobby lifecycle (cycle 167). 'started' — the match formed; the code
 * is dead, and a late JOIN answers 'MATCH STARTED'.
 */
export type LobbyPhase = 'open' | 'started';

/**
 * Why a play request was refused.
 *   version      the bundle's protocol version is not this stack's — refresh
 *   unavailable  no match could be formed
 *   bad-request  the body was not a play request at all
 *   gone         the queue or lobby ticket names no captain: never issued,
 *                left, dropped after its stream stayed closed, or long since
 *                seated
 *   lobby        a join by code was refused; `error` is the LobbyRefusal
 *   unauthorized the door wants the dev key and the request did not carry it
 *   throttled    too many requests from this address: matches started (the
 *                per-IP create throttle) or queue joins (the join limit)
 */
export type PlayErrorKind =
  | 'version' | 'unavailable' | 'bad-request' | 'gone' | 'lobby' | 'unauthorized' | 'throttled';

/** What a throttled create is told (Story 7-8) — THE ONE COPY of the sentence
 *  the old solo door sent for the same refusal. */
export const SOLO_CREATE_THROTTLE_ERROR =
  'too many matches started from your address — wait a minute and try again';

/** The body of every refused play request. `error` is the sentence the old
 *  doors already used for the same refusal. */
export interface PlayErrorResponse {
  error: string;
  kind: PlayErrorKind;
}

// --- the queue -----------------------------------------------------------------

/** The queue kinds `POST /queue/join` takes — the client's `QueuePick.kind`.
 *    casual  the standard queue: pooled, waiting for players (HC_QUEUE_JOIN_LIMIT)
 *    vsai    Solo vs AI: the match is ready at once and waits only for a game
 *            server (a match start: HC_SOLO_CREATE_LIMIT) */
export const QUEUE_KIND = Object.freeze({ casual: 'casual', vsai: 'vsai' } as const);

export type QueueKind = (typeof QUEUE_KIND)[keyof typeof QUEUE_KIND];

/** True for a queue kind `POST /queue/join` takes. */
export function isQueueKind(v: unknown): v is QueueKind {
  return v === QUEUE_KIND.casual || v === QUEUE_KIND.vsai;
}

/** `POST /queue/join`'s body: the join options (`pv` included) and the
 *  queue's kind. A missing or unknown `kind` is a `bad-request` — there is no
 *  default. */
export interface QueueJoinRequest extends Record<string, unknown> {
  pv: number;
  kind: QueueKind;
  /** Vs AI only: the bots' difficulty (Eric 2026-12-13, epic-13 amendment
   *  59). Absent, unknown, or on Casual = ignored; a Vs AI match then gets
   *  Normal. */
  difficulty?: BotDifficulty;
}

/** The bot difficulty tiers (Eric 2026-12-13, epic-13 amendment 59):
 *    easy    limited attention for everything, and worse aim and reactions
 *    normal  limited attention for the guns only
 *    hard    perfect attention: the bot as it was before the tiers */
export const BOT_DIFFICULTIES = Object.freeze(['easy', 'normal', 'hard'] as const);

export type BotDifficulty = (typeof BOT_DIFFICULTIES)[number];

/** The tier a Vs AI match gets when none (or a bad one) was asked for. */
export const DEFAULT_BOT_DIFFICULTY: BotDifficulty = 'normal';

/** True for a bot difficulty tier. */
export function isBotDifficulty(v: unknown): v is BotDifficulty {
  return v === 'easy' || v === 'normal' || v === 'hard';
}

/** `POST /queue/join` — for either kind (the captain is pooled, or their match
 *  is ready and waits for a server). The ticket is unguessable and is the
 *  captain's whole identity to the queue — it names them on the stream and on
 *  leave. */
export interface QueueJoinResponse {
  ticket: string;
}

export interface QueueLeaveRequest {
  ticket: string;
}

/** `POST /queue/leave` — never refused (epic-13 amendment 39 j). `left` is
 *  false when there was nothing to leave (already seated, already gone) —
 *  leaving twice is not an error. Leaving a match that is found or waiting for
 *  a server sends its other captains back to the pool (39 i); leaving one a
 *  game server is being asked for lets it go ahead without the leaver, who
 *  gets no seat. */
export interface QueueLeaveResponse {
  left: boolean;
}

/**
 * THE HEADER A STREAM'S TICKET RIDES. A ticket is a bearer capability — whoever
 * holds it acts as its captain — so it never goes in a URL, where access logs,
 * proxies and browser history keep it. The POSTs carry it in their JSON body.
 */
export const TICKET_HEADER = 'X-HC-Ticket';

const QUEUE_TICKET = /^[A-Za-z0-9_-]{16,64}$/;

/** True for a string shaped like a queue ticket (safe to splice into a key or
 *  a URL). Says nothing about whether the ticket is live. */
export function isQueueTicket(v: unknown): v is string {
  return typeof v === 'string' && QUEUE_TICKET.test(v);
}

/**
 * The events on `GET /queue/stream`.
 *   state   QueueStateEvent — the ticket's matchmaking state (epic-13
 *           amendment 39), pushed when it changes; never on a timer
 *   seat    QueueSeatEvent — the match formed; the stream then ends
 *   failed  QueueFailedEvent — the match could not be formed; the stream ends
 *   gone    the ticket is no longer in the queue; the stream ends
 */
/**
 * THE LIVE DATA, PUSHED (epic-13 amendment 37: never polled). One open stream
 * per page, no ticket; `?c=<tab id>` makes the open stream that tab's
 * home-screen presence. Each `liveness` event is a whole LivenessPayload: one on
 * connect, then one whenever it changed. An `unavailable` event (no data) says
 * the Meta API could not read the counts; the stream STAYS OPEN and the next
 * good read is pushed as a `liveness` event again. `GET /liveness` stays for
 * smokes and operators; no browser calls it on a timer.
 */
export const LIVENESS_STREAM_PATH = '/liveness/stream';
export const LIVENESS_EVENT = 'liveness';
export const LIVENESS_UNAVAILABLE_EVENT = 'unavailable';
/** How often the Meta API writes a heartbeat comment down an open live stream;
 *  a browser treats a stream silent for several of these as dropped. */
export const LIVENESS_HEARTBEAT_MS = 15_000;

export const QUEUE_EVENT = {
  /** RETIRED (epic-13 amendment 39, Q1): never sent — `state` took its place.
   *  The name stays only so the checks can assert nothing sends it. */
  status: 'status',
  /** QueueStateEvent — the ticket's matchmaking state (epic-13 amendment 39). */
  state: 'state',
  seat: 'seat',
  failed: 'failed',
  gone: 'gone',
} as const;

export type QueueEventName = (typeof QUEUE_EVENT)[keyof typeof QUEUE_EVENT];

/** The match formed (Story 13.5, R2): the seat, and the chosen game server's
 *  announced commit (`build`) and protocol version (`pv`). The site picks the
 *  game build whose PROTOCOL_VERSION equals `pv` — by protocol, not commit, as a
 *  client-only deploy leaves game servers announcing an older commit. `build`
 *  is '' and `pv` 0 when the Meta API could not name them. */
export interface QueueSeatEvent {
  seat: LinkSeat;
  build: string;
  pv: number;
}

export interface QueueFailedEvent {
  /** The sentence the old queue door sent for the same failure. */
  error: string;
}

// --- the private lobby -----------------------------------------------------------

/**
 * Why a join by code was refused — the words the join window shows as they
 * are. THE ONE COPY of them for the Meta API and the client.
 */
export const LOBBY_REFUSAL = {
  /** No lobby holds this code (or it is not a code at all). */
  none: 'NO SUCH LOBBY',
  /** The lobby's match has formed; the code is dead. */
  started: 'MATCH STARTED',
  /** Every berth is taken (captains and bots). */
  full: 'LOBBY FULL',
  /** The host removed this caller from the lobby; they cannot come back
   *  while it lives (Eric 2026-12-14). */
  removed: 'REMOVED FROM THE LOBBY',
} as const;

export type LobbyRefusal = (typeof LOBBY_REFUSAL)[keyof typeof LOBBY_REFUSAL];

export function isLobbyRefusal(v: unknown): v is LobbyRefusal {
  return Object.values(LOBBY_REFUSAL).some((r) => r === v);
}

/** `POST /lobby/join`: the typed code beside the join options (`pv`, `name`,
 *  `cls`, `horn`, `shift`). */
export interface LobbyJoinRequest {
  code: string;
  /** This browser's random lobby id (also on `/lobby/create`): what a host's
   *  removal bans, so the removed browser cannot rejoin (Eric 2026-12-14).
   *  Never an address. */
  browser?: string;
  [option: string]: unknown;
}

/** `POST /lobby/create` and `/lobby/join`: the captain is aboard. The ticket is
 *  unguessable and is the captain's whole identity to the lobby — every action
 *  and the stream name them by it. `you` is their PUBLIC id: the one the pushed
 *  state lists them under. */
export interface LobbyEnterResponse {
  ticket: string;
  you: string;
}

export interface LobbyTicketRequest {
  ticket: string;
}

export interface LobbyReadyRequest extends LobbyTicketRequest {
  ready: boolean;
}

export interface LobbySeedRequest extends LobbyTicketRequest {
  text: string;
}

/** Autofill: a bot of `tier` in EVERY empty berth (Eric 2026-12-14). */
export interface LobbyBotFillRequest extends LobbyTicketRequest {
  tier: BotDifficulty;
}

/** "+ Add bot": one bot of `tier` in the empty berth `slot`. */
export interface LobbyBotAddRequest extends LobbyTicketRequest {
  slot: number;
  tier: BotDifficulty;
}

/** A bot's tier changed in place from its berth's menu. */
export interface LobbyBotTierRequest extends LobbyTicketRequest {
  bot: string;
  tier: BotDifficulty;
}

/** ×: remove a bot, or a captain (never the host). `id` is the public id
 *  the pushed state lists them under. A removed captain cannot rejoin. */
export interface LobbyRemoveRequest extends LobbyTicketRequest {
  id: string;
}

/** An action's answer. `applied` is false when the lobby ignored it — a host
 *  control from a captain who is not the host, a start that is not legal yet,
 *  anything after the match formed. Never an error: nothing is shown for it. */
export interface LobbyActionResponse {
  applied: boolean;
}

/** `POST /lobby/leave`. `left` is false when the captain was no longer aboard. */
export interface LobbyLeaveResponse {
  left: boolean;
}

/** A lobby ticket has a queue ticket's shape. */
export const isLobbyTicket = isQueueTicket;

/** One captain aboard, as every member sees them. */
export interface LobbyMember {
  /** Public, and stable for as long as they are aboard. */
  id: string;
  name: string;
  ready: boolean;
  /** Their place on the lobby's grid, fixed when they boarded. */
  slot: number;
  /** Their ship class, from their join options (sanitized: a known class id,
   *  else today's default); a re-join with a new ship repaints it (PV 124). */
  cls: ShipClassId;
}

/** One bot in a berth (Eric 2026-12-14): the host's, always ready. Its ship
 *  and callsign are picked by the game server when the match starts. */
export interface LobbyBot {
  /** Public, minted by the Meta API; never equal to a captain's id. */
  id: string;
  slot: number;
  tier: BotDifficulty;
}

/**
 * The lobby as its screen shows it — pushed whole, to every member, whenever
 * anything in it changes.
 */
export interface LobbyStateEvent {
  /** The join code. */
  code: string;
  /** The public id of the captain this stream belongs to. */
  you: string;
  hostId: string;
  /** The host's seed text as typed; '' = a random map. */
  seedText: string;
  /** The host's bots, each in its berth. */
  bots: LobbyBot[];
  /** Epoch ms (the Meta API's Redis clock) the countdown ends at; 0 = none. */
  countdownEndT: number;
  /** The running countdown was started by the host's start, and runs
   *  whatever the ready marks say. */
  forced: boolean;
  phase: LobbyPhase;
  /** In join order. */
  players: LobbyMember[];
}

/**
 * The events on `GET /lobby/stream`.
 *   state   LobbyStateEvent — at once, then on every change
 *   seat    LobbySeatEvent — the match formed; the stream then ends
 *   failed  LobbyFailedEvent — the match could not be formed; the stream ends
 *   gone    the ticket is no longer aboard a lobby; the stream ends
 *   removed the host removed this captain; they cannot rejoin from this
 *           browser while the lobby lives (Eric 2026-12-14); the stream ends
 */
export const LOBBY_EVENT = {
  state: 'state',
  seat: 'seat',
  failed: 'failed',
  gone: 'gone',
  removed: 'removed',
} as const;

export type LobbySeatEvent = QueueSeatEvent;
export type LobbyFailedEvent = QueueFailedEvent;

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

/**
 * THE QUEUE STATE MACHINE (Story 13.5, epic-13 amendment 39). The Meta API
 * pushes a ticket's state on its queue stream (`QUEUE_EVENT.state`); the
 * client is a dumb renderer of it. `QUEUE_JOINING` is the client's own state
 * while the join request is in flight (no stream exists yet); `CONNECTING` is
 * the `seat` event; `SYNCHRONIZING` is shown by the game while boarding.
 * `EXPANDING_SEARCH` is in the enum but never sent until a real widening
 * exists (amendment 39 d). A captain can cancel in every state until the game
 * starts (amendment 39 j): out of `MATCH_FOUND` or `WAITING_FOR_SERVER` the
 * match's other captains go back to `SEARCHING` (39 i); out of
 * `ALLOCATING_SERVER` or `CONNECTING` the match goes ahead without them.
 */
export const QUEUE_STATE = {
  joining: 'QUEUE_JOINING',
  searching: 'SEARCHING',
  expanding: 'EXPANDING_SEARCH',
  finalizing: 'FINALIZING_LOBBY',
  matchFound: 'MATCH_FOUND',
  waitingForServer: 'WAITING_FOR_SERVER',
  allocating: 'ALLOCATING_SERVER',
  connecting: 'CONNECTING',
  synchronizing: 'SYNCHRONIZING',
  error: 'QUEUE_ERROR',
} as const;
export type QueueState = (typeof QUEUE_STATE)[keyof typeof QUEUE_STATE];

/** The states a captain may cancel in — the play slot shows its X (amendment
 *  39 j): every state before the game starts, `CONNECTING` (the seat is in,
 *  the game still loading) included. */
export const QUEUE_CANCELLABLE: readonly QueueState[] = [
  QUEUE_STATE.joining,
  QUEUE_STATE.searching,
  QUEUE_STATE.expanding,
  QUEUE_STATE.finalizing,
  QUEUE_STATE.matchFound,
  QUEUE_STATE.waitingForServer,
  QUEUE_STATE.allocating,
  QUEUE_STATE.connecting,
];

/** One `state` event on the queue stream. */
export type QueueStateEvent =
  | { state: 'SEARCHING' | 'EXPANDING_SEARCH'; elapsedSeconds: number; humanCount: number; maxPlayers: number }
  | { state: 'FINALIZING_LOBBY' }
  | { state: 'MATCH_FOUND'; matchId: string }
  | { state: 'WAITING_FOR_SERVER'; queuePosition?: number }
  | { state: 'ALLOCATING_SERVER' };
