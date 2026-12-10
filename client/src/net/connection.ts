// Colyseus connection: the two-stage join (Story 6.1 — queue then arena), the
// welcome handshake, and the deterministic map rebuild from welcome.mapSeed
// (islands never travel on the wire). Frames are routed through a mutable sink
// so roomBindings can attach after the welcome resolves without re-registering
// message handlers.
//
// STAGE 1 is the standard QUEUE, which lives in the Meta API since Story 13.3
// (net/queue.ts): every waiting captain pools there until the queue forms a
// match and pushes each one their seat. STAGE 2 is the arena, entered by
// consuming that seat on the game server it names. `connect()` does NOT resolve
// until the ARENA welcome lands — startGame() hides the home and stops the
// ambient scene the instant it resolves, so an early resolve would drop the
// player onto a black canvas for the whole (minutes-long) queue wait.
//
// SOLO VS AI (Story 6.5) skips stage 1's pool entirely — there is no pool to
// wait in when the match forms on its only joiner. Since Story 13.3 it asks the
// META API for its seat (`POST /play/solo`), and since a ready match may wait
// for a game server with room (epic-13 amendment 15 c) that seat comes down the
// queue's own stream under a ticket — out of the player's sight, who sees
// CONNECTING… throughout, as before (amendment 16). See `soloArena`.
//
// A SEAT NAMES ITS GAME SERVER (Story 13.3). Every seat carries the server's
// address, and the browser remembers it beside the resume token so a reload
// goes straight back to the server holding the ship. Nothing here asks the
// page's own host for anything: the same-host path is gone (AC 18). What is
// left of `wsEndpoint` is the dev door's address — see it.

import { Client, type Room, type SeatReservation } from '@colyseus/sdk';
import {
  DEFAULT_SHIFT,
  generateMap,
  MSG,
  PROTOCOL_VERSION,
  sanitizeHornId,
  type FrameMsg,
  type ShiftId,
  type HornId,
  type GameMap,
  type LinkSeat,
  type PingMsg,
  type ResultsMsg,
  type WelcomeMsg,
} from '@salvo/shared';
import {
  clearResumeToken,
  loadResumeAddress,
  loadResumeToken,
  saveResumeAddress,
  saveResumeToken,
} from './resumeToken.js';
import { gameEndpoint, isGameAddress, metaFetch } from './meta.js';
import { QueueError, SEAT_DOOR, waitForSeat, type ConnectHooks } from './queue.js';

// The queue's own error and hooks live with the queue (net/queue.ts); every
// importer keeps finding them here.
export { QueueError, type ConnectHooks };

/**
 * Deadline for the ARENA welcome handshake ONLY.
 *
 * It deliberately does not cover the queue wait: a pooled captain legitimately
 * waits out the queue's hold (`CONFIG.match.queueTimerMs`, or the
 * server's HC_QUEUE_BOT_FILL seconds when bot fill is on, Story 10.11) —
 * indefinitely, while bot fill is off and the pool is still below the arm
 * minimum (`min` on the status) — so applying this to stage 1 would fail every healthy
 * queue and report it as a dead server. The player's exit from the queue is
 * CANCEL, not a timeout.
 */
const WELCOME_TIMEOUT_MS = 5000;

/** localStorage key for the persisted foghorn variant — the same
 *  `hullcracker.*` family as the name/class/color keys. */
export const HORN_PREF_KEY = 'hullcracker.horn';

/**
 * The persisted foghorn variant (Story 4.5, amendment 52). Since Story 10.13
 * the catalog is Eric's ruling of 2026-11-11 (four selectable horns), and the
 * class bay's HORN row writes this key (`saveHornPref`); every join sends it.
 *
 * `sanitizeHornId` is fail-open, so a corrupt, stale, or absent key resolves to
 * the default horn rather than to an error; the server re-sanitizes the value
 * in `onJoin` regardless. The try/catch covers blocked/private-mode storage,
 * where `getItem` itself throws.
 */
export function loadHornPref(): HornId {
  try {
    return sanitizeHornId(localStorage.getItem(HORN_PREF_KEY));
  } catch {
    return sanitizeHornId(undefined);
  }
}

/** Persist the captain's horn (Story 10.13 — the class bay's HORN row). The id
 *  is sanitized on the way in as on the way out; blocked storage is a silent
 *  no-op (the pick then lives for this page only, through the open bay). */
export function saveHornPref(id: HornId): void {
  try {
    localStorage.setItem(HORN_PREF_KEY, sanitizeHornId(id));
  } catch {
    // private mode / blocked storage
  }
}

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

/**
 * Messages that can land BEFORE `bindRoom` attaches (Story 6.7).
 *
 * The fresh-page resume registers its real bindings only once the welcome has
 * resolved and the Game is built — but on a resume the server's `lastResults`
 * re-send is dispatched from the reconnection deferred's `.then`, which core
 * runs BEFORE it calls `onReconnect` (verified against @colyseus/core 0.18.13).
 * So a captain resuming into the results window receives `results` and THEN
 * `welcome`, and without this the re-send would land on no handler at all and
 * the final table would simply never open.
 *
 * The frame channel has needed nothing equivalent since it has always routed
 * through the mutable `FrameSink` — this is that same idea for a ONE-SHOT
 * message, which cannot rely on the next tick to say it again.
 */
export interface EarlyMessages {
  /** The last `MSG.results` seen before `bindRoom` attached, or null. */
  results: ResultsMsg | null;
  /** Set by bindRoom once the real binding owns the channel — from here this
   *  holder stops recording, so nothing can read a stale one-shot back. */
  bound: boolean;
}

export interface Connection {
  room: Room;
  welcome: WelcomeMsg;
  /** Every "f" frame flows through sink.handler — set by bindRoom(). */
  sink: FrameSink;
  /** Pre-bind one-shot capture — see EarlyMessages. */
  early: EarlyMessages;
}

/**
 * Client-only server health probe (Story 1.14) for the home's server icon — NOT a
 * new server endpoint (Eric ruling: probe the existing HTTP surface). Fires a
 * best-effort request at the Meta API's `/health` (Story 13.3, AC 18: the
 * program every door on the home leads to), through `metaFetch`, with a short
 * abort timeout. Resolves `true` if the origin answered at all (a CORS-
 * opaque `no-cors` response still resolves = reachable), `false` on any network
 * failure or timeout. Never throws — a rejected fetch is caught. Independent of
 * the actual matchmake attempt, which still governs CONNECTING / failure copy.
 */
export async function probeServer(timeoutMs = 4000): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    await metaFetch('/health', { method: 'GET', mode: 'no-cors', signal: ctrl.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * THE DEV DOOR'S GAME SERVER — the everyday Compose stack's own (compose.yml
 * publishes it on :2567). NOT a way into a match for a player: a browser
 * reaches a game server only through a seat the Meta API handed it, or by
 * resuming on the address that seat named. The same-host fallback and the
 * `VITE_WS_URL` override are deleted (Story 13.3, AC 18).
 *
 * The ONLY two things that read it:
 *   - `acquireArena`'s `?direct=1` join (DEV builds only);
 *   - the resume of a session that came in that way (it kept no address).
 * The server probe and the live counts ask the Meta API.
 */
export function wsEndpoint(): string {
  return 'ws://localhost:2567';
}

function waitForWelcome(room: Room): Promise<WelcomeMsg> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('timed out waiting for welcome')),
      WELCOME_TIMEOUT_MS,
    );
    room.onMessage(MSG.welcome, (msg: WelcomeMsg) => {
      clearTimeout(timer);
      resolve(msg);
    });
    room.onError((code, message) => {
      clearTimeout(timer);
      reject(new Error(`room error ${code}: ${message ?? ''}`));
    });
    // A socket close during the handshake would otherwise strand the player
    // on a black screen until the timeout: bindRoom only attaches its onLeave
    // after the welcome resolves. Reject immediately instead. (Harmless once
    // settled — the signal keeps this listener, but the promise is done.)
    room.onLeave((code) => {
      clearTimeout(timer);
      reject(new Error(`connection closed during welcome handshake (code ${code})`));
    });
  });
}

/** The join options. Sent at the QUEUE door (Story 6.1) — the Meta API's, since
 *  Story 13.3 — which runs both the `pv` gate and the sanitizers: a seated
 *  captain never passes a game server's own join gate.
 *
 *  `shift` is THE SEAT'S SHIFT (Story 10.4 — the pick that replaced the seat's
 *  gun): the captain's pick, frozen at queue and re-sanitized server-side
 *  exactly as `cls` is (`sanitizeShiftId`). Chosen on the class-select SPECIAL
 *  row, stored under `hullcracker.shift` (ui/home.ts) and threaded here through
 *  `startGame` → `connect(…, shift)`. Always SENT, never omitted. No `gun` and
 *  no color preference ride the join any more (R6: the hue wheel is gone). The
 *  consumable `kit` left the join with the kit (Story 10.5, 2026-11-05,
 *  epic-10 amendment 11). */
export function joinOptions(
  name?: string,
  cls?: string,
  shift: ShiftId = DEFAULT_SHIFT,
): Record<string, unknown> {
  // `pv` is the join-time protocol gate: the door rejects a missing or
  // mismatched PROTOCOL_VERSION with a "version mismatch" refusal that
  // startGame() surfaces on the menu status line. Reconnects bypass the door,
  // so they are never re-gated.
  const opts: {
    pv: number;
    name?: string;
    cls?: string;
    horn?: string;
    shift: ShiftId;
  } = { pv: PROTOCOL_VERSION, shift };
  if (name) opts.name = name;
  if (cls) opts.cls = cls;
  // Story 4.5: the equipped foghorn variant, alongside cls. Always
  // forwarded (loadHornPref never returns undefined) and re-sanitized server-
  // side in onJoin exactly as `cls` is.
  opts.horn = loadHornPref();
  return opts;
}

/** Did `connect()` reject because the player pressed CANCEL? (Not a failure.) */
export function isQueueCancelled(err: unknown): boolean {
  return err instanceof QueueError && err.cancelled;
}

/** `?direct=1` in the URL — the dev-only queue bypass. See acquireArena. */
function directArenaRequested(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('direct') === '1';
  } catch {
    return false; // no window/location (tests, SSR) — never bypass
  }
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
 * Get the ARENA room: normally by queueing for a seat, but on a dev build with
 * `?direct=1` by joining the arena straight.
 *
 * The escape exists because, with bot fill off (Story 10.11), the queue needs
 * CONFIG.match.minHumans captains before it forms anything, so a lone developer
 * would otherwise sit below the arm minimum forever with no ocean at all (with
 * bot fill on a lone captain waits out the hold instead) — the pre-6.1 solo ready room (sail around,
 * weapons safe) was the fastest way to evaluate feel and this keeps it. A room
 * entered this way is NOT the frozen start line: the server only boards rooms
 * the queue created (they carry expectedCaptains), so a direct join behaves
 * exactly as it did before Story 6.1.
 *
 * Two independent locks keep it out of production: `import.meta.env.DEV` strips
 * the branch from the bundle (NFR17), and the server refuses the direct door
 * unless HC_DEV_OPTIONS=1, which only `npm run dev` sets.
 */
async function acquireArena(opts: Record<string, unknown>, hooks: ConnectHooks): Promise<Room> {
  if (import.meta.env.DEV && directArenaRequested()) {
    saveResumeAddress(undefined); // a direct join holds no seat: the dev door's address applies
    return await new Client(wsEndpoint()).joinOrCreate('arena', opts);
  }
  // STAGE 1 — the queue, in the Meta API (net/queue.ts). A failure to JOIN it
  // is a real "can't reach the server" failure and keeps the generic status
  // copy; everything AFTER the join succeeds is a QueueError instead (see
  // connectErrorStatus). The wait ends with the seat pushed down the stream —
  // nothing is left open behind it.
  const seat = await waitForSeat(SEAT_DOOR.queue, opts, hooks);
  // STAGE 2 — the arena, entered through the seat.
  return await boardSeat(seat);
}

/**
 * SOLO VS AI (Story 6.5) — the queue-free door, through the Meta API since
 * Story 13.3: "the same path with one captain".
 *
 * `POST /play/solo` carries the join options (`pv` included — the protocol gate
 * runs at the Meta API's door). It answers a ticket, and the seat — a fresh,
 * private, locked arena of one on a game server with room — comes down the
 * queue's stream under it, at once when a server has room and whenever one
 * does when none has (epic-13 amendment 15 c). The seat names the game server,
 * so the `Client` that consumes it is built for THAT address.
 *
 * It is handed NO queue hooks: no window opens and there is nothing to cancel
 * out of, which keeps a queue-wait readout structurally unreachable on this
 * path rather than merely unlikely. The player goes CONNECTING… → the ocean,
 * for as long as the wait takes (amendment 16). And a failure reads as a failed
 * solo always has — the plain connection line, never the queue's: a
 * QueueError from the wait is re-thrown as an ordinary Error.
 */
async function soloArena(opts: Record<string, unknown>): Promise<Room> {
  let seat: LinkSeat;
  try {
    seat = await waitForSeat(SEAT_DOOR.solo, opts, {});
  } catch (err) {
    throw err instanceof QueueError ? new Error(`solo: ${err.message}`) : err;
  }
  return await boardSeat(seat);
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
  // This is the ARENA room's policy only. The queue is no room at all since
  // Story 13.3: its stream has its own, much shorter reconnect (net/queue.ts).
  room.reconnection.enabled = true;
  room.reconnection.maxRetries = RECONNECT_MAX_RETRIES;
  const sink: FrameSink = { handler: () => undefined };
  const early: EarlyMessages = { results: null, bound: false };
  const persistToken = tokenPersister(room);
  persistToken(); // the join's own token, before a single frame has landed
  // The resume ack, one microtask after the SDK rotates the token (see
  // tokenPersister). The handler body is a BARE SCHEDULE and nothing else: it
  // runs inside the SDK's JOIN_ROOM handler, where a throw would abort the ack
  // before it is even sent back.
  room.onReconnect(() => queueMicrotask(persistToken));
  room.onMessage(MSG.frame, (f: FrameMsg) => {
    persistToken();
    sink.handler(f);
  });
  // The one-shot `results` re-send can outrun bindRoom on a resume — see
  // EarlyMessages. Harmless on the ordinary join path (nothing arrives before
  // the binding, and the holder stops recording the moment it attaches).
  room.onMessage(MSG.results, (msg: ResultsMsg) => {
    if (!early.bound) early.results = msg;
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
 */
export async function arenaFromSeat(seat: LinkSeat): Promise<Connection> {
  const room = await boardSeat(seat);
  const { sink, early } = outfitArena(room);
  return await settleArena(room, sink, early);
}

/**
 * Finish a connection: await the welcome, or tear the half-open room down.
 *
 * The token is cleared on failure by the same rule that governs every other
 * failure in this story — a token we could not turn into a live session must
 * never be tried again on the next reload.
 */
async function settleArena(room: Room, sink: FrameSink, early: EarlyMessages): Promise<Connection> {
  try {
    const welcome = await waitForWelcome(room);
    return { room, welcome, sink, early };
  } catch (err) {
    // Welcome timed out or the room errored — we already joined, so leave to
    // avoid stranding an occupied room slot the client never uses. Best
    // effort: swallow any leave() failure and rethrow the original error.
    clearResumeToken();
    void room.leave().catch(() => undefined);
    throw err;
  }
}

/**
 * `solo: true` (Story 6.5) takes the queue-free door — see `soloArena`.
 * Everything after the room is acquired is identical for both modes: the same
 * arena room, the same welcome handshake, the same reconnect policy.
 */
export async function connect(
  name?: string,
  cls?: string,
  hooks: ConnectHooks = {},
  solo = false,
  shift: ShiftId = DEFAULT_SHIFT,
): Promise<Connection> {
  const opts = joinOptions(name, cls, shift);
  // Everything below this line is the pre-6.1 flow byte for byte: `room` is the
  // ARENA room, so bindRoom/buildGame see exactly what they always did.
  const room = solo ? await soloArena(opts) : await acquireArena(opts, hooks);
  const { sink, early } = outfitArena(room);
  return await settleArena(room, sink, early);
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
 * already-settled `waitForWelcome` promise (a `clearTimeout` on a dead timer and
 * a `resolve()` on a settled promise: two no-ops).
 */
export async function resumeConnection(): Promise<Connection | null> {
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
    room = await client.reconnect(token);
  } catch (err) {
    clearResumeToken();
    throw err;
  }
  // Registered synchronously in this continuation, so no message the server
  // sends after the JOIN_ROOM ack (the `results` re-send included) can outrun
  // the handlers — a socket message is a fresh macrotask, and this is still the
  // microtask that the reconnect promise resolved into.
  const { sink, early } = outfitArena(room);
  return await settleArena(room, sink, early);
}

/**
 * The home notice for a resume that could not land (Story 6.7).
 *
 * The two-part `<STATE> — <REMEDY>` grammar every other denied/info line on this
 * surface already uses (`VERSION MISMATCH — PLEASE REFRESH THE PAGE`, `QUEUE
 * CLOSED — PLEASE TRY AGAIN`), and it goes out on the line EXPERIENCE.md already
 * names for exactly this: *"failed connection surfaces on the home status line,
 * never a dead screen"*. `info`, not `denied` — an expired grace is an ordinary
 * outcome, not a rejection.
 */
export function resumeFailedStatus(): { text: string; tone: 'info' } {
  return { text: 'COULD NOT REJOIN YOUR MATCH — BACK IN PORT', tone: 'info' };
}

/**
 * Map a failed joinOrCreate into a menu status line. The server's join-time
 * `pv` gate rejects a stale bundle with `ServerError(AUTH_FAILED, …)`, which the
 * SDK preserves as a MatchMakeError carrying that exact CODE (525). Discriminate
 * primarily on the code so a clean refresh prompt shows only for a real version
 * rejection; an unrelated failure whose text merely contains "version" (a ws
 * protocol error, a proxy page) must NOT tell the player to refresh futilely.
 * The exact-phrase fallback covers only errors that carry no code (e.g. a
 * welcome timeout is a plain Error). Every other failure keeps the dev-friendly
 * "is the server running" hint rather than leaking a raw socket error.
 *
 * Story 6.1 adds the queue branch FIRST: once the queue has been joined the
 * server is demonstrably reachable, so a drop or error while pooled must stop
 * reading as ":2567 is down". A CANCEL comes through the same door (it rejects
 * `connect()`), and it is not a failure at all — the caller paints it quiet.
 */
export function connectErrorStatus(err: unknown): string {
  if (err instanceof QueueError) {
    // No cancelled branch: a CANCEL never reaches the status line any more
    // (Eric ruling 2026-08-18), so a copy string for it would be a dead knob.
    // The caller tests `isQueueCancelled` first and hands the line back to the
    // server register instead.
    return 'QUEUE CLOSED — PLEASE TRY AGAIN';
  }
  const code = (err as { code?: unknown } | null | undefined)?.code;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const isVersionGate = code === 525 || (code == null && /version mismatch/i.test(msg));
  if (isVersionGate) return 'VERSION MISMATCH — PLEASE REFRESH THE PAGE';
  return 'CONNECTION FAILED — IS THE SERVER RUNNING ON :2567?';
}

/**
 * Regenerate the server's map from the welcome. The server sends the exact
 * `playerCap` it sized the map against, so the client feeds it straight into
 * generateMap (no radius-formula inversion) for an identical island field.
 * Sanity-checked against welcome.mapRadius.
 */
export function mapFromWelcome(welcome: WelcomeMsg): GameMap {
  const map = generateMap(welcome.mapSeed, welcome.playerCap);
  if (Math.abs(map.radius - welcome.mapRadius) > 1e-6) {
    console.warn(
      `[net] regenerated map radius ${map.radius} != welcome mapRadius ${welcome.mapRadius}`,
    );
  }
  return map;
}
