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
// localStorage — the Play dialog's last pick (row 15).

import { PLAY_STORAGE, type QueuePick } from '../../play/mountContract.js';

/** The site's own sessionStorage keys. */
export const SITE_PLAY_STORAGE = {
  lobbyFrom: 'hullcracker.lobbyFrom',
  inviteFailed: 'hullcracker.inviteFailed',
  waitStart: 'hullcracker.queueWaitStart',
} as const;

/** The Play dialog's last pick (localStorage). */
export const LAST_PICK_KEY = 'hullcracker.playPick';

export type QueueKind = QueuePick['kind'];
export type QueueSize = QueuePick['size'];

export const QUEUE_KINDS: readonly QueueKind[] = ['casual', 'vsai'];
/** The sizes each kind has today (only the sizes that exist; Solo). */
export const KIND_SIZES: Readonly<Record<QueueKind, readonly QueueSize[]>> = { casual: ['solo'], vsai: ['solo'] };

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

/** The dialog's pick: one kind, its ticked sizes. */
export interface PlayPick {
  kind: QueueKind;
  sizes: QueueSize[];
}

/** Casual · Solo: the first time (row 15). */
export const FIRST_PICK: PlayPick = { kind: 'casual', sizes: ['solo'] };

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

/** A queue pick as the contract shapes it (kind + size that exist). */
export function isQueuePick(v: unknown): v is QueuePick {
  if (!isRecord(v)) return false;
  const kind = v.kind as QueueKind;
  return QUEUE_KINDS.includes(kind) && KIND_SIZES[kind].includes(v.size as QueueSize);
}

function picksOf(v: unknown): QueuePick[] | null {
  if (!Array.isArray(v) || v.length === 0 || !v.every(isQueuePick)) return null;
  return v.map((p) => ({ kind: p.kind, size: p.size }));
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

/** The last pick, or Casual · Solo (the first time, or a pick that no longer
 *  exists). Sizes keep only those the kind has; none left → its first. */
export function loadLastPick(): PlayPick {
  const v = readJson(local(), LAST_PICK_KEY);
  if (!isRecord(v) || !QUEUE_KINDS.includes(v.kind as QueueKind)) return { ...FIRST_PICK, sizes: [...FIRST_PICK.sizes] };
  const kind = v.kind as QueueKind;
  const have = KIND_SIZES[kind];
  const sizes = Array.isArray(v.sizes) ? have.filter((s) => (v.sizes as unknown[]).includes(s)) : [];
  return { kind, sizes: sizes.length > 0 ? sizes : [have[0]] };
}

export function saveLastPick(p: PlayPick): void {
  writeJson(local(), LAST_PICK_KEY, p);
}

/** The queues a pick joins: one per ticked size (R6). */
export function picksFor(p: PlayPick): QueuePick[] {
  return p.sizes.map((size) => ({ kind: p.kind, size }));
}
