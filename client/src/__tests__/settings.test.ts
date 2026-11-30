// Story 2.3 — the settings store (schema/defaults/coercion/migration/subscribe),
// the derived accessibility helpers (motion, UI scale + its 1600px gate, the 9px
// mono floor, volume gain), the uniform ESC routing law, and the overlay's pure
// view model + its DOM shell (gear entry, live effect, danger confirm gating).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  HUD_SIDES,
  WEAPON_SELECT_MODES,
  SettingsStore,
  coerceVolume,
  effectiveScale,
  hudScale,
  loadSettings,
  monoFloorOk,
  motionAllowed,
  motionIntensity,
  motionScaled,
  sameSettings,
  sanitizeSettings,
  saveSettings,
  scaleFactor,
  scaleTierEnabled,
  scaleTierNote,
  viewportScale,
  volumeGain,
  type Settings,
} from '../settings/store.js';
import {
  ABANDON_BUTTON_ID,
  CLOSE_BUTTON_ID,
  AIM_COLOR_LABEL,
  AIM_SIZE_LABEL,
  HUD_SIDE_LABEL,
  WEAPON_SELECT_LABEL,
  WEAPON_SELECT_OPTIONS,
  HUD_SIDE_OPTIONS,
  RESET_BUTTON_ID,
  SettingsOverlay,
  bindingRows,
  canAbandon,
  canOpenSurface,
  dangerLabel,
  escapeAction,
  nextArmed,
  scaleOptions,
  wheelScrollsSurface,
} from '../ui/settings.js';
import { CLIENT_CONFIG } from '../config.js';
import {
  BOOST_KEY_CODES,
  ABILITY_KEY_CODES,
  CAMERA_HOME_CODE,
  PAN_KEY_CODES,
  REFIT_DIGIT_CODES,
  SLOT_KEY_CODES,
} from '../input/keyboard.js';
import { THROTTLE_AHEAD, THROTTLE_ASTERN } from '../input/telegraph.js';

const S = CLIENT_CONFIG.settings;

// --- schema / coercion / migration -------------------------------------------

describe('sanitizeSettings — every field falls back independently', () => {
  it('returns the ratified defaults for a missing / non-object payload', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings('nope')).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings(42)).toEqual(DEFAULT_SETTINGS);
    // ...and the defaults are themselves a valid payload: sanitizing them is a no-op.
    expect(sanitizeSettings(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps every valid field and repairs only the broken ones', () => {
    const s = sanitizeSettings({ motion: 'reduced', uiScale: 125, colorblind: true, masterVolume: 'loud', monoAudio: 1 });
    expect(s.motion).toBe('reduced');
    expect(s.uiScale).toBe(125);
    expect(s.colorblind).toBe(true);
    expect(s.masterVolume).toBe(DEFAULT_SETTINGS.masterVolume); // repaired, and the neighbours survived
    expect(s.monoAudio).toBe(false);
  });

  it('rejects unknown enum members and off-ramp scale tiers', () => {
    expect(sanitizeSettings({ motion: 'cinematic' }).motion).toBe(DEFAULT_SETTINGS.motion);
    expect(sanitizeSettings({ uiScale: 150 }).uiScale).toBe(DEFAULT_SETTINGS.uiScale); // no 150% tier — foreclosed
    expect(sanitizeSettings({ uiScale: 90 }).uiScale).toBe(90);
  });

  it('the HUD SIDE keeps left / right and sanitizes anything else to the default', () => {
    for (const side of HUD_SIDES) expect(sanitizeSettings({ hudSide: side }).hudSide).toBe(side);
    for (const bad of ['top', 'bottom', '', 3, null, undefined, { side: 'left' }]) {
      expect(sanitizeSettings({ hudSide: bad }).hudSide).toBe(DEFAULT_SETTINGS.hudSide);
    }
  });

  it('WEAPON SELECT keeps PRIME / TOGGLE and sanitizes anything else to the default', () => {
    for (const m of WEAPON_SELECT_MODES) expect(sanitizeSettings({ weaponSelect: m }).weaponSelect).toBe(m);
    for (const bad of ['toggle', '', 3, null, undefined]) {
      expect(sanitizeSettings({ weaponSelect: bad }).weaponSelect).toBe(DEFAULT_SETTINGS.weaponSelect);
    }
    expect(sameSettings(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, weaponSelect: 'TOGGLE' })).toBe(false);
  });

  it('MIGRATES the retired OFFER POSITION: a stored offerPos never breaks a load, keeps the rest, and is dropped', () => {
    for (const offerPos of ['right', 'left', 'bottom', 'garbage', 42]) {
      const s = sanitizeSettings({ offerPos, motion: 'reduced', aimSize: 3 });
      expect(s.motion).toBe('reduced');
      expect(s.aimSize).toBe(3);
      expect(s.hudSide).toBe(DEFAULT_SETTINGS.hudSide);
      expect(Object.keys(s)).not.toContain('offerPos');
    }
  });

  it('clamps + rounds volumes into 0..100', () => {
    expect(coerceVolume(-40, 100)).toBe(0);
    expect(coerceVolume(1e6, 100)).toBe(S.volumeMax);
    expect(coerceVolume(30.4, 100)).toBe(30);
    expect(coerceVolume(Number.NaN, 100)).toBe(100);
  });
});

describe('legacy hullcracker-muted migration (read-once fallback)', () => {
  beforeEach(() => localStorage.clear());

  it('starts MUTED from the legacy key when the new key is absent, and writes the new key', () => {
    localStorage.setItem(S.legacyMuteKey, '1');
    const loaded = loadSettings();
    expect(loaded.muted).toBe(true);
    saveSettings(loaded);
    expect(JSON.parse(localStorage.getItem(S.storeKey) ?? '{}').muted).toBe(true);
  });

  it('the NEW key is authoritative once present — a stale legacy flag is ignored', () => {
    localStorage.setItem(S.legacyMuteKey, '1');
    localStorage.setItem(S.storeKey, JSON.stringify({ ...DEFAULT_SETTINGS, muted: false }));
    expect(loadSettings().muted).toBe(false);
  });

  it('a corrupt payload falls back to defaults but STILL honors the legacy mute', () => {
    localStorage.setItem(S.legacyMuteKey, '1');
    localStorage.setItem(S.storeKey, '{not json');
    // A truncated write told us nothing, exactly like an absent key — so the
    // legacy flag still has a say. (Consulting it only on ABSENCE let one bad
    // write silently un-mute a player who had muted pre-2.3.)
    expect(loadSettings()).toEqual({ ...DEFAULT_SETTINGS, muted: true });
  });

  it('WRITES the migrated value immediately, so the new key is authoritative from this boot', () => {
    localStorage.setItem(S.legacyMuteKey, '1');
    const loaded = loadSettings(); // no saveSettings() by the caller
    expect(loaded.muted).toBe(true);
    expect(JSON.parse(localStorage.getItem(S.storeKey) ?? 'null')).toEqual({ ...DEFAULT_SETTINGS, muted: true });
    // And a later legacy flip can never re-migrate: the new key now exists.
    localStorage.setItem(S.legacyMuteKey, '0');
    expect(loadSettings().muted).toBe(true);
  });
});

// --- derived accessibility helpers -------------------------------------------

describe('motion level → intensity', () => {
  it('full = 1, reduced scales by its intensity, off = 0', () => {
    expect(motionIntensity('full')).toBe(1);
    expect(motionIntensity('off')).toBe(0);
    expect(motionScaled(16, 'reduced')).toBe(16 * motionIntensity('reduced'));
    expect(motionScaled(16, 'off')).toBe(0);
    expect(motionAllowed('off')).toBe(false);
    expect(motionAllowed('reduced')).toBe(true);
  });
});

describe('UI scale — tiers, the 1600px gate, and the mono floor', () => {
  it('90/100 are always selectable; 125 needs a 1600px-wide viewport', () => {
    expect(scaleTierEnabled(90, 1366)).toBe(true);
    expect(scaleTierEnabled(100, 1366)).toBe(true);
    expect(scaleTierEnabled(125, S.scaleGateWidthPx - 1)).toBe(false);
    expect(scaleTierEnabled(125, S.scaleGateWidthPx)).toBe(true);
  });

  it('a gated tier is SHOWN but disabled, with an explanatory note', () => {
    const opts = scaleOptions(S.scaleGateWidthPx - 1);
    expect(opts.map((o) => o.value)).toEqual([...S.scaleTiers]);
    const gated = opts.find((o) => o.value === 125)!;
    expect(gated.enabled).toBe(false);
    expect(gated.note).not.toBe('');
    expect(opts.filter((o) => o.value !== 125).every((o) => o.enabled && o.note === '')).toBe(true);
  });

  it('a stored 125 falls back to 100 on a narrow viewport without rewriting the choice', () => {
    const stored: Settings = { ...DEFAULT_SETTINGS, uiScale: 125 };
    expect(effectiveScale(stored, 1366)).toBe(100);
    expect(effectiveScale(stored, 1920)).toBe(125);
    expect(stored.uiScale).toBe(125); // the preference itself is untouched
  });

  it('no mono type renders below the 9px floor at any selectable scale', () => {
    const smallestMono = CLIENT_CONFIG.type.registers.hudMicro.size; // the micro floor, 14px
    for (const tier of S.scaleTiers) expect(monoFloorOk(smallestMono, tier), `${tier}%`).toBe(true);
    expect(scaleFactor(90)).toBeCloseTo(0.9, 9);
    // ...and the floor really bites: the pre-lift 9px size would fail at 90%.
    expect(monoFloorOk(S.monoFloorPx, 90)).toBe(false);
  });
});

describe('the VIEWPORT factor (epic-10 amendment 18 R25) and the HUD factor', () => {
  const V = CLIENT_CONFIG.console.viewport;

  it('is 1 at the reference, and the tighter ratio below it', () => {
    expect(viewportScale(V.refW, V.refH)).toBe(1);
    // The 13-inch MacBook Pro default: its WIDTH is the tighter ratio (1440 ÷ 1920).
    expect(viewportScale(1440, 900)).toBeCloseTo(Math.max(V.min, 1440 / V.refW), 9);
    // The TIGHTER of the two ratios rules: a wide-but-short window shrinks by its height.
    expect(viewportScale(V.refW, 950)).toBeCloseTo(950 / V.refH, 9);
    expect(viewportScale(1700, V.refH)).toBeCloseTo(1700 / V.refW, 9);
  });

  it('clamps to [min, max]: never larger than the reference, never smaller than the floor', () => {
    expect(viewportScale((V.refW * V.min) / 2, (V.refH * V.min) / 2)).toBe(V.min); // below the floor raw → the floor
    expect(viewportScale(2560, 1440)).toBe(V.max); // 1.333… raw → never grows past the reference
  });

  it('answers the reference (1) for a degenerate viewport — never NaN, 0 or Infinity', () => {
    const cases: [number, number][] = [[0, 0], [0, 1080], [1920, 0], [NaN, 1080], [1920, NaN], [-5, 900], [Infinity, Infinity]];
    for (const [w, h] of cases) expect(viewportScale(w, h), `${w} x ${h}`).toBe(1);
  });

  it('the HUD factor is the viewport factor × the settings tier — the 125 % gate unchanged', () => {
    const at = (uiScale: Settings['uiScale'], w: number, h: number): number => hudScale({ ...DEFAULT_SETTINGS, uiScale }, w, h);
    expect(at(100, V.refW, V.refH)).toBe(1);
    expect(at(90, 1440, 900)).toBeCloseTo(viewportScale(1440, 900) * scaleFactor(90), 9);
    expect(at(125, V.refW, V.refH)).toBeCloseTo(scaleFactor(125), 9);
    // A stored 125 under the 1600 px gate applies 100, times the viewport.
    expect(at(125, 1440, 900)).toBeCloseTo(viewportScale(1440, 900), 9);
  });
});

describe('volumeGain', () => {
  it('maps 0..100 onto a 0..1 linear bus gain, clamped', () => {
    expect(volumeGain(0)).toBe(0);
    expect(volumeGain(30)).toBeCloseTo(30 / S.volumeMax, 9);
    expect(volumeGain(S.volumeMax)).toBe(1);
    expect(volumeGain(S.volumeMax * 5)).toBe(1);
  });
});

// --- the live store ----------------------------------------------------------

describe('SettingsStore — live effect + persistence + reset', () => {
  beforeEach(() => localStorage.clear());

  it('notifies subscribers and persists on every real change', () => {
    const store = new SettingsStore({ ...DEFAULT_SETTINGS });
    const seen: Settings[] = [];
    store.subscribe((s) => seen.push(s));
    store.set({ masterVolume: 30 });
    expect(seen).toHaveLength(1);
    expect(store.current.masterVolume).toBe(30);
    // ...and it survives a reload.
    expect(new SettingsStore(loadSettings()).current.masterVolume).toBe(30);
  });

  it('a no-op write neither notifies nor churns', () => {
    const store = new SettingsStore({ ...DEFAULT_SETTINGS });
    const fn = vi.fn();
    store.subscribe(fn);
    store.set({ masterVolume: DEFAULT_SETTINGS.masterVolume });
    expect(fn).not.toHaveBeenCalled();
    expect(sameSettings(store.current, DEFAULT_SETTINGS)).toBe(true);
  });

  it('reset() restores the defaults and persists them', () => {
    const store = new SettingsStore({ ...DEFAULT_SETTINGS });
    store.set({ motion: 'off', uiScale: 90, colorblind: true, muted: true, effectsVolume: 12 });
    store.reset();
    expect(store.current).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('reset() leaves the callsign / class / color preference alone', () => {
    localStorage.setItem('hullcracker.name', 'SALTY DOG');
    localStorage.setItem('hullcracker.class', 'battleship');
    localStorage.setItem('hullcracker.color', '8');
    const store = new SettingsStore({ ...DEFAULT_SETTINGS });
    store.reset();
    expect(localStorage.getItem('hullcracker.name')).toBe('SALTY DOG');
    expect(localStorage.getItem('hullcracker.class')).toBe('battleship');
    expect(localStorage.getItem('hullcracker.color')).toBe('8');
  });

  it('unsubscribe stops the notifications', () => {
    const store = new SettingsStore({ ...DEFAULT_SETTINGS });
    const fn = vi.fn();
    store.subscribe(fn)();
    store.set({ muted: true });
    expect(fn).not.toHaveBeenCalled();
  });
});

// --- the uniform ESC law (amendment 23) --------------------------------------

describe('escapeAction — ESC closes the TOPMOST surface, never returns to port', () => {
  const none = { results: false, settings: false };

  it('opens settings only when nothing is open', () => {
    expect(escapeAction(none)).toBe('openSettings');
  });

  it('closes the settings overlay when it is the only surface (toggle)', () => {
    expect(escapeAction({ ...none, settings: true })).toBe('closeSettings');
  });

  it('the results modal outranks everything — ESC closes it (= SPECTATE)', () => {
    expect(escapeAction({ results: true, settings: true })).toBe('closeResults');
    expect(escapeAction({ ...none, results: true })).toBe('closeResults');
  });
});

// --- the wheel belongs to an open scrollable surface (Eric 2026-10-01) -------

describe('wheelScrollsSurface — a wheel over the ESC menu or results is a scroll, not a zoom', () => {
  const none = { results: false, settings: false };

  it('claims the wheel while the settings overlay (ESC menu) is open', () => {
    expect(wheelScrollsSurface({ ...none, settings: true })).toBe(true);
  });

  it('claims the wheel while the results modal is open', () => {
    expect(wheelScrollsSurface({ ...none, results: true })).toBe(true);
  });

  it('leaves the wheel to the camera when nothing scrollable is open', () => {
    expect(wheelScrollsSurface(none)).toBe(false);
  });

  // ERIC RULING 2026-08-19 — from spectate, ESC puts the SCORE SCREEN back,
  // not the settings overlay. The pair below is the whole toggle: nothing open
  // while spectating reopens it, and the reopened modal still closes to the
  // water, so ESC alternates instead of latching either way.
  it('SPECTATING with nothing open, ESC REOPENS THE SCORE SCREEN — not settings', () => {
    expect(escapeAction(none, true)).toBe('reopenResults');
  });

  it('and the reopened modal still closes back to the water, so ESC is a toggle', () => {
    expect(escapeAction({ ...none, results: true }, true)).toBe('closeResults');
  });

  it('the spectating flag defaults to false, so every pre-existing caller is unchanged', () => {
    expect(escapeAction(none)).toBe('openSettings');
    expect(escapeAction(none, false)).toBe('openSettings');
  });

  // Not a style preference: while ALIVE the helm is live, and a stray ESC that
  // threw a full-screen score overlay over a moving ship would be a combat
  // hazard rather than a convenience.
  it('a LIVE player is untouched — ESC still opens settings, never a score screen', () => {
    expect(escapeAction(none, false)).toBe('openSettings');
    expect(escapeAction({ ...none, settings: true }, false)).toBe('closeSettings');
  });
});

describe('canOpenSurface — nothing ever stacks, in either direction', () => {
  it('refuses to open settings over the results screen', () => {
    expect(canOpenSurface('settings', { results: true, settings: false })).toBe(false);
  });

  it('allows an open when nothing else is up (and re-opening itself is fine)', () => {
    expect(canOpenSurface('settings', { results: false, settings: false })).toBe(true);
    expect(canOpenSurface('settings', { results: false, settings: true })).toBe(true);
  });
});

// --- the binding reference ---------------------------------------------------

describe('bindingRows — the view-only reference model', () => {
  it('every row names its keys and its action, and no key label is listed twice', () => {
    const rows = bindingRows();
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.keys.trim(), r.action).not.toBe('');
      expect(r.action.trim(), r.keys).not.toBe('');
    }
    expect(new Set(rows.map((r) => r.keys)).size).toBe(rows.length);
  });

  // Story 7-3 ruling: the reference is RECONCILED against input/keyboard.ts so
  // the two cannot disagree. The expectation is derived from keyboard.ts's own
  // tables — no copy string is pinned; each row's `keys` label is tokenized and
  // every token must resolve to a KeyboardEvent code (or be a declared non-key word).
  const WORD_CODES: Readonly<Record<string, readonly string[]>> = {
    SHIFT: ['ShiftLeft', 'ShiftRight'],
    TAB: ['Tab'],
    ESC: ['Escape'],
    ENTER: ['Enter'],
    ARROWS: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
    SPACE: ['Space'],
  };
  /** Words in a keys label that name no key (a mouse action, an absence, a qualifier). */
  const NON_KEY_WORDS = new Set(['NONE', 'CLICK', 'RIGHT', 'NUMPAD', 'MIDDLE', 'DRAG']);
  /** keyboard.ts binds these directly (not via an exported table). */
  const DIRECT_CODES = ['KeyA', 'KeyD', 'KeyF', 'Tab', 'Escape', 'Enter', 'NumpadEnter', 'KeyX', 'KeyZ', 'KeyM'];
  const BOUND = new Set<string>([
    ...THROTTLE_AHEAD, ...THROTTLE_ASTERN, ...DIRECT_CODES,
    ...Object.keys(SLOT_KEY_CODES), ...BOOST_KEY_CODES,
    ...Object.keys(REFIT_DIGIT_CODES), ...Object.keys(ABILITY_KEY_CODES),
    ...Object.values(PAN_KEY_CODES), CAMERA_HOME_CODE,
  ]);

  /** A row's keys label → the codes it advertises; an unmapped token throws, naming it. */
  function advertisedCodes(keys: string): string[] {
    const expanded = keys.replace(/(\d)\s*–\s*(\d)/g, (_m, a: string, b: string) => {
      const out: number[] = [];
      for (let n = Number(a); n <= Number(b); n++) out.push(n);
      return out.join(' ');
    });
    const tokens = expanded.split(/[\s/–()+,]+/).filter((t) => t !== '');
    const numpad = tokens.includes('NUMPAD');
    return tokens.flatMap((t): string[] => {
      if (/^[A-Z]$/.test(t)) return [`Key${t}`];
      if (/^\d$/.test(t)) return numpad ? [`Digit${t}`, `Numpad${t}`] : [`Digit${t}`];
      if (WORD_CODES[t]) return [...WORD_CODES[t]];
      if (NON_KEY_WORDS.has(t)) return [];
      throw new Error(`bindingRows: unmapped key token '${t}' in '${keys}'`);
    });
  }
  const advertised = (): Set<string> => new Set(bindingRows().flatMap((r) => advertisedCodes(r.keys)));

  it('every advertised key is one keyboard.ts binds — none stale, none dev-only or retired', () => {
    for (const r of bindingRows()) {
      for (const code of advertisedCodes(r.keys)) {
        expect(BOUND.has(code), `${r.keys} → ${code} is not bound in keyboard.ts`).toBe(true);
        expect(['KeyP', 'ControlLeft', 'ControlRight'], `${r.keys} advertises ${code}`).not.toContain(code);
      }
    }
  });

  it('every key in keyboard.ts\'s slot / boost / refit-digit / ability tables is advertised', () => {
    const shown = advertised();
    const tables: Record<string, readonly string[]> = {
      SLOT_KEY_CODES: Object.keys(SLOT_KEY_CODES),
      BOOST_KEY_CODES,
      REFIT_DIGIT_CODES: Object.keys(REFIT_DIGIT_CODES),
      ABILITY_KEY_CODES: Object.keys(ABILITY_KEY_CODES),
      PAN_KEY_CODES: Object.values(PAN_KEY_CODES),
      CAMERA_HOME_CODE: [CAMERA_HOME_CODE],
    };
    for (const [name, codes] of Object.entries(tables)) {
      for (const code of codes) expect(shown.has(code), `${name}.${code} has no row`).toBe(true);
    }
  });
});

// --- danger row --------------------------------------------------------------

describe('danger row — confirm-gated, no stacked modal', () => {
  it('a first press ARMS, a second on the same action FIRES', () => {
    const first = nextArmed(null, 'abandon');
    expect(first).toEqual({ armed: 'abandon', fire: false });
    expect(nextArmed(first.armed, 'abandon')).toEqual({ armed: null, fire: true });
  });

  it('pressing the OTHER danger action re-arms it instead of firing', () => {
    expect(nextArmed('abandon', 'reset')).toEqual({ armed: 'reset', fire: false });
  });

  it('a button’s label changes while IT is armed, and only then', () => {
    expect(dangerLabel('abandon', 'abandon')).not.toBe(dangerLabel('abandon', null));
    expect(dangerLabel('reset', 'abandon')).toBe(dangerLabel('reset', null));
    expect(dangerLabel('reset', 'reset')).not.toBe(dangerLabel('reset', null));
  });
});

// --- the overlay's DOM shell -------------------------------------------------

describe('SettingsOverlay — DOM shell', () => {
  let overlay: SettingsOverlay;
  let store: SettingsStore;
  let inMatch: boolean;
  let abandons: number;
  let viewportW: number;
  let visibility: boolean[];

  beforeEach(() => {
    localStorage.clear();
    inMatch = false;
    abandons = 0;
    viewportW = 1920;
    visibility = [];
    store = new SettingsStore({ ...DEFAULT_SETTINGS });
    overlay = new SettingsOverlay({
      store,
      inMatch: () => inMatch,
      onAbandon: () => (abandons += 1),
      viewportWidth: () => viewportW,
      onVisibility: (v) => visibility.push(v),
    });
  });
  afterEach(() => overlay.destroy());

  function panelText(): string {
    return document.getElementById('hc-settings')?.textContent ?? '';
  }

  it('opens with every committed setting plus the binding reference', () => {
    overlay.open();
    expect(overlay.visible).toBe(true);
    const values = [...document.querySelectorAll<HTMLButtonElement>('#hc-settings button')].map((b) => b.dataset.value);
    for (const v of ['full', 'reduced', 'off', ...S.scaleTiers.map(String)]) expect(values, v).toContain(v);
    // master + effects volume + AIM SIZE (Story 11.1), and the AIM COLOR picker
    expect(document.querySelectorAll('#hc-settings input[type=range]')).toHaveLength(3);
    expect(document.querySelectorAll('#hc-settings input[type=color]')).toHaveLength(1);
    // the view-only bindings render the reference model, row for row
    const t = panelText();
    for (const r of bindingRows()) expect(t, r.keys).toContain(r.action);
  });

  it('carries the HUD SIDE choice row — its options, the stored one selected — and a pick writes through', () => {
    overlay.open();
    const row = [...document.querySelectorAll<HTMLElement>('#hc-settings div')].find((d) => d.firstElementChild?.textContent === HUD_SIDE_LABEL);
    expect(row).toBeDefined();
    const buttons = [...row!.querySelectorAll<HTMLButtonElement>('button')];
    expect(buttons.map((b) => b.dataset.value)).toEqual(HUD_SIDE_OPTIONS.map((o) => o.value));
    const other = HUD_SIDE_OPTIONS.find((o) => o.value !== store.current.hudSide)!.value;
    expect(buttons.find((b) => b.dataset.value === store.current.hudSide)!.style.color).toContain('amber');
    buttons.find((b) => b.dataset.value === other)!.click();
    expect(store.current.hudSide).toBe(other);
    expect(loadSettings().hudSide).toBe(other);
  });

  it('carries the WEAPON SELECT choice row and committing TOGGLE persists', () => {
    overlay.open();
    const row = [...document.querySelectorAll<HTMLElement>('#hc-settings div')].find((d) => d.firstElementChild?.textContent === WEAPON_SELECT_LABEL);
    expect(row).toBeDefined();
    const buttons = [...row!.querySelectorAll<HTMLButtonElement>('button')];
    expect(buttons.map((b) => b.dataset.value)).toEqual(WEAPON_SELECT_OPTIONS.map((o) => o.value));
    buttons.find((b) => b.dataset.value === 'TOGGLE')!.click();
    expect(store.current.weaponSelect).toBe('TOGGLE');
    expect(loadSettings().weaponSelect).toBe('TOGGLE');
  });

  it('toggle() closes an open overlay (the ESC toggle path)', () => {
    overlay.toggle();
    expect(overlay.visible).toBe(true);
    overlay.toggle();
    expect(overlay.visible).toBe(false);
  });

  it('a choice click writes through the store, live and persisted', () => {
    overlay.open();
    const off = [...document.querySelectorAll<HTMLButtonElement>('#hc-settings button')].find(
      (b) => b.dataset.value === 'off',
    );
    off?.click();
    expect(store.current.motion).toBe('off');
    expect(loadSettings().motion).toBe('off');
  });

  it('the overlay reflects an EXTERNAL mute write (the M key) while open', () => {
    overlay.open();
    store.set({ muted: true });
    const on = [...document.querySelectorAll<HTMLButtonElement>('#hc-settings button')].filter(
      (b) => b.dataset.value === 'true',
    );
    // The MUTE row's ON button is selected (amber) once the store says muted.
    expect(on.some((b) => b.style.color.includes('amber'))).toBe(true);
  });

  it('ABANDON MATCH renders only in a live match, and is confirm-gated', () => {
    overlay.open();
    expect(document.getElementById(ABANDON_BUTTON_ID)).toBeNull(); // at the home port
    overlay.close();
    inMatch = true;
    overlay.open();
    const btn = (): HTMLButtonElement => document.getElementById(ABANDON_BUTTON_ID) as HTMLButtonElement;
    btn().click();
    expect(abandons).toBe(0); // armed, not fired
    expect(btn().textContent).toBe(dangerLabel('abandon', 'abandon'));
    btn().click();
    expect(abandons).toBe(1);
    expect(overlay.visible).toBe(false); // the overlay closes into the leave flow
  });

  // THE VANISHING EXIT (playtest 2026-08-20, Eric): *"if I go to the settings
  // menu and click 'abandon match' during the 10s countdown, i am still in the
  // match, and the 'abandon match button' disappears from the menu."* The leave
  // was in flight but not yet home (the ad break held the chain ~37s), and the
  // overlay's gate consulted that in-flight flag — so the player was still on
  // the water with no way off it. The way out may never leave the screen while
  // the player is still in a match.
  it('the exit STAYS in the menu after the player presses it — a leave in flight is not a reason to hide the way out', () => {
    let returning = false;
    const live = new SettingsOverlay({
      store,
      // main.ts's inLiveMatch in shape: the polled phase and the client-side
      // matchOver latch, and NOTHING about a leave already being under way.
      inMatch: () => canAbandon('countdown', false),
      onAbandon: () => (returning = true),
      viewportWidth: () => viewportW,
    });
    try {
      const btn = (): HTMLButtonElement => document.getElementById(ABANDON_BUTTON_ID) as HTMLButtonElement;
      live.open();
      btn().click(); // arm
      btn().click(); // fire — the chain latches and the leave starts
      expect(returning).toBe(true);
      expect(live.visible).toBe(false);
      live.open(); // ESC back into the menu, exactly what Eric did
      expect(document.getElementById(ABANDON_BUTTON_ID)).not.toBeNull();
    } finally {
      live.destroy();
    }
  });

  it('RESET SETTINGS is confirm-gated and restores the defaults', () => {
    store.set({ motion: 'off', masterVolume: 10 });
    overlay.open();
    const btn = (): HTMLButtonElement => document.getElementById(RESET_BUTTON_ID) as HTMLButtonElement;
    btn().click();
    expect(store.current.motion).toBe('off'); // armed only
    btn().click();
    expect(store.current).toEqual(DEFAULT_SETTINGS);
  });

  it('changing a setting disarms a pending danger confirm', () => {
    inMatch = true;
    overlay.open();
    (document.getElementById(ABANDON_BUTTON_ID) as HTMLButtonElement).click();
    const off = [...document.querySelectorAll<HTMLButtonElement>('#hc-settings button')].find(
      (b) => b.dataset.value === 'off',
    );
    off?.click();
    expect((document.getElementById(ABANDON_BUTTON_ID) as HTMLButtonElement).textContent).toBe(dangerLabel('abandon', null));
    expect(abandons).toBe(0);
  });

  // --- THE AIM ROWS (Story 11.1, R15 / R18) -----------------------------------

  function rowOf(label: string): HTMLElement {
    const row = [...document.querySelectorAll<HTMLElement>('#hc-settings div')].find((d) => d.firstElementChild?.textContent === label);
    if (row === undefined) throw new Error(`no ${label} row`);
    return row;
  }

  it('AIM COLOR: a color picker showing the stored color; a pick writes through, persists, and keeps the picker', () => {
    overlay.open();
    const input = rowOf(AIM_COLOR_LABEL).querySelector<HTMLInputElement>('input[type=color]')!;
    expect(input.value).toBe(DEFAULT_SETTINGS.aimColor);
    input.value = '#33ccff';
    input.dispatchEvent(new Event('input'));
    expect(store.current.aimColor).toBe('#33ccff');
    expect(loadSettings().aimColor).toBe('#33ccff');
    expect(document.body.contains(input)).toBe(true); // no rebuild under the open picker
  });

  it('AIM SIZE: a slider over the configured range and step; a drag writes through and persists', () => {
    overlay.open();
    const input = rowOf(AIM_SIZE_LABEL).querySelector<HTMLInputElement>('input[type=range]')!;
    expect(Number(input.min)).toBe(CLIENT_CONFIG.reticle.sizeMin);
    expect(Number(input.max)).toBe(CLIENT_CONFIG.reticle.sizeMax);
    expect(Number(input.step)).toBe(CLIENT_CONFIG.reticle.sizeStep);
    expect(Number(input.value)).toBe(DEFAULT_SETTINGS.aimSize);
    input.value = '3.5';
    input.dispatchEvent(new Event('input'));
    expect(store.current.aimSize).toBe(3.5);
    expect(loadSettings().aimSize).toBe(3.5);
    expect(document.body.contains(input)).toBe(true);
  });

  // --- REGRESSIONS (Story 2.3 review gate) ------------------------------------

  /** The VOLUME sliders (master first) — the AIM SIZE slider is not one. */
  function sliders(): HTMLInputElement[] {
    return [...document.querySelectorAll<HTMLInputElement>('#hc-settings input[type=range]')]
      .filter((el) => el.parentElement?.firstElementChild?.textContent !== AIM_SIZE_LABEL);
  }

  it('a volume drag updates in place — the dragged input SURVIVES every input event', () => {
    overlay.open();
    const input = sliders()[0];
    expect(input).toBeDefined();
    // A full panel rebuild per input event destroyed the very element the
    // pointer was dragging, so a drag moved one step and then died.
    for (const v of ['70', '40', '15']) {
      input.value = v;
      input.dispatchEvent(new Event('input'));
      expect(sliders()[0], `after ${v}`).toBe(input); // same node, still in the DOM
      expect(document.body.contains(input)).toBe(true);
    }
    expect(store.current.masterVolume).toBe(15);
    expect(loadSettings().masterVolume).toBe(15); // persisted all the same
    // The readout tracked it without a rebuild.
    expect(document.getElementById('hc-settings')?.textContent).toContain('15');
  });

  it('the slider blurs on pointerup (mouse focus hygiene) but never mid-input', () => {
    overlay.open();
    const input = sliders()[0];
    input.focus();
    input.value = '50';
    input.dispatchEvent(new Event('input'));
    expect(document.activeElement).toBe(input); // keyboard arrows keep working
    input.dispatchEvent(new Event('pointerup'));
    expect(document.activeElement).not.toBe(input);
  });

  it('re-evaluates the 125% gate on a LIVE resize while open', () => {
    const tier125 = (): HTMLButtonElement | undefined =>
      [...document.querySelectorAll<HTMLButtonElement>('#hc-settings button')].find((b) => b.dataset.value === '125');
    overlay.open();
    expect(tier125()?.disabled).toBe(false); // 1920px: selectable
    viewportW = S.scaleGateWidthPx - 1;
    window.dispatchEvent(new Event('resize'));
    expect(tier125()?.disabled).toBe(true);
  });

  it('ENTER fires an ARMED danger action (amendment 19: second click OR Enter)', () => {
    inMatch = true;
    overlay.open();
    expect(overlay.confirmArmed()).toBe(false); // nothing armed: the key is not consumed
    (document.getElementById(ABANDON_BUTTON_ID) as HTMLButtonElement).click(); // arm
    expect(abandons).toBe(0);
    expect(overlay.confirmArmed()).toBe(true);
    expect(abandons).toBe(1);
  });

  it('ENTER confirms an armed RESET too, and disarms with it', () => {
    store.set({ motion: 'off' });
    overlay.open();
    (document.getElementById(RESET_BUTTON_ID) as HTMLButtonElement).click(); // arm
    expect(store.current.motion).toBe('off');
    expect(overlay.confirmArmed()).toBe(true);
    expect(store.current).toEqual(DEFAULT_SETTINGS);
    expect(overlay.confirmArmed()).toBe(false); // no longer armed
  });

  it('reports EVERY open/close so the home chrome can yield under it', () => {
    overlay.open();
    overlay.close();
    overlay.toggle();
    expect(visibility).toEqual([true, false, true]);
    // Including the panel's own CLOSE button — the path that left the home
    // permanently swallowing clicks when it was the only unreported close.
    (document.getElementById(CLOSE_BUTTON_ID) as HTMLButtonElement).click();
    expect(visibility).toEqual([true, false, true, false]);
  });
});

describe('canAbandon — where the leave button belongs (amendment 19)', () => {
  it('offers it while the match can still be abandoned', () => {
    for (const phase of ['waiting', 'gathering', 'countdown', 'active']) {
      expect(canAbandon(phase, false), phase).toBe(true);
    }
  });

  it('drops it once the match is FINISHED — RETURN TO PORT is the one way home', () => {
    expect(canAbandon('finished', false)).toBe(false);
    expect(canAbandon('active', true)).toBe(false); // matchOver latched client-side
  });

  // RETIRED (playtest 2026-08-20): `it('drops it once a leave is already in
  // flight')` asserted exactly the behaviour Eric hit — the predicate took a
  // third `returning` argument and answered FALSE while the leave was in
  // flight, so pressing ABANDON MATCH removed the button, and with the ad break
  // holding the chain ~37s in production the player spent that whole window
  // still in the match with the only exit they knew about gone. The predicate
  // no longer takes the argument at all; the invariant it broke is pinned in
  // the DOM shell suite ("the exit STAYS in the menu…").
});

// --- THE ANALYTICS WITHDRAWAL ROW (Story 7.2, review gate) -------------------
//
// WHY THIS ROW EXISTS AT ALL: GDPR Art. 7(3) requires withdrawing consent to be
// as easy as giving it. The shipped answer was "clear site data", which also
// destroys the callsign, class, colour and every accessibility setting — i.e.
// strictly harder than the single ACCEPT press that granted it. Eric ruled the
// row in at the review gate.
//
// It is wired by CALLBACK, not by importing the analytics layer, so this suite
// drives it with plain spies and the overlay stays renderable with no GA4.

describe('the analytics consent row', () => {
  function mount(initial: boolean | null): {
    overlay: SettingsOverlay;
    sets: boolean[];
    text: () => string;
  } {
    let granted = initial;
    const sets: boolean[] = [];
    const overlay = new SettingsOverlay({
      store: new SettingsStore({ ...DEFAULT_SETTINGS }),
      inMatch: () => false,
      onAbandon: () => undefined,
      viewportWidth: () => 1920,
      consent: {
        granted: () => granted,
        set: (v) => {
          granted = v;
          sets.push(v);
        },
      },
    });
    overlay.open();
    return {
      overlay,
      sets,
      text: () => document.getElementById('hc-settings')?.textContent ?? '',
    };
  }

  function analyticsButton(label: 'ON' | 'OFF'): HTMLButtonElement {
    const rows = [...document.querySelectorAll('div')].filter((d) =>
      d.textContent?.startsWith('ANALYTICS'),
    );
    const row = rows[rows.length - 1] as HTMLElement;
    return [...row.querySelectorAll('button')].find((b) => b.textContent === label)!;
  }

  /** The segmented control marks its selection with the amber accent — the same
   *  grammar every other settings row uses (`makeChoiceRow`), not aria-pressed. */
  function isSelected(b: HTMLButtonElement): boolean {
    return b.style.color === 'var(--hc-amber)';
  }

  it('is absent entirely when no consent wiring is supplied', () => {
    // Every pre-7.2 construction site passes no `consent`, so the overlay must
    // be byte-identical for them.
    const overlay = new SettingsOverlay({
      store: new SettingsStore({ ...DEFAULT_SETTINGS }),
      inMatch: () => false,
      onAbandon: () => undefined,
      viewportWidth: () => 1920,
    });
    overlay.open();
    const toggles = (): number => document.querySelectorAll('#hc-settings button[data-value="true"]').length;
    const without = toggles();
    overlay.destroy();
    // the consent wiring adds exactly one on/off row and nothing else
    const m = mount(null);
    expect(toggles()).toBe(without + 1);
    m.overlay.destroy();
  });

  it('renders an UNANSWERED choice as ON, which is the truth under Advanced mode', () => {
    // INVERTED BY STORY 7.4 (Eric rulings 2026-08-19), and the old assertion is
    // RETIRED rather than weakened. 7.2 asserted OFF because Consent Mode BASIC
    // meant no Google script existed until an explicit grant, so OFF was the
    // literal truth. 7.4 deleted the consent card, adopted Google's own CMP and
    // moved to ADVANCED with a GRANTED global default — a player with no local
    // override IS being measured, so OFF would now be a lie about shipped
    // behaviour. `null` means "no local override", not "unanswered question".
    const m = mount(null);
    expect(isSelected(analyticsButton('ON'))).toBe(true);
    m.overlay.destroy();
  });

  it('only an EXPLICIT local denial reads as OFF', () => {
    // The other half of the inversion: `null` sits with granted, `false` alone
    // is off. Pinned separately so a future `=== true` regression cannot pass by
    // making both cases agree.
    const m = mount(false);
    expect(isSelected(analyticsButton('OFF'))).toBe(true);
    m.overlay.destroy();
  });

  it('reflects a stored grant, and withdrawing is ONE press', () => {
    const m = mount(true);
    expect(isSelected(analyticsButton('ON'))).toBe(true);
    analyticsButton('OFF').click();
    expect(m.sets).toEqual([false]);
    // …and the control repaints to the new truth rather than going stale.
    expect(isSelected(analyticsButton('OFF'))).toBe(true);
    m.overlay.destroy();
  });

  it('is a real second door INTO consent too, not just out of it', () => {
    // A player who declined on day one can opt in later without clearing
    // storage — the card is gone by then, so this is the only route.
    const m = mount(false);
    analyticsButton('ON').click();
    expect(m.sets).toEqual([true]);
    m.overlay.destroy();
  });
});
