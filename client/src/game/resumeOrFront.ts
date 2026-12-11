// THE `/play/<id>` PAGE'S ONE DECISION (Story 13.5, R3; epic-13 amendment 38 d):
// resume this tab's match, or go to the front page.
//
// The game document is served for `/play/` and every `/play/*`. It has no home
// any more: it is either THIS tab's live match coming back after a reload, or
// it is nothing. Pure functions and one injected runner; no Pixi, no Colyseus,
// so the page that only redirects downloads none of the game.

import { PLAY_PATH_PREFIX } from '../play/mountContract.js';

export type PlayPageDecision = { kind: 'resume'; roomId: string } | { kind: 'front' };

const FRONT: PlayPageDecision = Object.freeze({ kind: 'front' });

/** The match id a game URL names: the last path segment under `/play/`, or
 *  null for the bare `/play/`, a deeper path, or any other path. */
export function playPathRoomId(pathname: string): string | null {
  if (!pathname.startsWith(PLAY_PATH_PREFIX)) return null;
  const rest = pathname.slice(PLAY_PATH_PREFIX.length).replace(/\/+$/, '');
  if (rest === '' || rest.includes('/')) return null;
  try {
    return decodeURIComponent(rest);
  } catch {
    return null;
  }
}

/** The room a stored resume token (`roomId:token`) addresses, or null. */
export function tokenRoomId(token: string | null): string | null {
  if (token === null) return null;
  const [roomId, secret] = token.split(':');
  return roomId && secret ? roomId : null;
}

/**
 * Resume only when the URL names the very match this tab holds a token for.
 * No token, another match's id, the bare `/play/`: the front page — decided
 * from the address and storage alone, with no network call.
 */
export function resumeOrFront(pathname: string, storedToken: string | null): PlayPageDecision {
  const roomId = playPathRoomId(pathname);
  if (roomId === null || roomId !== tokenRoomId(storedToken)) return FRONT;
  return { kind: 'resume', roomId };
}

/** What the page does about a decision, injected so tests can observe it. */
export interface PlayPageDeps {
  /** Load the game build and resume the match; rejects when it cannot.
   *  `signal` aborts when the cap gives up on it: the resume must then stop
   *  before it launches anything. */
  resume: (roomId: string, signal: AbortSignal) => Promise<void>;
  /** Forget the resume token (and what is stored beside it). */
  clearResume: () => void;
  /** `location.replace('/')`. */
  toFront: () => void;
  /** ms: the cap on the WHOLE resume. */
  capMs: number;
}

/**
 * Run the decision. A resume that fails, or is not done inside `capMs`, clears
 * the token and goes to the front page — at most once — and ABORTS the resume,
 * so one that lands after the cap launches nothing. Resolves to what happened.
 */
export function runPlayPage(decision: PlayPageDecision, deps: PlayPageDeps): Promise<'resumed' | 'front'> {
  if (decision.kind === 'front') {
    deps.toFront();
    return Promise.resolve('front');
  }
  return new Promise((resolve) => {
    let settled = false;
    const abort = new AbortController();
    const giveUp = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      abort.abort();
      deps.clearResume();
      deps.toFront();
      resolve('front');
    };
    const timer = setTimeout(giveUp, deps.capMs);
    const landed = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve('resumed');
    };
    let attempt: Promise<void>;
    try {
      attempt = deps.resume(decision.roomId, abort.signal);
    } catch {
      giveUp();
      return;
    }
    attempt.then(landed, giveUp);
  });
}
