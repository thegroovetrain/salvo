// PRIVATE LOBBIES (cycle 167, Eric rulings 2026-10-02) — the third door's net
// layer. It is the queue's two-stage join with a different stage 1, and since
// Story 13.3 that stage lives in the META API (epic-13 amendment 13: pushed,
// not polled):
//
//   STAGE 1 — the lobby. CREATE is `POST /lobby/create` with the join options
//   (a fresh lobby, its creator the host). JOIN is `POST /lobby/join` with the
//   typed 6-letter code beside them — one request that either boards the
//   captain or answers with the refusal to show. Either way the answer is a
//   TICKET (who this captain is to the lobby), and the captain then holds ONE
//   pushed stream (`GET /lobby/stream`, the ticket in a header) on which the Meta API sends the
//   lobby's whole state every time it changes and, when the match forms, their
//   seat. Every control (ready, seed, bot fill, start, leave) is a plain POST
//   naming the ticket.
//
//   STAGE 2 — unchanged. The seat is the SAME kind the queue hands out and
//   `arenaFromSeat` (net/connection.ts) runs the queue's stage 2 byte for byte:
//   board the game server the seat names, outfit, welcome.
//
// ONE-WAY DATA FLOW. Each pushed state is folded into a plain `LobbyView` here
// and handed to `hooks.onLobby`; the UI (ui/lobbyModal.ts) paints views and
// calls the senders below, and never touches the network.
//
// A CAPTAIN IS ABOARD WHILE THEIR STREAM IS OPEN. A dropped stream is re-opened
// with the same ticket (net/metaStream.ts); one that cannot be got back ends
// the lobby for this captain the way a dropped lobby socket always has. A
// closed tab says goodbye on its way out, so the others see it leave at once.
//
// THE STARTS IN CLOCK IS ANCHORED AT ARRIVAL, CLAMPED. The state carries the
// countdown as an absolute server instant (epoch ms), and before the arena
// welcome this client has no server clock (the frame-driven `ServerClock` lives
// in the arena). The moment a NEW `countdownEndT` arrives we anchor `now +
// clamp(countdownEndT - now, 0, CONFIG.lobby.countdownMs)`: on a sane clock that
// is the true remainder — a late joiner who arrives 9 s into a forced count
// (which a join no longer cancels) sees 0:01, not 0:10 — and a badly-set
// laptop's skew can never stretch the readout past the full 10 s or below 0:00.
// The server owns the truth either way; this is a 10 s cosmetic readout.

import {
  CONFIG,
  DEFAULT_SHIFT,
  LOBBY_EVENT,
  LOBBY_REFUSAL,
  isLobbyRefusal,
  isLobbyTicket,
  type LinkSeat,
  type LobbyEnterResponse,
  type LobbyPhase,
  type LobbyRefusal,
  type LobbyStateEvent,
  type ShiftId,
  type SseEvent,
} from '@salvo/shared';
import { arenaFromSeat, connectErrorStatus, joinOptions, QueueError, type Connection } from './connection.js';
import { MetaError, isSeat, metaFetch, metaPost } from './meta.js';
import { followStream } from './metaStream.js';

// Eric's ruling-9 refusal copy — shown verbatim by the JOIN modal. The words
// themselves live in @salvo/shared (the Meta API says them).
export { isLobbyRefusal, type LobbyRefusal };

export interface LobbyCaptain {
  id: string;
  name: string;
  ready: boolean;
  /** The captain's STICKY server slot, 0..19 (Eric R2): slot i is row
   *  floor(i/2)+1, column i%2+1; a leaver's slot stays empty until the next
   *  joiner takes the first empty one — names never move once seated. */
  slot: number;
}

/** The plain, UI-facing fold of the lobby's pushed state. */
export interface LobbyView {
  code: string;
  hostId: string;
  /** This captain's own id among `players` (and against `hostId`). */
  mySessionId: string;
  seedText: string;
  botFill: boolean;
  /** The server's absolute instant (server clock); 0 = no countdown. */
  countdownEndT: number;
  /** The same deadline in THIS client's epoch (see the header), or null. */
  deadlineAt: number | null;
  /** The running countdown was armed by the host's START NOW (ready changes
   *  do not stop it). No copy of its own — the modal only reads it. */
  forced: boolean;
  /**
   * In join order. The lobby modal places each by its `slot`, never by its
   * index here; a state without slots falls back to this order.
   */
  players: LobbyCaptain[];
  phase: LobbyPhase;
}

export interface LobbyHooks {
  /** Every state change while aboard the lobby. */
  onLobby(view: LobbyView): void;
  /** The seat landed: the lobby is over and the arena handshake begins. */
  onSeat(): void;
  /** A refusal (`LobbyRefusal`) or the existing connect-failure copy. Terminal. */
  onError(reason: string): void;
  /** The player's own LEAVE completed. Terminal and quiet. */
  onLeft(): void;
}

/** The deploy identity — exactly what the queue door sends. */
export interface LobbyDeploy {
  name?: string;
  cls?: string;
  /** The seat's Shift pick (Story 10.4) — DEFAULT_SHIFT when absent. */
  shift?: ShiftId;
}

// --- pure helpers (tested) ---------------------------------------------------

/**
 * What the code field holds: uppercased, A–Z only, at most `codeLength`. When
 * more letters than that survive, the LAST `codeLength` are kept: a pasted
 * "CODE ABCDEF" carries its prefix in front, so the code is the tail.
 */
export function normalizeCode(raw: string): string {
  const letters = raw.toUpperCase().replace(/[^A-Z]/g, '');
  return letters.slice(Math.max(0, letters.length - CONFIG.lobby.codeLength));
}

/** Exactly `codeLength` letters A–Z — the only shape worth a request. */
export function isWellFormedCode(code: string): boolean {
  return code.length === CONFIG.lobby.codeLength && /^[A-Z]+$/.test(code);
}

/** The seed text as sent: trimmed and capped (the server re-applies both). */
export function clampSeedText(raw: string): string {
  return raw.trim().slice(0, CONFIG.lobby.seedTextMax);
}

/** What a lobby that ended under the captain says: the queue door's copy. */
const LOBBY_CLOSED = (): string => connectErrorStatus(new QueueError('lobby closed'));

/** Turns successive `countdownEndT` values into client-epoch deadlines. */
export function makeDeadlineAnchor(now: () => number = Date.now): (endT: number) => number | null {
  let lastEnd = 0;
  let anchored: number | null = null;
  return (endT) => {
    if (!(endT > 0)) {
      lastEnd = 0;
      anchored = null;
    } else if (endT !== lastEnd) {
      lastEnd = endT;
      const t = now();
      anchored = t + Math.min(Math.max(endT - t, 0), CONFIG.lobby.countdownMs);
    }
    return anchored;
  };
}

/** A pushed state as it came off the wire: every field may be missing. */
export type LobbyStateLike = Partial<Omit<LobbyStateEvent, 'players' | 'phase'>> & {
  phase?: string;
  players?: ReadonlyArray<{ id?: string; name?: string; ready?: boolean; slot?: number }>;
};

function rosterOf(state: LobbyStateLike): LobbyCaptain[] {
  return (state.players ?? []).map((p, i) => ({ id: p.id ?? '', name: p.name ?? '', ready: p.ready === true, slot: p.slot ?? i }));
}

export function lobbyView(state: LobbyStateLike, deadlineAt: number | null): LobbyView {
  return {
    code: state.code ?? '',
    hostId: state.hostId ?? '',
    mySessionId: state.you ?? '',
    seedText: state.seedText ?? '',
    botFill: state.botFill === true,
    countdownEndT: state.countdownEndT ?? 0,
    deadlineAt,
    forced: state.forced === true,
    players: rosterOf(state),
    phase: state.phase === 'started' ? 'started' : 'open',
  };
}

// --- the session -------------------------------------------------------------

interface Session {
  ticket: string;
  /** Aborting it lets go of the stream. */
  ctrl: AbortController;
  /** Set by `leaveLobby`, so our own exit is not reported as a failure. */
  leaving: boolean;
  /** The controls already sent, in order: each POST waits for the one before,
   *  so two quick presses reach the lobby in the order they were made. */
  sends: Promise<unknown>;
}

/** The one live lobby, if any — the senders' target. */
let active: Session | null = null;

type Outcome = { seat: LinkSeat } | { left: true } | { error: string };

type Bag = Record<string, unknown>;

function parse(data: string): Bag | undefined {
  try {
    const v: unknown = JSON.parse(data);
    return typeof v === 'object' && v !== null ? (v as Bag) : undefined;
  } catch {
    return undefined;
  }
}

/** The lobby ended under the captain (the match could not form, or the lobby
 *  let them go). */
class LobbyOver extends Error {}

/**
 * One event off the stream: a state goes to the hook; a seat is returned; a
 * `failed` or `gone` ends the lobby. Anything else is ignored.
 */
function handleEvent(e: SseEvent, s: Session, hooks: LobbyHooks, anchor: (endT: number) => number | null): LinkSeat | undefined {
  const data = parse(e.data);
  if (e.event === LOBBY_EVENT.state) {
    const state = data as LobbyStateLike | undefined;
    if (state !== undefined && !s.leaving) hooks.onLobby(lobbyView(state, anchor(state.countdownEndT ?? 0)));
    return undefined;
  }
  if (e.event === LOBBY_EVENT.seat) {
    if (!isSeat(data?.seat)) throw new LobbyOver('the seat could not be read');
    return data.seat;
  }
  if (e.event === LOBBY_EVENT.failed || e.event === LOBBY_EVENT.gone) throw new LobbyOver(e.event);
  return undefined;
}

/**
 * Sit in the lobby until it ends: the seat, the player's LEAVE, or a failure.
 * Views stop flowing the moment any of those lands.
 */
async function sitInLobby(s: Session, hooks: LobbyHooks): Promise<Outcome> {
  const anchor = makeDeadlineAnchor();
  try {
    const seat = await followStream<LinkSeat>({
      path: '/lobby/stream',
      ticket: s.ticket,
      signal: s.ctrl.signal,
      onEvent: (e) => handleEvent(e, s, hooks, anchor),
    });
    return s.leaving ? { left: true } : { seat };
  } catch {
    return s.leaving ? { left: true } : { error: LOBBY_CLOSED() };
  }
}

/** Tell the Meta API this captain is no longer aboard. Best effort (and sent
 *  so it survives the page going away): if it never arrives, the closed stream
 *  drops them after the grace anyway. */
function tellLeave(ticket: string): void {
  void metaFetch('/lobby/leave', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ticket }),
    keepalive: true,
  }).catch(() => undefined);
}

/** Stage 2 off the seat; any failure is reported and settles null. */
async function boardArena(seat: LinkSeat, hooks: LobbyHooks): Promise<Connection | null> {
  try {
    return await arenaFromSeat(seat);
  } catch (err) {
    console.error('[net] private arena handshake failed', err);
    hooks.onError(connectErrorStatus(err));
    return null;
  }
}

/** Run one lobby from the ticket to its end. */
async function runLobby(ticket: string, hooks: LobbyHooks): Promise<Connection | null> {
  const s: Session = { ticket, ctrl: new AbortController(), leaving: false, sends: Promise.resolve() };
  active = s;
  // A tab that closes leaves the lobby at once, as its socket closing did.
  const onPageHide = (): void => tellLeave(ticket);
  globalThis.addEventListener?.('pagehide', onPageHide);
  const outcome = await sitInLobby(s, hooks);
  globalThis.removeEventListener?.('pagehide', onPageHide);
  if (active === s) active = null;
  if ('left' in outcome) {
    hooks.onLeft();
    return null;
  }
  if ('error' in outcome) {
    tellLeave(ticket);
    hooks.onError(outcome.error);
    return null;
  }
  hooks.onSeat();
  return await boardArena(outcome.seat, hooks);
}

function optionsFor(deploy: LobbyDeploy): Record<string, unknown> {
  return joinOptions(deploy.name || undefined, deploy.cls, deploy.shift ?? DEFAULT_SHIFT);
}

/** Board a lobby through one of its two doors; resolves the captain's ticket. */
async function enter(path: string, body: Record<string, unknown>): Promise<string> {
  const ticket = ((await metaPost(path, body)) as Partial<LobbyEnterResponse> | undefined)?.ticket;
  if (!isLobbyTicket(ticket)) throw new MetaError('the lobby returned no ticket');
  return ticket;
}

/**
 * CREATE. Resolves the arena `Connection` once the welcome lands, or NULL when
 * the lobby ended any other way — the hooks have already said why.
 */
export async function createLobby(deploy: LobbyDeploy, hooks: LobbyHooks): Promise<Connection | null> {
  let ticket: string;
  try {
    ticket = await enter('/lobby/create', optionsFor(deploy));
  } catch (err) {
    console.error('[net] lobby create failed', err);
    hooks.onError(connectErrorStatus(err));
    return null;
  }
  return await runLobby(ticket, hooks);
}

/** The refusal a failed join carries, or null when it failed some other way. */
function joinRefusal(err: unknown): LobbyRefusal | null {
  return err instanceof MetaError && isLobbyRefusal(err.message) ? err.message : null;
}

/**
 * JOIN. `code` is normalized here too (any case, stray characters dropped); a
 * code that is not exactly six letters is refused locally as NO SUCH LOBBY
 * without a request.
 */
export async function joinLobby(
  rawCode: string,
  deploy: LobbyDeploy,
  hooks: LobbyHooks,
): Promise<Connection | null> {
  const code = normalizeCode(rawCode);
  if (!isWellFormedCode(code)) {
    hooks.onError(LOBBY_REFUSAL.none);
    return null;
  }
  let ticket: string;
  try {
    ticket = await enter('/lobby/join', { ...optionsFor(deploy), code });
  } catch (err) {
    const refusal = joinRefusal(err);
    if (refusal === null) console.error('[net] lobby join failed', err);
    hooks.onError(refusal ?? connectErrorStatus(err));
    return null;
  }
  return await runLobby(ticket, hooks);
}

// --- senders (the modal's only way to talk to the lobby) ---------------------

/** POST one control as the live lobby's captain, after every control before
 *  it. A control that cannot be delivered is dropped, as on a dead socket. */
function send(path: string, body: Record<string, unknown>): void {
  const s = active;
  if (s === null) return;
  s.sends = s.sends.then(() => metaPost(path, { ticket: s.ticket, ...body })).catch(() => undefined);
}

export function sendReady(ready: boolean): void {
  send('/lobby/ready', { ready });
}

export function sendSeed(text: string): void {
  send('/lobby/seed', { text: clampSeedText(text) });
}

export function sendBotFill(on: boolean): void {
  send('/lobby/botfill', { on });
}

export function sendStart(): void {
  send('/lobby/start', {});
}

/** LEAVE: let go of the stream and tell the lobby; the session settles through
 *  `hooks.onLeft` at once, whether or not the goodbye is ever answered. */
export function leaveLobby(): void {
  const s = active;
  if (s === null) return;
  s.leaving = true;
  active = null;
  s.ctrl.abort();
  tellLeave(s.ticket);
}

/** Is a lobby live? (main.ts / tests.) */
export function lobbyActive(): boolean {
  return active !== null;
}
