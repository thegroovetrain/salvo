// WHERE THIS MATCH CAME FROM, AND WHERE ITS WAY OUT GOES (Story 13.5, R10/R11).
//
// The site hands the game three facts with the seat (play/mountContract.ts):
// the remembered page, whether the match is private, and the queues the
// captain was in. They live here for the life of the page, and the remembered
// page is also written to sessionStorage so a reload of `/play/<id>` (which
// gets no MountOptions) still knows its way out.
//
// A leaf: types, the mount contract and one pure shared guard. Pure functions first, the
// sessionStorage adapters last.

import { isBotDifficulty } from '@salvo/shared/metaApi';
import { RESUME_QUEUES_KEY, loadPrivateMatch } from '../net/resumeToken.js';
import { PLAY_PATH_PREFIX, PLAY_STORAGE, type QueuePick } from '../play/mountContract.js';

/** The front page: where a private match, and any way out with no remembered
 *  page, lands. */
export const FRONT_PATH = '/';

/** What a RESUMED match hands back on a collapse when storage kept no picks
 *  (blocked storage, a malformed value): Casual Solo is the queue a collapse
 *  can come from today. */
export const RESUME_QUEUES: readonly QueuePick[] = [{ kind: 'casual', size: 'solo' }];

export interface MatchContext {
  /** Came through a private lobby: every way out goes to the front page. */
  private: boolean;
  /** The remembered page (path + search + hash), already made safe. */
  returnTo: string;
  /** The queues the captain was in when the seat arrived. */
  queues: readonly QueuePick[];
  /** Did THIS page report `match_start`? A resumed match did not, so it must
   *  not report the end either (Story 7.2). */
  funnelStartSent: boolean;
}

/** This page's match. One page runs one match: every way out is a navigation. */
export const matchContext: MatchContext = {
  private: false,
  returnTo: FRONT_PATH,
  queues: RESUME_QUEUES,
  funnelStartSent: false,
};

/**
 * A remembered page the way out may navigate to: a same-origin path that is
 * not the game itself. Anything else (absent, another origin, a scheme, the
 * game's own `/play/…`) is the front page.
 */
export function safeReturnTo(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//')) return FRONT_PATH;
  if (raw.includes('\\')) return FRONT_PATH;
  const path = raw.split(/[?#]/, 1)[0] ?? '';
  if (path === PLAY_PATH_PREFIX.slice(0, -1) || path.startsWith(PLAY_PATH_PREFIX)) return FRONT_PATH;
  return raw;
}

/** Where a way out lands: the remembered page, or the front page after a
 *  private match (R10). */
export function wayOutDestination(ctx: Pick<MatchContext, 'private' | 'returnTo'>): string {
  return ctx.private ? FRONT_PATH : safeReturnTo(ctx.returnTo);
}

/** What a collapse hands back to the site: the queues to re-join, or null for
 *  a private match, which re-queues nobody (R11). */
export function collapseHandBack(ctx: Pick<MatchContext, 'private' | 'queues'>): readonly QueuePick[] | null {
  if (ctx.private) return null;
  return ctx.queues.length > 0 ? ctx.queues : RESUME_QUEUES;
}

// --- sessionStorage (per tab) --------------------------------------------------

function saveReturnTo(returnTo: string): void {
  try {
    sessionStorage.setItem(PLAY_STORAGE.returnTo, returnTo);
  } catch {
    // blocked storage: a reload's way out goes to the front page
  }
}

function loadReturnTo(): string {
  try {
    return safeReturnTo(sessionStorage.getItem(PLAY_STORAGE.returnTo));
  } catch {
    return FRONT_PATH;
  }
}

// THE TAB'S LAST WAY OUT (Story 13.5 review, F4). Every way out writes where
// it went, and nothing clears it: a dead `/play/<id>` this tab loads later (Back
// from the remembered page into the match entry the Back guard pushed, or a
// stale link) goes there instead of the front page. Per tab, made safe like
// the remembered page.

/** sessionStorage key for "the page this tab's last way out went to". */
export const LAST_RETURN_TO_KEY = PLAY_STORAGE.lastReturnTo;

/** Remember where a way out went (already the way out's destination). */
export function saveLastReturnTo(dest: string): void {
  try {
    sessionStorage.setItem(LAST_RETURN_TO_KEY, safeReturnTo(dest));
  } catch {
    // blocked storage: a dead game URL goes to the front page
  }
}

/** Where a dead game URL goes: the tab's last way out, else the front page. */
export function loadLastReturnTo(): string {
  try {
    return safeReturnTo(sessionStorage.getItem(LAST_RETURN_TO_KEY));
  } catch {
    return FRONT_PATH;
  }
}

/** One stored pick, exactly as the mount contract types it, or null. A Vs AI
 *  pick keeps its bots' tier (the collapse requeue re-joins with it); one
 *  stored without it is still a pick. */
function parsePick(raw: unknown): QueuePick | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { kind, size, difficulty } = raw as Record<string, unknown>;
  if ((kind !== 'casual' && kind !== 'vsai') || size !== 'solo') return null;
  if (difficulty === undefined) return { kind, size };
  return kind === 'vsai' && isBotDifficulty(difficulty) ? { kind, size, difficulty } : null;
}

/** The stored picks: a JSON list of valid picks, or null for anything else. */
export function parseQueuePicks(raw: string | null): readonly QueuePick[] | null {
  if (raw === null) return null;
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(list)) return null;
  const picks = list.map(parsePick);
  return picks.every((p): p is QueuePick => p !== null) ? picks : null;
}

function saveQueuePicks(queues: readonly QueuePick[]): void {
  try {
    sessionStorage.setItem(RESUME_QUEUES_KEY, JSON.stringify(queues));
  } catch {
    // blocked storage: a reload's collapse hands back the resume default
  }
}

function loadQueuePicks(): readonly QueuePick[] | null {
  try {
    return parseQueuePicks(sessionStorage.getItem(RESUME_QUEUES_KEY));
  } catch {
    return null;
  }
}

/** A fresh seat: take the site's facts and remember the page and the picks
 *  for a reload. */
export function adoptSeatContext(opts: { private: boolean; returnTo: string; queues: readonly QueuePick[] }): void {
  matchContext.private = opts.private;
  matchContext.returnTo = safeReturnTo(opts.returnTo);
  matchContext.queues = parseQueuePicks(JSON.stringify(opts.queues)) ?? [];
  saveReturnTo(matchContext.returnTo);
  saveQueuePicks(matchContext.queues);
}

/** A reload of `/play/<id>`: what storage still knows. Read BEFORE the rejoin,
 *  because a failed resume clears the private flag with the token. */
export function adoptResumeContext(): void {
  matchContext.private = loadPrivateMatch();
  matchContext.returnTo = loadReturnTo();
  matchContext.queues = loadQueuePicks() ?? RESUME_QUEUES;
}

/** Write the collapse hand-back where the site's boot looks for it. A private
 *  match (null) writes nothing. */
export function writeRequeue(queues: readonly QueuePick[] | null): void {
  if (queues === null) return;
  try {
    sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify(queues));
  } catch {
    // blocked storage: the captain lands on the remembered page un-queued
  }
}
