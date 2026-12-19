// The radar-shadow model (Story 4.11) — every row of the spec's I/O matrix
// that lives in shared/, plus the two closed forms that make the feature
// predictable without simulating anything (amendment 176):
//
//   - worst-case reach on a bearing crossing height h is radarRange·√(1 − h/H),
//     attained when the obstacle sits at exactly HALF that distance;
//   - h = 0 ⇒ reach ≥ radarRange (a beach never shadows inside the scope —
//     amendment 114's pin 2RH = radarRange²/4 doing its job; check THIS first
//     if anyone ever re-derives R or H).
//
// Matrix rows owned elsewhere and deliberately absent here: "fully shadowed
// slice must still be enrolled" (client freeze path), "aground observer"
// (server gate suppresses paint creation before the accumulator runs), and
// "fixture world" (server test fixture seam).
//
// Rasters are built synthetically via buildHeightRaster over a hand-authored
// field (seaLevel 0, peak 255 ⇒ quantized height === field value), because
// generateMap is slow.

import { afterAll, describe, expect, it } from 'vitest';
import {
  CONFIG,
  SEA_HEIGHT,
  beginShadowWalk,
  buildHeightRaster,
  generateMap,
  illuminatedFraction,
  mulberry32,
  paintedAt,
  radarShadowK,
  sampleHeight,
  tileCeiling,
  tileIndexX,
  tileIndexY,
  tileSize,
  visibilityTo,
  type HeightRaster,
} from '../index.js';

const CELL = 14; // the production raster cell size
// Covers ±1400u. At the fixture reach below a ray from the origin reaches
// just past the raster's edge; a ray leaving the grid is transparent beyond
// it and a shadow folded inside persists (the off-raster suite), so every
// placement below still reads the law it names.
const N = 201;
const MID = (N - 1) / 2; // 100
const X0 = -MID * CELL; // -1400: sample (MID, MID) sits at (0, 0)

// THE LAW'S FIXTURE REACH (Story 11.2, 2026-11-12). The shadow law is
// scale-free — every rule here is stated against R and K = R²/4 — but the
// hand-authored placements (fixed columns, ±200 u offsets, 10 u steps) and
// the real-terrain oracle's bands were all laid out at a 1,500 u reach. Story
// 11.2 moved the live radar far past this ±1400 u raster (R15: K still
// follows it), so this file runs the law at that FIXTURE reach by patching
// `CONFIG.vision.radar` for the file's duration (the module reads it per
// call) and restores the live value after. That K follows the LIVE radar is
// asserted in the first suite. The mast height H is patched the same way:
// every hand-authored height below (q16 / q32 / q48 / the q200 ridge) was laid
// out against a FIXTURE mast of q64, never the shipped dial.
const LIVE_RADAR = CONFIG.vision.radar;
const FIXTURE_RADAR = 1500;
const LIVE_MAST_Q = CONFIG.vision.radarMastQ;
const FIXTURE_MAST_Q = 64;
const visionRadar = CONFIG.vision as unknown as { radar: number; radarMastQ: number };
visionRadar.radar = FIXTURE_RADAR;
visionRadar.radarMastQ = FIXTURE_MAST_Q;
afterAll(() => {
  visionRadar.radar = LIVE_RADAR;
  visionRadar.radarMastQ = LIVE_MAST_Q;
});

const R = CONFIG.vision.radar; // the fixture reach (above)
const H = CONFIG.vision.radarMastQ; // the fixture mast (above)
const K = radarShadowK(); // R²/4 at the fixture reach

/** Synthetic raster: `cells` is [i, j, quantizedHeight] triples, rest is sea. */
function rasterOf(cells: ReadonlyArray<readonly [number, number, number]>): HeightRaster {
  const v = new Float32Array(N * N);
  for (const [i, j, q] of cells) v[j * N + i] = q;
  return buildHeightRaster({ n: N, cell: CELL, x0: X0, y0: X0, v }, 0, 255);
}

/** Entry distance into sample column `i`'s cell for an observer at x = ox on
 *  the +x ray (cell Voronoi boundary is half a cell before the sample). */
function entryOf(i: number, ox = 0): number {
  return X0 + i * CELL - CELL / 2 - ox;
}

/** Reach measured through the public walk for one obstacle at world column
 *  `i`, observer at (ox, 0), ray +x. */
function reachFor(q: number, i: number, ox: number): number {
  const walk = beginShadowWalk(rasterOf([[i, MID, q]]), ox, 0, 1, 0);
  walk.advanceTo(entryOf(i, ox) + 1);
  return walk.reach();
}

describe('K — the world constant', () => {
  it('is radarRange²/4 (= 2RH, amendment 114/182), from BASE CONFIG.vision.radar — the module takes no observer stats anywhere in its API, so a boon-widened stats.radarRange structurally cannot reach it (amendment 185)', () => {
    // By DERIVATION, never the literal (epic-9 amendment 8).
    expect(K).toBe(CONFIG.vision.radar ** 2 / 4);
  });

  it('follows the LIVE radar reach, not a frozen number (Story 11.2, R15 — supersedes R13\'s frozen K)', () => {
    visionRadar.radar = LIVE_RADAR;
    try {
      expect(radarShadowK()).toBe(LIVE_RADAR ** 2 / 4);
    } finally {
      visionRadar.radar = FIXTURE_RADAR;
    }
  });
});

describe('open water (matrix: no land on the ray)', () => {
  const sea = rasterOf([]);

  it('vis = 1 at every distance, reach is infinite', () => {
    const walk = beginShadowWalk(sea, 0, 0, 1, 0);
    for (const d of [1, R * 0.15, R / 2, R, R * 1.5]) {
      walk.advanceTo(d);
      expect(walk.visibilityAt(d)).toBe(1);
    }
    expect(walk.reach()).toBe(Infinity);
    expect(visibilityTo(sea, 0, 0, R, 0)).toBe(1);
  });

  it('h = 0 terrain IS sea: a zero-height sample folds nothing, so reach ≥ radarRange holds trivially — the closed-form pin at its exact bound', () => {
    // Explicitly author height-0 "land": quantizes to SEA_HEIGHT and cannot
    // shadow anything, anywhere. This is amendment 114's pin working: the sea
    // horizon and the scope rim are the same circle by construction.
    const flat = rasterOf([[MID + 10, MID, 0], [MID + 20, MID, 0]]);
    expect(visibilityTo(flat, 0, 0, R, 0)).toBe(1);
  });
});

describe('sea-level fringe (matrix: land at h ≈ 0, any d₀)', () => {
  it('the lowest representable land (q = 1) at its worst placement reaches the closed form R·√(1 − 1/H), and every other placement hurts less', () => {
    const u = 1 - 1 / H;
    const worst = R * Math.sqrt(u);
    // Worst placement: obstacle at exactly half the worst-case reach.
    const boundary = X0 + 150 * CELL - CELL / 2; // 693
    const ox = boundary - worst / 2;
    const walk = beginShadowWalk(rasterOf([[150, MID, 1]]), ox, 0, 1, 0);
    walk.advanceTo(R);
    expect(walk.reach()).toBeCloseTo(worst, 6);
    // Any other placement hurts LESS:
    for (const off of [-200, -100, 100, 200]) {
      expect(reachFor(1, 150, ox - off)).toBeGreaterThanOrEqual(worst - 1e-9);
    }
  });
});

describe('soft cover (matrix: 0 < h < H at d₀)', () => {
  // q = 32 ⇒ u = 0.5, a single cell at ~0.455 R (RE-BASED BY STORY 9.8 — the
  // column was 122, d₀ = 301 u = 0.456 of the old 660 u R). The placement is a
  // FRACTION OF R because the law's fade is monotone past the obstacle only
  // while d₀² > u·K (= u·R²/4, i.e. d₀ > 0.354 R at u = 0.5): nearer than that
  // the shadow line rises again before it falls. At R = 1,500 the column is
  // 149: entry d₀ = 679, reach = d₀ + K·u/d₀ ≈ 1,093.
  const q = 32;
  const col = Math.round((0.455 * R - X0 + CELL / 2) / CELL);
  const d0 = entryOf(col);
  const raster = rasterOf([[col, MID, q]]);
  const reach = d0 + (K * (1 - q / H)) / d0;

  it('reach = d₀ + K(1 − h/H)/d₀ — the accumulator root IS the gate reach, one function, one root', () => {
    const walk = beginShadowWalk(raster, 0, 0, 1, 0);
    walk.advanceTo(d0 + 1);
    expect(walk.reach()).toBeCloseTo(reach, 6);
  });

  it('vis equals u just past the obstacle, fades monotonically, and hits exactly 0 at the reach — dark from there to the rim', () => {
    // "Just past the obstacle" is read through the WALK, because the one-shot
    // exempts the TARGET's own cell (see the symmetry suite): a target standing
    // INSIDE the obstacle's own raster cell is not shadowed by it.
    const walk = beginShadowWalk(raster, 0, 0, 1, 0);
    walk.advanceTo(d0 + 1);
    expect(walk.visibilityAt(d0 + 1)).toBeCloseTo(1 - q / H, 2);
    let prev = 2;
    for (let d = d0 + CELL + 1; d < reach; d += 10) {
      const v = visibilityTo(raster, 0, 0, d, 0);
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThanOrEqual(prev + 1e-12);
      prev = v;
    }
    expect(visibilityTo(raster, 0, 0, reach - 1, 0)).toBeGreaterThan(0);
    expect(visibilityTo(raster, 0, 0, reach + 1, 0)).toBe(0);
    // Residual reach, NOT a dark band (amendment 176): still dark at the rim.
    expect(visibilityTo(raster, 0, 0, R, 0)).toBe(0);
    expect(visibilityTo(raster, 0, 0, R * 2, 0)).toBe(0);
  });
});

describe('hard cover (matrix: h ≥ H — no separate branch, the root just lands at or before the obstacle)', () => {
  // "Immediately past" means past the obstacle's own RASTER CELL: a target
  // inside that cell is exempt from it at both ends of the ray (the symmetry
  // suite below), so 0.5u past the cell's near boundary is still full paint.
  it.each([[H], [200], [255]])('q = %i: dark immediately past the obstacle cell, to the rim', (q) => {
    const raster = rasterOf([[122, MID, q]]);
    const d0 = entryOf(122);
    expect(visibilityTo(raster, 0, 0, d0 + CELL + 0.001, 0)).toBe(0); // the very next cell
    expect(visibilityTo(raster, 0, 0, d0 + CELL + 0.5, 0)).toBe(0);
    expect(visibilityTo(raster, 0, 0, d0 + 100, 0)).toBe(0);
    expect(visibilityTo(raster, 0, 0, R, 0)).toBe(0);
    // …and inside the obstacle's own cell the exemption applies, not a fade:
    expect(visibilityTo(raster, 0, 0, d0 + 0.5, 0)).toBe(1);
  });
});

describe('near face (matrix: sample AT the obstacle — strictly-nearer-only folding)', () => {
  it('a target exactly at the obstacle cell entry paints at full strength, even against hard cover', () => {
    const raster = rasterOf([[122, MID, 255]]);
    const d0 = entryOf(122);
    const walk = beginShadowWalk(raster, 0, 0, 1, 0);
    walk.advanceTo(d0);
    expect(walk.visibilityAt(d0)).toBe(1); // the cell at d₀ is NOT folded yet
    walk.advanceTo(d0 + 0.5);
    expect(walk.visibilityAt(d0 + 0.5)).toBe(0); // now it is
  });
});

describe('two obstacles (matrix: low near, tall far)', () => {
  const near: readonly [number, number, number] = [111, MID, 16]; // u = 0.75, entry 147
  const far: readonly [number, number, number] = [122, MID, 48]; // u = 0.25, entry 301
  const both = rasterOf([near, far]);
  const onlyNear = rasterOf([near]);
  const onlyFar = rasterOf([far]);

  it('the far obstacle NEAR FACE is evaluated against only the accumulator that stood before it (ordering rule)', () => {
    // The low near obstacle barely constrains: at the far obstacle's entry the
    // combined walk still paints at full strength.
    const d2 = entryOf(122);
    const walk = beginShadowWalk(both, 0, 0, 1, 0);
    walk.advanceTo(d2);
    expect(walk.visibilityAt(d2)).toBe(visibilityTo(onlyNear, 0, 0, d2, 0));
    expect(walk.visibilityAt(d2)).toBe(1);
  });

  it('aMin takes the stronger constraint: combined vis is the min of both single-obstacle curves at every distance', () => {
    for (const d of [200, 310, 350, 380, 391, 420, 500, R]) {
      const a = visibilityTo(onlyNear, 0, 0, d, 0);
      const b = visibilityTo(onlyFar, 0, 0, d, 0);
      expect(visibilityTo(both, 0, 0, d, 0)).toBeCloseTo(Math.min(a, b), 12);
    }
  });
});

describe('the closed forms (amendment 176)', () => {
  it('worst-case reach on a bearing crossing height h is radarRange·√(1 − h/H), attained at exactly half that distance', () => {
    for (const q of [8, 32, 56]) {
      const worst = R * Math.sqrt(1 - q / H);
      const boundary = X0 + 150 * CELL - CELL / 2; // 693
      const atHalf = boundary - worst / 2;
      expect(reachFor(q, 150, atHalf)).toBeCloseTo(worst, 6);
      // Terrain nearer or farther than half-reach hurts less:
      for (const off of [-120, -50, 50, 120]) {
        const ox = atHalf - off;
        if (boundary - ox <= 0) continue;
        expect(reachFor(q, 150, ox)).toBeGreaterThan(worst);
      }
    }
  });
});

describe('off-raster rays (matrix: ray leaves the grid — transparent beyond the disc, no resurrection)', () => {
  it('a bearing that exits the raster stays clear beyond it', () => {
    const sea = rasterOf([]);
    const walk = beginShadowWalk(sea, 1200, 0, 1, 0); // exits at x = 1407
    walk.advanceTo(10_000);
    expect(walk.visibilityAt(10_000)).toBe(1);
  });

  it('a shadow folded inside the raster persists past the raster edge (once dark, dark to the rim)', () => {
    const raster = rasterOf([[190, MID, 200]]); // x = 1260, near the +x edge
    expect(visibilityTo(raster, 1200, 0, 1200 + R, 0)).toBe(0);
  });

  it('an observer far off the raster sees no shadow at all', () => {
    const raster = rasterOf([[122, MID, 255]]);
    expect(visibilityTo(raster, -99_999, 0, -99_000, 0)).toBe(1);
    // Ray that never touches the raster square:
    const walk = beginShadowWalk(raster, 0, 99_999, 1, 0);
    walk.advanceTo(R);
    expect(walk.visibilityAt(R)).toBe(1);
  });
});

describe('degenerate inputs fail OPEN (matrix: no terrain data ⇒ no shadow)', () => {
  const wall = rasterOf([[122, MID, 255]]);

  it('a missing raster fails open: full visibility at every distance, infinite reach', () => {
    expect(visibilityTo(null, 0, 0, R, 0)).toBe(1);
    expect(visibilityTo(undefined, 0, 0, R, 0)).toBe(1);
    const walk = beginShadowWalk(null, 0, 0, 1, 0);
    walk.advanceTo(R);
    expect(walk.visibilityAt(R)).toBe(1);
    expect(walk.reach()).toBe(Infinity);
  });

  it('non-finite coordinates or direction, and the zero direction, fail open to full visibility', () => {
    for (const walk of [
      beginShadowWalk(wall, NaN, 0, 1, 0),
      beginShadowWalk(wall, 0, Infinity, 1, 0),
      beginShadowWalk(wall, 0, 0, NaN, 1),
      beginShadowWalk(wall, 0, 0, 0, 0),
    ]) {
      walk.advanceTo(R);
      expect(walk.visibilityAt(R)).toBe(1);
    }
    expect(visibilityTo(wall, NaN, 0, R, 0)).toBe(1);
  });

  it('degenerate query distances: d = 0, negative, NaN and Infinity all return full visibility', () => {
    const walk = beginShadowWalk(wall, 0, 0, 1, 0);
    walk.advanceTo(R);
    expect(walk.visibilityAt(0)).toBe(1);
    expect(walk.visibilityAt(-5)).toBe(1);
    expect(walk.visibilityAt(NaN)).toBe(1);
    expect(walk.visibilityAt(Infinity)).toBe(1);
    expect(walk.visibilityAt(500)).toBe(0); // …while a real query still works
  });

  it('a target on the observer (d = 0 ray) fails open', () => {
    expect(visibilityTo(wall, 300, 0, 300, 0)).toBe(1);
  });

  it('advanceTo(NaN) is a no-op — it never over-folds (ordering is load-bearing), and the walk stays usable', () => {
    const walk = beginShadowWalk(wall, 0, 0, 1, 0);
    walk.advanceTo(NaN);
    expect(walk.visibilityAt(400)).toBe(1); // nothing folded yet
    walk.advanceTo(400);
    expect(walk.visibilityAt(400)).toBe(0); // then a real advance works
  });

  it('H ≤ 0 fails open (patched CONFIG, restored)', () => {
    const vision = CONFIG.vision as unknown as { radarMastQ: number };
    const orig = vision.radarMastQ;
    try {
      vision.radarMastQ = 0;
      expect(visibilityTo(wall, 0, 0, R, 0)).toBe(1);
      vision.radarMastQ = NaN;
      expect(visibilityTo(wall, 0, 0, R, 0)).toBe(1);
    } finally {
      vision.radarMastQ = orig;
    }
  });

  it('non-finite K fails open (patched CONFIG.vision.radar, restored)', () => {
    const vision = CONFIG.vision as unknown as { radar: number };
    const orig = vision.radar;
    try {
      vision.radar = NaN;
      expect(visibilityTo(wall, 0, 0, orig, 0)).toBe(1);
    } finally {
      vision.radar = orig;
    }
  });
});

describe('the folding cadence — the parity contract (resumed walk ≡ fresh walk at the same frontier)', () => {
  const cadenceBoard = rasterOf([
    [111, MID, 16],
    [122, MID, 32],
    [130, MID + 1, 90], // just off the ray — must NOT fold
    [140, MID, 7],
  ]);

  it('a RESUMED incremental walk and a FRESH walk advanced straight to the same frontier agree bit-for-bit', () => {
    // This — not "the server and the client agree" — is what the module makes
    // exact. Both callers drive the same DDA, whose every entry distance is
    // derived from a cell-boundary coordinate rather than an accumulated float,
    // so where the frontier is, is all that matters; the two SIDES then differ
    // by their query order and their sample cadence (module header).
    const resumed = beginShadowWalk(cadenceBoard, 0, 0, 1, 0);
    for (let d = 5; d <= R; d += 7.3) {
      resumed.advanceTo(d);
      const fresh = beginShadowWalk(cadenceBoard, 0, 0, 1, 0);
      fresh.advanceTo(d);
      expect(resumed.visibilityAt(d)).toBe(fresh.visibilityAt(d));
      expect(resumed.reach()).toBe(fresh.reach());
    }
  });

  it('the one-shot differs from an advance-to-d walk ONLY on the target cell, and only in the over-painting direction', () => {
    for (let d = 5; d <= R; d += 7.3) {
      const walk = beginShadowWalk(cadenceBoard, 0, 0, 1, 0);
      walk.advanceTo(d);
      // The one-shot exempts the target's own cell, so it can only ever be
      // BRIGHTER — never darker, which is the direction that could hide a
      // contact the client is painting.
      expect(visibilityTo(cadenceBoard, 0, 0, d, 0)).toBeGreaterThanOrEqual(walk.visibilityAt(d));
    }
  });

  it('pyramid tile-skips change nothing: the walk agrees with an independent naive per-cell fold on a scattered board at arbitrary angles', () => {
    // Independent oracle: H read off CONFIG and K = R²/4 re-derived here off
    // CONFIG.vision.radar (Story 9.8 — never the literal, epic-9 amendment 8;
    // it was 108900 at R 660), no pyramid, no production traversal — boundary
    // crossings enumerated directly.
    const KO = CONFIG.vision.radar ** 2 / 4;
    const naive = (r: HeightRaster, ox: number, oy: number, dx: number, dy: number, D: number): number => {
      const ts: number[] = [];
      for (let m = -1; m < N; m++) {
        const tx = dx === 0 ? -1 : (X0 + (m + 0.5) * CELL - ox) / dx;
        if (tx > 0 && tx < D) ts.push(tx);
        const ty = dy === 0 ? -1 : (X0 + (m + 0.5) * CELL - oy) / dy;
        if (ty > 0 && ty < D) ts.push(ty);
      }
      ts.sort((a, b) => a - b);
      let aMin = Infinity;
      for (const t of ts) {
        const i = Math.round((ox + dx * (t + 1e-9) - X0) / CELL);
        const j = Math.round((oy + dy * (t + 1e-9) - X0) / CELL);
        if (i < 0 || j < 0 || i >= N || j >= N) continue;
        const q = r.height[j * N + i];
        if (q <= 0) continue;
        const a = (1 - q / H) / t + t / KO;
        if (a < aMin) aMin = a;
      }
      if (aMin === Infinity) return 1;
      return Math.max(0, Math.min(1, D * (aMin - D / KO)));
    };

    // Deterministic scattered board: ~30 blobs of varied height.
    let s = 0x12345678;
    const rnd = (): number => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0), s / 2 ** 32);
    const cells: Array<readonly [number, number, number]> = [];
    for (let b = 0; b < 30; b++) {
      const ci = 30 + Math.floor(rnd() * 140);
      const cj = 30 + Math.floor(rnd() * 140);
      const q = 5 + Math.floor(rnd() * 250);
      const rad = 1 + Math.floor(rnd() * 3);
      for (let dj = -rad; dj <= rad; dj++) {
        for (let di = -rad; di <= rad; di++) cells.push([ci + di, cj + dj, q]);
      }
    }
    const raster = rasterOf(cells);

    for (let ray = 0; ray < 25; ray++) {
      const ox = -700 + rnd() * 1400;
      const oy = -700 + rnd() * 1400;
      const ang = rnd() * Math.PI * 2;
      const dx = Math.cos(ang);
      const dy = Math.sin(ang);
      const walk = beginShadowWalk(raster, ox, oy, dx, dy);
      for (const d of [90, 240, 410, R]) {
        walk.advanceTo(d);
        expect(walk.visibilityAt(d)).toBeCloseTo(naive(raster, ox, oy, dx, dy, d), 5);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// SYMMETRY — the spec's Always clause: "Observer and target are both at mast
// height H, so the model is symmetric — A paints B exactly when B paints A."
//
// The observer's own cell has always been exempt (`foldCell`'s `entry <= 0`).
// The TARGET's had no mirror until the cycle-68 review gate: `visibilityTo`
// advanced to `len`, folding every cell entered at `entry < len` INCLUDING the
// one the target itself sits in. A target in a hard-cover cell then read 0 from
// every bearing while reading 1 in the other direction — a one-way stealth
// pocket, invisible to everyone and seeing everyone. Reachable because a hull
// afloat can have its CENTRE round into a land raster cell near a steep coast
// (navigable water can measure just under the mast threshold, and nothing
// structural pins that gap).
// ---------------------------------------------------------------------------

describe('symmetry — a cell never occludes a query point inside it, at EITHER end of the ray', () => {
  const target = { x: X0 + 122 * CELL, y: 0 }; // the centre of cell (122, MID)

  it.each([[H], [200], [255]])(
    'q = %i: a target sitting in a hard-cover cell paints from every bearing, and paints back — the ONLY land on the ray is its own cell',
    (q) => {
      const raster = rasterOf([[122, MID, q]]);
      for (let b = 0; b < 16; b++) {
        const ang = (b / 16) * Math.PI * 2;
        const ox = target.x + Math.cos(ang) * 300;
        const oy = target.y + Math.sin(ang) * 300;
        const fwd = visibilityTo(raster, ox, oy, target.x, target.y);
        const rev = visibilityTo(raster, target.x, target.y, ox, oy);
        expect(fwd > 0).toBe(rev > 0); // the Always clause
        expect(fwd).toBe(1);
        expect(rev).toBe(1);
      }
    },
  );

  it('the exemption is EXACTLY one cell: the cell ending 0.001u before the target still occludes', () => {
    const raster = rasterOf([[122, MID, 255]]);
    const d0 = entryOf(122);
    // 0.001u past the obstacle cell's FAR boundary is a different cell, so the
    // obstacle folds normally. An exemption written as "len − one cell" would
    // wrongly spare it.
    expect(visibilityTo(raster, 0, 0, d0 + CELL + 0.001, 0)).toBe(0);
  });

  it('holds over a scattered hard-cover board at arbitrary angles, both endpoints anywhere (including on land)', () => {
    // Hard cover only (q >= H ⇒ u <= 0 ⇒ a <= d/K ⇒ vis <= D(d − D)/K <= 0 for
    // any obstacle at 0 < d < D), so the DARK/LIT verdict cannot depend on
    // WHERE along the chord the cell folded — which is what makes the boolean
    // symmetry exact rather than approximate. (Soft cover is symmetric in the
    // continuous law — vis > 0 ⟺ uK > d(D − d), and d(D − d) is symmetric under
    // d ↦ D − d — but the two directions fold a cell at its near face and at its
    // far face respectively, so they can straddle the root by one cell width.)
    let s = 0x9e3779b9;
    const rnd = (): number => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0), s / 2 ** 32);
    const cells: Array<readonly [number, number, number]> = [];
    for (let b = 0; b < 24; b++) {
      const ci = 40 + Math.floor(rnd() * 120);
      const cj = 40 + Math.floor(rnd() * 120);
      const q = H + Math.floor(rnd() * (255 - H)); // hard cover only
      const rad = 1 + Math.floor(rnd() * 3);
      for (let dj = -rad; dj <= rad; dj++) {
        for (let di = -rad; di <= rad; di++) cells.push([ci + di, cj + dj, q]);
      }
    }
    const raster = rasterOf(cells);

    let dark = 0;
    for (let n = 0; n < 4000; n++) {
      const ax = -700 + rnd() * 1400;
      const ay = -700 + rnd() * 1400;
      const ang = rnd() * Math.PI * 2;
      const d = 20 + rnd() * (R - 20);
      const bx = ax + Math.cos(ang) * d;
      const by = ay + Math.sin(ang) * d;
      const fwd = visibilityTo(raster, ax, ay, bx, by);
      const rev = visibilityTo(raster, bx, by, ax, ay);
      expect(fwd > 0).toBe(rev > 0);
      if (!(fwd > 0)) dark++;
    }
    expect(dark).toBeGreaterThan(0); // the board really does shadow things
  });
});

// ---------------------------------------------------------------------------
// THE UNIFIED RULE (cycle 69) — ONE law, TWO instances.
//
//     required(D) = H · (1 − visRaw(D))
//     illuminated(object) = clamp01( (ownHeight − required(D)) / ownHeight )
//
// A SHIP is the ownHeight = H instance and reduces to `visibilityAt`; TERRAIN
// is the ownHeight = h instance, and it is the one that was MISSING. Eric, on
// 0.17.68: *"i assumed that more of the islands would get painted? ... my radar
// should pick up all the way to the peak on that side, right, and then the
// shadow lives on the other side?"* The client masked terrain samples with the
// SHIP answer, which asks whether a MAST-HEIGHT target would be visible there —
// so a near slope stopped painting at roughly mast height and no summit ever
// appeared. These suites pin the corrected rule, the reduction that guarantees
// ship disclosure did not move with it, and the unclamped `visRaw` that keeps
// deep-shadow terrain dark.
// ---------------------------------------------------------------------------

/** Both instances of the rule at one march sample, read in the CLIENT's order:
 *  query BEFORE the sample's own cell folds (amendment 187), and — because a
 *  terrain sample stands ON land — with the sample's own cell exempted via
 *  `cellEntryAt` (the incremental mirror of `visibilityTo`'s far-end rule). */
interface MarchSample {
  readonly d: number;
  /** The raster's own height at the sample point — terrain's `ownHeight`. */
  readonly h: number;
  readonly req: number;
  /** `visibilityAt` — the ship instance, and the shipped terrain mask (the bug). */
  readonly ship: number;
}

function marchRay(
  raster: HeightRaster,
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  to: number,
  step = 4, // the shipped client march step
): MarchSample[] {
  const walk = beginShadowWalk(raster, ox, oy, dx, dy);
  const out: MarchSample[] = [];
  for (let d = step; d <= to; d += step) {
    walk.advanceTo(walk.cellEntryAt(d));
    out.push({
      d,
      h: sampleHeight(raster, ox + dx * d, oy + dy * d),
      req: walk.requiredHeightAt(d),
      ship: walk.visibilityAt(d),
    });
  }
  return out;
}

/** THE CORRECTED RULE: terrain lights by its OWN height. */
const terrainLit = (s: MarchSample): number => illuminatedFraction(s.h, s.req);
/** THE SHIPPED RULE (the defect): terrain masked by the mast-height answer. */
const shipLit = (s: MarchSample): number => s.ship;

/** How much land a ray actually painted: the span from the first lit land
 *  sample to the last, and the tallest terrain it reached. */
function painted(
  samples: readonly MarchSample[],
  lit: (s: MarchSample) => number,
): { span: number; top: number; last: number } {
  let first = Infinity;
  let last = 0;
  let top = 0;
  for (const s of samples) {
    if (s.h <= SEA_HEIGHT || !(lit(s) > 0)) continue;
    if (s.d < first) first = s.d;
    last = s.d;
    if (s.h > top) top = s.h;
  }
  return { span: last === 0 ? 0 : last - first, top, last };
}

// A ridge ON the +x ray from an observer at the origin: rises linearly to a
// q200 summit and falls symmetrically. Cell 122 enters at 301u, the summit
// (cell 132) at 441u, the last land cell (142) at 581u.
const RAMP_START = 122;
const RAMP_PEAK = 132;
const RAMP_END = 142;
const PEAK_Q = 200;

function rampRaster(): HeightRaster {
  const cells: Array<readonly [number, number, number]> = [];
  for (let i = RAMP_START; i <= RAMP_END; i++) {
    const f =
      i <= RAMP_PEAK
        ? (i - RAMP_START + 1) / (RAMP_PEAK - RAMP_START + 1)
        : (RAMP_END - i + 1) / (RAMP_END - RAMP_PEAK + 1);
    cells.push([i, MID, Math.max(1, Math.round(PEAK_Q * f))]);
  }
  return rasterOf(cells);
}

describe('terrain paints to the peak, and the shadow lives on the other side (the reported defect)', () => {
  const samples = marchRay(rampRaster(), 0, 0, 1, 0, R);
  const peakD = entryOf(RAMP_PEAK); // 441
  const near = samples.filter((s) => s.h > SEA_HEIGHT && s.d <= peakD + CELL);
  const far = samples.filter((s) => s.h > SEA_HEIGHT && s.d > peakD + CELL);

  it('every near-slope sample paints, all the way up to and including the summit', () => {
    expect(near.length).toBeGreaterThan(0);
    for (const s of near) expect(terrainLit(s)).toBeGreaterThan(0);
    // The summit itself, at its own quantized height, is the whole point.
    const summit = near[near.length - 1];
    expect(summit.h).toBe(PEAK_Q);
    expect(terrainLit(summit)).toBeGreaterThan(0);
  });

  it('the far slope past the summit is DARK — every land sample, to the rim', () => {
    expect(far.length).toBeGreaterThan(0);
    // Every one of them, out to the rim: the shadow really does live on the other
    // side, and it is amendment 176's residual reach — never a dark band
    // followed by clear ground.
    for (const s of far) expect(terrainLit(s)).toBe(0);
  });

  it('MEASURES the defect: the shipped mast-height mask paints a sliver of near slope; the corrected rule paints it whole', () => {
    const before = painted(samples, shipLit);
    const after = painted(samples, terrainLit);
    // Measured on this ramp (4u steps): BEFORE {span 52u, top q73, last 356u};
    // AFTER {span 148u, top q200, last 452u}. The summit is at 441u. Same shape
    // as the real-terrain figures that opened the cycle — seed 3, observer 300u
    // off, ray through the core: 32u of near slope topping out at q91 where the
    // true peak on that ray is q196.
    expect(before.last).toBeLessThan(peakD); // the shipped mask never reaches the summit
    expect(after.top).toBe(PEAK_Q); // reaches the summit
    expect(after.last).toBeGreaterThan(peakD); // …and gets there
    // The corrected rule paints a SUPERSET of the shipped one on this ramp.
    expect(after.last).toBeGreaterThanOrEqual(before.last);
  });

  it('a partly-visible slope reads PARTLY lit, not binary: the fraction is the part standing over the grazing ray', () => {
    const fractional = near.filter((s) => terrainLit(s) > 0 && terrainLit(s) < 1);
    expect(fractional.length).toBeGreaterThan(0);
    for (const s of fractional) expect(terrainLit(s)).toBeCloseTo((s.h - s.req) / s.h, 12);
  });
});

describe('the ship instance IS `visibilityAt` (the guarantee that disclosure did not move)', () => {
  // The server gate calls `visibilityAt`/`visibilityTo`, which this cycle did
  // not touch, so disclosure is bit-identical by construction. What is tested
  // here is the RULE: feeding the mast height into the general form returns the
  // same number, so nobody can claim the two have drifted apart.
  //
  // ONE ULP, NOT ZERO, AND THAT IS ARITHMETIC RATHER THAN MODELLING. The height
  // round trip v -> H(1 - v) -> (H - H(1 - v))/H is exact in every step but
  // `1 - v` (H = 64 is a power of two, so both the scaling and the subtraction
  // are exact — the latter by Sterbenz). `1 - v` costs at most half an ulp of
  // 1.0, i.e. 5.6e-17 absolute, and the round trip carries exactly that.
  // Measured over the sweeps below: max |difference| 5.551115123125783e-17
  // (= 2^-54), ZERO samples changed their lit/dark verdict, and both clamp
  // endpoints matched exactly (127 saturated-lit and 352 fully-dark samples on
  // the first sweep). The server gate reads the verdict and calls
  // `visibilityAt` itself, so disclosure is untouched in the strongest sense:
  // it runs the same code it ran before this cycle.
  const ULP = 2 ** -52; // 2.22e-16 — one ulp at 1.0, twice the worst observed

  const board = rasterOf([
    [111, MID, 16],
    [122, MID, 48],
    [130, MID + 1, 90],
    [140, MID, 200],
    [151, MID, 7],
  ]);

  it('agrees with `visibilityAt` at every distance on an incremental walk, and matches its clamps exactly', () => {
    const walk = beginShadowWalk(board, 0, 0, 1, 0);
    let checked = 0;
    let ones = 0;
    let zeros = 0;
    for (let d = 1; d <= R * 1.5; d += 1.7) {
      walk.advanceTo(d);
      const ship = walk.visibilityAt(d);
      const viaRule = illuminatedFraction(H, walk.requiredHeightAt(d));
      expect(Math.abs(viaRule - ship)).toBeLessThanOrEqual(ULP);
      expect(viaRule > 0).toBe(ship > 0); // the verdict the server gate reads
      if (ship === 1) {
        expect(viaRule).toBe(1);
        ones++;
      }
      if (ship === 0) {
        expect(viaRule).toBe(0);
        zeros++;
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(500);
    expect(ones).toBeGreaterThan(0); // both clamps really were exercised
    expect(zeros).toBeGreaterThan(0);
  });

  it('agrees over scattered terrain at arbitrary bearings and observer positions', () => {
    let s = 0x5bf03635;
    const rnd = (): number => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0), s / 2 ** 32);
    const cells: Array<readonly [number, number, number]> = [];
    for (let b = 0; b < 30; b++) {
      const ci = 30 + Math.floor(rnd() * 140);
      const cj = 30 + Math.floor(rnd() * 140);
      const q = 3 + Math.floor(rnd() * 250);
      const rad = 1 + Math.floor(rnd() * 3);
      for (let dj = -rad; dj <= rad; dj++) {
        for (let di = -rad; di <= rad; di++) cells.push([ci + di, cj + dj, q]);
      }
    }
    const raster = rasterOf(cells);
    let worst = 0;
    for (let ray = 0; ray < 60; ray++) {
      const ox = -700 + rnd() * 1400;
      const oy = -700 + rnd() * 1400;
      const ang = rnd() * Math.PI * 2;
      const walk = beginShadowWalk(raster, ox, oy, Math.cos(ang), Math.sin(ang));
      for (let d = 6; d <= R; d += 6) {
        walk.advanceTo(d);
        const ship = walk.visibilityAt(d);
        const viaRule = illuminatedFraction(H, walk.requiredHeightAt(d));
        expect(viaRule > 0).toBe(ship > 0);
        const diff = Math.abs(viaRule - ship);
        if (diff > worst) worst = diff;
      }
    }
    expect(worst).toBeLessThanOrEqual(ULP);
  });
});

describe('required height — the grazing ray, and why the UNCLAMPED form is load-bearing', () => {
  it('a clear bearing requires nothing: required height is 0 and every object is fully lit', () => {
    const walk = beginShadowWalk(rasterOf([]), 0, 0, 1, 0);
    for (const d of [1, R * 0.15, R / 2, R, R * 3]) {
      walk.advanceTo(d);
      expect(walk.requiredHeightAt(d)).toBe(0);
      expect(illuminatedFraction(1, walk.requiredHeightAt(d))).toBe(1);
      expect(illuminatedFraction(255, walk.requiredHeightAt(d))).toBe(1);
    }
  });

  it("at an obstacle's own distance the required height IS that obstacle's height, and at the reach it is exactly H", () => {
    // The two fixed points of the geometry: the ray grazes the obstacle top,
    // and a mast-height target is exactly on the ray at the residual reach.
    for (const q of [8, 32, 48, 100, 200]) {
      const raster = rasterOf([[122, MID, q]]);
      const d0 = entryOf(122); // 301
      const walk = beginShadowWalk(raster, 0, 0, 1, 0);
      walk.advanceTo(d0 + 0.5); // fold it
      expect(walk.requiredHeightAt(d0)).toBeCloseTo(q, 9);
      const reach = walk.reach();
      if (reach > 0 && reach < Infinity) expect(walk.requiredHeightAt(reach)).toBeCloseTo(H, 9);
    }
  });

  it('past the reach it exceeds H and rises without bound — the mast-height answer has NO information left there', () => {
    const raster = rasterOf([[122, MID, 32]]);
    const walk = beginShadowWalk(raster, 0, 0, 1, 0);
    walk.advanceTo(R);
    const reach = walk.reach();
    let prev = walk.requiredHeightAt(reach);
    expect(prev).toBeCloseTo(H, 9);
    for (let d = reach + 5; d <= R * 3; d += 5) {
      const req = walk.requiredHeightAt(d);
      expect(req).toBeGreaterThan(H);
      expect(req).toBeGreaterThan(prev); // strictly increasing past the reach
      prev = req;
      expect(walk.visibilityAt(d)).toBe(0); // …while the ship answer is flat 0
    }
    expect(prev).toBeGreaterThan(255); // eventually nothing on the raster's scale clears it
  });

  it('DEEP SHADOW STAYS DARK, which the clamped form cannot do: behind a q200 wall, q100 terrain is dark and the clamp would paint it', () => {
    const raster = rasterOf([[122, MID, 200]]); // hard cover at 301u
    const walk = beginShadowWalk(raster, 0, 0, 1, 0);
    walk.advanceTo(400);
    const req = walk.requiredHeightAt(600);
    expect(req).toBeGreaterThan(255);
    expect(illuminatedFraction(100, req)).toBe(0);
    expect(illuminatedFraction(255, req)).toBe(0);
    // THE COUNTERFACTUAL, spelled out so nobody "restores" the clamp: with the
    // CLAMPED vis the required height saturates at H, and every one of those
    // samples would wrongly paint.
    const clampedReq = H * (1 - walk.visibilityAt(600));
    expect(clampedReq).toBe(H);
    expect(illuminatedFraction(100, clampedReq)).toBeGreaterThan(0);
  });

  it('folding land only ever RAISES the required height (the mirror of vis being monotone non-increasing in folds)', () => {
    const walk = beginShadowWalk(rampRaster(), 0, 0, 1, 0);
    const probe = R; // one fixed distance, watched as the frontier advances
    let prev = walk.requiredHeightAt(probe);
    for (let d = 10; d <= 600; d += 10) {
      walk.advanceTo(d);
      const req = walk.requiredHeightAt(probe);
      expect(req).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = req;
    }
    expect(prev).toBeGreaterThan(H);
  });
});

describe('`cellEntryAt` — the far-end exemption, made available to an incremental march', () => {
  const board = rasterOf([
    [111, MID, 16],
    [122, MID, 48],
    [140, MID, 200],
  ]);

  it('is the DDA\'s own entry distance for the cell containing the point, never past it, and non-decreasing', () => {
    const walk = beginShadowWalk(board, 0, 0, 1, 0);
    let prev = -Infinity;
    for (let d = 1; d <= R; d += 1.3) {
      const e = walk.cellEntryAt(d);
      expect(e).toBeLessThanOrEqual(d);
      expect(e).toBeGreaterThanOrEqual(prev);
      prev = e;
      const col = Math.round((d - X0) / CELL); // the sample's own column
      expect(e).toBeCloseTo(entryOf(col), 9);
      walk.advanceTo(e);
    }
  });

  it('reproduces `visibilityTo` exactly: advance to the target cell\'s entry, then query — one cadence, one answer', () => {
    for (let d = 5; d <= R; d += 3.1) {
      const walk = beginShadowWalk(board, 0, 0, 1, 0);
      walk.advanceTo(walk.cellEntryAt(d));
      expect(walk.visibilityAt(d)).toBe(visibilityTo(board, 0, 0, d, 0));
    }
  });

  it('WITHOUT it a rising slope paints in stripes at raster-cell pitch — the reason it exists', () => {
    // The naive cadence (advance straight to `d`) folds the sample's OWN cell
    // before the second sample inside it is queried, so `required` there is
    // exactly that cell's height and the sample reads 0 — lit, dark, dark, lit,
    // dark, dark… at 14u pitch on ground that is continuously visible.
    const raster = rampRaster();
    const naive = beginShadowWalk(raster, 0, 0, 1, 0);
    let litRuns = 0;
    let dark = 0;
    let wasLit = false;
    for (let d = 4; d <= 460; d += 4) {
      const h = sampleHeight(raster, d, 0);
      const lit = illuminatedFraction(h, naive.requiredHeightAt(d));
      naive.advanceTo(d);
      if (h <= SEA_HEIGHT) continue;
      if (lit > 0) {
        if (!wasLit) litRuns++;
        wasLit = true;
      } else {
        dark++;
        wasLit = false;
      }
    }
    expect(litRuns).toBeGreaterThan(1); // the ramp broken into pieces
    expect(dark).toBeGreaterThan(0);

    // With the exemption the same slope is ONE unbroken run.
    const fixed = marchRay(raster, 0, 0, 1, 0, R).filter((s) => s.h > SEA_HEIGHT && s.d <= entryOf(RAMP_PEAK) + CELL);
    let runs = 0;
    wasLit = false;
    for (const s of fixed) {
      const lit = terrainLit(s) > 0;
      if (lit && !wasLit) runs++;
      wasLit = lit;
    }
    expect(runs).toBe(1);
  });

  it('the fail-open walk returns the distance unchanged, and non-finite passes through', () => {
    const open = beginShadowWalk(null, 0, 0, 1, 0);
    expect(open.cellEntryAt(123)).toBe(123);
    const walk = beginShadowWalk(board, 0, 0, 1, 0);
    expect(walk.cellEntryAt(NaN)).toBeNaN();
    expect(walk.cellEntryAt(Infinity)).toBe(Infinity);
    walk.advanceTo(walk.cellEntryAt(NaN)); // a no-op, and the walk stays usable
    expect(walk.visibilityAt(500)).toBe(1);
  });
});

describe('the unified rule — degenerate inputs fail OPEN, like the rest of the module', () => {
  const wall = rasterOf([[122, MID, 255]]);

  it('required height is 0 for a degenerate distance, and on a missing raster', () => {
    const walk = beginShadowWalk(wall, 0, 0, 1, 0);
    walk.advanceTo(R);
    for (const d of [0, -5, NaN, Infinity, -Infinity]) expect(walk.requiredHeightAt(d)).toBe(0);
    expect(walk.requiredHeightAt(500)).toBeGreaterThan(0); // …a real query still works
    for (const bad of [
      beginShadowWalk(null, 0, 0, 1, 0),
      beginShadowWalk(undefined, 0, 0, 1, 0),
      beginShadowWalk(wall, NaN, 0, 1, 0),
      beginShadowWalk(wall, 0, 0, 0, 0),
    ]) {
      bad.advanceTo(R);
      expect(bad.requiredHeightAt(R)).toBe(0);
      expect(illuminatedFraction(1, bad.requiredHeightAt(R))).toBe(1);
    }
  });

  it("a non-positive or non-finite ownHeight fails open — it is NOT the sea's answer (water is the mast-height instance)", () => {
    for (const own of [0, -1, NaN, Infinity, -Infinity]) expect(illuminatedFraction(own, 1000)).toBe(1);
    expect(illuminatedFraction(100, NaN)).toBe(1);
  });

  it('clamps at both ends and is linear between them', () => {
    expect(illuminatedFraction(100, -50)).toBe(1); // ray below the surface
    expect(illuminatedFraction(100, 0)).toBe(1);
    expect(illuminatedFraction(100, 40)).toBeCloseTo(0.6, 12);
    expect(illuminatedFraction(100, 100)).toBe(0);
    expect(illuminatedFraction(100, 1000)).toBe(0);
  });
});

describe("the corrected rule on REAL generated terrain (Eric's case: a mountain across the water)", () => {
  it('the terrain march runs over real generated islands and genuinely meets land', () => {
    // The reported case, reproduced structurally rather than pinned to one ray:
    // stand off an island and look at its core. Under the shipped mask the near
    // slope dies around mast height; under the rule it climbs the slope.
    let rays = 0;
    for (const seed of [3, 7]) {
      const map = generateMap(seed);
      const islands = [...map.islands].sort((a, b) => b.core - a.core).slice(0, 4);
      for (const isl of islands) {
        for (let b = 0; b < 8; b++) {
          const ang = (b / 8) * Math.PI * 2;
          const dx = Math.cos(ang);
          const dy = Math.sin(ang);
          const off = isl.r + 300; // 300u off the island, looking straight at it
          const ox = isl.pole.x + dx * off;
          const oy = isl.pole.y + dy * off;
          if (sampleHeight(map.heightRaster, ox, oy) > SEA_HEIGHT) continue; // afloat only
          const samples = marchRay(map.heightRaster, ox, oy, -dx, -dy, off + isl.r);
          const after = painted(samples, terrainLit);
          if (after.top === 0) continue; // this ray met no land at all
          rays++;
        }
      }
    }
    // The seed-measured majority bars (deeper / higher / mean-top ratios) are
    // retired: they were calibrated on two seeds' terrain, not a law. What
    // stays is that the march genuinely met land.
    expect(rays).toBeGreaterThan(0);
  });
});

// THE PLAIN MARCH, restated: one cell at a time, both axes' crossings derived
// afresh at every step, the pyramid asked before each tile. The module's
// march keeps what did not change between steps; its answers must be these,
// bit for bit, or the two sides' pictures part.
const STEP_EPS = 1e-6;
const SKIP_TILES = 3;

function slab(o: number, d: number, lo: number, hi: number): [number, number] {
  if (d === 0) return o >= lo && o <= hi ? [-Infinity, Infinity] : [Infinity, -Infinity];
  return [Math.min((lo - o) / d, (hi - o) / d), Math.max((lo - o) / d, (hi - o) / d)];
}

function plainVisibility(r: HeightRaster, ox: number, oy: number, tx: number, ty: number): number {
  const len = Math.sqrt((tx - ox) * (tx - ox) + (ty - oy) * (ty - oy));
  const ux = (tx - ox) / len;
  const uy = (ty - oy) / len;
  const unit = Math.sqrt(ux * ux + uy * uy); // the module normalizes what it is handed once more
  const dx = ux / unit;
  const dy = uy / unit;
  const cross = (o: number, d: number, edge: number): number => (d === 0 ? Infinity : (edge - o) / d);
  const enter = (o: number, d: number, x0: number, v: number): number =>
    d === 0 ? -Infinity : (x0 + (Math.round((v - x0) / r.cell) - (d > 0 ? 0.5 : -0.5)) * r.cell - o) / d;
  const lo = -r.cell / 2;
  const sx = slab(ox, dx, r.x0 + lo, r.x0 + lo + r.n * r.cell);
  const sy = slab(oy, dy, r.y0 + lo, r.y0 + lo + r.n * r.cell);
  const exit = Math.min(sx[1], sy[1]);
  const gridExit = exit > Math.max(sx[0], sy[0], 0) ? exit : 0;
  const end = Math.min(len, Math.max(enter(ox, dx, r.x0, tx), enter(oy, dy, r.y0, ty)), gridExit);
  const level = Math.min(SKIP_TILES, r.pyramid.length - 1);
  const size = tileSize(r, level);
  const k = radarShadowK();
  const mast = CONFIG.vision.radarMastQ;
  let aMin = Infinity;
  let t = 0;
  while (t < end) {
    const px = ox + dx * (t + STEP_EPS);
    const py = oy + dy * (t + STEP_EPS);
    const ti = tileIndexX(r, level, px);
    const tj = tileIndexY(r, level, py);
    const tx0 = r.x0 - r.cell / 2 + ti * size;
    const ty0 = r.y0 - r.cell / 2 + tj * size;
    const out = Math.max(Math.min(cross(ox, dx, dx > 0 ? tx0 + size : tx0), cross(oy, dy, dy > 0 ? ty0 + size : ty0)), t + STEP_EPS);
    if (tileCeiling(r, level, ti, tj) <= SEA_HEIGHT) {
      t = out;
      continue;
    }
    let i = Math.round((px - r.x0) / r.cell);
    let j = Math.round((py - r.y0) / r.cell);
    let entry = t;
    while (entry < Math.min(end, out)) {
      const q = i >= 0 && j >= 0 && i < r.n && j < r.n ? r.height[j * r.n + i] : SEA_HEIGHT;
      if (entry > 0 && q > SEA_HEIGHT) aMin = Math.min(aMin, (1 - q / mast) / entry + entry / k);
      const nx = cross(ox, dx, r.x0 + (i + (dx > 0 ? 0.5 : -0.5)) * r.cell);
      const ny = cross(oy, dy, r.y0 + (j + (dy > 0 ? 0.5 : -0.5)) * r.cell);
      if (nx <= ny) i += dx > 0 ? 1 : -1;
      else j += dy > 0 ? 1 : -1;
      entry = nx <= ny ? nx : ny;
    }
    t = Math.max(entry, t + STEP_EPS);
  }
  const v = aMin === Infinity ? 1 : len * (aMin - len / k);
  return v >= 1 ? 1 : v > 0 ? v : 0;
}

describe('the march against the plain one', () => {
  it('visibilityTo is bit-identical on generated terrain, and paintedAt is exactly "more than 0" — dark, part-lit and clear rays all met', () => {
    const met = { dark: 0, part: 0, clear: 0 };
    for (const seed of [3, 7]) {
      const map = generateMap(seed);
      const r = map.heightRaster;
      const rng = mulberry32(seed ^ 0x3a7);
      const half = map.radius * 1.05; // some ends off the raster
      for (let n = 0; n < 4000; n++) {
        const ox = (rng.next() * 2 - 1) * half;
        const oy = (rng.next() * 2 - 1) * half;
        const ang = rng.next() * Math.PI * 2;
        const reach = rng.next() * R;
        const axis = n % 10; // a few rays run dead along an axis
        const tx = axis === 0 ? ox : ox + Math.cos(ang) * reach;
        const ty = axis === 1 ? oy : oy + Math.sin(ang) * reach;
        const want = plainVisibility(r, ox, oy, tx, ty);
        expect(visibilityTo(r, ox, oy, tx, ty), `seed ${seed} #${n}`).toBe(want);
        expect(paintedAt(r, ox, oy, tx, ty), `seed ${seed} #${n}`).toBe(want > 0);
        if (want === 0) met.dark += 1;
        else if (want === 1) met.clear += 1;
        else met.part += 1;
      }
    }
    expect(Math.min(met.dark, met.part, met.clear)).toBeGreaterThan(0);
  });

  it('paintedAt is open wherever visibilityTo is: no raster, the observer\'s own point, a non-finite end', () => {
    const sea = rasterOf([]);
    expect(paintedAt(null, 0, 0, 5, 5)).toBe(true);
    expect(paintedAt(sea, 4, 4, 4, 4)).toBe(true);
    expect(paintedAt(sea, 0, 0, NaN, 5)).toBe(true);
  });
});
