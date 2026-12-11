// The saved setup's read side (Story 1.14; re-homed by Stories 13.4 / 13.5):
// the callsign sanitize + load (util/savedSetup.ts, shared with the site) and
// the game's saved-hull guess (game/savedClass.ts). The site's ship picker
// writes these keys; the game only reads them.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { sanitizeName, loadSavedName } from '../util/savedSetup.js';
import { NAME_MAX } from '../util/text.js';
import { loadSavedClass } from '../game/savedClass.js';
import { DEFAULT_CLASS_ID, SHIP_CLASS_IDS } from '@salvo/shared';

/** A real hull that is NOT the default — so a stored pick is observable. */
const NON_DEFAULT_CLASS = SHIP_CLASS_IDS.find((c) => c !== DEFAULT_CLASS_ID)!;
/** Ids a pre-10.4 client could have stored (the retired hulls + older legacy). */
const LEGACY_CLASS_IDS = ['torpedoBoat', 'battleship', 'mineLayer', 'cruiser', 'carrier'];

describe('sanitizeName', () => {
  it('trims + caps at NAME_MAX', () => {
    expect(sanitizeName('  hi  ')).toBe('hi');
    expect(sanitizeName('X'.repeat(40))).toHaveLength(NAME_MAX);
  });
});

describe('loadSavedName', () => {
  beforeEach(() => localStorage.clear());

  it('returns the persisted callsign', () => {
    localStorage.setItem('hullcracker.name', 'AHAB');
    expect(loadSavedName()).toBe('AHAB');
  });

  it('re-slices a legacy stored name longer than NAME_MAX to the cap on load', () => {
    const legacy = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.slice(0, NAME_MAX + 2);
    localStorage.setItem('hullcracker.name', legacy);
    expect(loadSavedName()).toBe(legacy.slice(0, NAME_MAX));
  });

  it('re-slices a stored legacy name of 8 astral emoji without a lone surrogate', () => {
    const emoji = '🚀'.repeat(8);
    localStorage.setItem('hullcracker.name', emoji);
    const out = loadSavedName();
    const loneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    expect(loneSurrogate.test(out)).toBe(false);
    expect([...out]).toEqual([...emoji]);
  });
});

describe('loadSavedClass (defaulting variant — in-game consumers)', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to DEFAULT_CLASS_ID with nothing saved', () => {
    expect(loadSavedClass()).toBe(DEFAULT_CLASS_ID);
  });

  it('returns every valid saved class verbatim', () => {
    for (const cls of SHIP_CLASS_IDS) {
      localStorage.setItem('hullcracker.class', cls);
      expect(loadSavedClass()).toBe(cls);
    }
  });

  it('sanitizes a garbage / legacy stored value (incl. the pre-10.4 hulls) to DEFAULT_CLASS_ID', () => {
    for (const legacy of LEGACY_CLASS_IDS) {
      localStorage.setItem('hullcracker.class', legacy);
      expect(loadSavedClass(), legacy).toBe(DEFAULT_CLASS_ID);
    }
  });
});
