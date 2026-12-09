// THE QUEUE MODAL (Eric ruling 2026-08-18: *"i want the queue to open up as a
// modal or something."*; re-cut 2026-12-08, epic-13 amendment 15 d: *"Just
// simple. Forget the number queued and all that."*)
//
// What is pinned here is the CONTRACT, never the wording (which is Eric's):
// the panel holds exactly a status line, an elapsed timer and CANCEL; the
// status line follows the phase and is never empty; the timer counts up from
// the window's opening and a phase change does not reset it; nothing in the
// window changes size when a line changes; and the tick may not survive ANY
// close path (it closes over module state).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QUEUE_PHASES, type QueuePhase } from '@salvo/shared';
import {
  QUEUE_PHASE_LINE,
  elapsedMmSs,
  hideQueueModal,
  queueModalVisible,
  showQueueModal,
  updateQueueModal,
} from '../ui/queueModal.js';

const NOW = 1_000_000;

function modal(): HTMLElement | null {
  return document.getElementById('queue-modal');
}

function panel(): HTMLElement {
  return modal()?.firstElementChild as HTMLElement;
}

function statusEl(): HTMLElement {
  return document.getElementById('queue-modal-status') as HTMLElement;
}

function elapsedEl(): HTMLElement {
  return document.getElementById('queue-modal-elapsed') as HTMLElement;
}

function cancelBtn(): HTMLButtonElement {
  return document.getElementById('queue-modal-cancel') as HTMLButtonElement;
}

function phraseEls(): HTMLElement[] {
  return [...statusEl().children] as HTMLElement[];
}

/** The status line as a player reads it: only what is not hidden. */
function shownStatus(): string {
  return phraseEls()
    .filter((el) => el.style.visibility !== 'hidden')
    .map((el) => el.textContent)
    .join('|');
}

/** Every style that could size the window, in DOM order. */
function geometry(): string {
  return [panel(), statusEl(), ...phraseEls(), elapsedEl(), cancelBtn()]
    .map((el) => (el.getAttribute('style') ?? '').replace(/visibility:\s*\w+;?\s*/g, ''))
    .join('|');
}

beforeEach(() => {
  hideQueueModal();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  hideQueueModal();
  document.getElementById('queue-modal')?.remove();
  vi.useRealTimers();
});

// --- pure copy ----------------------------------------------------------------

describe('the status phrases', () => {
  it('there is one for every phase, and no two phases read the same', () => {
    const lines = QUEUE_PHASES.map((p) => QUEUE_PHASE_LINE[p]);
    expect(lines.every((l) => l.trim() !== '')).toBe(true);
    expect(new Set(lines).size).toBe(QUEUE_PHASES.length);
    expect(Object.keys(QUEUE_PHASE_LINE).sort()).toEqual([...QUEUE_PHASES].sort());
  });

  it('carry no number and no clock', () => {
    for (const p of QUEUE_PHASES) expect(QUEUE_PHASE_LINE[p]).not.toMatch(/\d/);
  });
});

describe('elapsedMmSs — time already waited', () => {
  it('FLOORS: a second shows only once it has fully passed', () => {
    expect(elapsedMmSs(0)).toBe(elapsedMmSs(999));
    expect(elapsedMmSs(1000)).not.toBe(elapsedMmSs(999));
    expect(elapsedMmSs(59_999)).not.toBe(elapsedMmSs(60_000));
  });

  it('is m:ss with two-digit seconds, and minutes that keep counting past an hour', () => {
    expect(elapsedMmSs(0)).toMatch(/^0:00$/);
    expect(elapsedMmSs(61_000)).toMatch(/^1:01$/);
    expect(elapsedMmSs(61 * 60_000 + 5000)).toMatch(/^61:05$/);
  });

  it('clamps a clock that stepped backwards rather than printing a negative time', () => {
    expect(elapsedMmSs(-5000)).toBe(elapsedMmSs(0));
  });
});

// --- DOM ----------------------------------------------------------------------

describe('showQueueModal — the surface, and ONLY the three ruled parts', () => {
  it('opens over the home as a fixed full-screen overlay', () => {
    showQueueModal(vi.fn());
    const el = modal() as HTMLElement;
    expect(el.style.position).toBe('fixed');
    expect(el.style.inset).toBe('0px'); // hit-tests every pixel: home is unclickable
    // No fullscreen dim (ui/settings.ts's precedent) — the ambient keeps breathing.
    expect(el.style.backgroundColor).toBe('transparent');
  });

  it('the panel wears the hairline outline as SEPARATE properties, never a slab', () => {
    // A `border:1px solid var(--x)` shorthand is silently rejected whole by the
    // test environment's CSSOM parser — see the hazard note in queueModal.ts.
    showQueueModal(vi.fn());
    expect(panel().style.borderStyle).toBe('solid');
    expect(panel().style.borderColor).toBe('var(--hc-hairline)');
    expect(panel().style.backgroundColor).toBe('var(--hc-panel)');
    expect(panel().style.boxSizing).toBe('border-box'); // amendment 47
    expect(cancelBtn().style.backgroundColor).toBe('transparent');
  });

  it('carries NOTHING but the status line, the elapsed timer and CANCEL, in that order', () => {
    showQueueModal(vi.fn());
    expect([...panel().children]).toEqual([statusEl(), elapsedEl(), cancelBtn()]);
    // ...and the status line holds the phrases and nothing else.
    expect(phraseEls().map((el) => el.textContent).sort()).toEqual(
      QUEUE_PHASES.map((p) => QUEUE_PHASE_LINE[p]).sort(),
    );
  });

  it('opens on the phase it is given — the status line is never empty', () => {
    for (const phase of QUEUE_PHASES) {
      showQueueModal(vi.fn(), phase);
      expect(shownStatus()).toBe(QUEUE_PHASE_LINE[phase]);
      expect(statusEl().dataset.phase).toBe(phase);
    }
  });

  it('opens on finding when no phase is given (the standard queue)', () => {
    showQueueModal(vi.fn());
    expect(shownStatus()).toBe(QUEUE_PHASE_LINE.finding);
  });

  it('is styled through tokens only — no colour literals anywhere', () => {
    showQueueModal(vi.fn());
    const css = [modal(), panel(), statusEl(), ...phraseEls(), elapsedEl(), cancelBtn()]
      .map((el) => (el as HTMLElement).getAttribute('style') ?? '')
      .join(';');
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\brgba?\(/);
    expect(css).toMatch(/var\(--hc-panel\)/);
    expect(css).toMatch(/var\(--hc-denied\)/);
  });

  it('positions nothing absolutely: the window is flex/grid flow under the one fixed overlay', () => {
    showQueueModal(vi.fn());
    for (const el of [panel(), statusEl(), ...phraseEls(), elapsedEl(), cancelBtn()]) {
      expect(el.style.position).toBe('');
    }
  });
});

describe('the status line follows the phase', () => {
  it('finding → finalizing → finding: exactly one phrase shows, and it is the phase’s', () => {
    showQueueModal(vi.fn());
    const walk: QueuePhase[] = ['finalizing', 'finding', 'finalizing'];
    for (const phase of walk) {
      updateQueueModal({ phase });
      expect(shownStatus()).toBe(QUEUE_PHASE_LINE[phase]);
      expect(statusEl().dataset.phase).toBe(phase);
    }
  });

  it('the finalizing line differs from the finding line on screen', () => {
    showQueueModal(vi.fn());
    const finding = shownStatus();
    updateQueueModal({ phase: 'finalizing' });
    expect(shownStatus()).not.toBe(finding);
  });

  it('the phrase not showing is hidden from sight and from the accessibility tree, but keeps its box', () => {
    showQueueModal(vi.fn(), 'finding');
    const hidden = phraseEls().filter((el) => el.style.visibility === 'hidden');
    expect(hidden).toHaveLength(QUEUE_PHASES.length - 1);
    for (const el of hidden) {
      expect(el.getAttribute('aria-hidden')).toBe('true');
      expect(el.style.display).not.toBe('none'); // still laid out: it sizes the cell
      expect(el.textContent).not.toBe('');
    }
    const shown = phraseEls().filter((el) => el.style.visibility !== 'hidden');
    expect(shown.every((el) => !el.hasAttribute('aria-hidden'))).toBe(true);
  });

  it('is a NO-OP with no modal up, so a late push cannot resurrect one', () => {
    expect(queueModalVisible()).toBe(false);
    updateQueueModal({ phase: 'finalizing' });
    expect(modal()).toBeNull();
  });
});

describe('ONE FIXED BOX — a changing line resizes and moves nothing', () => {
  it('every phrase shares the one grid cell, so the cell is as wide as the longest', () => {
    showQueueModal(vi.fn());
    expect(statusEl().style.display).toBe('grid');
    expect(statusEl().style.whiteSpace).toBe('nowrap');
    const cells = phraseEls().map(
      (el) => `${el.style.getPropertyValue('grid-row')}/${el.style.getPropertyValue('grid-column')}`,
    );
    expect(new Set(cells).size).toBe(1);
    expect(cells[0]).toBe('1/1');
  });

  it('no sizing style differs between the phases, or as the timer runs', () => {
    showQueueModal(vi.fn(), 'finding');
    const opened = geometry();
    updateQueueModal({ phase: 'finalizing' });
    expect(geometry()).toBe(opened);
    vi.advanceTimersByTime(11 * 60_000);
    expect(geometry()).toBe(opened);
    updateQueueModal({ phase: 'finding' });
    expect(geometry()).toBe(opened);
  });

  it('the timer is a fixed-width box of tabular figures', () => {
    showQueueModal(vi.fn());
    expect(elapsedEl().style.fontVariantNumeric).toBe('tabular-nums');
    expect(elapsedEl().style.minWidth).not.toBe('');
    expect(elapsedEl().style.textAlign).toBe('center');
  });
});

describe('the elapsed timer', () => {
  it('starts at zero when the window opens and counts UP on the local clock', () => {
    showQueueModal(vi.fn());
    expect(elapsedEl().textContent).toBe(elapsedMmSs(0));
    vi.advanceTimersByTime(3000);
    expect(elapsedEl().textContent).toBe(elapsedMmSs(3000));
    vi.advanceTimersByTime(58_000);
    expect(elapsedEl().textContent).toBe(elapsedMmSs(61_000));
    expect(elapsedEl().textContent).not.toBe(elapsedMmSs(3000));
  });

  it('does NOT reset when the phase changes — it is the whole wait', () => {
    showQueueModal(vi.fn(), 'finding');
    vi.advanceTimersByTime(42_000);
    updateQueueModal({ phase: 'finalizing' });
    expect(elapsedEl().textContent).toBe(elapsedMmSs(42_000));
    vi.advanceTimersByTime(20_000);
    expect(elapsedEl().textContent).toBe(elapsedMmSs(62_000));
    updateQueueModal({ phase: 'finding' });
    expect(elapsedEl().textContent).toBe(elapsedMmSs(62_000));
  });

  it('a re-opened window starts its own count', () => {
    showQueueModal(vi.fn());
    vi.advanceTimersByTime(30_000);
    showQueueModal(vi.fn());
    expect(elapsedEl().textContent).toBe(elapsedMmSs(0));
  });
});

describe('CANCEL and teardown — the tick may not outlive any close path', () => {
  it('CANCEL closes the modal and then fires the canceller, in every phase', () => {
    for (const phase of QUEUE_PHASES) {
      const cancel = vi.fn();
      showQueueModal(cancel);
      updateQueueModal({ phase });
      cancelBtn().click();
      expect(modal()).toBeNull();
      expect(queueModalVisible()).toBe(false);
      expect(cancel).toHaveBeenCalledTimes(1);
    }
  });

  it('CANCEL is a real button — Tab reaches it, and it is NOT autofocused', () => {
    // Enter is the deploy key; autofocusing CANCEL would let a late Enter throw
    // away the wait it just started.
    showQueueModal(vi.fn());
    expect(cancelBtn().tagName).toBe('BUTTON');
    expect(cancelBtn().type).toBe('button');
    expect(document.activeElement).not.toBe(cancelBtn());
  });

  it('clears the tick on the CANCEL path', () => {
    showQueueModal(vi.fn());
    const el = elapsedEl();
    cancelBtn().click();
    const before = el.textContent;
    vi.advanceTimersByTime(30_000); // a detached node must never be repainted
    expect(el.textContent).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the tick on the hideQueueModal path (seat arrived, or a failure)', () => {
    showQueueModal(vi.fn());
    updateQueueModal({ phase: 'finalizing' });
    const el = elapsedEl();
    hideQueueModal();
    const before = el.textContent;
    vi.advanceTimersByTime(30_000);
    expect(el.textContent).toBe(before);
    expect(modal()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('hideQueueModal is idempotent — every close path may call it', () => {
    showQueueModal(vi.fn());
    hideQueueModal();
    expect(() => hideQueueModal()).not.toThrow();
    expect(modal()).toBeNull();
  });

  it('a re-open never stacks a second overlay, and never leaks the first tick', () => {
    showQueueModal(vi.fn());
    showQueueModal(vi.fn());
    expect(document.querySelectorAll('#queue-modal').length).toBe(1);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('the second canceller is the one that fires after a re-open', () => {
    const first = vi.fn();
    const second = vi.fn();
    showQueueModal(first);
    showQueueModal(second);
    cancelBtn().click();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
