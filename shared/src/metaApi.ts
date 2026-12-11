// THE META API'S HTTP SHAPES (Story 13.3, AC 18) — what the browser and the
// Meta API say to each other. Types and pure helpers only.
//
// THE QUEUE (AC 8; epic-13 amendment 13 — pushed, not polled):
//   POST /queue/join    body: the join options, `pv` included → QueueJoinResponse
//   POST /queue/leave   body: QueueLeaveRequest                → QueueLeaveResponse
//   GET  /queue/stream  a server-sent-events stream (QUEUE_EVENT), read with
//                       `fetch` so headers can ride the request: the ticket in
//                       TICKET_HEADER (never the URL), the dev key in
//                       Authorization
// Every refusal is a PlayErrorResponse.
//
// SOLO VS AI waits the same way, out of the player's sight (epic-13 amendments
// 15 c and 16) — it is a ready match of one, and a ready match waits for a game
// server with room:
//   POST /play/solo     body: the join options, `pv` included → QueueJoinResponse
// and then the queue's own stream and leave, with the ticket it was given.
//
// THE PRIVATE LOBBY (AC 9) — the same shape: plain POSTs and one pushed stream
// per member.
//   POST /lobby/create   body: the join options, `pv` included  → LobbyEnterResponse
//   POST /lobby/join     body: LobbyJoinRequest (code + options) → LobbyEnterResponse
//   POST /lobby/ready    body: LobbyReadyRequest                 → LobbyActionResponse
//   POST /lobby/seed     body: LobbySeedRequest   (host only)    → LobbyActionResponse
//   POST /lobby/botfill  body: LobbyBotFillRequest (host only)   → LobbyActionResponse
//   POST /lobby/start    body: LobbyTicketRequest (host only)    → LobbyActionResponse
//   POST /lobby/leave    body: LobbyTicketRequest                → LobbyLeaveResponse
//   GET  /lobby/stream   server-sent events (LOBBY_EVENT); the ticket in
//                        TICKET_HEADER, as on the queue's stream

import type { LinkSeat } from './link.js';

/**
 * The queue's live status (Story 6.1 — a Colyseus message until Story 13.3,
 * the `status` event on `GET /queue/stream` since).
 *
 * `startsInMs` is null until the pool ARMS at `min` captains; once armed it is a
 * hard deadline that later joins never extend. A pool below `min` therefore shows
 * a truthful "waiting for captains" state rather than a countdown that cannot fire.
 *
 * A captain whose match is READY (being made, or waiting for a game server with
 * room — epic-13 amendment 15 c) is told their cohort's count once more with
 * `startsInMs: null`: the hold is over, so no countdown is left to show.
 */
export interface QueueStatusMsg {
  n: number; // captains currently pooled
  min: number; // captains required to arm: 1 with the queue's bot fill on, else CONFIG.match.minHumans (Story 10.11)
  cap: number; // captains that trigger an immediate form (CONFIG.map.playerCap)
  startsInMs: number | null; // ms until the match forms; null while unarmed
}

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
 *   locked       a queue leave after the captain's match was found: the cohort
 *                is locked and they stay in it (epic-13 amendment 39 a)
 */
export type PlayErrorKind =
  | 'version' | 'unavailable' | 'bad-request' | 'gone' | 'lobby' | 'unauthorized' | 'throttled' | 'locked';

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

/** `POST /queue/join` (the captain is pooled) and `POST /play/solo` (their
 *  match is ready and waits for a server). The ticket is unguessable and is the
 *  captain's whole identity to the queue — it names them on the stream and on
 *  leave. */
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
 *   status  QueueStatusMsg — the pool's count and countdown, pushed when it
 *           changes and once a second while the timer counts; once more,
 *           countdown cleared, when the captain's match is ready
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
  status: 'status',
  /** QueueStateEvent — the ticket's matchmaking state (epic-13 amendment 39). */
  state: 'state',
  seat: 'seat',
  failed: 'failed',
  gone: 'gone',
} as const;

export type QueueEventName = (typeof QUEUE_EVENT)[keyof typeof QUEUE_EVENT];

export type QueueStatusEvent = QueueStatusMsg;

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
  /** Every seat is taken. */
  full: 'LOBBY FULL',
} as const;

export type LobbyRefusal = (typeof LOBBY_REFUSAL)[keyof typeof LOBBY_REFUSAL];

export function isLobbyRefusal(v: unknown): v is LobbyRefusal {
  return Object.values(LOBBY_REFUSAL).some((r) => r === v);
}

/** `POST /lobby/join`: the typed code beside the join options (`pv`, `name`,
 *  `cls`, `horn`, `shift`). */
export interface LobbyJoinRequest {
  code: string;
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

export interface LobbyBotFillRequest extends LobbyTicketRequest {
  on: boolean;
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
  botFill: boolean;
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
 */
export const LOBBY_EVENT = {
  state: 'state',
  seat: 'seat',
  failed: 'failed',
  gone: 'gone',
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
 * exists (amendment 39 d). Cancel is refused from `MATCH_FOUND` on.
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

/** The states a captain may still cancel in (amendment 39 a). */
export const QUEUE_CANCELLABLE: readonly QueueState[] = [
  QUEUE_STATE.joining,
  QUEUE_STATE.searching,
  QUEUE_STATE.expanding,
  QUEUE_STATE.finalizing,
];

/** One `state` event on the queue stream. */
export type QueueStateEvent =
  | { state: 'SEARCHING' | 'EXPANDING_SEARCH'; elapsedSeconds: number; humanCount: number; maxPlayers: number }
  | { state: 'FINALIZING_LOBBY' }
  | { state: 'MATCH_FOUND'; matchId: string }
  | { state: 'WAITING_FOR_SERVER'; queuePosition?: number }
  | { state: 'ALLOCATING_SERVER' };
