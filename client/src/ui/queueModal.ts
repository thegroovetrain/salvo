// THE QUEUE MODAL (Eric ruling 2026-08-18): *"i want the queue to open up as a
// modal or something."*
//
// It replaces the shipped arrangement, in which the whole of the queue's wait
// was one line of copy HIJACKING the home's server-status register beside HOW TO
// PLAY — *"Get rid of this information message that pops up next to 'HOW TO
// PLAY' and replaces the server status."* The wait now has its own surface, and
// the home's top-left is the server probe's again (since Eric's 2026-11-27
// split, a server icon; status messages go to the notice under CREATE | JOIN,
// and the queue writes to neither).
//
// IT SAYS EXACTLY THREE THINGS AND INVENTS NOTHING (Eric 2026-12-08, epic-13
// amendment 15 d: *"Just simple. Forget the number queued and all that."*): ONE
// status line, an ELAPSED timer counting up, and `CANCEL`. The status line reads
// the captain's phase (`QUEUE_PHASE_LINE`) — finding while pooled, finalizing
// once the players are found and the match is being made or is waiting for a
// game server with room. There is no count, no countdown, no title sentence, no
// explanatory prose, and NOTHING about a lobby collapse: an auto-requeue
// arrives here like any other queue join.
//
// EVERY GAME TYPE WAITS HERE. The standard queue opens it at `finding`; Solo vs
// AI opens the same window straight at `finalizing` (net/queue.ts `SEAT_DOOR`).
//
// NOTHING IN IT EVER RESIZES OR MOVES. Every status phrase is laid in ONE grid
// cell, the ones not showing hidden but still sized — so the box is as wide as
// the longest phrase whichever shows (see `makeStatus`). The timer has a fixed
// minimum width and tabular figures.
//
// THE TIMER COUNTS FROM THE MOMENT THE WINDOW OPENED and never resets on a
// phase change: it is how long the player has waited, not how long a phase has
// lasted.
//
// IT IS DRIVEN BY THE LIVE QUEUE STATUS PUSH (the Meta API's queue stream,
// net/queue.ts): the phase, at once and on each change.
//
// Z REGISTER. The ratified ladder is refit 1000 < settings 1050 < home 1100 <
// class bay 1200; this takes 1150, the rung between the home it must sit ABOVE
// and the class bay (which is unreachable while a join is in flight — `openLayer`
// refuses while `busy`). Being above the home is also what makes the transparent
// backdrop enough: a `position:fixed;inset:0` element hit-tests every pixel even
// with no paint, so both deploy doors are unclickable for as long as the modal is
// up, with no yield needed. No fullscreen dim, matching ui/settings.ts — DESIGN
// dims behind the results screen only, and the ambient CIC scene keeps breathing.
//
// Styling is 100% inline cssText over `registerCss` + `--hc-*` tokens, as the
// rest of this UI layer is; there are no CSS classes and no colour literals.

import { QUEUE_PHASES, type QueuePhase, type QueueStatusMsg } from '@salvo/shared';
import { registerCss } from './theme.js';

const QUEUE_MODAL_ID = 'queue-modal';
/** The local repaint tick: often enough that a late timer never skips a second. */
const TICK_MS = 250;

// --- pure copy (tested) ------------------------------------------------------

/**
 * The status line, by phase — the two phrases Eric quoted (epic-13 amendment
 * 15 d–e). THE ONE COPY: the private lobby's finalizing line reads it too.
 */
export const QUEUE_PHASE_LINE: Readonly<Record<QueuePhase, string>> = {
  finding: 'FINDING MATCH',
  finalizing: 'FINALIZING MATCH',
};

/** m:ss with the seconds FLOORED — the time already waited. Clamped at zero. */
export function elapsedMmSs(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// --- DOM ---------------------------------------------------------------------

// TWO CSSOM-BLOB HAZARDS ARE AVOIDED HERE BY CONSTRUCTION, and both were
// MEASURED in this repo's test environment rather than assumed. One declaration
// the parser dislikes silently voids the ENTIRE declaration list, so:
//
//   1. The `border:1px solid var(--x)` SHORTHAND is rejected outright — the
//      hazard `makeModeButton` and `makeAction` already document. Border is
//      assigned as separate properties below.
//   2. The `background:` SHORTHAND poisons everything AFTER it in the same blob
//      (`background:transparent;z-index:1150` yields NOTHING, while
//      `z-index:1150;background:transparent` is fine). This is a live latent
//      defect elsewhere: ui/home.ts's own `OVERLAY_CSS` and ui/results.ts's both
//      put `background:` before `z-index:`, so in the test environment those two
//      blobs are entirely void and every geometry pin on them is unassertable.
//      Using the `background-color` LONGHAND sidesteps it, which is why this
//      module's shape is assertable at all.
const OVERLAY_CSS = [
  'position:fixed',
  'inset:0',
  'display:flex',
  'align-items:center',
  'justify-content:center',
  'padding:24px',
  // No fullscreen dim (ui/settings.ts's precedent) — but it still hit-tests
  // every pixel, which is what takes the home's doors out of reach.
  'background-color:transparent',
  'z-index:1150',
].join(';');

// {components.modal} — panel bed, 1px HAIRLINE border, {rounded.lg} 12px, and
// `box-sizing:border-box` beside `max-height:100%` (amendment 47, the
// container-fit law: under the default content-box that max caps the CONTENT
// box, so the padding and border push the panel past the viewport).
const PANEL_CSS = [
  'display:flex',
  'flex-direction:column',
  'align-items:center',
  'gap:14px',
  'min-width:320px',
  'max-width:100%',
  'padding:28px 36px',
  'box-sizing:border-box',
  'max-height:100%',
  'background-color:var(--hc-panel)',
  'border-radius:12px',
  'font-family:var(--hc-font-mono)',
].join(';');

/** The 1px hairline outline, as SEPARATE properties (hazard 1 above). */
function applyHairline(el: HTMLElement, color: string): void {
  el.style.borderWidth = '1px';
  el.style.borderStyle = 'solid';
  el.style.borderColor = color;
}

/**
 * The status line — the modal's one big readout, in the port's SYSTEM register
 * (phosphor). Never amber: amber is the ACTION register and belongs to the
 * CANCEL button's neighbourhood.
 *
 * A ONE-CELL GRID HOLDING EVERY PHRASE: each phrase sits in row 1 / column 1,
 * so the cell — and with it the panel — is as wide as the LONGEST of them
 * whichever one shows. The others are `visibility:hidden`: sized, unpainted and
 * out of the accessibility tree.
 *
 * DO NOT CITE THIS AS PRECEDENT ON THE HOME SCREEN. `visibility` is an
 * INHERITED property, so a descendant asserting `visible` overrides an
 * ancestor's `hidden` — and the home yields to the settings overlay by setting
 * `visibility:hidden` on its ROOT. It is safe HERE for a structural reason:
 * this modal is a `document.body` SIBLING at z 1150, never a descendant of the
 * home root, so no ancestor is ever trying to hide it.
 */
function makeStatus(): { status: HTMLElement; lines: Record<QueuePhase, HTMLElement> } {
  const status = document.createElement('div');
  status.id = `${QUEUE_MODAL_ID}-status`;
  status.style.cssText = [
    registerCss('hudReadout'),
    'display:grid',
    'justify-items:center',
    'color:var(--hc-phosphor)',
    'letter-spacing:0.18em',
    'text-transform:uppercase',
    'white-space:nowrap',
  ].join(';');
  const lines = {} as Record<QueuePhase, HTMLElement>;
  for (const phase of QUEUE_PHASES) {
    const line = document.createElement('span');
    line.dataset.phaseLine = phase;
    line.style.cssText = 'grid-row:1;grid-column:1';
    line.textContent = QUEUE_PHASE_LINE[phase];
    lines[phase] = line;
    status.appendChild(line);
  }
  return { status, lines };
}

/** The elapsed timer: a fixed-width box of tabular figures. */
function makeElapsed(): HTMLElement {
  const el = document.createElement('div');
  el.id = `${QUEUE_MODAL_ID}-elapsed`;
  el.style.cssText = [
    registerCss('hudMicro'),
    'color:var(--hc-phosphor)',
    'min-width:6ch',
    'text-align:center',
    'font-variant-numeric:tabular-nums',
  ].join(';');
  return el;
}

/**
 * CANCEL — the modal's only action, and the ONLY way out of the wait that is
 * not a page reload (a queue wait is legitimately minutes long).
 *
 * It wears the DENIED register, which is what the home's retired underplay
 * CANCEL wore and what the act is: leaving. It is a real `<button>`, so Tab
 * reaches it and Enter/Space activate it natively — deliberately NOT autofocused,
 * because Enter is the deploy key and a player who pressed it a beat too late
 * would cancel the wait they just started.
 */
function makeCancelButton(onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = `${QUEUE_MODAL_ID}-cancel`;
  btn.setAttribute('title', 'Leave the queue');
  btn.style.cssText = [
    'padding:12px 28px',
    'background-color:transparent', // never a filled slab
    'border-radius:8px',
    'color:var(--hc-denied)',
    'font:600 13px var(--hc-font-mono)',
    'letter-spacing:.18em',
    'text-transform:uppercase',
    'cursor:pointer',
  ].join(';');
  applyHairline(btn, 'var(--hc-denied)');
  btn.textContent = 'CANCEL';
  btn.addEventListener('mousedown', (e) => e.preventDefault());
  btn.addEventListener('click', () => {
    btn.blur();
    onClick();
  });
  return btn;
}

interface Mounted {
  overlay: HTMLElement;
  status: HTMLElement;
  lines: Record<QueuePhase, HTMLElement>;
  elapsed: HTMLElement;
  /** When the player started waiting (client epoch): the window's opening. */
  startedAt: number;
  /** The local tick — cleared on every close path (see `hideQueueModal`). */
  tick: ReturnType<typeof setInterval>;
}

let mounted: Mounted | null = null;

/** Is the queue modal on screen? (Read by the home's ESC binding.) */
export function queueModalVisible(): boolean {
  return mounted !== null;
}

/** Show `phase`'s phrase and hide the rest. `data-phase` on the status line
 *  names the phase showing. */
function paintPhase(m: Mounted, phase: QueuePhase): void {
  m.status.dataset.phase = phase;
  for (const p of QUEUE_PHASES) {
    const line = m.lines[p];
    line.style.visibility = p === phase ? 'visible' : 'hidden';
    if (p === phase) line.removeAttribute('aria-hidden');
    else line.setAttribute('aria-hidden', 'true');
  }
}

function paintElapsed(m: Mounted): void {
  m.elapsed.textContent = elapsedMmSs(Date.now() - m.startedAt);
}

/**
 * Open the modal at `phase` — never with an empty status line. An already-open
 * modal is replaced rather than stacked (never stack, in either direction — the
 * law every other surface here obeys).
 *
 * CANCEL closes the modal FIRST and then leaves the wait, so the press is
 * instant rather than waiting on the connect flow's rejection to come back
 * around through `setCancel(null)` — which then finds nothing to close and is a
 * no-op.
 */
export function showQueueModal(onCancel: () => void, phase: QueuePhase = 'finding'): void {
  hideQueueModal();
  const overlay = document.createElement('div');
  overlay.id = QUEUE_MODAL_ID;
  overlay.style.cssText = OVERLAY_CSS;
  const panel = document.createElement('div');
  panel.style.cssText = PANEL_CSS;
  applyHairline(panel, 'var(--hc-hairline)');
  const { status, lines } = makeStatus();
  const elapsed = makeElapsed();
  panel.append(
    status,
    elapsed,
    makeCancelButton(() => {
      hideQueueModal();
      onCancel();
    }),
  );
  overlay.appendChild(panel);
  document.body.appendChild(overlay);
  const m: Mounted = {
    overlay,
    status,
    lines,
    elapsed,
    startedAt: Date.now(),
    tick: setInterval(() => paintElapsed(m), TICK_MS),
  };
  mounted = m;
  paintPhase(m, phase);
  paintElapsed(m);
}

/**
 * Fold one live queue status push into the open modal: the status line follows
 * the phase; the timer is untouched. A no-op when no modal is up, so a late
 * push after a cancel cannot resurrect one.
 */
export function updateQueueModal(q: QueueStatusMsg): void {
  if (mounted !== null) paintPhase(mounted, q.phase);
}

/**
 * Close the modal and clear its tick. Idempotent, and it is the ONE teardown
 * path — cancel, the seat arriving, a connect failure and `home.hide()` all
 * arrive here, so the interval can never outlive the DOM it repaints (it closes
 * over the mounted modal and would otherwise run for the life of the page).
 */
export function hideQueueModal(): void {
  const m = mounted;
  mounted = null;
  if (m === null) return;
  clearInterval(m.tick);
  m.overlay.remove();
  // Belt and braces for a modal built before this module was reloaded, or one
  // left behind by a torn-down home: the id is the only handle a stray overlay
  // has.
  document.getElementById(QUEUE_MODAL_ID)?.remove();
}
