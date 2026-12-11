// THE SHIP PICKER (Story 13.5; 1.1-front.md § Ship picker, a site-wide
// component opened by the top bar's setup button). A LAZY CHUNK: the site
// imports this file only when the setup button is pressed, so Front's cold
// load never carries `@salvo/shared`'s CONFIG or `effectiveStats`.
//
// The player's whole out-of-game setup: name, ship, Special, horn. Picks are a
// draft until Confirm, which saves all four (setup.ts) and calls `onSaved` so
// the bar repaints at once; Cancel, the X and Esc save nothing, the horn
// included (picking one only plays it, horn.ts). An empty callsign is allowed
// (epic-13 amendment 38 (c)).
//
// A modal: focus moves into the window (the picked ship), Tab stays inside it,
// and focus returns to the opener on close (Modal window § Behavior). The ship
// list is a listbox: arrows, Home and End move the pick.

import type { HornId, ShiftId, ShipClassId } from '@salvo/shared';
import { previewHorn } from './horn.js';
import { readSetup, saveSetup, type Setup } from './setup.js';
import { ensurePickerStyles } from './styles.js';
import { buildPicker, paintCount, paintShip, type PickerEls } from './view.js';

export interface PickerOptions {
  /** Called after Confirm has saved, so the caller repaints its setup button. */
  onSaved?: () => void;
  /** Where focus returns on close (default: what had focus at open). */
  returnFocus?: HTMLElement | null;
}

export interface PickerHandle {
  /** Close without saving (≡ Cancel). */
  close(): void;
}

let current: PickerHandle | null = null;

const FOCUSABLE = 'button:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex="0"]';

/** Tab and Shift+Tab wrap inside the window. */
function trapTab(win: HTMLElement, e: KeyboardEvent): void {
  const items = [...win.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.tabIndex >= 0);
  if (items.length === 0) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

/** The ship a list key moves to, or null for any other key. */
export function listKeyTarget(key: string, ids: readonly ShipClassId[], cur: ShipClassId): ShipClassId | null {
  const i = ids.indexOf(cur);
  const n = ids.length;
  if (key === 'ArrowDown' || key === 'ArrowRight') return ids[(i + 1) % n];
  if (key === 'ArrowUp' || key === 'ArrowLeft') return ids[(i - 1 + n) % n];
  if (key === 'Home') return ids[0];
  if (key === 'End') return ids[n - 1];
  return null;
}

class Picker implements PickerHandle {
  private readonly els: PickerEls = buildPicker();
  private readonly draft: Setup = readSetup();
  private readonly returnTo: HTMLElement | null;
  private readonly onKey = (e: KeyboardEvent): void => this.key(e);

  constructor(private readonly opts: PickerOptions) {
    this.returnTo = opts.returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const { els, draft } = this;
    els.name.value = draft.name;
    els.special.value = draft.shift;
    els.horn.value = draft.horn;
    paintCount(els);
    paintShip(els, draft.cls);
    this.wire();
    ensurePickerStyles();
    document.body.appendChild(els.root);
    document.addEventListener('keydown', this.onKey, true);
    els.rows.get(draft.cls)?.focus();
  }

  private wire(): void {
    const { els, draft } = this;
    els.name.addEventListener('input', () => {
      draft.name = els.name.value;
      paintCount(els);
    });
    els.special.addEventListener('change', () => {
      draft.shift = els.special.value as ShiftId;
    });
    els.horn.addEventListener('change', () => {
      draft.horn = els.horn.value as HornId;
      previewHorn(draft.horn);
    });
    for (const [id, row] of els.rows) row.addEventListener('click', () => this.pick(id, false));
    els.list.addEventListener('keydown', (e) => this.listKey(e));
    els.close.addEventListener('click', () => this.close());
    els.cancel.addEventListener('click', () => this.close());
    els.confirm.addEventListener('click', () => this.confirm());
  }

  private pick(id: ShipClassId, focus: boolean): void {
    this.draft.cls = id;
    paintShip(this.els, id);
    if (focus) this.els.rows.get(id)?.focus();
  }

  private listKey(e: KeyboardEvent): void {
    const to = listKeyTarget(e.key, [...this.els.rows.keys()], this.draft.cls);
    if (to === null) return;
    e.preventDefault();
    this.pick(to, true);
  }

  private key(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    } else if (e.key === 'Tab') {
      trapTab(this.els.win, e);
    }
  }

  private confirm(): void {
    saveSetup(this.draft);
    this.close();
    this.opts.onSaved?.();
  }

  close(): void {
    if (current !== this) return;
    current = null;
    document.removeEventListener('keydown', this.onKey, true);
    this.els.root.remove();
    if (this.returnTo?.isConnected === true) this.returnTo.focus();
  }

  /** Mark this picker as the open one (the constructor cannot assign `current`
   *  before it returns). */
  static open(opts: PickerOptions): PickerHandle {
    const p = new Picker(opts);
    current = p;
    return p;
  }
}

/** Open the ship picker (or return the one already open). */
export function openPicker(opts: PickerOptions = {}): PickerHandle {
  return current ?? Picker.open(opts);
}
