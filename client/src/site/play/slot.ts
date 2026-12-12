// THE PLAY SLOT AND THE SETUP BUTTON'S STATE (Story 13.5; play-slot.md,
// 1.1-front.md § `front-top-bar-play` / `front-top-bar-ship`; epic-13
// amendment 39). One 300 × 52 slot in every state (`data-state` on
// `#play-slot`; the stylesheet shows one face at a time, so nothing moves):
//   idle      PLAY (`#play-button`) opens the Play dialog
//   queued    a ticket is in hand: the queued display (`#play-queued`, role
//             status) renders the queue's state (below)
//   starting  a queue join is in flight (Let's go, a requeue, a re-attach's
//             ask) — `QUEUE_JOINING` — or a seat came and the game is loading
//             — `CONNECTING`: the same queued display; PLAY is `aria-disabled`
//             so a second join cannot start
//   lobby     PLAY at 40%, `aria-disabled` (row 5)
// THE QUEUED DISPLAY (amendment 39 Q3) — `data-queue-state="<STATE>"` on the
// slot, absent when no queue state shows:
//   top line   the state's words alone (`QUEUE_WORDS`, `#play-word`; cut with
//              … only when longer than the whole line)
//   line 2     (amendment 39 l) "00:42 · 3/16": the MM:SS wait (`#play-timer`)
//              from SEARCHING through FINALIZING_LOBBY, ticking locally from
//              the last `elapsedSeconds` (one display timer; nothing is
//              fetched); the dot (`#play-sep`) only when both show; and
//              `humanCount/maxPlayers` (`#play-queues`) in SEARCHING and
//              EXPANDING_SEARCH only. Empty (its height kept) when neither shows
//   X          (`#play-leave`) while the state is in QUEUE_CANCELLABLE — every
//              state until the game starts, CONNECTING included (amendment
//              39 j) — for a queue ticket only (a lobby seat loading has none);
//              disabled it is hidden in its box, so the slot never resizes
// The setup button (`#setup-button`) is disabled at the same size whenever the
// slot is not idle (Eric 2026-12-06; row 5) — except in a lobby that has not
// started forming its match (Eric 2026-12-11, epic-13 amendment 47): there a
// Confirm still reaches the seat (the lobby page re-joins with the new ship).

import { QUEUE_CANCELLABLE, QUEUE_STATE, type QueueState, type QueueStateEvent } from '@salvo/shared/metaApi';
import { PLAY_SLOT, QUEUE_WORDS } from '../copy.js';

export type SlotState = 'idle' | 'queued' | 'lobby' | 'starting';

export interface SlotEls {
  slot: HTMLElement;
  play: HTMLButtonElement;
  word: HTMLElement;
  timer: HTMLElement;
  /** Line 2's dot between the wait and the count. */
  sep: HTMLElement;
  queues: HTMLElement;
  leave: HTMLButtonElement;
  setup: HTMLElement | null;
}

/** The slot's elements in the bar, or null when the frame has none. */
export function slotEls(root: ParentNode = document): SlotEls | null {
  const q = <T extends HTMLElement>(id: string): T | null => root.querySelector<T>(`#${id}`);
  const slot = q('play-slot');
  const play = q<HTMLButtonElement>('play-button');
  const word = q('play-word');
  const timer = q('play-timer');
  const sep = q('play-sep');
  const queues = q('play-queues');
  const leave = q<HTMLButtonElement>('play-leave');
  if (slot === null || play === null || word === null || timer === null || sep === null || queues === null || leave === null) return null;
  return { slot, play, word, timer, sep, queues, leave, setup: q('setup-button') };
}

/** m:ss of an elapsed time (never negative). */
export function elapsedMmSs(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** MM:SS of the queue's wait (never negative). */
export function waitMmSs(ms: number): string {
  return elapsedMmSs(ms).padStart(5, '0');
}

/** The states that show the wait timer (amendment 39 c). */
export const TIMED_STATES: readonly QueueState[] = [QUEUE_STATE.searching, QUEUE_STATE.expanding, QUEUE_STATE.finalizing];
/** The states that show the human counter (amendment 39 c). */
export const COUNTED_STATES: readonly QueueState[] = [QUEUE_STATE.searching, QUEUE_STATE.expanding];

/** What the queued display shows. */
export interface QueueFace {
  state: QueueState;
  /** Line 2's count ('' when none). */
  count: string;
  /** When the wait began (the timer ticks from it); null: no timer. */
  timerFrom: number | null;
  /** Whether the X shows: the state is in QUEUE_CANCELLABLE (and the join is
   *  not already being cancelled). */
  cancellable: boolean;
}

/** The face of a queue state: `ev` is the latest `state` event (its counter
 *  is read only when it is this state's), `waitFrom` when the wait began,
 *  `cancellable` false for a join already being cancelled. */
export function queueFace(
  state: QueueState,
  ev: QueueStateEvent | null = null,
  waitFrom: number | null = null,
  cancellable = QUEUE_CANCELLABLE.includes(state),
): QueueFace {
  const counted = ev !== null && ev.state === state && 'humanCount' in ev && COUNTED_STATES.includes(state);
  return {
    state,
    count: counted ? `${ev.humanCount}/${ev.maxPlayers}` : '',
    timerFrom: TIMED_STATES.includes(state) ? waitFrom : null,
    cancellable: cancellable && QUEUE_CANCELLABLE.includes(state),
  };
}

function setDisabled(el: HTMLElement | null, off: boolean): void {
  if (el === null) return;
  if (off) el.setAttribute('aria-disabled', 'true');
  else el.removeAttribute('aria-disabled');
}

/** Paint the queued display's face (null: none shows). */
function paintFace(els: SlotEls, face: QueueFace | null): void {
  if (face === null) delete els.slot.dataset.queueState;
  else els.slot.dataset.queueState = face.state;
  els.word.textContent = face === null ? '' : QUEUE_WORDS[face.state];
  paintLineTwo(els, face);
  els.leave.disabled = face === null || !face.cancellable;
}

/** Line 2 (amendment 39 l): "00:42 · 3/16" — the dot only when both show.
 *  The timer's digits are `startTimer`'s; only its clearing is here. */
function paintLineTwo(els: SlotEls, face: QueueFace | null): void {
  const count = face?.count ?? '';
  const timed = face?.timerFrom != null;
  els.queues.textContent = count;
  if (!timed) els.timer.textContent = '';
  els.sep.textContent = timed && count !== '' ? PLAY_SLOT.separator : '';
}

/** Whether the setup button opens the picker: idle, or in a lobby whose match
 *  has not started forming (amendment 47). */
export function setupOpen(state: SlotState, lobbyForming: boolean): boolean {
  return state === 'idle' || (state === 'lobby' && !lobbyForming);
}

/** Paint a state (and, queued or starting, its queue face) onto the slot and
 *  the setup button. `lobbyForming`: the lobby's match has started forming.
 *  The timer's ticking is `startTimer`'s. */
export function paintSlot(els: SlotEls, state: SlotState, face: QueueFace | null = null, lobbyForming = false): void {
  els.slot.dataset.state = state;
  setDisabled(els.play, state === 'lobby' || state === 'starting');
  setDisabled(els.setup, !setupOpen(state, lobbyForming));
  paintFace(els, state === 'queued' || state === 'starting' ? face : null);
}

/** Whether a control is disabled by the play flow (a click does nothing). */
export function isDisabled(el: Element): boolean {
  return el.getAttribute('aria-disabled') === 'true';
}

/** The running timer: repaints the wait (MM:SS since `from`) once a second.
 *  Returns its stop. A local clock only — nothing is fetched. */
export function startTimer(els: SlotEls, from: number, now: () => number = Date.now): () => void {
  const paint = (): void => {
    els.timer.textContent = waitMmSs(now() - from);
  };
  paint();
  const id = setInterval(paint, 1000);
  return () => clearInterval(id);
}
