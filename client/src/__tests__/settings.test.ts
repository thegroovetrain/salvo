// Story 2.3 — the settings store (schema/defaults/coercion/migration/subscribe),
// the derived accessibility helpers (motion, UI scale + its 1600px gate, the 9px
// mono floor, volume gain), the uniform ESC routing law, and the settings
// window's pure model (key list, confirm machine). The window's DOM is
// settingsWindow.test.ts (Story 13.6).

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
  viewportScale,
  volumeGain,
  type Settings,
} from '../settings/store.js';
import { canAbandon, canOpenSurface, escapeAction, wheelScrollsSurface } from '../ui/settings.js';
import { bindingRows, keyCaps, nextArmed, scaleOptions } from '../settings/window/model.js';
import { dangerLabel } from '../settings/window/copy.js';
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

  it('a gated tier is LISTED but disabled (no caption: Story 13.6)', () => {
    const opts = scaleOptions(S.scaleGateWidthPx - 1);
    expect(opts.map((o) => Number(o.value))).toEqual([...S.scaleTiers]);
    const gated = opts.filter((o) => !scaleTierEnabled(Number(o.value), S.scaleGateWidthPx - 1));
    expect(gated.length).toBeGreaterThan(0);
    expect(gated.every((o) => !o.enabled)).toBe(true);
    expect(opts.filter((o) => !gated.includes(o)).every((o) => o.enabled)).toBe(true);
    expect(scaleOptions(S.scaleGateWidthPx).every((o) => o.enabled)).toBe(true);
  });

  it('a stored 125 falls back to 100 on a narrow viewport without rewriting the choice', () => {
    const stored: Settings = { ...DEFAULT_SETTINGS, uiScale: 125 };
    expect(effectiveScale(stored, 1366)).toBe(100);
    expect(effectiveScale(stored, 1920)).toBe(125);
    expect(stored.uiScale).toBe(125); // the preference itself is untouched
  });

  it('the mono floor bites below the floor size at a shrinking scale', () => {
    expect(scaleFactor(90)).toBeCloseTo(0.9, 9);
    // The floor size itself fails at 90%.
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
    expect(viewportScale(V.refW, 950)).toBeCloseTo(Math.max(V.min, 950 / V.refH), 9);
    expect(viewportScale(1700, V.refH)).toBeCloseTo(Math.max(V.min, 1700 / V.refW), 9);
  });

  it('clamps to [min, max]: never larger than the reference, never smaller than the floor', () => {
    expect(viewportScale((V.refW * V.min) / 2, (V.refH * V.min) / 2)).toBe(V.min); // below the floor raw → the floor
    expect(viewportScale(V.refW * (V.max + 1), V.refH * (V.max + 1))).toBe(V.max); // above max raw → never grows past it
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

  it('the caps a row draws are exactly its keys label, nothing dropped (Story 13.6)', () => {
    for (const r of bindingRows()) {
      const caps = keyCaps(r.keys);
      expect(caps.every((c) => c.trim() !== ''), r.keys).toBe(true);
      expect(caps.join(' / ')).toBe(r.keys);
    }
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
  // settingsWindow.test.ts ("the exit STAYS in the window…").
});
