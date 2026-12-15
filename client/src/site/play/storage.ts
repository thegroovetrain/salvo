// WHAT THE PLAY FLOW KEEPS (Story 13.5, R5/R10/R11; epic-13 amendment 38 b).
// Every read is validated and fails closed (a malformed or missing entry is
// "nothing stored"); every write and clear swallows blocked storage.
//
// sessionStorage (per tab) — the mount contract's keys (`PLAY_STORAGE`):
//   queue     { tickets, picks, startedAt }  the running queue (R5)
//   lobby     { code, ticket }               the lobby berth (R5)
//   requeue   QueuePick[]                    the game's collapse hand-back (R11)
//   returnTo  string                         the remembered page (R10)
// and the site's own:
//   lobbyFrom    { code }           the lobby was reached from a site page (Leave
//                                   goes back; else the front page — row 27)
//   inviteFailed { code, error }    a dead invite's answer, for the front page's
//                                   Play dialog (38 b)
//   waitStart    number             when the wait of the last queue that got a
//                                   seat began: a hand-back's queue counts on
//                                   from it (amendment 39 m)
// and the loader's: `playFailed` (today's words: the game could not load or the
// seat could not be used), for the Play dialog's Let's go line (38 a).
// localStorage — the Play dialog's last pick (row 15), and this browser's
// random lobby id (`LOBBY_BROWSER_KEY`: what a host's removal bans, Eric
// 2026-12-14; sent on every lobby create and join, never anywhere else).

import { BOT_DIFFICULTIES, DEFAULT_BOT_DIFFICULTY, isBotDifficulty, type BotDifficulty } from '@salvo/shared/metaApi';
import { PLAY_STORAGE, type QueuePick } from '../../play/mountContract.js';

/** The site's own sessionStorage keys. */
export const SITE_PLAY_STORAGE = {
  lobbyFrom: 'hullcracker.lobbyFrom',
  inviteFailed: 'hullcracker.inviteFailed',
  waitStart: 'hullcracker.queueWaitStart',
} as const;

/** The Play dialog's last pick (localStorage). */
export const LAST_PICK_KEY = 'hullcracker.playPick';

/** This browser's random lobby id (localStorage). */
export const LOBBY_BROWSER_KEY = 'hullcracker.lobbyBrowser';

export type QueueKind = QueuePick['kind'];
export type QueueSize = QueuePick['size'];

export const QUEUE_KINDS: readonly QueueKind[] = ['casual', 'vsai'];
/** The sizes each kind has today (only the sizes that exist; Solo). */
export const KIND_SIZES: Readonly<Record<QueueKind, readonly QueueSize[]>> = { casual: ['solo'], vsai: ['solo'] };
/** The bots' tiers the Vs AI kind offers (Easy · Normal · Hard). */
export const DIFFICULTIES: readonly BotDifficulty[] = BOT_DIFFICULTIES;
export type { BotDifficulty };

export interface StoredQueue {
  tickets: string[];
  picks: QueuePick[];
  startedAt: number;
}

export interface StoredLobby {
  code: string;
  ticket: string;
}

export interface InviteFailure {
  code: string;
  error: string;
}

/** The dialog's pick: one kind, its ticked sizes, and the Vs AI bots' tier
 *  (kept whatever the kind: switching kind never changes it). */
export interface PlayPick {
  kind: QueueKind;
  sizes: QueueSize[];
  difficulty: BotDifficulty;
}

/** Casual · Solo, Normal: the first time (row 15). */
export const FIRST_PICK: PlayPick = { kind: 'casual', sizes: ['solo'], difficulty: DEFAULT_BOT_DIFFICULTY };

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function session(): Store | null {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}

function local(): Store | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

function readJson(store: Store | null, key: string): unknown {
  try {
    const raw = store?.getItem(key) ?? null;
    return raw === null ? undefined : (JSON.parse(raw) as unknown);
  } catch {
    return undefined;
  }
}

function writeJson(store: Store | null, key: string, value: unknown): void {
  try {
    store?.setItem(key, JSON.stringify(value));
  } catch {
    // blocked storage: the flow still runs for this page
  }
}

function remove(store: Store | null, key: string): void {
  try {
    store?.removeItem(key);
  } catch {
    // blocked storage
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v !== '';
}

/** A queue pick as the contract shapes it: a kind + size that exist. The
 *  difficulty never fails a pick (a stray or missing one is dropped by the
 *  copy, review E7: one odd field never throws a whole stored list away). */
export function isQueuePick(v: unknown): v is QueuePick {
  if (!isRecord(v)) return false;
  const kind = v.kind as QueueKind;
  return QUEUE_KINDS.includes(kind) && KIND_SIZES[kind].includes(v.size as QueueSize);
}

/** A copy of a valid pick with exactly the contract's fields: the tier kept
 *  only on a Vs AI pick that carries a real one. */
function queuePickCopy(p: QueuePick): QueuePick {
  return p.kind === 'vsai' && isBotDifficulty(p.difficulty) ? { kind: p.kind, size: p.size, difficulty: p.difficulty } : { kind: p.kind, size: p.size };
}

function picksOf(v: unknown): QueuePick[] | null {
  if (!Array.isArray(v) || v.length === 0 || !v.every(isQueuePick)) return null;
  return v.map(queuePickCopy);
}

// --- the running queue -----------------------------------------------------------

/** The stored tickets: one per pick, each once (R6) — anything else is not a
 *  queue this site stored. */
function ticketsFor(v: unknown, picks: number): string[] | null {
  if (!Array.isArray(v) || v.length !== picks || !v.every(isNonEmptyString)) return null;
  return new Set(v).size === v.length ? [...v] : null;
}

export function loadQueue(): StoredQueue | null {
  const v = readJson(session(), PLAY_STORAGE.queue);
  if (!isRecord(v)) return null;
  const picks = picksOf(v.picks);
  const tickets = picks === null ? null : ticketsFor(v.tickets, picks.length);
  const startedAt = typeof v.startedAt === 'number' && Number.isFinite(v.startedAt) ? v.startedAt : null;
  if (picks === null || tickets === null || startedAt === null) return null;
  return { tickets, picks, startedAt };
}

export function saveQueue(q: StoredQueue): void {
  writeJson(session(), PLAY_STORAGE.queue, q);
}

export function clearQueue(): void {
  remove(session(), PLAY_STORAGE.queue);
}

// --- the lobby berth ---------------------------------------------------------------

export function loadLobby(): StoredLobby | null {
  const v = readJson(session(), PLAY_STORAGE.lobby);
  if (!isRecord(v) || !isNonEmptyString(v.code) || !isNonEmptyString(v.ticket)) return null;
  return { code: v.code, ticket: v.ticket };
}

export function saveLobby(l: StoredLobby): void {
  writeJson(session(), PLAY_STORAGE.lobby, l);
}

export function clearLobby(): void {
  remove(session(), PLAY_STORAGE.lobby);
}

/** The lobby `code` was reached from a site page (the dialog's Create / Join). */
export function markLobbyFrom(code: string): void {
  writeJson(session(), SITE_PLAY_STORAGE.lobbyFrom, { code });
}

/** Whether the lobby `code` was reached from a site page. */
export function cameFromSite(code: string): boolean {
  const v = readJson(session(), SITE_PLAY_STORAGE.lobbyFrom);
  return isRecord(v) && v.code === code;
}

export function clearLobbyFrom(): void {
  remove(session(), SITE_PLAY_STORAGE.lobbyFrom);
}

// --- hand-backs ---------------------------------------------------------------------

/** R11: take the game's collapse requeue (the queues it was in), clearing it. */
export function takeRequeue(): QueuePick[] | null {
  const picks = picksOf(readJson(session(), PLAY_STORAGE.requeue));
  remove(session(), PLAY_STORAGE.requeue);
  return picks;
}

/** Amendment 39 m: a queue got its seat — keep when its wait began (ms, this
 *  tab's clock), for the queue a collapse hand-back re-joins. */
export function saveWaitStart(startedAt: number): void {
  writeJson(session(), SITE_PLAY_STORAGE.waitStart, startedAt);
}

/** Amendment 39 m: take the wait start the last seat kept, clearing it. */
export function takeWaitStart(): number | null {
  const v = readJson(session(), SITE_PLAY_STORAGE.waitStart);
  remove(session(), SITE_PLAY_STORAGE.waitStart);
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** R10: the remembered page for the way out of a match. */
export function saveReturnTo(path: string): void {
  try {
    session()?.setItem(PLAY_STORAGE.returnTo, path);
  } catch {
    // blocked storage: the game falls back to the front page
  }
}

/** 38 a: take the loader's "could not play" words (`PLAY_STORAGE.playFailed`,
 *  plain words), clearing them. */
export function takePlayFailure(): string | null {
  let words: string | null = null;
  try {
    words = session()?.getItem(PLAY_STORAGE.playFailed) ?? null;
  } catch {
    // blocked storage
  }
  remove(session(), PLAY_STORAGE.playFailed);
  return words === null || words === '' ? null : words;
}

/** 38 b: hand a dead invite's answer to the front page's Play dialog. */
export function saveInviteFailure(f: InviteFailure): void {
  writeJson(session(), SITE_PLAY_STORAGE.inviteFailed, f);
}

/** 38 b: take a dead invite's answer, clearing it. */
export function takeInviteFailure(): InviteFailure | null {
  const v = readJson(session(), SITE_PLAY_STORAGE.inviteFailed);
  remove(session(), SITE_PLAY_STORAGE.inviteFailed);
  if (!isRecord(v) || typeof v.code !== 'string' || typeof v.error !== 'string') return null;
  return { code: v.code, error: v.error };
}

// --- the dialog's last pick -----------------------------------------------------------

/** The last pick, or Casual · Solo · Normal (the first time, or a pick that
 *  no longer exists). Sizes keep only those the kind has; none left → its
 *  first. A pick stored before tiers (or with an unknown one) gets Normal. */
export function loadLastPick(): PlayPick {
  const v = readJson(local(), LAST_PICK_KEY);
  if (!isRecord(v) || !QUEUE_KINDS.includes(v.kind as QueueKind)) return { ...FIRST_PICK, sizes: [...FIRST_PICK.sizes] };
  const kind = v.kind as QueueKind;
  const have = KIND_SIZES[kind];
  const sizes = Array.isArray(v.sizes) ? have.filter((s) => (v.sizes as unknown[]).includes(s)) : [];
  const difficulty = isBotDifficulty(v.difficulty) ? v.difficulty : DEFAULT_BOT_DIFFICULTY;
  return { kind, sizes: sizes.length > 0 ? sizes : [have[0]], difficulty };
}

export function saveLastPick(p: PlayPick): void {
  writeJson(local(), LAST_PICK_KEY, p);
}

/** The queues a pick joins: one per ticked size (R6); a Vs AI one carries
 *  the bots' tier (so a requeue re-joins with it), a Casual one none. */
export function picksFor(p: PlayPick): QueuePick[] {
  return p.sizes.map((size) => (p.kind === 'vsai' ? { kind: p.kind, size, difficulty: p.difficulty } : { kind: p.kind, size }));
}

// --- this browser's lobby id -----------------------------------------------------------

/** 16 random bytes as base64url: 22 characters. */
const BROWSER_ID_BYTES = 16;
const BROWSER_ID_SHAPE = /^[A-Za-z0-9_-]{22,}$/;

/** The id for this page's life when localStorage is blocked or broken. */
let sessionBrowserId: string | null = null;

function newBrowserId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(BROWSER_ID_BYTES));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** This browser's random lobby id: made once and kept in localStorage; when
 *  storage fails, one in-memory id for this page's life. */
export function lobbyBrowserId(): string {
  const store = local();
  let kept: string | null = null;
  try {
    kept = store?.getItem(LOBBY_BROWSER_KEY) ?? null;
  } catch {
    // blocked storage: the in-memory id below
  }
  if (kept !== null && BROWSER_ID_SHAPE.test(kept)) return kept;
  const id = sessionBrowserId ?? newBrowserId();
  sessionBrowserId = id;
  try {
    store?.setItem(LOBBY_BROWSER_KEY, id);
  } catch {
    // blocked storage: this page keeps the in-memory id
  }
  return id;
}

/** A lobby create / join body: the join options and this browser's id. */
export function withLobbyBrowser(opts: Record<string, unknown>): Record<string, unknown> {
  return { ...opts, browser: lobbyBrowserId() };
}
