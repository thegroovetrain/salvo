// THE SETTINGS WINDOW (Story 13.6, settings/window/): one component for the
// site's gear and the in-match Esc. Structure and contracts only — no word,
// size or ruled number is pinned: rows are found through the model table and
// the store, controls by role.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DEFAULT_SETTINGS, SettingsStore, scaleTierEnabled, type Settings } from '../settings/store.js';
import { SettingsWindow, type SettingsWindowDeps } from '../settings/window/index.js';
import { TAB_IDS, TAB_ROWS, type RowModel, type TabId } from '../settings/window/model.js';
import { CLIENT_CONFIG } from '../config.js';
import { KeyboardInput } from '../input/keyboard.js';

const GATE = CLIENT_CONFIG.settings.scaleGateWidthPx;

let store: SettingsStore;
let inMatch: boolean;
let abandons: number;
let mutes: number;
let viewportW: number;
let win: SettingsWindow;
let opener: HTMLButtonElement;

function make(extra: Partial<SettingsWindowDeps> = {}, place: 'site' | 'match' = 'match'): SettingsWindow {
  return new SettingsWindow(
    {
      store,
      inMatch: () => inMatch,
      onAbandon: () => (abandons += 1),
      viewportWidth: () => viewportW,
      onMuteKey: () => (mutes += 1),
      ...extra,
    },
    place,
  );
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
  store = new SettingsStore({ ...DEFAULT_SETTINGS });
  inMatch = false;
  abandons = 0;
  mutes = 0;
  viewportW = 1920;
  opener = document.createElement('button');
  document.body.appendChild(opener);
  win = make();
});

afterEach(() => win.destroy());

const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
const tabs = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
const shownPanes = (): HTMLElement[] =>
  [...document.querySelectorAll<HTMLElement>('[role="tabpanel"]')].filter((p) => !p.hidden);
const rowEl = (m: RowModel): HTMLElement => document.getElementById(`settings-row-${m.id}`) as HTMLElement;
const reset = (): HTMLButtonElement => document.getElementById('settings-reset') as HTMLButtonElement;
const abandon = (): HTMLButtonElement => document.getElementById('settings-abandon') as HTMLButtonElement;
const askDialog = (): HTMLElement => document.getElementById('settings-abandon-dialog') as HTMLElement;
const askYes = (): HTMLButtonElement => document.getElementById('settings-abandon-confirm') as HTMLButtonElement;
const askNo = (): HTMLButtonElement => document.getElementById('settings-abandon-cancel') as HTMLButtonElement;
const tabEl = (id: TabId): HTMLElement => document.getElementById(`settings-tab-${id}`) as HTMLElement;

function allRows(): RowModel[] {
  return TAB_IDS.flatMap((t) => [...TAB_ROWS[t]]);
}

function key(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
}

describe('the window — structure', () => {
  it('is a labelled modal dialog with four side tabs and one pane shown', () => {
    win.open();
    const d = dialog()!;
    expect(d.getAttribute('aria-modal')).toBe('true');
    const title = document.getElementById(d.getAttribute('aria-labelledby') ?? '');
    expect(title?.textContent?.trim()).not.toBe('');
    expect(document.querySelector('[role="tablist"]')).not.toBeNull();
    expect(tabs().map((t) => t.id)).toEqual(TAB_IDS.map((id) => `settings-tab-${id}`));
    expect(shownPanes()).toHaveLength(1);
    for (const t of tabs()) expect(document.getElementById(t.getAttribute('aria-controls') ?? '')).not.toBeNull();
  });

  it('opens on the first tab and remembers nothing (amendment 48 (a))', () => {
    win.open();
    tabEl('sound').click();
    expect(shownPanes()[0].id).toBe('settings-pane-sound');
    win.close();
    win.open();
    expect(tabEl(TAB_IDS[0]).getAttribute('aria-selected')).toBe('true');
    expect(shownPanes()[0].id).toBe(`settings-pane-${TAB_IDS[0]}`);
    expect(document.activeElement).toBe(tabEl(TAB_IDS[0]));
  });

  it('the rows name every stored setting exactly once — none dropped, none twice', () => {
    const fields = allRows().flatMap((m) => ('field' in m ? [m.field] : []));
    expect([...fields].sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
  });

  it('every row is in the document, each with exactly one control', () => {
    win.open();
    for (const m of allRows()) {
      const r = rowEl(m);
      expect(r, m.id).not.toBeNull();
      if (m.kind === 'keys') continue;
      const controls = r.querySelectorAll('select, input, [role="switch"]');
      expect(controls.length, m.id).toBe(1);
      const c = controls[0] as HTMLElement;
      expect(document.getElementById(c.getAttribute('aria-labelledby') ?? ''), m.id).not.toBeNull();
    }
  });

  it('the key list is read-only: no control in it', () => {
    win.open();
    const keys = allRows().find((m) => m.kind === 'keys')!;
    expect(rowEl(keys).querySelectorAll('button, input, select').length).toBe(0);
    expect(rowEl(keys).querySelectorAll('kbd').length).toBeGreaterThan(0);
  });
});

describe('the window — every row writes its own setting at once', () => {
  beforeEach(() => win.open());

  function other<T>(values: readonly T[], cur: T): T {
    return values.find((v) => v !== cur)!;
  }

  it('a dropdown change writes its field, persisted', () => {
    for (const m of allRows()) {
      if (m.kind !== 'choice') continue;
      const select = rowEl(m).querySelector('select')!;
      const enabled = [...select.options].filter((o) => !o.disabled).map((o) => o.value);
      const next = other(enabled, select.value);
      select.value = next;
      select.dispatchEvent(new Event('change'));
      expect(String(store.current[m.field]), m.id).toBe(next);
      expect(String(new SettingsStore().current[m.field]), m.id).toBe(next); // persisted
    }
  });

  it('a switch press flips its field and its aria-checked', () => {
    for (const m of allRows()) {
      if (m.kind !== 'switch') continue;
      const sw = rowEl(m).querySelector<HTMLElement>('[role="switch"]')!;
      const before = store.current[m.field];
      expect(sw.getAttribute('aria-checked'), m.id).toBe(String(before));
      sw.click();
      expect(store.current[m.field], m.id).toBe(!before);
      expect(sw.getAttribute('aria-checked'), m.id).toBe(String(!before));
    }
  });

  it('a slider drag writes its field, and the dragged input survives', () => {
    for (const m of allRows()) {
      if (m.kind !== 'slider') continue;
      const input = rowEl(m).querySelector<HTMLInputElement>('input[type="range"]')!;
      const next = m.spec.min === store.current[m.field] ? m.spec.max : m.spec.min;
      input.value = String(next);
      input.dispatchEvent(new Event('input'));
      expect(store.current[m.field], m.id).toBe(next);
      expect(rowEl(m).querySelector('input[type="range"]'), m.id).toBe(input);
      expect(input.getAttribute('aria-valuetext'), m.id).not.toBeNull();
    }
  });

  it('the color box writes the aim color and keeps its picker', () => {
    const m = allRows().find((r) => r.kind === 'color')!;
    const input = rowEl(m).querySelector<HTMLInputElement>('input[type="color"]')!;
    const next = input.value === '#123456' ? '#654321' : '#123456';
    input.value = next;
    input.dispatchEvent(new Event('input'));
    expect(store.current.aimColor).toBe(next);
    expect(rowEl(m).querySelector('input[type="color"]')).toBe(input);
  });

  it('an outside write (the M key) repaints in place while open', () => {
    const m = allRows().find((r) => r.kind === 'switch' && r.field === 'muted')!;
    const sw = rowEl(m).querySelector<HTMLElement>('[role="switch"]')!;
    store.set({ muted: !store.current.muted });
    expect(rowEl(m).querySelector('[role="switch"]')).toBe(sw);
    expect(sw.getAttribute('aria-checked')).toBe(String(store.current.muted));
  });
});

describe('the window — the UI scale gate', () => {
  const scaleRow = (): HTMLSelectElement => {
    const m = allRows().find((r) => r.kind === 'choice' && r.field === 'uiScale')!;
    return rowEl(m).querySelector('select')!;
  };

  it('a gated tier is listed but disabled below the gate width', () => {
    viewportW = GATE - 1;
    win.open();
    const opts = [...scaleRow().options];
    for (const o of opts) expect(o.disabled, o.value).toBe(!scaleTierEnabled(Number(o.value), GATE - 1));
    expect(opts.some((o) => o.disabled)).toBe(true);
  });

  it('is re-checked on a live resize while open', () => {
    viewportW = GATE - 1;
    win.open();
    viewportW = GATE;
    window.dispatchEvent(new Event('resize'));
    expect([...scaleRow().options].every((o) => !o.disabled)).toBe(true);
  });
});

describe('the window — Reset settings (two-step, on the button) and Abandon match (asks in a dialog)', () => {
  it('Abandon match is shown only in a live match; its spot is kept otherwise', () => {
    win.open();
    expect(abandon().hidden).toBe(true);
    expect(abandon().isConnected).toBe(true);
    win.close();
    inMatch = true;
    win.open();
    expect(abandon().hidden).toBe(false);
  });

  it('Abandon match never relabels: it opens a confirm / deny dialog, deny focused (amendment 50)', () => {
    inMatch = true;
    win.open();
    const base = abandon().textContent;
    expect(askDialog().closest('[hidden]')).not.toBeNull();
    abandon().click();
    expect(abandon().textContent).toBe(base);
    expect(askDialog().closest('[hidden]')).toBeNull();
    expect(askDialog().getAttribute('role')).toBe('alertdialog');
    expect(document.getElementById(askDialog().getAttribute('aria-labelledby') ?? '')?.textContent?.trim()).not.toBe('');
    expect(document.activeElement).toBe(askNo());
    expect(abandons).toBe(0);
  });

  it('confirm leaves the match once and closes everything', () => {
    inMatch = true;
    win.open();
    abandon().click();
    askYes().click();
    expect(abandons).toBe(1);
    expect(win.visible).toBe(false);
    expect(dialog()).toBeNull();
  });

  it('deny (button or Esc) goes back to the window, focus on Abandon match, nothing left', () => {
    inMatch = true;
    win.open();
    abandon().click();
    askNo().click();
    expect(askDialog().closest('[hidden]')).not.toBeNull();
    expect(document.activeElement).toBe(abandon());
    abandon().click();
    key(askNo(), { key: 'Escape', code: 'Escape' });
    expect(win.visible).toBe(true);
    expect(askDialog().closest('[hidden]')).not.toBeNull();
    expect(document.activeElement).toBe(abandon());
    expect(abandons).toBe(0);
  });

  it('a forced close takes the dialog with it; reopening shows none', () => {
    inMatch = true;
    win.open();
    abandon().click();
    win.close();
    win.open();
    expect(askDialog().closest('[hidden]')).not.toBeNull();
    expect(abandons).toBe(0);
  });

  it('Abandon disarms an armed Reset; the game\'s Enter (confirmArmed) never answers the dialog', () => {
    inMatch = true;
    win.open();
    const resetBase = reset().textContent;
    reset().click();
    abandon().click();
    expect(reset().textContent).toBe(resetBase);
    expect(win.confirmArmed()).toBe(false);
    expect(abandons).toBe(0);
    expect(win.visible).toBe(true);
  });

  it('Enter on a focused Abandon with Reset armed asks — it never resets', () => {
    inMatch = true;
    win.open();
    store.set({ muted: true });
    reset().click();
    abandon().focus();
    const e = key(abandon(), { key: 'Enter', code: 'Enter' });
    expect(e.defaultPrevented).toBe(false); // the button presses itself
    expect(store.current.muted).toBe(true);
  });

  it('a held key answers once: Enter / Esc repeats never flip the dialog or close the window', () => {
    inMatch = true;
    win.open();
    abandon().click();
    expect(key(askNo(), { key: 'Enter', code: 'Enter', repeat: true }).defaultPrevented).toBe(true);
    key(askNo(), { key: 'Escape', code: 'Escape' });
    key(abandon(), { key: 'Escape', code: 'Escape', repeat: true });
    expect(win.visible).toBe(true);
  });

  it('while it asks, everything behind it is inert; after, live again', () => {
    inMatch = true;
    win.open();
    abandon().click();
    expect(reset().closest('[inert]')).not.toBeNull();
    expect(tabEl(TAB_IDS[0]).closest('[inert]')).not.toBeNull();
    expect(askYes().closest('[inert]')).toBeNull();
    askNo().click();
    expect(reset().closest('[inert]')).toBeNull();
  });

  it('a match that ended while it asked is not abandoned by Confirm', () => {
    inMatch = true;
    win.open();
    abandon().click();
    inMatch = false;
    askYes().click();
    expect(abandons).toBe(0);
    expect(askDialog().closest('[hidden]')).not.toBeNull();
  });

  it('in the dialog Tab wraps between its two buttons, M still mutes, no key reaches the game', () => {
    let reached = 0;
    const game = (): void => void (reached += 1);
    window.addEventListener('keydown', game);
    inMatch = true;
    win.open();
    abandon().click();
    askYes().focus();
    const e = key(askYes(), { key: 'Tab', code: 'Tab' });
    expect(e.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(askNo());
    expect(key(askNo(), { key: 'Tab', code: 'Tab', shiftKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(askYes());
    key(askNo(), { key: 'm', code: 'KeyM' });
    key(askNo(), { key: 'w', code: 'KeyW' });
    window.removeEventListener('keydown', game);
    expect(mutes).toBe(1);
    expect(reached).toBe(0);
  });

  it('a click on the dim keeps focus in the dialog', () => {
    inMatch = true;
    win.open();
    abandon().click();
    const dim = askDialog().parentElement!;
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    dim.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
  });

  it('Reset settings restores the defaults', () => {
    win.open();
    store.set({ muted: true, uiScale: 90, hudSide: 'right' });
    reset().click();
    reset().click();
    expect(store.current).toEqual(DEFAULT_SETTINGS as Settings);
  });

  it('changing a setting disarms a pending confirm', () => {
    win.open();
    const base = reset().textContent;
    reset().click();
    const m = allRows().find((r) => r.kind === 'switch')!;
    rowEl(m).querySelector<HTMLElement>('[role="switch"]')!.click();
    expect(reset().textContent).toBe(base);
  });

  it('Enter from the game (focus outside) fires the armed action', () => {
    win.open();
    store.set({ muted: true });
    expect(win.confirmArmed()).toBe(false);
    reset().click();
    expect(win.confirmArmed()).toBe(true);
    expect(store.current.muted).toBe(DEFAULT_SETTINGS.muted);
  });
});

describe('the window — keys and focus', () => {
  it('Esc inside the window closes it and never reaches the game', () => {
    let reached = 0;
    const game = (): void => void (reached += 1);
    window.addEventListener('keydown', game);
    win.open();
    key(document.activeElement!, { key: 'Escape', code: 'Escape' });
    window.removeEventListener('keydown', game);
    expect(win.visible).toBe(false);
    expect(reached).toBe(0);
  });

  it('a sim key aimed inside the window never reaches the game', () => {
    let reached = 0;
    const game = (): void => void (reached += 1);
    window.addEventListener('keydown', game);
    win.open();
    key(document.activeElement!, { key: 'w', code: 'KeyW' });
    window.removeEventListener('keydown', game);
    expect(reached).toBe(0);
    expect(win.visible).toBe(true);
  });

  it('in a match a key with focus OUTSIDE the window is the game\'s', () => {
    let reached = 0;
    const game = (): void => void (reached += 1);
    window.addEventListener('keydown', game);
    win.open();
    (document.activeElement as HTMLElement).blur();
    key(document.body, { key: 'Escape', code: 'Escape' });
    window.removeEventListener('keydown', game);
    expect(reached).toBe(1);
  });

  it('M inside the window is the game\'s mute', () => {
    win.open();
    key(document.activeElement!, { key: 'm', code: 'KeyM' });
    expect(mutes).toBe(1);
  });

  it('Enter on a control that is not a button fires the armed Reset', () => {
    win.open();
    store.set({ muted: true });
    reset().click();
    const select = document.querySelector<HTMLSelectElement>('[role="tabpanel"]:not([hidden]) select')!;
    key(select, { key: 'Enter', code: 'Enter' });
    expect(store.current.muted).toBe(DEFAULT_SETTINGS.muted);
  });

  it('Up / Down on a tab move between tabs', () => {
    win.open();
    key(tabEl(TAB_IDS[0]), { key: 'ArrowDown', code: 'ArrowDown' });
    expect(document.activeElement).toBe(tabEl(TAB_IDS[1]));
    expect(shownPanes()[0].id).toBe(`settings-pane-${TAB_IDS[1]}`);
    key(tabEl(TAB_IDS[1]), { key: 'ArrowUp', code: 'ArrowUp' });
    key(tabEl(TAB_IDS[0]), { key: 'ArrowUp', code: 'ArrowUp' });
    expect(document.activeElement).toBe(tabEl(TAB_IDS[TAB_IDS.length - 1]));
  });

  it('Tab wraps inside the window', () => {
    win.open();
    const close = document.getElementById('settings-close') as HTMLElement;
    close.focus();
    const e = key(close, { key: 'Tab', code: 'Tab', shiftKey: true });
    expect(e.defaultPrevented).toBe(true);
    expect(dialog()!.contains(document.activeElement)).toBe(true);
  });

  it('focus returns to the opener on close', () => {
    win.destroy();
    win = make({ returnFocus: opener }, 'site');
    win.open();
    expect(dialog()!.contains(document.activeElement)).toBe(true);
    win.close();
    expect(document.activeElement).toBe(opener);
  });

  it('on a site page Esc closes it wherever focus is', () => {
    win.destroy();
    win = make({ returnFocus: opener }, 'site');
    win.open();
    (document.activeElement as HTMLElement).blur();
    key(document.body, { key: 'Escape', code: 'Escape' });
    expect(win.visible).toBe(false);
  });

  it('match and site draw the same window; only the layer differs', () => {
    win.open();
    const matchIds = [...dialog()!.querySelectorAll('[id]')].map((e) => e.id);
    win.destroy();
    win = make({}, 'site');
    win.open();
    expect([...dialog()!.querySelectorAll('[id]')].map((e) => e.id)).toEqual(matchIds);
  });
});

describe('the window — the analytics row', () => {
  function consentSwitch(): HTMLElement {
    const m = allRows().find((r) => r.kind === 'consent')!;
    return rowEl(m).querySelector<HTMLElement>('[role="switch"]')!;
  }

  function withConsent(initial: boolean | null): boolean[] {
    let granted = initial;
    const sets: boolean[] = [];
    win.destroy();
    win = make({
      consent: {
        granted: () => granted,
        set: (v) => {
          granted = v;
          sets.push(v);
        },
      },
    });
    win.open();
    return sets;
  }

  it('an unanswered player reads ON (the truth under Advanced mode)', () => {
    withConsent(null);
    expect(consentSwitch().getAttribute('aria-checked')).toBe('true');
  });

  it('only an explicit local denial reads OFF; one press grants', () => {
    const sets = withConsent(false);
    expect(consentSwitch().getAttribute('aria-checked')).toBe('false');
    consentSwitch().click();
    expect(sets).toEqual([true]);
  });

  it('withdrawing is one press', () => {
    const sets = withConsent(true);
    consentSwitch().click();
    expect(sets).toEqual([false]);
  });

  it('with no consent wiring the row is inert', () => {
    win.open();
    expect(consentSwitch().getAttribute('aria-disabled')).toBe('true');
  });
});

describe('the window in a match — through the real keyboard chokepoint', () => {
  it('holds every sim key off, mutes once on M, and leaves Esc to the game only from outside', () => {
    let escapes = 0;
    let chokepointMutes = 0;
    const kb = new KeyboardInput({
      isOverlayFocused: () => win.visible,
      onMute: () => (chokepointMutes += 1),
      onEscape: () => (escapes += 1),
    });
    kb.attach();
    try {
      win.open();
      const throttle = kb.axes().throttle;
      key(document.activeElement!, { key: 'w', code: 'KeyW' });
      key(document.activeElement!, { key: 'm', code: 'KeyM' });
      expect(kb.axes().throttle).toBe(throttle);
      expect(mutes + chokepointMutes).toBe(1); // one mute, never two
      (document.activeElement as HTMLElement).blur();
      key(document.body, { key: 'w', code: 'KeyW' });
      expect(kb.axes().throttle).toBe(throttle); // the focused-overlay rule
      key(document.body, { key: 'Escape', code: 'Escape' });
      expect(escapes).toBe(1);
    } finally {
      kb.detach();
    }
  });
});

describe('the saved settings — a blob from the build before 13.6 loads unchanged', () => {
  it('every field round-trips, and a write through the window keeps the rest', () => {
    // Every field off its default (each kind: enum, number, boolean, color).
    const saved: Settings = { ...DEFAULT_SETTINGS };
    const put = saved as unknown as Record<string, unknown>;
    for (const m of allRows()) {
      if (m.kind === 'switch') put[m.field] = !DEFAULT_SETTINGS[m.field];
      if (m.kind === 'slider') put[m.field] = m.spec.min;
      if (m.kind === 'color') saved.aimColor = '#123456';
      if (m.kind === 'choice') {
        const values = m.options(1920).map((o) => o.value);
        const v = values.find((x) => x !== String(DEFAULT_SETTINGS[m.field]))!;
        put[m.field] = typeof DEFAULT_SETTINGS[m.field] === 'number' ? Number(v) : v;
      }
    }
    localStorage.setItem(CLIENT_CONFIG.settings.storeKey, JSON.stringify(saved));
    localStorage.setItem('hullcracker.consent', 'denied');
    store = new SettingsStore();
    expect(store.current).toEqual(saved);
    win.destroy();
    win = make();
    win.open();
    const sw = allRows().find((r) => r.kind === 'switch')!;
    rowEl(sw).querySelector<HTMLElement>('[role="switch"]')!.click();
    const after = JSON.parse(localStorage.getItem(CLIENT_CONFIG.settings.storeKey) ?? '{}');
    expect(after).toEqual({ ...saved, [sw.field]: !saved[sw.field] });
    expect(localStorage.getItem('hullcracker.consent')).toBe('denied');
  });
});
