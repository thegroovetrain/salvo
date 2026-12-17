// A PRIVATE LOBBY'S HTTP AND STREAM, SITE-SAFE (Story 13.5, spec R7). The Meta
// API half of `net/lobby.ts` without its `net/connection.ts` import, so the
// website's lobby page (`site/lobby/**`) can hold a lobby: create / join for a
// ticket, follow the ticket's pushed stream (states, then the seat), the
// controls as plain POSTs naming the ticket, and leave.
//
//   POST /lobby/create  join options               → { ticket, you }
//   POST /lobby/join    join options + code        → { ticket, you } | refusal
//   GET  /lobby/stream  (ticket in a header)       → state* · seat | failed | gone | removed
//   POST /lobby/ready | /seed | /bot/fill | /bot/add | /bot/tier | /remove | /start  → { applied }
//   POST /lobby/leave                              → { left }
//
// LOBBY_RULES is today's lobby numbers from `@salvo/shared/lobbyRules`, the
// import-free module `CONFIG.lobby` / `CONFIG.map.playerCap` read their values
// from — so the site bundle carries them without CONFIG.

import { LOBBY_EVENT, isLobbyTicket, type LobbyEnterResponse, type LobbyStateEvent, type SseEvent } from '@salvo/shared/metaApi';
import { LOBBY_RULES } from '@salvo/shared/lobbyRules';
import { MetaError, metaFetch, metaPost } from './meta.js';
import { META_STREAM, StreamOver, followStream } from './metaStream.js';
import { seatEventOf, type SeatWithBuild } from './queue.js';

/** Today's lobby numbers (cycle 167; Story 9.8's player cap). */
export { LOBBY_RULES };

/** A captain's way into a lobby: the ticket that names them, and their public id. */
export interface LobbyEntry {
  ticket: string;
  you: string;
}

/** A pushed state as it came off the wire: every field may be missing. */
export type LobbyStateLike = Partial<Omit<LobbyStateEvent, 'players' | 'phase' | 'bots'>> & {
  phase?: string;
  players?: ReadonlyArray<{ id?: string; name?: string; ready?: boolean; slot?: number; cls?: string }>;
  bots?: ReadonlyArray<{ id?: string; slot?: number; tier?: string }>;
};

/** Board a lobby through one of its two doors. A refusal throws a `MetaError`
 *  whose message is the response's `error` verbatim (a join's NO SUCH LOBBY /
 *  LOBBY FULL / MATCH STARTED among them). */
async function enter(path: string, body: Record<string, unknown>): Promise<LobbyEntry> {
  const res = (await metaPost(path, body)) as Partial<LobbyEnterResponse> | undefined;
  if (!isLobbyTicket(res?.ticket)) throw new MetaError('the lobby returned no ticket');
  return { ticket: res.ticket, you: typeof res.you === 'string' ? res.you : '' };
}

/** CREATE: a fresh lobby with this captain as its host. */
export function createLobbyTicket(opts: Record<string, unknown>): Promise<LobbyEntry> {
  return enter('/lobby/create', opts);
}

/** JOIN by code (already normalized by the caller). */
export function joinLobbyTicket(code: string, opts: Record<string, unknown>): Promise<LobbyEntry> {
  return enter('/lobby/join', { ...opts, code });
}

/** How a followed lobby ended without a seat: `failed` (the match could not be
 *  formed; `error` its words), `over` (gone, unknown ticket, aborted — a
 *  definitive end), `removed` (the host removed this captain; this browser
 *  cannot come back while the lobby lives) or `lost` (a dropped transport that
 *  could not be got back: the Meta API may still hold the berth, so whoever
 *  gives it up leaves it). */
export type LobbyEndKind = 'failed' | 'over' | 'removed' | 'lost';

export class LobbyEnded extends Error {
  readonly kind: LobbyEndKind;
  readonly error: string;
  constructor(kind: LobbyEndKind, error = '') {
    super(error === '' ? `lobby ${kind}` : error);
    this.name = 'LobbyEnded';
    this.kind = kind;
    this.error = error;
  }
}

function parseBag(data: string): Record<string, unknown> | undefined {
  try {
    const v: unknown = JSON.parse(data);
    return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function lobbyEvent(e: SseEvent, onState: (state: LobbyStateLike) => void): SeatWithBuild | undefined {
  if (e.event === LOBBY_EVENT.state) {
    const state = parseBag(e.data);
    if (state !== undefined) onState(state as LobbyStateLike);
    return undefined;
  }
  if (e.event === LOBBY_EVENT.seat) {
    const got = seatEventOf(e.data);
    if (got === null) throw new LobbyEnded('failed');
    return got;
  }
  if (e.event === LOBBY_EVENT.failed) {
    const error = parseBag(e.data)?.error;
    throw new LobbyEnded('failed', typeof error === 'string' ? error : '');
  }
  if (e.event === LOBBY_EVENT.gone) throw new LobbyEnded('over');
  if (e.event === LOBBY_EVENT.removed) throw new LobbyEnded('removed');
  return undefined;
}

/** Follow the lobby under `ticket`: every state to `onState`, resolving the
 *  seat. Rejects with `LobbyEnded` for every other end. */
export async function followLobby(ticket: string, signal: AbortSignal, onState: (state: LobbyStateLike) => void): Promise<SeatWithBuild> {
  try {
    return await followStream({ path: '/lobby/stream', ticket, signal, onEvent: (e) => lobbyEvent(e, onState), giveUpAfter: META_STREAM.outlastGrace });
  } catch (err) {
    if (err instanceof LobbyEnded) throw err;
    throw new LobbyEnded(err instanceof StreamOver && err.kind === 'lost' ? 'lost' : 'over');
  }
}

/** One control as the captain under `ticket` (`/lobby/ready` …). Resolves
 *  whether the lobby applied it; a control that cannot be delivered is false. */
export async function lobbyControl(path: string, ticket: string, body: Record<string, unknown>): Promise<boolean> {
  try {
    const res = (await metaPost(path, { ticket, ...body })) as { applied?: unknown } | undefined;
    return res?.applied === true;
  } catch {
    return false;
  }
}

/** Leave the lobby under `ticket`. Best effort (and sent so it survives the
 *  page going away); a failure is ignored — the ticket lapses in the grace. */
export function leaveLobbyTicket(ticket: string): void {
  void metaFetch('/lobby/leave', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ticket }),
    keepalive: true,
  }).catch(() => undefined);
}

/** What the code field holds: uppercased, A–Z only, at most `codeLength`. A
 *  paste longer than a code keeps its TAIL (a pasted "CODE ABCDEF" carries its
 *  prefix in front); typing past a full field keeps what was there. */
export function normalizeCode(raw: string, previous = ''): string {
  const letters = raw.toUpperCase().replace(/[^A-Z]/g, '');
  const n = LOBBY_RULES.codeLength;
  if (letters.length <= n) return letters;
  if (previous.length === n && letters.startsWith(previous)) return previous;
  return letters.slice(letters.length - n);
}

/** Exactly `codeLength` letters A–Z — the only shape worth a request. */
export function isWellFormedCode(code: string): boolean {
  return code.length === LOBBY_RULES.codeLength && /^[A-Z]+$/.test(code);
}

/** The lobby code an address names (`/lobby/KRAKEN`, any case), or ''. */
export function codeFromPath(pathname: string): string {
  const m = /^\/lobby\/([^/]+)\/?$/.exec(pathname);
  if (m === null) return '';
  let raw = m[1];
  try {
    raw = decodeURIComponent(raw);
  } catch {
    // keep it raw
  }
  const code = normalizeCode(raw);
  return isWellFormedCode(code) && code === raw.toUpperCase() ? code : '';
}

/** The seed text as sent: trimmed and capped (the server re-applies both). */
export function clampSeedText(raw: string): string {
  return raw.trim().slice(0, LOBBY_RULES.seedTextMax);
}

/** Turns successive `countdownEndT` values into this browser's deadlines,
 *  anchored at arrival and clamped to the countdown's length (net/lobby.ts's
 *  rule: a skewed clock never stretches the readout). */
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
      anchored = t + Math.min(Math.max(endT - t, 0), LOBBY_RULES.countdownMs);
    }
    return anchored;
  };
}

