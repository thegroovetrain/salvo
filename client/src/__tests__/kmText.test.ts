// THE ONE DISTANCE PRINTER (Story 13.7, util/kmText.ts): every distance a
// player reads prints in kilometers. Contracts only — relations, never a ruled
// number or a copy string: the unit is km (never hm), two decimals under 1 km,
// one from 1 km up, the text parses back to the distance within its rounding,
// and a non-finite value fails closed.

import { describe, expect, it } from 'vitest';
import { hmToU } from '@salvo/shared';
import { DISTANCE_FIELDS, KM_UNIT, isDistanceField, kmText, kmWithUnit, withUnit } from '../util/kmText.js';

const SAMPLES_HM = [0.3, 1.2, 1.6, 4.5, 9.94, 9.96, 10, 12.4, 99.6, 380, 523, 1234.5];

const decimals = (t: string): number => (t.includes('.') ? t.split('.')[1].length : 0);

describe('kmText', () => {
  it('never prints hm', () => {
    for (const hm of SAMPLES_HM) {
      expect(kmText(hmToU(hm))).not.toMatch(/hm/i);
      expect(kmWithUnit(hmToU(hm))).not.toMatch(/hm/i);
    }
    expect(KM_UNIT).not.toMatch(/hm/i);
  });

  it('two decimals under 1 km, one decimal from 1 km up', () => {
    for (const hm of SAMPLES_HM) {
      const t = kmText(hmToU(hm));
      expect(decimals(t), `${hm} hm → ${t}`).toBe(Math.abs(Number(t)) < 1 ? 2 : 1);
    }
  });

  it('parses back to the distance in km (hm / 10) within its rounding', () => {
    for (const hm of SAMPLES_HM) {
      const t = kmText(hmToU(hm));
      const step = 10 ** -decimals(t);
      expect(Math.abs(Number(t) - hm / 10), `${hm} hm → ${t}`).toBeLessThanOrEqual(step / 2 + 1e-9);
    }
  });

  it('keeps two nearby short radii apart', () => {
    expect(kmText(hmToU(1.2))).not.toBe(kmText(hmToU(1.6)));
  });

  it('a tiny negative never prints a negative zero; non-finite fails closed', () => {
    expect(kmText(-1e-9).startsWith('-')).toBe(false);
    expect(kmText(Number.NaN)).toBe('');
    expect(kmText(Number.POSITIVE_INFINITY)).toBe('');
    expect(kmWithUnit(Number.NaN)).toBe('');
  });
});

describe('kmWithUnit / withUnit', () => {
  it('a finite distance carries KM_UNIT at its end, after its kmText', () => {
    for (const hm of SAMPLES_HM) {
      const u = hmToU(hm);
      expect(kmWithUnit(u).endsWith(KM_UNIT)).toBe(true);
      expect(kmWithUnit(u)).toBe(kmText(u) + KM_UNIT);
    }
  });

  it('empty text never becomes a bare unit', () => {
    expect(withUnit('', KM_UNIT)).toBe('');
  });
});

describe('DISTANCE_FIELDS', () => {
  it('is non-empty and isDistanceField agrees with it', () => {
    expect(DISTANCE_FIELDS.size).toBeGreaterThan(0);
    for (const f of DISTANCE_FIELDS) expect(isDistanceField(f)).toBe(true);
    expect(isDistanceField('reloadMs')).toBe(false);
  });
});
