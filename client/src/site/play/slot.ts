// THE PLAY SLOT AND THE SETUP BUTTON'S STATE (Story 13.5; play-slot.md,
// 1.1-front.md § `front-top-bar-play` / `front-top-bar-ship`). One 300 × 52
// slot in every state (`data-state` on `#play-slot`; the stylesheet shows one
// face at a time, so nothing moves):
//   idle    PLAY (`#play-button`) opens the Play dialog
//   queued  a display (`#play-queued`, role status): "Searching" + the elapsed
//           m:ss (`#play-timer`, counted from the stored start, so it keeps
//           counting across pages), the queues (`#play-queues`), and the X
//           (`#play-leave`) that leaves every queue at once
//   lobby   PLAY at 40%, `aria-disabled` (row 5)
//   starting  a queue join is in flight (Let's go, or a requeue): PLAY at 40%,
//           `aria-disabled`, the same face as in a lobby — so a second join
//           cannot start; the queued display follows once the ticket is in
// The setup button (`#setup-button`) is disabled at the same size while queued
// or in a lobby (Eric 2026-12-06; row 5).

import type { QueuePick } from '../../play/mountContract.js';
import { PLAY_DIALOG } from '../copy.js';

export type SlotState = 'idle' | 'queued' | 'lobby' | 'starting';

export interface SlotEls {
  slot: HTMLElement;
  play: HTMLButtonElement;
  timer: HTMLElement;
  queues: HTMLElement;
  leave: HTMLButtonElement;
  setup: HTMLElement | null;
}

/** The slot's elements in the bar, or null when the frame has none. */
export function slotEls(root: ParentNode = document): SlotEls | null {
  const slot = root.querySelector<HTMLElement>('#play-slot');
  const play = root.querySelector<HTMLButtonElement>('#play-button');
  const timer = root.querySelector<HTMLElement>('#play-timer');
  const queues = root.querySelector<HTMLElement>('#play-queues');
  const leave = root.querySelector<HTMLButtonElement>('#play-leave');
  if (slot === null || play === null || timer === null || queues === null || leave === null) return null;
  return { slot, play, timer, queues, leave, setup: root.querySelector<HTMLElement>('#setup-button') };
}

/** m:ss of an elapsed wait (never negative). */
export function elapsedMmSs(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The queues line: the kind, then its sizes ("Casual Solo", later "Casual
 *  Solo, Duo"; one kind per queue, ruled in the forge). */
export function queuesLine(picks: readonly QueuePick[]): string {
  if (picks.length === 0) return '';
  const kind = PLAY_DIALOG.kinds[picks[0].kind];
  return `${kind} ${picks.map((p) => PLAY_DIALOG.sizes[p.size]).join(', ')}`;
}

function setDisabled(el: HTMLElement | null, off: boolean): void {
  if (el === null) return;
  if (off) el.setAttribute('aria-disabled', 'true');
  else el.removeAttribute('aria-disabled');
}

/** Paint a state onto the slot and the setup button. */
export function paintSlot(els: SlotEls, state: SlotState, picks: readonly QueuePick[] = []): void {
  els.slot.dataset.state = state;
  setDisabled(els.play, state === 'lobby' || state === 'starting');
  setDisabled(els.setup, state !== 'idle');
  els.queues.textContent = state === 'queued' ? queuesLine(picks) : '';
  if (state !== 'queued') els.timer.textContent = '';
}

/** Whether a control is disabled by the play flow (a click does nothing). */
export function isDisabled(el: Element): boolean {
  return el.getAttribute('aria-disabled') === 'true';
}

/** The running timer: repaints the elapsed wait once a second while queued.
 *  Returns its stop. A local clock only — nothing is fetched. */
export function startTimer(els: SlotEls, startedAt: number, now: () => number = Date.now): () => void {
  const paint = (): void => {
    els.timer.textContent = elapsedMmSs(now() - startedAt);
  };
  paint();
  const id = setInterval(paint, 1000);
  return () => clearInterval(id);
}
