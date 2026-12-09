// Story 1.14 — home chrome: pure status reducers plus DOM pins on showHome
// (first-run vs returning routing, the chip, personal-color tint, status-line
// states). STORY 9.14 (ruling R3): no label, prompt or status WORDING is pinned —
// controls are found by title / href / data-* / position, and what a region
// paints is checked against the reducer that paints it.
//
// Home-page maintenance patch re-takes pins DELIBERATELY: the home carries NO
// color picker, the chip carries NO loadout sub-line, and the callsign field +
// chip are TINTED with the OWN accent (Story 10.4, R6 — the hue wheel is gone).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  homeYieldStyle,
  livenessLines,
  SHIFT_KEY,
  loadSavedMode,
  saveMode,
  showHome,
} from '../ui/home.js';
import { probeColor, serviceStatusLines } from '../ui/serverStatus.js';
import { CLIENT_CONFIG } from '../config.js';
import { forgetServedHome } from '../ui/homeStatic.js';
import { HOME_COPYRIGHT_ID } from '../seo/homeMarkup.js';
import { HORN_PREF_KEY } from '../net/connection.js';
import {
  DEFAULT_CLASS_ID,
  DEFAULT_HORN_ID,
  DEFAULT_SHIFT,
  HORN_IDS,
  QUEUE_PHASES,
  SHIFT_IDS,
  SHIP_CLASS_IDS,
  type LivenessPayload,
  type ShiftId,
  type ShipClassId,
} from '@salvo/shared';

// The community links (Eric ruling 2026-08-28) are env-gated and read
// `import.meta.env` at call time, so ANY test in this file that stubs a
// `VITE_*` var must hand the next one an unconfigured build back — file-wide,
// not per-describe, because a leak would surface as `expected 3 to be 2` in a
// pin far from the stub (review gate, cycle 132; the ads.test.ts shape).
afterEach(() => vi.unstubAllEnvs());
import { HOME_TAGLINES } from '../ui/taglines.js';
import { OWN_ACCENT } from '../ui/ownAccent.js';
import { CLASS_DISPLAY_NAMES } from '../ui/classSelect.js';

/** A returning captain's stored hull — any real hull that is not the default. */
const RETURNING: ShipClassId = SHIP_CLASS_IDS.find((c) => c !== DEFAULT_CLASS_ID)!;
/** A hull to pick in the bay — neither the default (first-run highlight) nor
 *  RETURNING, so every pick is observable whichever card opened lit. */
const PICK: ShipClassId = SHIP_CLASS_IDS.find((c) => c !== DEFAULT_CLASS_ID && c !== RETURNING)!;
/** The bay's digit key for a hull (cards are in SHIP_CLASS_IDS order). */
const keyOf = (cls: ShipClassId): string => String(SHIP_CLASS_IDS.indexOf(cls) + 1);
/** A Shift that is not the default — so a stored / picked Shift is observable. */
const OTHER_SHIFT: ShiftId = SHIFT_IDS.find((id) => id !== DEFAULT_SHIFT)!;

// --- pure reducers -----------------------------------------------------------

// RETIRED (Eric ruling 2026-08-17): the `deploySubline` block — "prompts a
// choice when no class is chosen" and "names the chosen class · SOLO" — is gone
// with the behaviour it pinned. The deploy buttons carry NO sub-line at all now
// ("I want the current 'PLAY' button to say 'SOLO' and nothing else"), so the
// reducer was deleted rather than reworded, and its tests are retired rather
// than bent onto new copy. The Story 6.5 `soloSubline` block went the same way,
// same ruling, same reason.

// RETIRED (Eric 2026-11-27): the `serverStatusLine` probe-reducer block. The
// `SERVER: …` text line is gone — the probe tints the server icon and its
// tooltip (serverStatus.test.ts), and status messages go to the notice under
// CREATE | JOIN (homeNotice.test.ts).

// RETIRED (Eric rulings 2026-08-18): the `queueStatusLine` and
// `requeueStatusLine` blocks. Both reducers painted `h.statusEl`, the line beside
// HOW TO PLAY that the SERVER PROBE owns, and Eric struck the practice — *"Get
// rid of this information message that pops up next to 'HOW TO PLAY' and replaces
// the server status."* The queue's count and countdown live in the queue modal
// now (see queueModal.test.ts); the collapse register has NO replacement copy at
// all, so its three pins are retired rather than reworded onto a new string. The
// standing rule they leave behind is asserted below instead: no queue code may
// write to the status line.

// --- DOM: showHome -----------------------------------------------------------

function home(): HTMLElement {
  return document.getElementById('main-menu') as HTMLElement;
}

/** The MODE ROW's primary. Selected by TITLE, not by label text: the label is
 *  `SOLO` since Eric's 2026-08-17 ruling, which `SOLO VS AI` also contains. */
function playButton(): HTMLButtonElement {
  return home().querySelector('[title="Deploy alone against other captains"]') as HTMLButtonElement;
}

function soloButton(): HTMLButtonElement {
  return home().querySelector(
    '[title="Deploy alone against a field of AI captains"]',
  ) as HTMLButtonElement;
}

/** A mode button's ONLY child — its big MODE label. Since Eric's 2026-08-19
 *  ruling deleted the sub-lines the button's own `textContent` is just this, but
 *  the accessor stays so the label is asserted structurally rather than by
 *  concatenation. `sublineOf` is RETIRED with the copy it read. */
function labelOf(btn: HTMLButtonElement): HTMLElement {
  return btn.children[0] as HTMLElement;
}

/** The home's top / bottom bar (Eric ruling 2026-11-25: header / main / footer). */
function bar(tag: 'header' | 'footer'): HTMLElement {
  return home().querySelector(`:scope > ${tag}`) as HTMLElement;
}

/** A bar's slot: 0 = left, 1 = center, 2 = right. */
function slot(tag: 'header' | 'footer', i: 0 | 1 | 2): HTMLElement {
  return bar(tag).children[i] as HTMLElement;
}

/** The population block — the one surface liveness still paints — centered in
 *  the top bar. Module scope because two separate describes assert on it (the
 *  register's own block and the F3 stand-down), and a second copy of this
 *  selector would be a second thing to fix the day the block moves again. */
function livenessBlock(): HTMLElement {
  return slot('header', 1).firstElementChild as HTMLElement;
}

/**
 * Every element in the home subtree that ASSERTS its own paint or hit-testing,
 * i.e. that would defeat the yield. `homeYieldStyle` writes TWO properties and
 * BOTH are inherited with identical escape semantics: a descendant asserting
 * `visibility:visible` defeats the root's `hidden` (the cycle-105 defect), and a
 * descendant asserting `pointer-events:auto` would defeat the root's `none` the
 * same way — silently re-opening the "PLAY and the class chip are unreachable
 * while yielded" guarantee. Both vectors are scanned.
 *
 * The test is for the ASSERTING values only. `visibility:hidden` and
 * `pointer-events:none` on a descendant cannot escape anything (hidden under
 * hidden is still hidden), so banning them outright would forbid a legitimate
 * reserved-space slot for no safety gain.
 */
function yieldEscapes(): string[] {
  return [...home().querySelectorAll<HTMLElement>('*')]
    .filter((el) => el.style.visibility === 'visible' || el.style.pointerEvents === 'auto')
    .map((el) => `${el.tagName}[visibility=${el.style.visibility},pointerEvents=${el.style.pointerEvents}]`);
}

function nameInput(): HTMLInputElement {
  return home().querySelector('input') as HTMLInputElement;
}

/** The underplay LINK row — HOW TO PLAY's parent, found by its ROUTE. Every
 *  child is an ANCHOR: Story 7.3 gave HOW TO PLAY a real page and PRIVACY's
 *  treatment, and the 2026-08-28 community links take the same one. */
function underplay(): HTMLElement {
  return home().querySelector('a[href="/how-to-play"]')?.parentElement as HTMLElement;
}

/** The server icon: the top bar's left slot (Eric 2026-11-27), the slot's one
 *  focusable element. */
function serverIcon(): HTMLElement {
  return slot('header', 0).querySelector('[tabindex="0"]') as HTMLElement;
}

function serverTooltip(): HTMLElement {
  return slot('header', 0).querySelector('[role="tooltip"]') as HTMLElement;
}

/** The status notice under CREATE | JOIN (Eric 2026-11-27): the home's one
 *  live `status` region. */
function noticeEl(): HTMLElement {
  return home().querySelector('[role="status"]') as HTMLElement;
}

function statusText(): string {
  return noticeEl().textContent ?? '';
}

/** The class bay's footer primary: the one bay button that is neither a
 *  square nor a Shift chip (found by role, never by label). */
function bayConfirm(): HTMLButtonElement {
  return [...document.querySelectorAll<HTMLButtonElement>('#hc-class-select button')].find(
    (b) => !b.hasAttribute('aria-label') && !b.classList.contains('hc-shiftchip') && !b.classList.contains('hc-hornchip') && b.textContent !== '',
  ) as HTMLButtonElement;
}

function chip(): HTMLElement {
  return home().querySelector('[title="Open the class-select layer"]') as HTMLElement;
}

/** jsdom normalizes an assigned color ('#00d0ff') into its own serialization
 *  ('rgb(0, 208, 255)'). Round-trip the expected hex through a throwaway
 *  element so the comparison is serialization-agnostic. */
function normColor(css: string): string {
  const probe = document.createElement('div');
  probe.style.borderColor = css;
  return probe.style.borderColor;
}

/** Dispatch a keydown on the window (the layer's own listener target). */
function press(key: string): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { key }));
}

/** Dispatch a BUBBLING keydown on an element (models a real key event traveling
 *  up to any window listener — the vector for the insta-pick regression). */
function pressOn(el: HTMLElement, key: string): void {
  el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
}

describe('showHome — first-run vs returning routing', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    home()?.remove();
    document.getElementById('hc-class-select')?.remove();
  });

  // RE-TAKEN (Eric ruling 2026-08-17): the sub-line's prompt is RETIRED with the
  // sub-line itself — the chip's own prompt is now the only first-run signal,
  // and the routing it guards (SOLO opens the bay instead of deploying) is
  // unchanged.
  it('first run: the primary door opens the class bay instead of deploying', () => {
    const onDeploy = vi.fn();
    showHome('0.0.0-test', onDeploy);
    expect(playButton().children.length).toBe(1); // no sub-line survives anywhere
    playButton().click();
    expect(onDeploy).not.toHaveBeenCalled();
    expect(document.getElementById('hc-class-select')).not.toBeNull(); // layer opened
  });

  // RE-TAKEN pin (was "chip shows the class + loadout"): the chip is SLIM now —
  // silhouette, meta, change divider. No loadout sub-line.
  it('returning: the chip is slim (silhouette, meta, divider) and the primary door deploys immediately', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    const onDeploy = vi.fn();
    showHome('0.0.0-test', onDeploy);
    expect(chip().children).toHaveLength(3); // sil, meta, [change] — no loadout slot
    playButton().click();
    expect(onDeploy).toHaveBeenCalledWith('', RETURNING, DEFAULT_SHIFT); // empty callsign → server assigns
    expect(document.getElementById('hc-class-select')).toBeNull(); // no layer, connected
  });

  // Container-fit law (amendment 47): below ~430px viewport width the class
  // name/divider must degrade with an ellipsis inside the chip's border box
  // rather than render past it. jsdom does no layout, so this pins the style
  // properties that make truncation possible (overflow/text-overflow/min-width)
  // rather than simulating the narrow viewport itself.
  it('the class name and CHANGE CLASS divider are styled to clip with an ellipsis, not overflow', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    showHome('0.0.0-test', vi.fn());
    const name = chip().querySelector('div') as HTMLElement;
    expect(name.style.overflow).toBe('hidden');
    expect(name.style.textOverflow).toBe('ellipsis');
    expect(name.style.minWidth).toBe('0px');
    expect(name.style.whiteSpace).toBe('nowrap');
    const divider = chip().children[2] as HTMLElement; // sil, meta, [change]
    expect(divider.style.overflow).toBe('hidden');
    expect(divider.style.textOverflow).toBe('ellipsis');
    expect(divider.style.minWidth).toBe('0px');
  });

  it('first-run SOLO → layer → pick updates the chip without deploying', () => {
    const onDeploy = vi.fn();
    showHome('0.0.0-test', onDeploy);
    const firstRun = chip().textContent;
    playButton().click(); // opens the layer (the default hull pre-highlighted)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: keyOf(PICK) })); // highlight PICK
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); // pick it
    expect(onDeploy).not.toHaveBeenCalled();
    expect(chip().textContent).not.toBe(firstRun); // the first-run prompt gave way to the pick
    expect(chip().textContent).toContain(CLASS_DISPLAY_NAMES[PICK]);
    expect(localStorage.getItem('hullcracker.class')).toBe(PICK); // persisted
  });
});

// Story 6.5 — the port's SECOND door, on the row below the MODE ROW (Eric
// ruling 2026-08-17). DESIGN.md defines exactly one button (Primary: amber
// outline + glow) and has NO secondary spec, so these pins take the treatment
// the story ships: the results modal's two-action precedent ("the secondary is
// the same shape UNLIT"), phosphor rather than amber, and no ⏎ chip (Enter is
// bound to the SOLO primary only — the chip is a truthfulness rule).
describe('showHome — the SOLO VS AI button (Story 6.5)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    home()?.remove();
    document.getElementById('hc-class-select')?.remove();
  });

  // RE-TAKEN AT THE 6.5 SHAPE (Eric ruling 2026-08-19). Story 6.6 had widened
  // this pin to "a label plus ONE sub-line slot"; the sub-lines are deleted, so
  // the pin returns to the bare-button shape of epic-6 amendment 31 — ONE child,
  // and its text is exactly the mode label. That single child is also what makes
  // the settings-yield escape unbuildable (see the yield-escape pin below).
  it('renders TWO mode buttons — each exactly ONE child, its bare mode label', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    showHome('0.0.0-test', vi.fn());
    expect(soloButton()).not.toBeNull();
    expect(soloButton().children.length).toBe(1);
    expect(playButton().children.length).toBe(1);
    // ...and the button says NOTHING beyond that label — no restated hull (the
    // reason amendment 31 struck the first sub-lines), no queue count, no steer.
    for (const btn of [playButton(), soloButton()]) {
      expect(labelOf(btn).textContent).not.toBe('');
      expect(btn.textContent).toBe(labelOf(btn).textContent);
      expect(btn.textContent).not.toContain(CLASS_DISPLAY_NAMES[RETURNING]);
    }
    expect(playButton().textContent).not.toBe(soloButton().textContent);
  });

  it('is on its OWN row, below the mode row that will hold DUO and TRIO', () => {
    showHome('0.0.0-test', vi.fn());
    const modeRow = playButton().parentElement as HTMLElement;
    // Row 1 is a real flex ROW today with one button in it, so DUO/TRIO drop in
    // as siblings with no rewrite (Eric: "in-line with DUO and TRIO modes").
    expect(modeRow.style.flexDirection).toBe('row');
    expect(modeRow.style.justifyContent).toBe('center');
    expect(modeRow.style.flexWrap).toBe('wrap'); // never past the container edge
    expect([...modeRow.children]).toContain(playButton());
    expect([...modeRow.children]).not.toContain(soloButton());
    // Row 2 is the solo door, centered under it — a sibling of the row, not in it.
    const stack = modeRow.parentElement as HTMLElement;
    expect(stack.style.flexDirection).toBe('column');
    expect(stack.style.alignItems).toBe('center');
    // Row 3 (cycle 167, Eric ruling 7) is the private row: CREATE / JOIN, and
    // under it the status notice's reserved slot (Eric 2026-11-27).
    const priv = stack.children[2] as HTMLElement;
    expect([...stack.children]).toEqual([modeRow, soloButton(), priv, noticeEl()]);
    expect([...priv.children].map((b) => b.tagName)).toEqual(['BUTTON', 'BUTTON']);
  });

  it('sits AFTER the mode row in the DOM, so Tab reaches it in reading order', () => {
    showHome('0.0.0-test', vi.fn());
    const buttons = [...home().querySelectorAll('button')];
    expect(buttons.indexOf(soloButton())).toBe(buttons.indexOf(playButton()) + 1);
    // A real <button>: focusable and Enter/Space-activatable by the platform, so
    // it needs no role/tabindex shim — and it must never be taken OUT of tab
    // order by one.
    expect(soloButton().tagName).toBe('BUTTON');
    expect(soloButton().tabIndex).toBeGreaterThanOrEqual(0);
    expect(soloButton().hasAttribute('disabled')).toBe(false);
  });

  it('is the UNLIT secondary: phosphor outline, NO amber, NO glow', () => {
    showHome('0.0.0-test', vi.fn());
    expect(soloButton().style.borderColor).toBe('var(--hc-phosphor)');
    expect(soloButton().style.borderWidth).toBe('1px'); // outline, never a filled slab
    expect(soloButton().style.boxShadow).toBe(''); // the glow is the primary's alone
    // Amber is the ACTION register and DESIGN.md forbids it as decoration; it
    // must not appear anywhere on this control.
    expect(soloButton().getAttribute('style')).not.toContain('amber');
    const label = soloButton().firstElementChild as HTMLElement;
    expect(label.style.color).toBe('var(--hc-phosphor)');
    expect(label.style.letterSpacing).toBe('0.34em'); // mono uppercase, letter-spaced
    expect(label.textContent).toBe((label.textContent ?? '').toUpperCase());
  });

  it('the SOLO primary keeps the lit amber register beside it', () => {
    showHome('0.0.0-test', vi.fn());
    expect(playButton().style.borderColor).toBe('var(--hc-amber)');
    expect(playButton().style.boxShadow).not.toBe(''); // the primary's glow
    expect((playButton().firstElementChild as HTMLElement).style.color).toBe('var(--hc-amber)');
    // Both boxes are the same shape — the ONLY difference is lit vs unlit.
    //
    // REVISED (F10): the shipped pin compared `style.height`, which is `''` on
    // both buttons (neither pins a height — they HUG, see the container-fit
    // block below), so it passed vacuously. It asserts the properties that
    // actually carry the shape instead. The sub-line slot left the shape with
    // the copy (Eric ruling 2026-08-19); `children` still pins the count, which
    // is now 1 on both.
    const shape = (b: HTMLButtonElement): Record<string, string> => ({
      width: b.style.width,
      maxWidth: b.style.maxWidth,
      minHeight: b.style.minHeight,
      padding: b.style.padding,
      boxSizing: b.style.boxSizing,
      borderRadius: b.style.borderRadius,
      borderWidth: b.style.borderWidth,
      borderStyle: b.style.borderStyle,
      display: b.style.display,
      flexDirection: b.style.flexDirection,
      alignItems: b.style.alignItems,
      justifyContent: b.style.justifyContent,
      children: String(b.children.length),
    });
    expect(shape(playButton())).toEqual(shape(soloButton()));
    expect(shape(playButton()).minHeight).not.toBe(''); // not vacuous: real values
    expect(shape(playButton()).children).toBe('1'); // label only, no sub-line slot
    // ...and the whole difference between them is which register they wear.
    expect(playButton().style.borderColor).not.toBe(soloButton().style.borderColor);
  });

  it('carries NO ⏎ chip — Enter is bound to the SOLO primary only', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    showHome('0.0.0-test', vi.fn());
    expect(soloButton().textContent).not.toContain('⏎');
    expect(playButton().textContent).not.toContain('⏎');
  });

  it('Enter in the callsign field still runs the SOLO primary, never the solo-vs-AI door', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    const onDeploy = vi.fn();
    const onSolo = vi.fn();
    showHome('0.0.0-test', onDeploy, vi.fn(), onSolo);
    const input = nameInput();
    input.focus();
    pressOn(input, 'Enter');
    expect(onDeploy).toHaveBeenCalledTimes(1);
    expect(onSolo).not.toHaveBeenCalled();
  });

  it('a click deploys through the SOLO door with the same callsign + class', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    const onDeploy = vi.fn();
    const onSolo = vi.fn();
    showHome('0.0.0-test', onDeploy, vi.fn(), onSolo);
    nameInput().value = 'skipper';
    soloButton().click();
    expect(onSolo).toHaveBeenCalledWith('skipper', RETURNING, DEFAULT_SHIFT);
    expect(onDeploy).not.toHaveBeenCalled(); // the two doors never cross
    expect(localStorage.getItem('hullcracker.name')).toBe('skipper'); // callsign persisted
  });

  it('first run: the solo button opens the class bay instead of deploying', () => {
    const onSolo = vi.fn();
    showHome('0.0.0-test', vi.fn(), vi.fn(), onSolo);
    soloButton().click();
    expect(onSolo).not.toHaveBeenCalled();
    expect(document.getElementById('hc-class-select')).not.toBeNull();
  });

  // RE-TAKEN (Eric ruling 2026-08-17): was "a class pick updates BOTH sub-lines".
  // There are no sub-lines now, so the pin becomes the inverse — a class pick
  // must leave the button labels ALONE, since they are mode labels, not context.
  it('a class pick in the bay leaves both button labels untouched', () => {
    showHome('0.0.0-test', vi.fn());
    const labels = [labelOf(playButton()).textContent, labelOf(soloButton()).textContent];
    playButton().click(); // first-run: opens the bay
    press(keyOf(PICK));
    press('Enter');
    expect([labelOf(playButton()).textContent, labelOf(soloButton()).textContent]).toEqual(labels);
    expect(chip().textContent).toContain(CLASS_DISPLAY_NAMES[PICK]); // ...the chip took the pick
  });

  it('setBusy dims BOTH doors, and a busy solo press cannot start a second join', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    const onSolo = vi.fn();
    const handle = showHome('0.0.0-test', vi.fn(), vi.fn(), onSolo);
    handle.setBusy(true);
    expect(soloButton().style.opacity).toBe('0.4');
    expect(playButton().style.opacity).toBe('0.4');
    soloButton().click();
    expect(onSolo).not.toHaveBeenCalled();
    handle.setBusy(false);
    expect(soloButton().style.opacity).toBe('1');
  });

  // R4 (no lie on screen): the solo path never enters the pool, so the queue's
  // waiting surface must never appear on it — not before, not during, not after.
  it('never opens the queue modal on the solo path', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    const handle = showHome('0.0.0-test', vi.fn(), vi.fn(), vi.fn());
    soloButton().click();
    handle.setBusy(true);
    handle.setStatus('STATUS-A', 'info');
    expect(statusText()).toBe('STATUS-A');
    expect(document.getElementById('queue-modal')).toBeNull();
  });

  it('the solo button is never accent-tinted (it is a system register, like PLAY)', () => {
    showHome('0.0.0-test', vi.fn());
    const hue = normColor(OWN_ACCENT.accent);
    expect(soloButton().style.borderColor).not.toBe(hue);
    expect(nameInput().style.borderColor).toBe(hue); // ...but the callsign still is
  });
});

describe('showHome — layer interaction guards (Story 1.14 review fixes)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    home()?.remove();
    document.getElementById('hc-class-select')?.remove();
  });

  it('first-run Enter on the callsign field OPENS the layer without insta-picking (bubble guard)', () => {
    const onDeploy = vi.fn();
    showHome('0.0.0-test', onDeploy);
    const input = nameInput();
    input.focus();
    pressOn(input, 'Enter'); // the SAME keystroke that opens the layer must not reach it
    expect(document.getElementById('hc-class-select')).not.toBeNull(); // layer opened
    expect(localStorage.getItem('hullcracker.class')).toBeNull(); // ...and no card was picked
    expect(onDeploy).not.toHaveBeenCalled();
  });

  it('Enter in the callsign field does NOT deploy while the layer is open (fix 4)', () => {
    localStorage.setItem('hullcracker.class', RETURNING); // returning: Enter would normally deploy
    const onDeploy = vi.fn();
    showHome('0.0.0-test', onDeploy);
    chip().click(); // open the layer
    expect(document.getElementById('hc-class-select')).not.toBeNull();
    const input = nameInput();
    input.focus();
    pressOn(input, 'Enter');
    expect(onDeploy).not.toHaveBeenCalled();
  });

  it('hide() tears down an open layer — no orphaned window listener into the game (fix 6)', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    const handle = showHome('0.0.0-test', vi.fn());
    chip().click();
    expect(document.getElementById('hc-class-select')).not.toBeNull();
    handle.hide();
    expect(document.getElementById('hc-class-select')).toBeNull(); // closed alongside the home
  });

  it('refocuses the callsign field after a layer pick so Enter=PLAY lives again (fix 8)', () => {
    showHome('0.0.0-test', vi.fn());
    playButton().click(); // first-run: opens the layer (blurs the input)
    press(keyOf(PICK));
    press('Enter'); // pick it → layer closes
    expect(document.activeElement).toBe(nameInput());
  });
});

describe('showHome — no color picker; the port chrome wears the OWN accent (Story 10.4, R6)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    home()?.remove();
    document.getElementById('hc-class-select')?.remove();
  });

  it('renders NO swatches anywhere on the home surface', () => {
    showHome('0.0.0-test', vi.fn());
    expect(home().querySelectorAll('button[aria-label^="hue "]').length).toBe(0);
  });

  it('tints the callsign field + chip with the own accent (no amber accents)', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    showHome('0.0.0-test', vi.fn());
    const accent = normColor(OWN_ACCENT.accent);
    expect(nameInput().style.borderColor).toBe(accent);
    expect(chip().style.borderColor).toBe(accent);
    expect(chip().style.boxShadow).not.toBe(''); // accent glow
  });

  it('the callsign focus ring lights on focus, and it lifts on blur', () => {
    showHome('0.0.0-test', vi.fn());
    const input = nameInput();
    input.focus();
    expect(input.style.boxShadow).not.toBe('none');
    expect(input.style.boxShadow).not.toBe('');
    input.blur();
    expect(input.style.boxShadow).toBe('none');
  });

  // The accent paint must never land on a deploy button, while the
  // chip/callsign both get it.
  it('the SOLO primary is never accent-tinted — the amber action register stays amber', () => {
    showHome('0.0.0-test', vi.fn());
    const accent = normColor(OWN_ACCENT.accent);
    expect(playButton().style.borderColor).not.toBe(accent);
    expect(playButton().style.boxShadow).not.toContain(accent);
    expect(nameInput().style.borderColor).toBe(accent); // ...but the callsign does
  });

  it('the server icon keeps the probe register (never accent-tinted)', () => {
    const handle = showHome('0.0.0-test', vi.fn());
    handle.setServerProbe('ready');
    expect(serverIcon().style.color).toBe(probeColor('ready'));
    expect(serverIcon().style.color).not.toBe(normColor(OWN_ACCENT.accent));
  });
});

describe('showHome — CONFIRM SELECTION saves the class WITHOUT deploying', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    home()?.remove();
    document.getElementById('hc-class-select')?.remove();
  });

  it('click: class persisted, bay closes back to port, NO connection attempted', () => {
    const onDeploy = vi.fn();
    showHome('0.0.0-test', onDeploy);
    playButton().click(); // first-run SOLO opens the bay (the default hull pre-highlighted)
    press(keyOf(PICK));
    bayConfirm().click();
    expect(localStorage.getItem('hullcracker.class')).toBe(PICK);
    expect(onDeploy).not.toHaveBeenCalled(); // the buttons are the ONLY deploy path
    expect(document.getElementById('hc-class-select')).toBeNull();
    expect(chip().textContent).toContain(CLASS_DISPLAY_NAMES[PICK]); // the chip took the pick
  });

  it('Enter in the bay confirms the same way (no deploy)', () => {
    const onDeploy = vi.fn();
    showHome('0.0.0-test', onDeploy);
    playButton().click();
    press(keyOf(PICK));
    press('Enter');
    expect(localStorage.getItem('hullcracker.class')).toBe(PICK);
    expect(onDeploy).not.toHaveBeenCalled();
  });

  it('ESC still closes with the class unchanged (semantics untouched)', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    const onDeploy = vi.fn();
    showHome('0.0.0-test', onDeploy);
    chip().click();
    press(keyOf(PICK)); // move the highlight — ESC must not commit it
    press('Escape');
    expect(localStorage.getItem('hullcracker.class')).toBe(RETURNING);
    expect(onDeploy).not.toHaveBeenCalled();
    expect(document.getElementById('hc-class-select')).toBeNull();
  });
});

describe('showHome — the settings gear (Story 2.3: the inert note is gone)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => home()?.remove());

  it('gear click fires the settings callback', () => {
    const onSettings = vi.fn();
    showHome('0.0.0-test', vi.fn(), onSettings);
    (home().querySelector('[title="Settings"]') as HTMLElement).click();
    expect(onSettings).toHaveBeenCalledTimes(1);
  });

  it('home ESC toggles settings too (mirrors the gear and the in-match ESC)', () => {
    const onSettings = vi.fn();
    showHome('0.0.0-test', vi.fn(), onSettings);
    nameInput().blur();
    press('Escape');
    expect(onSettings).toHaveBeenCalledTimes(1);
  });

  it('ESC in the callsign field is left to the field, not the overlay', () => {
    const onSettings = vi.fn();
    showHome('0.0.0-test', vi.fn(), onSettings);
    nameInput().focus();
    press('Escape');
    expect(onSettings).not.toHaveBeenCalled();
  });

  // --- REGRESSION (Story 2.3 review gate): the home must YIELD --------------
  // The ratified z register puts the settings overlay (1050) UNDER this
  // fullscreen home (1100), which hit-tests every pixel — so from the gear the
  // panel was both obscured AND unclickable (every click landed on the home).

  it('homeYieldStyle: hidden + inert while settings is open, restored when it closes', () => {
    expect(homeYieldStyle(true)).toEqual({ visibility: 'hidden', pointerEvents: 'none' });
    expect(homeYieldStyle(false)).toEqual({ visibility: 'visible', pointerEvents: 'auto' });
  });

  it('setYielded takes the whole home surface out of hit-testing, and puts it back', () => {
    const handle = showHome('0.0.0-test', vi.fn(), vi.fn());
    handle.setYielded(true);
    expect(home().style.visibility).toBe('hidden');
    expect(home().style.pointerEvents).toBe('none');
    handle.setYielded(false);
    expect(home().style.visibility).toBe('visible');
    expect(home().style.pointerEvents).toBe('auto');
  });

  // --- REGRESSION (Eric report 2026-08-19, cycle 105): NOTHING ESCAPES THE YIELD
  // The two mode-button sub-lines rendered ON TOP of the open settings panel.
  // `paintModeSubline()` wrote `el.style.visibility = 'visible'` on those spans,
  // and `visibility` is an INHERITED property — a descendant asserting `visible`
  // OVERRIDES the ancestor `hidden` the yield sets on the home ROOT. They were
  // the only descendants in the whole tree that did so, and the home sits at
  // z 1100 above settings at 1050, so they floated over the panel. Deleting the
  // copy removed the writer; this pin keeps it removed.
  //
  // ASSERTED ON INLINE STYLE, DELIBERATELY, NOT `getComputedStyle`: jsdom has no
  // layout engine and its inheritance of `visibility` is not a dependable oracle
  // (it would happily agree with a broken tree). The INLINE WRITE *is* the defect
  // mechanism, so the inline style is the honest thing to assert on — a subtree
  // where no descendant ASSERTS itself cannot escape the yield in any engine.
  //
  // BOTH HALVES OF THE YIELD ARE SCANNED, not just the one that broke: `pointer-
  // events` is inherited too, so a descendant asserting `auto` would defeat the
  // inertness guarantee exactly as `visibility:visible` defeated the paint one.
  // See `yieldEscapes()`.
  //
  // SCOPE, STATED HONESTLY: this pin walks the home SUBTREE. The port's two
  // sibling surfaces (queue modal z 1150, class bay 1200) are `document.body`
  // children outside the yield and are unreachable-or-ratified by other means;
  // it cannot speak for them. See deferred-work.md. (The consent bar's z-1250
  // rung was the third until Story 7.4 deleted the card.)
  it('yield escape: NO descendant asserts paint or hit-testing while yielded', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    const handle = showHome('0.0.0-test', vi.fn(), vi.fn());
    handle.setLiveness(livePayload()); // the payload that used to paint `visible`
    handle.setYielded(true);
    expect(home().style.visibility).toBe('hidden'); // the root yields...
    expect(home().style.pointerEvents).toBe('none'); // ...on both properties...
    // ...the tree is genuinely populated (so the scan below is not vacuous)...
    expect(home().querySelectorAll('*').length).toBeGreaterThan(10);
    expect(yieldEscapes()).toEqual([]); // ...and nothing under it argues.
    // The buttons in particular: they are what carried the escape hatch.
    for (const btn of [playButton(), soloButton()]) {
      for (const el of [btn, ...btn.querySelectorAll<HTMLElement>('*')]) {
        expect(el.style.visibility).not.toBe('visible');
        expect(el.style.pointerEvents).not.toBe('auto');
      }
    }
  });

  it('reverse stacking holds: PLAY and the class chip are unreachable while yielded', () => {
    const onDeploy = vi.fn();
    const handle = showHome('0.0.0-test', onDeploy, vi.fn());
    handle.setYielded(true);
    // `pointer-events: none` is what makes this true in a real browser; the
    // style IS the contract (jsdom dispatches clicks regardless of hit-testing).
    expect(home().style.pointerEvents).toBe('none');
    expect(home().style.visibility).toBe('hidden');
    expect(onDeploy).not.toHaveBeenCalled();
  });

  it('a focused VOLUME SLIDER does not swallow home ESC (only text fields do)', () => {
    const onSettings = vi.fn();
    showHome('0.0.0-test', vi.fn(), onSettings);
    const range = document.createElement('input');
    range.type = 'range';
    document.body.appendChild(range);
    range.focus();
    press('Escape');
    expect(onSettings).toHaveBeenCalledTimes(1);
    range.remove();
  });

  // --- Eric 2026-08-18: ESC while the QUEUE MODAL is open ---------------------

  it('ESC CANCELS THE QUEUE while the modal is open, and never opens settings there', () => {
    // Eric ruling 2026-08-18: "ESC could/should cancel the queue and close the
    // modal." It goes through the SAME canceller the CANCEL button uses, so a
    // pooled wait has ONE exit rather than two that can drift.
    //
    // It must not ALSO toggle settings: the ratified z register puts settings at
    // 1050, UNDER the modal at 1150, and the modal is not part of the home
    // overlay so setYielded cannot hide it — an ESC that opened settings here
    // would raise a panel the player could neither see nor click.
    const onSettings = vi.fn();
    const cancel = vi.fn();
    const handle = showHome('0.0.0-test', vi.fn(), onSettings);
    handle.setCancel(cancel);
    nameInput().blur();
    press('Escape');
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(onSettings).not.toHaveBeenCalled();
    // Tearing the modal down is the CANCELLER's business (it rejects `connect`,
    // which drives `setCancel(null)`) — not this handler's, which is why the
    // modal is still standing here with only a stubbed canceller.
    expect(document.getElementById('queue-modal')).not.toBeNull();
    // ...and settings comes straight back once the modal is gone.
    handle.setCancel(null);
    press('Escape');
    expect(onSettings).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledTimes(1); // not called a second time
    document.getElementById('queue-modal')?.remove();
  });

  // STORY 7.3 RETIRED THE STUB: there is a page behind the link now, so the
  // link must be a real anchor to it — never a scripted span.
  it('the how-to-play link is a REAL anchor to /how-to-play', () => {
    showHome('0.0.0-test', vi.fn());
    const howto = home().querySelector('a[href="/how-to-play"]') as HTMLAnchorElement | null;
    expect(howto).not.toBeNull();
    expect(howto?.tagName).toBe('A');
    expect((howto?.textContent ?? '').trim()).not.toBe('');
  });
});

// Cycle 87 — the wordmark tagline is now a random draw from HOME_TAGLINES
// instead of the fixed "LAST HULL FLOATING WINS" line (Eric ruling
// 2026-08-14: the win-condition copy moves to HOW TO PLAY and does not join
// the pool). Style/position pins per amendment 47 (container-fit).
describe('showHome — wordmark tagline (cycle 87: random pun, not a fixed line)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => home()?.remove());

  /** The wordmark block: the h1's own wrapper, first thing in the console row. */
  function wordmarkChildren(): HTMLElement[] {
    return [...((home().querySelector('h1') as HTMLElement).parentElement as HTMLElement).children] as HTMLElement[];
  }

  it('renders a HOME_TAGLINES member as the tagline', () => {
    showHome('0.0.0-test', vi.fn());
    const [, tagline] = wordmarkChildren();
    expect(HOME_TAGLINES).toContain(tagline.textContent);
  });

  // The version line left the block for the bottom bar (Eric 2026-11-25), so
  // the block is [mark, tagline].
  it('wordmark is exactly [mark, tagline], style untouched', () => {
    showHome('0.0.0-test', vi.fn());
    const [mark, tagline] = wordmarkChildren();
    expect(wordmarkChildren().length).toBe(2);
    expect((mark.textContent ?? '').trim()).not.toBe('');
    expect(tagline.style.letterSpacing).toBe('0.44em');
    expect(tagline.style.color).toBe('var(--hc-phosphor)');
  });

  // Cycle 118 — Eric ruled the `RT PROTOTYPE // ` prefix off the version
  // register: "get rid of the 'RT PROTPTYPE //' on the homepage. Just leave
  // the version." The register carries the version and nothing else. Since
  // 2026-11-25 it sits in the bottom bar's left slot, after the copyright.
  it('the version register carries the build version it was handed', () => {
    showHome('0.0.0-test', vi.fn());
    const [copy, ver] = [...slot('footer', 0).children] as HTMLElement[];
    expect(copy.id).toBe(HOME_COPYRIGHT_ID);
    expect(ver.textContent).toContain('0.0.0-test');
  });
});

describe('showHome — the server icon and the notice via the handle (Eric 2026-11-27)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    home()?.remove();
    vi.useRealTimers();
  });

  /** The tooltip's status words, in row order. */
  const tipStatuses = (): string[] =>
    [...serverTooltip().children].filter((_, i) => i % 2 === 1).map((c) => c.textContent ?? '');

  it('boots with a blank notice and the icon probing, then follows the probe', () => {
    const handle = showHome('0.0.0-test', vi.fn());
    expect(statusText()).toBe('');
    expect(serverIcon().style.color).toBe(probeColor('probing'));
    for (const state of ['ready', 'unreachable', 'probing'] as const) {
      handle.setServerProbe(state);
      expect(serverIcon().style.color).toBe(probeColor(state));
      expect(tipStatuses()).toEqual(serviceStatusLines(state).map((l) => l.status));
    }
  });

  it('setStatus shows the text in the notice, which clears itself after hold + fade', () => {
    vi.useFakeTimers();
    const handle = showHome('0.0.0-test', vi.fn());
    handle.setStatus('STATUS-A', 'info');
    expect(statusText()).toBe('STATUS-A');
    vi.advanceTimersByTime(CLIENT_CONFIG.homeNoticeHoldMs + CLIENT_CONFIG.homeNoticeFadeMs);
    expect(statusText()).toBe('');
  });

  it('a late probe never touches the notice, and a message never touches the icon', () => {
    const handle = showHome('0.0.0-test', vi.fn());
    handle.setStatus('CONNECT-A', 'info');
    handle.setServerProbe('unreachable');
    expect(statusText()).toBe('CONNECT-A');
    handle.setServerProbe('ready');
    expect(statusText()).toBe('CONNECT-A');
    handle.setStatus('FAILURE-A', 'denied');
    expect(serverIcon().style.color).toBe(probeColor('ready'));
  });

  it('clearStatus blanks the notice now and leaves the icon alone', () => {
    vi.useFakeTimers();
    const handle = showHome('0.0.0-test', vi.fn());
    handle.setServerProbe('ready');
    const before = vi.getTimerCount();
    handle.setStatus('STATUS-A', 'info');
    handle.clearStatus();
    expect(statusText()).toBe('');
    expect(serverIcon().style.color).toBe(probeColor('ready'));
    expect(vi.getTimerCount()).toBe(before);
  });

  it('hide() mid-hold cancels the notice timer', () => {
    vi.useFakeTimers();
    const handle = showHome('0.0.0-test', vi.fn());
    const before = vi.getTimerCount();
    handle.setStatus('STATUS-A', 'info');
    expect(vi.getTimerCount()).toBe(before + 1);
    handle.hide();
    expect(vi.getTimerCount()).toBe(before);
  });

  it('a re-mount without hide() does not leak the old notice timer', () => {
    vi.useFakeTimers();
    const first = showHome('0.0.0-test', vi.fn());
    first.setStatus('STATUS-A', 'info');
    const old = noticeEl();
    showHome('0.0.0-test', vi.fn());
    expect(noticeEl()).not.toBe(old);
    vi.advanceTimersByTime(CLIENT_CONFIG.homeNoticeHoldMs + CLIENT_CONFIG.homeNoticeFadeMs);
    // The old notice's hold never ran out: its fade (opacity) and its clear
    // (text) were both cancelled with it.
    expect(old.style.opacity).toBe('1');
    expect(old.textContent).toBe('STATUS-A');
  });

  it('the notice slot keeps its reserved height whether blank or speaking', () => {
    const handle = showHome('0.0.0-test', vi.fn());
    const blank = noticeEl().style.height;
    expect(blank).toMatch(/^var\(--hc-/);
    handle.setStatus('STATUS-A', 'denied');
    expect(noticeEl().style.height).toBe(blank);
    handle.clearStatus();
    expect(noticeEl().style.height).toBe(blank);
  });

  it('setBusy dims + un-dims the PLAY button', () => {
    const handle = showHome('0.0.0-test', vi.fn());
    handle.setBusy(true);
    expect(playButton().style.opacity).toBe('0.4');
    handle.setBusy(false);
    expect(playButton().style.opacity).toBe('1');
  });

  it('a busy press after the notice has faded re-shows the last message on a fresh hold', () => {
    vi.useFakeTimers();
    localStorage.setItem('hullcracker.class', RETURNING);
    const handle = showHome('0.0.0-test', vi.fn());
    handle.setBusy(true);
    handle.setStatus('LIVE-LINE', 'info');
    vi.advanceTimersByTime(CLIENT_CONFIG.homeNoticeHoldMs + CLIENT_CONFIG.homeNoticeFadeMs);
    expect(statusText()).toBe('');
    playButton().click();
    expect(statusText()).toBe('LIVE-LINE');
    vi.advanceTimersByTime(CLIENT_CONFIG.homeNoticeHoldMs - 1);
    expect(noticeEl().style.opacity).toBe('1');
    expect(statusText()).toBe('LIVE-LINE');
  });

  it('a busy press after clearStatus() paints nothing', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    const handle = showHome('0.0.0-test', vi.fn());
    handle.setBusy(true);
    handle.setStatus('LIVE-LINE', 'info');
    handle.clearStatus();
    playButton().click();
    expect(statusText()).toBe('');
  });

  it('a new busy cycle never re-shows a prior attempt\'s failure', () => {
    vi.useFakeTimers();
    localStorage.setItem('hullcracker.class', RETURNING);
    const handle = showHome('0.0.0-test', vi.fn());
    handle.setBusy(true);
    handle.setStatus('OLD-FAILURE', 'denied');
    handle.setBusy(false);
    vi.advanceTimersByTime(CLIENT_CONFIG.homeNoticeHoldMs + CLIENT_CONFIG.homeNoticeFadeMs);
    expect(statusText()).toBe('');
    handle.setBusy(true);
    playButton().click();
    expect(statusText()).toBe('');
  });

  it('a PLAY press mid-join RE-SHOWS the last message rather than stamping a connecting line', () => {
    // Never-silence: a press while busy re-shows the last message (restarting
    // its hold), never a different fixed line.
    localStorage.setItem('hullcracker.class', RETURNING);
    const onDeploy = vi.fn();
    const handle = showHome('0.0.0-test', onDeploy);
    handle.setBusy(true);
    handle.setStatus('LIVE-LINE', 'info');
    playButton().click();
    expect(onDeploy).not.toHaveBeenCalled(); // still busy — no second join
    expect(statusText()).toBe('LIVE-LINE'); // byte-identical: nothing was stamped over it
  });
});

describe('showHome — setCancel drives the QUEUE MODAL (Story 6.1 plumbing, Eric 2026-08-18)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    home()?.remove();
    document.getElementById('queue-modal')?.remove();
  });

  function modal(): HTMLElement | null {
    return document.getElementById('queue-modal');
  }

  function modalCancel(): HTMLButtonElement {
    return document.getElementById('queue-modal-cancel') as HTMLButtonElement;
  }

  it('opens the modal with a canceller and closes it again with null', () => {
    const handle = showHome('0.0.0-test', vi.fn());
    expect(modal()).toBeNull();
    handle.setCancel(vi.fn());
    expect(modal()).not.toBeNull();
    handle.setCancel(null);
    expect(modal()).toBeNull();
  });

  it('opens the window on the phase the door names, and setQueue moves it (epic-13 amendment 15)', () => {
    const phaseShown = (): string | undefined =>
      document.getElementById('queue-modal-status')?.dataset.phase;
    const handle = showHome('0.0.0-test', vi.fn());
    for (const opens of QUEUE_PHASES) {
      handle.setCancel(vi.fn(), opens); // the queue's door, then Solo vs AI's
      expect(phaseShown()).toBe(opens);
      for (const phase of QUEUE_PHASES) {
        handle.setQueue({ phase });
        expect(phaseShown()).toBe(phase);
      }
      handle.setCancel(null); // the seat arrived
      expect(modal()).toBeNull();
    }
  });

  it('THE HOME CARRIES NO CANCEL OF ITS OWN — the underplay span is retired', () => {
    // It lived in the HOW TO PLAY row, which the modal now covers, so it could
    // never have been seen or clicked while it was meaningful. Deleted rather
    // than left invisible (the no-dead-knobs rule).
    const handle = showHome('0.0.0-test', vi.fn());
    handle.setCancel(vi.fn());
    expect(home().querySelector('[title="Leave the queue"]')).toBeNull();
    expect(home().querySelector('#queue-modal-cancel')).toBeNull(); // the only CANCEL is the modal's
  });

  it('CANCEL fires the canceller AND closes the modal in the same press', () => {
    const cancel = vi.fn();
    const handle = showHome('0.0.0-test', vi.fn());
    handle.setCancel(cancel);
    modalCancel().click();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(modal()).toBeNull(); // instant, not waiting on connect() to reject
  });

  it('a re-open never stacks a second overlay', () => {
    const handle = showHome('0.0.0-test', vi.fn());
    handle.setCancel(vi.fn());
    handle.setCancel(vi.fn());
    expect(document.querySelectorAll('#queue-modal').length).toBe(1);
  });

  it('hide() takes the modal with it — it is a SIBLING of the home overlay', () => {
    const handle = showHome('0.0.0-test', vi.fn());
    handle.setCancel(vi.fn());
    handle.hide();
    expect(modal()).toBeNull();
  });
});

// --- Story 6.6: the liveness register ---------------------------------------

/** A well-formed `/liveness` payload, with its deadline ALREADY localized to
 *  the client clock (net/liveness.ts does that at the boundary). */
function livePayload(over: Partial<LivenessPayload> = {}): LivenessPayload {
  return {
    playersOnline: 23,
    liveGames: 2,
    queue: { pooled: 3, min: 2, cap: 20, deadlineAt: null },
    modes: { standard: { players: 20, games: 1 }, soloVsAi: { players: 3, games: 1 } },
    serverNow: 1_000_000,
    ...over,
  };
}

describe('livenessLines — the global population register', () => {
  it('renders the honest ZERO rather than hiding (Eric ruling)', () => {
    // "Nobody is here yet" is a fact the player needs at beta population;
    // hiding it is what makes an empty server read as a broken one.
    const lines = livenessLines(livePayload({ playersOnline: 0, liveGames: 0 }));
    expect(lines).not.toBeNull();
    expect(lines?.players).toMatch(/\b0$/);
    expect(lines?.games).toMatch(/\b0$/);
  });

  it('prints the players count and the games count, uppercase', () => {
    const lines = livenessLines(livePayload({ playersOnline: 23, liveGames: 2 }));
    expect(lines?.players).toMatch(/\b23$/);
    expect(lines?.games).toMatch(/\b2$/);
    expect(lines?.players.replace(/\d+$/, '')).not.toBe(lines?.games.replace(/\d+$/, '')); // two different lines
    expect(lines?.players).toBe(lines?.players.toUpperCase());
  });

  it('is the ONE absence: an unavailable read renders nothing at all', () => {
    expect(livenessLines(null)).toBeNull();
  });

  it('carries no per-mode breakdown — exactly the two lines (that ships in the endpoint only, Eric)', () => {
    const lines = livenessLines(livePayload());
    expect(Object.keys(lines ?? {}).sort()).toEqual(['games', 'players']);
    // The per-mode counts (20 standard, 3 solo) reach neither line.
    expect(lines?.players).toMatch(/\b23$/);
    expect(lines?.games).toMatch(/\b2$/);
  });
});

// RETIRED (Eric ruling 2026-08-19): the whole `queueButtonSubline` block — the
// verbatim-copy pin, the cap-off-the-payload pin, the no-state-machine pin, the
// deadline-indifference pin and the null-queue pin. The reducer is DELETED with
// the sub-line it fed: *"Just get rid of that text entirely instead of fixing
// it, i changed my mind, it doesn't need to be there."* Retired rather than bent
// onto new copy, in the standing style — there is no replacement string, so
// there is nothing left for them to assert. (The queue MODAL's own count line
// left with epic-13 amendment 15 d; its contract is in queueModal.test.ts.)
//
// What survives them is the NEGATIVE pin (the rendered home contains neither
// `QUEUED` nor `STARTS INSTANTLY`) and the STRUCTURAL yield-escape pin above.

describe('showHome — the liveness surfaces (Story 6.6)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    home()?.remove();
    document.getElementById('hc-class-select')?.remove();
  });

  // SUPERSEDES the 2026-08-18 BOTTOM-LEFT pin (Eric ruling 2026-11-25, "A3 ·
  // Banded Bars"): the register and the server readout live in the top bar, the
  // gear in its right slot, and nothing in the home is absolutely positioned
  // ("Absolute positioning is the fucking devil") — the bars are grid rows. The
  // ONE exception is the server icon's tooltip (Eric 2026-11-27), which floats
  // off its own wrapper so it never pushes the bars.
  it('lives in the top bar: server icon left, liveness center, gear right; nothing absolute', () => {
    showHome('0.0.0-test', vi.fn());
    const header = bar('header');
    const gear = home().querySelector('[title="Settings"]') as HTMLElement;
    expect(header.children).toHaveLength(3);
    expect(slot('header', 0).contains(serverIcon())).toBe(true);
    expect(slot('header', 1).contains(livenessBlock())).toBe(true);
    expect(slot('header', 2).contains(gear)).toBe(true);
    for (const el of home().querySelectorAll<HTMLElement>('*')) {
      if (el === serverTooltip()) continue;
      expect(['absolute', 'fixed']).not.toContain(el.style.position);
    }
  });

  it('is still a readout: no pointer events, and it still renders the honest zero', () => {
    const handle = showHome('0.0.0-test', vi.fn());
    expect(livenessBlock().style.pointerEvents).toBe('none');
    const zero = livePayload({ playersOnline: 0, liveGames: 0 });
    handle.setLiveness(zero);
    expect(livenessBlock().textContent).toContain(livenessLines(zero)?.players);
  });

  it('does not render at all until a payload arrives, and hides again on an outage', () => {
    // RE-TAKEN (Eric ruling 2026-08-19): the sub-line half of this pin is gone
    // with the sub-line. The register is the ONLY thing liveness paints now, and
    // it hides by `display`, which is not an inherited property and therefore
    // never argued with the yield.
    const handle = showHome('0.0.0-test', vi.fn());
    const doors = [playButton().textContent, soloButton().textContent];
    expect(livenessBlock().style.display).toBe('none');
    handle.setLiveness(livePayload());
    expect(livenessBlock().style.display).toBe('flex');
    handle.setLiveness(null);
    expect(livenessBlock().style.display).toBe('none');
    // A payload arriving and going away again writes NOTHING to the buttons.
    expect([playButton().textContent, soloButton().textContent]).toEqual(doors);
  });

  it('paints the two lines, the players line over the games line', () => {
    const handle = showHome('0.0.0-test', vi.fn());
    const payload = livePayload({ playersOnline: 23, liveGames: 2 });
    handle.setLiveness(payload);
    const [players, games] = [...livenessBlock().children] as HTMLElement[];
    expect(players.textContent).toBe(livenessLines(payload)?.players);
    expect(games.textContent).toBe(livenessLines(payload)?.games);
  });

  it('renders a genuine ZERO rather than disappearing', () => {
    const handle = showHome('0.0.0-test', vi.fn());
    // The empty-server payload as the SERVER now sends it: an emitted queue
    // block with a pool of zero, never a null the client has to guess at (F7).
    const empty = livePayload({
      playersOnline: 0,
      liveGames: 0,
      queue: { pooled: 0, min: 2, cap: 20, deadlineAt: null },
    });
    handle.setLiveness(empty);
    expect(livenessBlock().style.display).toBe('flex');
    expect(livenessBlock().textContent).toContain(livenessLines(empty)?.players);
  });

  it('is Geist Mono, uppercase, and NEVER text-muted (DESIGN.md:153, load-bearing numbers)', () => {
    const handle = showHome('0.0.0-test', vi.fn());
    handle.setLiveness(livePayload());
    for (const el of [...livenessBlock().children] as HTMLElement[]) {
      expect(el.style.font).toContain('var(--hc-font-mono)');
      expect(el.style.textTransform).toBe('uppercase');
      expect(el.style.color).toBe('var(--hc-phosphor)');
      expect(el.getAttribute('style')).not.toContain('text-muted');
    }
  });

  // RETIRED (Eric ruling 2026-08-19): the two steer-copy pins. The copy is
  // DELETED, not reworded. Its INVERSE is pinned instead, structurally: no
  // liveness state writes anything onto either door.
  it('no liveness state changes either door', () => {
    const handle = showHome('0.0.0-test', vi.fn());
    const doors = [playButton().textContent, soloButton().textContent];
    for (const state of [null, livePayload(), livePayload({ queue: null })]) {
      handle.setLiveness(state);
      expect([playButton().textContent, soloButton().textContent]).toEqual(doors);
      expect(playButton().children.length).toBe(1);
      expect(soloButton().children.length).toBe(1);
    }
  });

  // REPLACES the three tick pins retired with the countdown (Eric ruling
  // 2026-08-18), and stands unchanged now the sub-line itself is DELETED (Eric
  // ruling 2026-08-19): the buttons carry nothing at all, so the home must run NO
  // interval in ANY state — armed, unarmed or absent. That is stronger than the
  // old "no timer while unarmed" pin, and it retires the whole leak class the old
  // one guarded (the tick closed over the home and had to be cleared by hide(),
  // by setLiveness(null), and on every path in between).
  it('runs NO 1Hz timer in ANY state — the home has no clock at all any more', () => {
    const spy = vi.spyOn(globalThis, 'setInterval');
    const handle = showHome('0.0.0-test', vi.fn());
    for (const q of [
      { pooled: 1, min: 2, cap: 20, deadlineAt: null },
      { pooled: 4, min: 2, cap: 20, deadlineAt: 1_083_000 }, // armed: used to tick
      null,
    ]) {
      handle.setLiveness(livePayload({ queue: q }));
    }
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    handle.hide();
  });

  it('an armed payload reaches the button with nothing at all — not even a clock', () => {
    // RE-TAKEN (Eric ruling 2026-08-19): was "paints the same bare count". There
    // is no count to paint; the stronger statement is that 30s of clock and an
    // armed pool leave the button byte-identical.
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const handle = showHome('0.0.0-test', vi.fn());
    const door = playButton().textContent;
    handle.setLiveness(livePayload({ queue: { pooled: 4, min: 2, cap: 20, deadlineAt: 1_083_000 } }));
    expect(playButton().textContent).toBe(door);
    vi.advanceTimersByTime(30_000); // 30s of clock changes nothing at all
    expect(playButton().textContent).toBe(door);
    expect(playButton().children.length).toBe(1);
    handle.hide();
    vi.useRealTimers();
  });

  it('the mode buttons hug their content rather than pinning a height', () => {
    // Amendment 47 (the container-fit law). The buttons hugged so the 6.6
    // sub-line could not be clipped; with it deleted the rule still holds and the
    // column got SHORTER, which is the safe direction — nothing is re-tuned.
    showHome('0.0.0-test', vi.fn());
    for (const btn of [playButton(), soloButton()]) {
      expect(btn.style.height).toBe('');
      expect(btn.style.minHeight).not.toBe('');
      expect(btn.style.boxSizing).toBe('border-box');
    }
  });
});

describe('hullcracker.mode persistence (Story 6.6)', () => {
  beforeEach(() => localStorage.clear());

  it('round-trips both doors of the DeployMode union', () => {
    saveMode('soloVsAi');
    expect(loadSavedMode()).toBe('soloVsAi');
    saveMode('standard');
    expect(loadSavedMode()).toBe('standard');
  });

  it('is NULL when nothing is stored — the caller decides the default', () => {
    expect(loadSavedMode()).toBeNull();
  });

  it('IGNORES anything outside the union (corrupt / hand-edited / a future mode)', () => {
    localStorage.setItem('hullcracker.mode', 'duo');
    expect(loadSavedMode()).toBeNull();
    localStorage.setItem('hullcracker.mode', '{"mode":"soloVsAi"}');
    expect(loadSavedMode()).toBeNull();
  });

  it('fails OPEN when storage throws (private mode, blocked storage)', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(loadSavedMode()).toBeNull();
    expect(() => saveMode('soloVsAi')).not.toThrow();
    getItem.mockRestore();
    setItem.mockRestore();
  });
});

// --- F9 RETIRED (Eric ruling 2026-08-19) ------------------------------------
//
// The whole `the mode-button sub-line reserves its space (F9)` describe block —
// the in-flow-while-empty pin, the `display` never changes pin, and the both
// doors hold the reservation pin. F9 existed because an ASYNCHRONOUS line
// (`N/20 QUEUED`) would otherwise reflow the deploy stack between a click's
// mousedown and its mouseup; the reserved slot answered it with a non-breaking
// space plus a `visibility` toggle.
//
// Nothing on the buttons is asynchronous any more, so there is no slot to
// reserve — and the slot's `visibility` write was the very mechanism that let
// the home escape the settings yield. Retiring these pins is therefore not a
// loss of coverage: the yield-escape pin above asserts the STRONGER property
// (no descendant writes `visibility` at all), and the one-child shape pin
// asserts that no slot exists to be written to.

// --- F3: committing to a deploy clears the paint, not just the poll ----------

describe('setLiveness(null) stands the whole surface down (F3)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    home()?.remove();
    document.getElementById('hc-class-select')?.remove();
    vi.useRealTimers();
  });

  it('clears the register — the only surface liveness paints', () => {
    // This is the value main.ts pushes when the player commits: `Home` has no
    // other way to be told "stand down". RE-TAKEN (Eric ruling 2026-08-19): the
    // sub-line half of this pin retires with the sub-line, and the hazard it
    // guarded — a stale count on the button contradicting the live one inside
    // the queue modal — cannot exist any more, because the buttons carry none.
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const handle = showHome('0.0.0-test', vi.fn());
    handle.setLiveness(livePayload({ queue: { pooled: 4, min: 2, cap: 20, deadlineAt: 1_083_000 } }));
    // The register hides by `display`, which jsdom's `textContent` cannot see —
    // so the stand-down is asserted on the style, as the register's own block does.
    expect(livenessBlock().style.display).toBe('flex');

    handle.setLiveness(null);
    expect(livenessBlock().style.display).toBe('none');
    // ...and 30s of clock cannot resurrect it: there is no timer left to do so.
    vi.advanceTimersByTime(30_000);
    expect(livenessBlock().style.display).toBe('none');
    handle.hide();
  });
});

// --- Eric 2026-08-18: the status line beside HOW TO PLAY belongs to the PROBE --

describe('the home status surfaces are NEVER written by queue code', () => {
  // The link row is the served `<nav>`, adopted ONCE per document load
  // (ui/homeStatic.ts) and built from the community env of that load; each pin
  // here is a fresh load with its own env.
  beforeEach(() => {
    localStorage.clear();
    forgetServedHome();
  });
  afterEach(() => {
    home()?.remove();
    document.getElementById('queue-modal')?.remove();
  });

  /** The ZERO-CONFIG build, asserted rather than assumed: Vitest merges the
   *  shell's `VITE_*` and `client/.env*` into `import.meta.env`, so a developer
   *  who set a community var to QA the row must not fail the unconfigured pins
   *  (review gate, cycle 132 — the ads/analytics suites stub the same way). */
  function noCommunityVars(): void {
    vi.stubEnv('VITE_DISCORD_INVITE', '');
    vi.stubEnv('VITE_SUBREDDIT', '');
  }

  const hrefs = (): (string | null)[] => [...underplay().children].map((c) => c.getAttribute('href'));

  it('the underplay row is the two static-page links, and nothing else', () => {
    // The CANCEL span that used to be a third child moved into the modal
    // (Eric ruling 2026-08-18). The row is still exactly two children, but the
    // SECOND one changed: Story 7.2 added PRIVACY beside HOW TO PLAY and moved
    // the server status onto its own line beneath, on Eric's ruling. The pin is
    // therefore intact in spirit — the row is navigation and nothing else — and
    // the status register is asserted separately just below.
    noCommunityVars();
    showHome('0.0.0-test', vi.fn());
    expect(underplay().children.length).toBe(2);
    expect([...underplay().children].map((c) => c.tagName)).toEqual(['A', 'A']);
    expect(hrefs()).toEqual(['/how-to-play', '/privacy']);
    expect(statusText()).toBe('');
  });

  /** The bottom bar's right slot: the icon-only social anchors. */
  const socialAnchors = (): HTMLAnchorElement[] => [...slot('footer', 2).querySelectorAll('a')];
  const socialHrefs = (): (string | null)[] => socialAnchors().map((a) => a.getAttribute('href'));

  it('the social links are brand-icon anchors in the bottom bar, only when their env vars are set', () => {
    // Eric rulings 2026-08-28 (the links, env-gated) and 2026-11-25 (icon-only,
    // the bottom bar's right slot, each service's own icon). The nav keeps the
    // two static pages alone. The pin above is the zero-config half: no vars,
    // no anchors.
    noCommunityVars();
    showHome('0.0.0-test', vi.fn());
    expect(socialAnchors()).toHaveLength(0);
    home().remove();
    forgetServedHome();
    vi.stubEnv('VITE_DISCORD_INVITE', 'abc123');
    vi.stubEnv('VITE_SUBREDDIT', 'hullcracker');
    showHome('0.0.0-test', vi.fn());
    expect(hrefs()).toEqual(['/how-to-play', '/privacy']);
    expect(socialHrefs()).toEqual(['https://discord.gg/abc123', 'https://www.reddit.com/r/hullcracker/']);
    for (const el of socialAnchors()) {
      // OFF-SITE: a new tab, and no window handle (or referrer) back to the game.
      expect(el.getAttribute('target')).toBe('_blank');
      expect(el.getAttribute('rel')).toBe('noopener noreferrer');
      // Icon-only: the accessible name rides on the anchor, the icon is an svg.
      expect(el.getAttribute('aria-label')).toBeTruthy();
      expect(el.querySelector('svg')).not.toBeNull();
    }
    expect(statusText()).toBe('');
  });

  it('a malformed community var hides ITS link and nothing else', () => {
    // Both directions: a bad DISCORD beside a good REDDIT, then the reverse —
    // so the pin would catch either link's rendering breaking, not just one.
    vi.stubEnv('VITE_DISCORD_INVITE', 'a b/../x');
    vi.stubEnv('VITE_SUBREDDIT', 'hullcracker');
    showHome('0.0.0-test', vi.fn());
    expect(socialHrefs()).toEqual(['https://www.reddit.com/r/hullcracker/']);
    home().remove();
    forgetServedHome();
    vi.stubEnv('VITE_DISCORD_INVITE', 'abc123');
    vi.stubEnv('VITE_SUBREDDIT', 'hull cracker');
    showHome('0.0.0-test', vi.fn());
    expect(socialHrefs()).toEqual(['https://discord.gg/abc123']);
  });

  it('PRIVACY is a REAL anchor to /privacy, not a scripted span', () => {
    // Load-bearing rather than cosmetic: AdSense site review and Google's CMP
    // setup both want a reachable, crawlable privacy-policy URL, and a span
    // that calls location.href is not one.
    showHome('0.0.0-test', vi.fn());
    const link = [...underplay().children].find((c) => c.getAttribute('href') === '/privacy');
    expect(link).toBeDefined();
    expect(link?.tagName).toBe('A');
  });

  it('the whole queue lifecycle writes neither the notice nor the server icon', () => {
    const handle = showHome('0.0.0-test', vi.fn());
    handle.setServerProbe('ready');
    const tint = serverIcon().style.color;
    const tip = serverTooltip().textContent;
    const untouched = (): void => {
      expect(statusText()).toBe('');
      expect(serverIcon().style.color).toBe(tint);
      expect(serverTooltip().textContent).toBe(tip);
    };
    untouched();
    // Join, a push per phase, a poll read, then leave.
    handle.setCancel(vi.fn());
    for (const phase of QUEUE_PHASES) handle.setQueue({ phase });
    handle.setLiveness(livePayload({ queue: { pooled: 7, min: 2, cap: 20, deadlineAt: 1_083_000 } }));
    untouched(); // untouched by every one of them
    handle.setCancel(null);
    untouched();
  });
});

// main.ts is the bootstrap and cannot be imported into a test (it builds the
// Pixi stage on import), so its lifecycle is pinned as SOURCE — the same idiom
// sessionLock.test.ts uses for "which function claims the lock".
describe('main.ts stands liveness down at the deploy door (F3)', () => {
  // vitest's root is the client workspace dir, so process.cwd() === client/ —
  // the same resolution tokens.test.ts and sessionLock.test.ts use.
  const mainSrc = (): string => readFileSync(join(process.cwd(), 'src', 'main.ts'), 'utf8');

  /** A top-level function body, by this file's own formatting (closing brace in
   *  column 0). Good enough to say WHICH function a call lives in. */
  function bodyOf(src: string, signature: string): string {
    const start = src.indexOf(signature);
    expect(start).toBeGreaterThan(-1);
    const end = src.indexOf('\n}\n', start);
    return src.slice(start, end);
  }

  it('stopHomeLiveness is GONE, not kept for a future caller', () => {
    // Eric's 2026-08-18 ruling removed its only call site: the door demotes the
    // poll instead of killing it, and the stop at home.hide() needs no repaint
    // because the home is already torn down. Leaving a stop-and-blank helper
    // lying around would be a dead knob AND a trap — calling it during the
    // pooled wait is exactly the blanking the ruling removed.
    expect(mainSrc()).not.toMatch(/function stopHomeLiveness\(/);
  });

  it('the queue hooks drive the MODAL, never the notice (Eric 2026-08-18)', () => {
    const body = bodyOf(mainSrc(), 'async function startGame(');
    expect(body).toMatch(/onQueue: \(q\) => home\.setQueue\(q\)/);
    expect(body).toMatch(/onQueued: \(cancel, opens\) => \{/);
    expect(body).toMatch(/home\.setCancel\(cancel, opens\)/);
    // Entering the pool hands the home BACK to a live port rather than leaving
    // CONNECTING… parked there for the whole two-minute wait. Being pooled is
    // not "connecting" — joining the queue is itself the proof the socket is
    // up. The queue's own numbers live in the modal.
    expect(body).toMatch(/if \(cancel\) handStatusBackToServer\(home\)/);
    // ...and a CANCEL likewise writes no queue copy onto it.
    expect(body).toMatch(/if \(cancelled\) handStatusBackToServer\(home\)/);
    expect(body).not.toMatch(/connectErrorStatus\(err\), cancelled \?/);
    // The retired reducers, and the status-hold machinery that existed ONLY to
    // arbitrate between them on the home's single register. Matched as CODE
    // rather than as text — main.ts's own RETIRED comment names all four, and a
    // bare source search would trip on the explanation of the deletion.
    const src = mainSrc();
    expect(src).not.toMatch(/^\s*(queueStatusLine|requeueStatusLine),$/m); // the import
    expect(src).not.toMatch(/function makeStatusHold\(/);
    expect(src).not.toMatch(/const REQUEUE_STATUS_HOLD_MS/);
    expect(src).not.toMatch(/hold\.(paint|cancel)\(/);
  });

  it('the hand-back marks the probe ready and clears the notice, writing no text (Eric 2026-11-27)', () => {
    const body = bodyOf(mainSrc(), 'function handStatusBackToServer(');
    expect(body).toMatch(/home\.setServerProbe\('ready'\)/);
    expect(body).toMatch(/home\.clearStatus\(\)/);
    expect(body).not.toMatch(/setStatus\(/);
  });

  it('the door DEMOTES the poll rather than stopping it, and the arena stops it', () => {
    // Eric ruling 2026-08-18 ("keep the heartbeat running"): the register used to
    // blank for the whole pooled wait, which is the one moment a waiting player
    // most wants it. So the door keeps READING and stops BEACONING — the queue
    // socket counts that player from here, and beaconing too would count one
    // person twice. The poll ends with the home, not with the button press.
    const body = bodyOf(mainSrc(), 'async function startGame(');
    expect(body).toMatch(/startHomeLiveness\(home, false\)/);
    expect(body).not.toMatch(/stopHomeLiveness\(home\)/);
    // ...and the outright stop sits with home.hide(), where there is no longer a
    // register to feed. stopLivenessPoll, not stopHomeLiveness: painting a home
    // that hide() has already torn down is the one thing it exists to end.
    // Cycle 167 moved the landing into `launchFromPort`, shared with the private
    // lobby doors, so the pin follows it there.
    expect(body).toMatch(/launchFromPort\(shell, home, stopAmbient, conn, cls\)/);
    const landing = bodyOf(mainSrc(), 'function launchFromPort(');
    expect(landing).toMatch(/home\.hide\(\);[\s\S]{0,600}?stopLivenessPoll\(\)/);
  });

  it('a poll RESTART does not blink the paint through "unavailable"', () => {
    // startHomeLiveness stops the previous poll only — the new one is about to
    // repaint the same surfaces, and a flash of nothing in between would be a
    // flicker with no meaning.
    const body = bodyOf(mainSrc(), 'function startHomeLiveness(');
    expect(body).toMatch(/stopLivenessPoll\(\)/);
    expect(body).not.toMatch(/setLiveness\(null\)/);
  });
});


// STORY 10.4: the SHIFT PICK (the retired gun pick's seat) lives on the
// class-select cards, is stored under SHIFT_KEY beside the class, and rides every
// deploy door as the third argument. The home chip stays SLIM — no
// `class · Shift` sub-line. (loadSavedShift itself: homePersistence.test.ts.)
describe('the Shift pick — persistence and the deploy doors (Story 10.4)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    home()?.remove();
    document.getElementById('hc-class-select')?.remove();
  });

  /** A Shift chip on the card of hull `cls`, by its `data-shift` id. A chip
   *  click also highlights ITS card, so a test that keeps the hull picks on
   *  that hull's own card. */
  function shiftChip(id: ShiftId, cls: ShipClassId): HTMLButtonElement {
    const el = document.querySelectorAll('#hc-class-select .hc-ccard')[SHIP_CLASS_IDS.indexOf(cls)];
    return el.querySelector(`.hc-shiftchip[data-shift="${id}"]`) as HTMLButtonElement;
  }

  function confirm(): void {
    bayConfirm().click();
  }

  it('a stored Shift rides PLAY and SOLO VS AI as the third argument', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    localStorage.setItem(SHIFT_KEY, OTHER_SHIFT);
    const onDeploy = vi.fn();
    const onSolo = vi.fn();
    showHome('0.0.0-test', onDeploy, () => undefined, onSolo);
    playButton().click();
    expect(onDeploy).toHaveBeenCalledWith('', RETURNING, OTHER_SHIFT);
    soloButton().click();
    expect(onSolo).toHaveBeenCalledWith('', RETURNING, OTHER_SHIFT);
  });

  it('Story 10.13: picking a HORN in the bay saves it at once and previews it once', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    const preview = vi.fn();
    showHome('0.0.0-test', vi.fn(), () => undefined, vi.fn(), undefined, preview);
    chip().click();
    const other = HORN_IDS.find((id) => id !== DEFAULT_HORN_ID) as string;
    (document.querySelector(`#hc-class-select .hc-hornchip[data-horn="${other}"]`) as HTMLButtonElement).click();
    expect(localStorage.getItem(HORN_PREF_KEY)).toBe(other);
    expect(preview).toHaveBeenCalledTimes(1);
    expect(preview).toHaveBeenCalledWith(other);
    expect(document.getElementById('hc-class-select')).not.toBeNull(); // the bay stays open
  });

  it('picking a chip and CONFIRMING stores it beside the class; the chip stays slim', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    const onDeploy = vi.fn();
    showHome('0.0.0-test', onDeploy);
    const slim = chip().textContent;
    chip().click();
    expect(shiftChip(DEFAULT_SHIFT, RETURNING).getAttribute('aria-pressed')).toBe('true'); // preselected
    shiftChip(OTHER_SHIFT, RETURNING).click(); // on the stored hull's own card
    confirm();
    expect(localStorage.getItem(SHIFT_KEY)).toBe(OTHER_SHIFT);
    expect(localStorage.getItem('hullcracker.class')).toBe(RETURNING);
    expect(chip().textContent).toBe(slim); // the Shift pick never reaches the chip
    expect(home().querySelector('.hc-shiftchip')).toBeNull();
    playButton().click();
    expect(onDeploy).toHaveBeenCalledWith('', RETURNING, OTHER_SHIFT);
  });

  it('re-opening the bay lights the STORED Shift, and ESC discards a changed pick', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    localStorage.setItem(SHIFT_KEY, OTHER_SHIFT);
    showHome('0.0.0-test', vi.fn());
    chip().click();
    expect(shiftChip(OTHER_SHIFT, RETURNING).getAttribute('aria-pressed')).toBe('true');
    shiftChip(DEFAULT_SHIFT, RETURNING).click();
    press('Escape');
    expect(localStorage.getItem(SHIFT_KEY)).toBe(OTHER_SHIFT);
  });

  // Story 10.5 (2026-11-05, epic-10 amendment 11): a saved `hullcracker.kit`
  // from before the kit retired is simply never read — the deploy carries the
  // callsign, the hull and the Shift, and nothing else.
  it('ignores a legacy stored kit: PLAY deploys the identity without it', () => {
    localStorage.setItem('hullcracker.class', RETURNING);
    localStorage.setItem('hullcracker.kit', JSON.stringify(['hullRepair', 'shieldBlock', 'radarBuoy', 'countermeasure']));
    const onDeploy = vi.fn();
    showHome('0.0.0-test', onDeploy);
    playButton().click();
    expect(onDeploy).toHaveBeenCalledWith('', RETURNING, DEFAULT_SHIFT);
  });
});
