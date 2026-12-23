// Colyseus connection: boarding the arena on a seat, the welcome handshake,
// and the resume after a reload. The wait for the welcome and the map is
// net/boarding.ts (islands never travel on the wire). Frames are routed through
// a mutable sink so roomBindings can attach once the game is built without
// re-registering message handlers.
//
// THE GAME NO LONGER QUEUES (Story 13.5). The queue, the solo door and the
// lobbies are the site's, talking to the Meta API; the game is handed a seat
// (`arenaFromSeat`) and consumes it on the game server it names. `connect()`,
// its two doors and the dev-only `?direct=1` join left with the game's home.
//
// A SEAT NAMES ITS GAME SERVER (Story 13.3). Every seat carries the server's
// address, and the browser remembers it beside the resume token so a reload
// goes straight back to the server holding the ship. Nothing here asks the
// page's own host for anything: the same-host path is gone (AC 18). What is
// left of `wsEndpoint` is the dev door's address — see it.

import { Client, CloseCode, type Room, type SeatReservation } from '@colyseus/sdk';
import {
  FrameDecoder,
  MSG,
  type FrameMsg,
  type GameMap,
  type LinkSeat,
  type PingMsg,
  type ResultsMsg,
  type WelcomeMsg,
} from '@salvo/shared';
import { awaitMatch, inStep, roomOver } from './boarding.js';
import {
  leaveForGood,
  clearResumeToken,
  loadResumeAddress,
  loadResumeToken,
  saveResumeAddress,
  saveResumeToken,
} from './resumeToken.js';
import { gameEndpoint, isGameAddress } from './meta.js';

// The join options are built by the site-safe `net/joinOptions.ts` (Story 13.5,
// R7): the site sends them at every door, and this re-export keeps the game's
// importers finding them here.
export { joinOptions } from './joinOptions.js';

/**
 * How many same-Room auto-reconnect attempts the SDK makes before giving up.
 *
 * The server holds a dropped ship for CONFIG.net.reconnectGraceSeconds = 60s
 * (story 0.2). We want the client's retry span to cover that whole window so a
 * captain whose network recovers late in the grace still resumes their hull.
 *
 * The SDK backoff (Room.ts) is `floor(2^attempt * delay)` with delay=100ms,
 * clamped to [minDelay 100ms, maxDelay 5000ms]. Cumulative time to the Nth
 * attempt (seconds): 0.2, 0.6, 1.4, 3.0, 6.2, then +5.0 each →
 *   attempt 15 ≈ 56.2s, 16 ≈ 61.2s, 17 ≈ 66.2s, 18 ≈ 71.2s.
 * Attempts 1–15 all fall inside the 60s grace; 18 keeps trying a bit past it so
 * server-side drop-detection skew can't make us give up while the seat is still
 * held. Attempts after grace expiry are harmless (server rejects → SDK falls
 * through to onLeave). The bounded extra RECONNECTING time is acceptable; richer
 * reconnect UX is Epic 6.7.
 *
 * NOTE: the SDK's minUptime default (5000ms) is left in place — a drop within 5s
 * of joining fires onLeave directly and does NOT auto-resume (accepted
 * limitation; a fresh captain simply reconnects from the menu).
 */
export const RECONNECT_MAX_RETRIES = 18;

export interface FrameSink {
  handler: (f: FrameMsg) => void;
}

/** One message that came before the game was built. */
export type EarlyMessage = { frame: FrameMsg } | { results: ResultsMsg };

/**
 * What lands BEFORE `bindRoom` attaches, in the order it came; `bindRoom`
 * replays it.
 *
 * Frames: the server sends them from the welcome on, and the map and the stage
 * can take seconds more. Their events are said once, so none may be dropped.
 * (Building the map on the main thread used to hold them back in the socket;
 * the worker lets them through.)
 *
 * Results (Story 6.7): on a resume the server's `lastResults` re-send is
 * dispatched from the reconnection deferred's `.then`, which core runs BEFORE
 * it calls `onReconnect` (verified against @colyseus/core 0.18.13), so they
 * arrive ahead of the welcome, and no later tick says them again.
 */
export interface EarlyMessages {
  messages: EarlyMessage[];
  /** Set by bindRoom once the real binding owns the results channel: nothing
   *  is recorded from here. */
  bound: boolean;
}

export interface Connection {
  room: Room;
  welcome: WelcomeMsg;
  /** The server's map, built here from the welcome's seed. */
  map: GameMap;
  /** Rejects when the room ends (net/boarding.ts `roomOver`). Whoever holds a
   *  connection whose game is not built yet must watch it: until `bindRoom`
   *  nothing else does. */
  over: Promise<never>;
  /** Every "f" frame flows through sink.handler — set by bindRoom(). */
  sink: FrameSink;
  /** Pre-bind capture — see EarlyMessages. */
  early: EarlyMessages;
}

/**
 * THE DEV DOOR'S GAME SERVER — the everyday Compose stack's own (compose.yml
 * publishes it on :2567). NOT a way into a match for a player: a browser
 * reaches a game server only through a seat the Meta API handed it, or by
 * resuming on the address that seat named. The same-host fallback and the
 * `VITE_WS_URL` override are deleted (Story 13.3, AC 18).
 *
 * The ONLY thing that reads it: the resume of a session whose seat address
 * was not kept (none is made that way since Story 13.5 retired the dev-only
 * `?direct=1` join; the fallback stays for a stored token from before it).
 * The server probe and the live counts ask the Meta API.
 */
export function wsEndpoint(): string {
  return 'ws://localhost:2567';
}

/**
 * Enter the arena on a seat the Meta API handed over (Story 13.3) — the solo
 * door's and the queue's alike. The seat names its game server, so the `Client`
 * that consumes it is built for THAT address, and the address is remembered
 * beside the resume token for the reload.
 */
async function boardSeat(seat: LinkSeat): Promise<Room> {
  const client = new Client(gameEndpoint(seat.publicAddress));
  const room = await client.consumeSeatReservation(seat as unknown as SeatReservation);
  saveResumeAddress(seat.publicAddress);
  return room;
}

/**
 * THE TOKEN IS RE-WRITTEN ON EVERY ACK, NEVER ONCE AT CONNECT (Story 6.7,
 * ruling R9). A successful in-page resume ROTATES `room.reconnectionToken`
 * server-side, so a write-once client would carry a dead pre-resume token into
 * the next refresh and fast-fail deterministically on a session that was fully
 * entitled to resume — a half-resume double fault, and the single most likely
 * way to get this feature subtly wrong.
 *
 * TWO WRITERS, AND THE PAIR IS THE POINT.
 *
 * The SDK invokes `onReconnect` INSIDE its JOIN_ROOM handler and assigns the
 * rotated token TWO LINES LATER (@colyseus/sdk 0.18.2 `build/Room.mjs`:483 is
 * `this.onReconnect.invoke()`, :485 assigns `this.reconnectionToken` from the
 * roomId + the freshly-decoded token. RE-VERIFIED FOR 0.18: the ORDER is
 * unchanged — only the line numbers moved, from 0.17.43's :241/:243 — which is
 * exactly what keeps the microtask below necessary. `createSignal().invoke`
 * runs its handlers synchronously via
 * `forEach`), so a handler that reads `room.reconnectionToken` DIRECTLY sees the
 * OLD value every time — which is why the first cut of this hung the write off
 * frames instead. But a continuation SCHEDULED from that handler does not: a
 * microtask runs once the whole synchronous JOIN_ROOM block has unwound, i.e.
 * strictly after the assignment. So `outfitArena` persists from an
 * `onReconnect`-scheduled microtask AND from the frame channel.
 *
 * The microtask closes a real window. Frames are one tick apart (50ms), so
 * between a successful in-page resume's ack and its first frame the store still
 * held the PRE-ROTATION token — and a second drop or a refresh inside that
 * window fast-fails on a dead token, which is exactly the half-resume double
 * fault ruling R9 exists to prevent. The frame channel stays as the
 * belt-and-braces path: frames arrive as separate socket messages, strictly
 * after the assignment, and give 20 chances a second rather than one.
 *
 * The memo keeps the pair to a string compare on the hot path — sessionStorage
 * is written only when the token actually CHANGES, so the second writer costs
 * nothing and cannot double-write.
 */
function tokenPersister(room: Room): () => void {
  let last = '';
  return () => {
    const token = room.reconnectionToken;
    if (typeof token !== 'string' || token === last) return;
    last = token;
    saveResumeToken(token);
  };
}

/**
 * A frame that will not decode leaves every later one unreadable until a
 * keyframe, and the server sends one on a reconnect: so drop the socket the
 * way the SDK reconnects from, and let the error surface.
 */
function decodeOrResync(room: Room, decoder: FrameDecoder, bytes: Uint8Array): FrameMsg {
  try {
    return decoder.decode(bytes);
  } catch (err) {
    if (room.connection.isOpen) room.connection.close(CloseCode.MAY_TRY_RECONNECT);
    throw err;
  }
}

/**
 * Everything the ARENA room needs that is identical for a fresh join and a
 * fresh-page resume: the SDK reconnect policy, the frame sink, the ping echo,
 * the pre-bind results capture and the resume-token persistence.
 *
 * Extracted for the resume path (Story 6.7) — a resumed room that skipped any
 * of this would be a second, silently-diverging idea of what an arena
 * connection is.
 */
function outfitArena(room: Room): { sink: FrameSink; early: EarlyMessages } {
  // Story 0.2 re-enables the SDK's same-Room auto-reconnect (0.18.2 keeps the
  // `room.reconnection.enabled` / `.maxRetries` shape verbatim — build/
  // Reconnection.mjs `createReconnection`): on an abnormal
  // close the SDK fires onDrop and retries the SAME room with the reconnection
  // token (all onMessage bindings survive), landing on onReconnect. The server
  // now holds the ship for CONFIG.net.reconnectGraceSeconds, so those retries
  // reach a seat that is still reserved. maxRetries is sized to span that grace
  // window (see RECONNECT_MAX_RETRIES). Two failure routes both end at
  // onLeave(FAILED_TO_RECONNECT) → the DISCONNECTED banner, same as a hard drop:
  //   (1) fast-fail — when the seat is already gone (a drop during waiting/
  //       countdown, or a dead spectator whose teardown already ran), the FIRST
  //       retry is refused by the server and the SDK gives up in ~200ms, no loop;
  //   (2) exhaustion — against an unreachable server the retries run out across
  //       the whole grace span before giving up.
  // OFF UNTIL THE GAME IS BUILT (net/loaded.ts turns it on). Before that a
  // drop has nothing to resume — the server frees the seat of a match that has
  // not started — and an `enabled` room up for `minUptime` would spend its
  // retries instead of failing the wait at once.
  // This is the ARENA room's policy only. The queue is no room at all since
  // Story 13.3: its stream has its own, much shorter reconnect (net/queue.ts).
  room.reconnection.enabled = false;
  room.reconnection.maxRetries = RECONNECT_MAX_RETRIES;
  const early: EarlyMessages = { messages: [], bound: false };
  const sink: FrameSink = { handler: (frame) => void early.messages.push({ frame }) };
  const persistToken = tokenPersister(room);
  persistToken(); // the join's own token, before a single frame has landed
  // The resume ack, one microtask after the SDK rotates the token (see
  // tokenPersister). The handler body is a BARE SCHEDULE and nothing else: it
  // runs inside the SDK's JOIN_ROOM handler, where a throw would abort the ack
  // before it is even sent back.
  room.onReconnect(() => queueMicrotask(persistToken));
  // ONE DECODER FOR THE ROOM'S LIFE: most of a frame is "as before", so every
  // message must pass through it, bound handler or not. It is kept across the
  // SDK's own reconnect — the server's next frame is a keyframe that clears it.
  const decoder = new FrameDecoder();
  room.onMessage(MSG.frame, (bytes: Uint8Array) => {
    persistToken();
    sink.handler(decodeOrResync(room, decoder, bytes));
  });
  room.onMessage(MSG.results, (results: ResultsMsg) => {
    if (!early.bound) early.messages.push({ results });
  });
  // App-level ping echo (D1 RTT measurement): the server pings on an interval;
  // echo the nonce back IMMEDIATELY so its round-trip is a clean RTT sample.
  // Registered here (pre-welcome, alongside the frame handler) so it is live as
  // early as possible after join and — like every onMessage binding — survives
  // the SDK's same-room auto-reconnect for the whole session. Stateless.
  room.onMessage(MSG.ping, (msg: PingMsg) => room.send(MSG.ping, { n: msg.n }));
  return { sink, early };
}

/**
 * PRIVATE LOBBIES (cycle 167): the lobby hands out the SAME kind of seat the
 * queue does, and from there the arena flow is the queue's stage 2 byte for
 * byte — board the game server the seat names, outfit, welcome. net/lobby.ts
 * owns stage 1.
 *
 * `signal` gives up on the whole connection: the wait rejects, the map stops
 * building and the room is left.
 */
export async function arenaFromSeat(seat: LinkSeat, signal?: AbortSignal): Promise<Connection> {
  return await settleArena(await inStep('joining the game server', boardSeat(seat)), signal);
}

/**
 * Finish a connection: outfit the room and await the welcome and the map, or
 * tear the half-open room down.
 *
 * SYNCHRONOUS UP TO ITS FIRST AWAIT, and called in the microtask the join
 * resolved into, so no message the server sends after the JOIN_ROOM ack can
 * outrun the handlers: a socket message is a fresh macrotask.
 *
 * The token is cleared on failure by the same rule that governs every other
 * failure in this story — a token we could not turn into a live session must
 * never be tried again on the next reload.
 */
async function settleArena(room: Room, signal: AbortSignal | undefined): Promise<Connection> {
  const { sink, early } = outfitArena(room);
  const over = roomOver(room, signal);
  try {
    const { welcome, map } = await awaitMatch(room, over);
    return { room, welcome, map, over, sink, early };
  } catch (err) {
    // We already joined, so leave rather than strand an occupied slot.
    leaveForGood(room);
    throw err;
  }
}

/**
 * THE REFRESH RESUME (Story 6.7): a fresh page load taking the stored token
 * back into the match it left.
 *
 * Resolves NULL when there is simply nothing to resume — no stored token, or one
 * malformed enough that `Client.reconnect()` would throw on it. That is the
 * ordinary boot, not a failure, and the caller opens the home screen.
 *
 * THROWS on a genuine failed resume: an expired token past the 60s grace, a
 * disposed room, a redeployed server. That too is an ORDINARY OUTCOME — the
 * caller lands on home with a plain explanation, never a dead screen and never a
 * reload loop — but it is worth telling apart from "the player just opened the
 * page", because only one of the two owes the player a sentence.
 *
 * The token is cleared before either throw: a token that failed once will fail
 * the same way forever, and leaving it in place is exactly how a resume-retry
 * loop is built.
 *
 * THE WELCOME IS CONSUMED HERE, BEFORE ANY `Game` EXISTS. `welcome.sessionId`
 * feeds `createGameState`, which is NOT idempotent, so a welcome must never be
 * fed into a live Game — and the in-page resume path keeps ignoring its own
 * re-sent welcome exactly as it does today, because that one lands on the
 * already-settled wait (net/boarding.ts): a `clearTimeout` on a dead timer and
 * a `resolve()` on a settled promise, two no-ops.
 */
export async function resumeConnection(signal?: AbortSignal): Promise<Connection | null> {
  const token = loadResumeToken();
  if (token === null) return null;
  // STRAIGHT TO THE GAME SERVER HOLDING THE SHIP (Story 13.3): the SDK posts a
  // resume to the matchmake route of the endpoint its Client was built on, so
  // the Client is built on the address the seat named. With none kept (a
  // session that came through the dev door) the dev door's server applies.
  const address = loadResumeAddress();
  const client = new Client(isGameAddress(address) ? gameEndpoint(address) : wsEndpoint());
  let room: Room;
  try {
    room = await inStep('rejoining the match', client.reconnect(token));
  } catch (err) {
    clearResumeToken();
    throw err;
  }
  return await settleArena(room, signal);
}
