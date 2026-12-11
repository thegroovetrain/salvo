// The one-hit-kill balance guardrails that lived here (CONFIG damage rows vs
// the lightest class hull, ladder endpoints, per-shell law) pinned Eric's
// balance numbers and were deleted on his order (2026-12-11). What is left is
// a schema check on the star-shell CONFIG block.

import { describe, it, expect } from 'vitest';
import { CONFIG } from '../index.js';

describe('star shells CONFIG block (amendment 134)', () => {
  it('the old incendiary/dazzle doctrine fields are GONE', () => {
    for (const gone of ['incendiaryRadiusFactor', 'incendiaryDps', 'dazzleSightFactor']) {
      expect(gone in CONFIG.starShells, gone).toBe(false);
    }
  });
});
