// The admission gate (admission.ts; epic-13 amendment 15 (b)): the pure
// open / closed decision a game server makes from its own tick time. The two
// lines are the owner's and are read from the exported block — this file tests
// the gate's BEHAVIOR around them, whatever they are.
import { describe, expect, it } from 'vitest';
import { ADMISSION_GATE, nextGate, type GateState } from '../admission.js';

const { closeAboveMs: UPPER, reopenBelowMs: LOWER } = ADMISSION_GATE;
const BETWEEN = (UPPER + LOWER) / 2;
const STATES: readonly GateState[] = ['open', 'closed'];
const busy = (p95: number) => ({ p95, samples: 100 });

describe('the admission gate', () => {
  it('has a gap between its lines: it reopens lower than it closes', () => {
    expect(LOWER).toBeLessThan(UPPER);
  });

  it('closes above the upper line, from either state', () => {
    for (const state of STATES) expect(nextGate(state, busy(UPPER + 0.01))).toBe('closed');
  });

  it('reopens below the lower line, from either state', () => {
    for (const state of STATES) expect(nextGate(state, busy(LOWER - 0.01))).toBe('open');
  });

  it('holds its state between the lines, and exactly on either line', () => {
    for (const state of STATES) {
      for (const p95 of [LOWER, BETWEEN, UPPER]) expect(nextGate(state, busy(p95))).toBe(state);
    }
  });

  it('an idle server — nothing measured — is open, whatever the figure says', () => {
    for (const state of STATES) {
      expect(nextGate(state, { p95: 0, samples: 0 })).toBe('open');
      expect(nextGate(state, { p95: UPPER * 10, samples: 0 })).toBe('open');
    }
  });
});
