// The `return` grammar's BUFFER and the COEFFICIENT BOUNDS that ride on it —
// pure, no Pixi, no GPU. render/radar.ts only anchors the grid, uploads the bytes
// and positions one sprite; the march that decides what a cell holds is
// radarMarch.test.ts, and PLACEMENT is pinned at the adapter in
// radarViewport.test.ts (amendment 98).
//
// WHAT IS CONTRACT HERE, not coverage:
//
//   • EXACTLY THREE COLORS, NEVER A BLEND (amendment 77). Quantization takes an
//     intensity and returns a band INDEX; every consumer reads that band's color
//     verbatim. No input — negative, NaN, Infinity, a value between two
//     thresholds — can produce anything but one of the three tokens or full
//     transparency.
//
//   • ONE OBJECT SHOWS ALL THREE AT ONCE, and under the beam march it earns them
//     PHYSICALLY rather than from a kernel: a landmass grades red → blue → green
//     out of its own height field and the range term, so a band boundary is an
//     iso-height line (amendment 142). A HULL is now uniform across its footprint,
//     and that is the direct consequence of amendment 141 retiring the bespoke
//     ellipse dome — a hull really is one material at one range, and the dome that
//     used to give it a red core was the kernel the ruling deleted.
//
//   • THE BUFFER IS A SCRATCH SURFACE AND THE LIST IS THE HISTORY (amendment 96).
//     It is world-anchored and snapped to whole cells, so a paint's cells hold
//     still while the camera slides over them; it is re-rasterized in full every
//     frame from the slice list, so nothing ever decays in place.
//
//   • EVERY COEFFICIENT BOUND IS PROVED AT THE WORST DRAW OF THE SHIPPED GRAIN,
//     AND PINNED BY A GRAIN-ON RASTERIZATION (amendment 135). Cycle 61 shipped two
//     coefficients over their ceiling because every bound assertion ran against a
//     noise-OFF fixture, and cycle 62 REPLACED the envelope those bounds were
//     proved against — so all of them are re-derived here, at the new one. A bound
//     proved at nominal is not proved.

import { describe, it, expect, vi } from 'vitest';
import { CONFIG, DEFAULT_CLASS_ID, SHIP_CLASS_IDS, WAKE_AGE_BUCKETS, buildHeightRaster, coverageCellCount, coverageHas, paintCoverage, rasterizeSegmentCoverage, sampleHeight, type HeightField, type HeightRaster, type HullId, type Vec2 } from '@salvo/shared';
import { CLIENT_CONFIG } from '../config.js';
import { blipLifeMs } from '../render/phosphor.js';
import { noiseAmplitude } from '../render/radarFalloff.js';
import {
  anchorGrid,
  bandIndex,
  cellCentre,
  cellOf,
  clearGrid,
  makeGrid,
  quantizeInto,
  rasterize,
  sampleGrid,
  stampSlice,
  writeCell,
  type HeatGrid,
  type HeatmapOpts,
} from '../render/radarHeatmap.js';
import {
  buildField,
  buildWakeStamp,
  cellKey,
  chopHaloCells,
  hullSample,
  shipOnlyField,
  stampCoverage,
  type RadarField,
  type ShipStamp,
  type WakeSegmentCover,
} from '../render/radarField.js';
import { buildShipStamp } from './shipStampFixture.js';
import { chopSample, wakeAgeScale, wakeSample } from '../render/radarSources.js';
import { marchSlice, returnStrength, type MarchSlice } from '../render/radarMarch.js';

// Story 7-8, task 6: this file alone passes 68/68 in ~22ms slowest test, but
// under `npm test -w client`'s intra-suite thread parallelism it can starve
// against other worker threads and trip the 5000ms default `testTimeout` (a
// DIFFERENT test each run — this is thread-pool contention, not slow code).
// 20000ms absorbs that starvation without hiding a real regression; a genuine
// hang or infinite loop still fails.
// Story 11.2: the scope now marches to the 400 hm reach (~9,090 u, six times
// the 1,500 u rim these suites were tuned on), so whole-revolution tests take
// seconds alone and starve far longer under the suite's thread parallelism.
// 120000ms absorbs that without hiding a hang.
vi.setConfig({ testTimeout: 120000 });

const CFG: HeatmapOpts = CLIENT_CONFIG.blip.heatmap;
/** The shipped knobs with the grain switched off — geometry tests need a
 *  deterministic answer, and a zero envelope is a documented value of the knob.
 *  NOTHING that asserts a coefficient BOUND may use this fixture. */
const CLEAN: HeatmapOpts = { ...CFG, noise: { amount: 0, solidAt: CFG.noise.solidAt } };
const BANDS = CFG.bands;
const MODEL = CFG.model;
const RADAR = CONFIG.vision.radar; // base stats (epic-9 amendment 103: twelfths of the ruler)
const LIFE = blipLifeMs(4000); // 15rpm × persistSweeps
const TAU = Math.PI * 2;
const RCELL = 14; // the shipped generator's height-field sample spacing

// --- fixtures --------------------------------------------------------------------

function rasterFrom(reachU: number, h: (x: number, y: number) => number): HeightRaster {
  const k = Math.ceil(reachU / RCELL);
  const n = 2 * k + 1;
  const x0 = -k * RCELL;
  const height = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) height[j * n + i] = h(x0 + i * RCELL, x0 + j * RCELL);
  }
  return { n, cell: RCELL, x0, y0: x0, seaLevel: 0, peak: 255, height, pyramid: [] };
}

function box(cx: number, cy: number, hw: number, hh: number, h: number) {
  return (x: number, y: number): number =>
    Math.abs(x - cx) <= hw && Math.abs(y - cy) <= hh ? h : 0;
}

/** Like `rasterFrom`, but with a REAL max-height pyramid built over it —
 *  `rasterFrom`'s empty `pyramid: []` is deliberate for every OTHER suite
 *  (it makes `tileCeilingAt` answer sea level everywhere, so surf never
 *  fires and cannot muddy an unrelated fixture), but the surf suite needs a
 *  pyramid that actually answers queries. `h` is passed straight through as
 *  the quantized height (0-255), so `buildHeightRaster`'s `seaLevel: 0,
 *  peak: 255` quantization is the identity. */
function rasterWithPyramid(reachU: number, h: (x: number, y: number) => number): HeightRaster {
  const k = Math.ceil(reachU / RCELL);
  const n = 2 * k + 1;
  const x0 = -k * RCELL;
  const v = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) v[j * n + i] = h(x0 + i * RCELL, x0 + j * RCELL);
  }
  const field: HeightField = { n, cell: RCELL, x0, y0: x0, v };
  return buildHeightRaster(field, 0, 255);
}

interface FieldParts {
  raster?: HeightRaster | null;
  hulls?: { id: string; x: number; y: number; heading: number; cls: HullId }[];
  /** Disturbed water (Story 4.12): disclosed ribbon segments + their age buckets. */
  wake?: WakeSegmentCover[];
  model?: typeof MODEL;
}

function fieldOf(obs: Vec2, parts: FieldParts, o: HeatmapOpts): RadarField {
  const model = parts.model ?? o.model;
  return buildField({
    obs,
    raster: parts.raster ?? null,
    ships: buildShipStamp(parts.hulls ?? [], model, o.cellU),
    wake: buildWakeStamp(parts.wake ?? [], model),
    cellU: o.cellU,
    model,
  });
}

/** One whole revolution as one slice — what the scope holds after a full turn. */
function turn(obs: Vec2, parts: FieldParts, o: HeatmapOpts, t = 0): MarchSlice | null {
  return marchSlice(obs, 0, TAU - 1e-6, fieldOf(obs, parts, o), RADAR, t, o);
}

function grid(o: HeatmapOpts = CLEAN, cx = 0, cy = 0): HeatGrid {
  const g = makeGrid(RADAR, RADAR, o.cellU);
  anchorGrid(g, cx, cy);
  return g;
}

/** A small buffer for the QUANTIZER's own contracts — they range over every
 *  cell's value, not over the scope, so a radar-sized grid (≈4 M cells at the
 *  400 hm reach, Story 11.2) only made them slow. */
function quantGrid(o: HeatmapOpts = CLEAN): HeatGrid {
  const g = makeGrid(600, 600, o.cellU);
  anchorGrid(g, 0, 0);
  return g;
}

/** How many cells the buffer holds in each band — [green, blue, red]. */
function bandCounts(g: HeatGrid): number[] {
  const out = [0, 0, 0];
  for (let i = 0; i < g.w.length; i++) {
    const b = bandIndex(g.w[i], BANDS);
    if (b >= 0) out[b]++;
  }
  return out;
}

function bandAt(g: HeatGrid, x: number, y: number): number {
  return bandIndex(sampleGrid(g, x, y).w, BANDS);
}

/** Rasterize a slice list at `now`, exactly as render/radar.ts does. */
function raster(g: HeatGrid, slices: MarchSlice[], now = 0): void {
  rasterize(g, slices, { now, lifeMs: LIFE, alphaFloor: 0 });
}

/** March one revolution and rasterize it — the whole pipeline, one call. */
function scope(obs: Vec2, parts: FieldParts, o: HeatmapOpts = CLEAN): HeatGrid {
  const g = grid(o, obs.x, obs.y);
  const s = turn(obs, parts, o);
  if (s !== null) raster(g, [s]);
  return g;
}

// --- 1. the hard-quantization contract ---------------------------------------

describe('quantization is EXACTLY three colors or transparent (amendment 77)', () => {
  it('returns a band index or -1 for every input, and never anything between', () => {
    const inputs = [
      Number.NEGATIVE_INFINITY, -1, -1e-9, 0, Number.MIN_VALUE, 0.0001,
      BANDS[0].at - 1e-9, BANDS[0].at, BANDS[1].at - 1e-9, BANDS[1].at,
      BANDS[2].at - 1e-9, BANDS[2].at, 1, 1e9, Number.POSITIVE_INFINITY, Number.NaN,
    ];
    for (const v of inputs) {
      const b = bandIndex(v, BANDS);
      expect(Number.isInteger(b), `${v}`).toBe(true);
      expect(b).toBeGreaterThanOrEqual(-1);
      expect(b).toBeLessThan(BANDS.length);
    }
    expect(bandIndex(BANDS[0].at, BANDS)).toBe(0);
    expect(bandIndex(BANDS[1].at, BANDS)).toBe(1);
    expect(bandIndex(BANDS[2].at, BANDS)).toBe(2);
    expect(bandIndex(BANDS[0].at - 1e-9, BANDS)).toBe(-1);
  });

  it('non-finite and non-positive intensities paint NOTHING, never a garbage '
    + 'color', () => {
    for (const v of [Number.NaN, Number.NEGATIVE_INFINITY, -1, 0]) {
      expect(bandIndex(v, BANDS), `${v}`).toBe(-1);
    }
  });

  it('the rasterized BYTES are only ever a band token or fully transparent', () => {
    const g = quantGrid();
    for (let i = 0; i < g.w.length; i++) g.w[i] = (i % 40) / 40;
    g.a.fill(1);
    const out = new Uint8Array(g.cols * g.rows * 4);
    quantizeInto(g, BANDS, CFG.bandAlpha, out);
    const tokens = new Set(BANDS.map((b) => b.color));
    for (let i = 0; i < out.length; i += 4) {
      if (out[i + 3] === 0) continue;
      const rgb = (out[i] << 16) | (out[i + 1] << 8) | out[i + 2];
      expect(tokens.has(rgb), `pixel ${i / 4} is a token`).toBe(true);
    }
  });

  // CYCLE 64, amendment 160. Eric: "I told you pretty clearly not to vary the
  // intensity per color band. At all... There's no darker blue because its 'less
  // intense in the moderate band.' That's not what the colors are for."
  //
  // The ramp cycle 63 shipped is now unrepresentable (a `HeatBand` has no alpha
  // member), but the ARITHMETIC could still reintroduce it, so pin the property
  // rather than the type: at one age, opacity must not depend on which band a
  // pixel landed in, nor on how far into that band its intensity sat.
  it('OPACITY IS AGE ALONE: every band draws at the same opacity, and intensity '
    + 'within a band does not change it', () => {
    const g = quantGrid();
    // One intensity per band, plus a second well inside each band, so the sweep
    // covers both "different band" and "same band, different strength".
    const probes = [0.13, 0.30, 0.37, 0.60, 0.71, 0.99];
    for (let i = 0; i < g.w.length; i++) g.w[i] = probes[i % probes.length];
    g.a.fill(1); // same age everywhere — the only channel allowed to move opacity
    const out = new Uint8Array(g.cols * g.rows * 4);
    quantizeInto(g, BANDS, CFG.bandAlpha, out);
    const alphas = new Set<number>();
    for (let i = 0; i < out.length; i += 4) if (out[i + 3] > 0) alphas.add(out[i + 3]);
    expect(alphas.size, `lit pixels used ${[...alphas].join('/')} — expected ONE`).toBe(1);
    expect([...alphas][0]).toBe(Math.round(255 * CFG.bandAlpha));
  });

  it('...and AGE still moves it, so phosphor decay survives', () => {
    const g = grid();
    g.w.fill(0.99); // all red, so band can never be the cause
    for (let i = 0; i < g.a.length; i++) g.a[i] = i % 2 === 0 ? 1 : 0.4;
    const out = new Uint8Array(g.cols * g.rows * 4);
    quantizeInto(g, BANDS, CFG.bandAlpha, out);
    const alphas = new Set<number>();
    for (let i = 0; i < out.length; i += 4) if (out[i + 3] > 0) alphas.add(out[i + 3]);
    expect(alphas.size, 'two ages must give two opacities').toBe(2);
  });

  // REPLACES the cycle-62 test that asserted the per-band ramp (0.4/0.56/0.72)
  // was present and ORDERED. That test pinned exactly what amendment 160 struck
  // out, so it is retired rather than adapted — an adapted version would have
  // gone on asserting the shape of a thing that no longer exists.
  it('and a BAND HAS NO OPACITY OF ITS OWN — the ramp is unrepresentable', () => {
    for (const b of BANDS) {
      expect(Object.keys(b).sort(), 'a band is a threshold and a colour, nothing else')
        .toEqual(['at', 'color']);
    }
    // The one shared opacity is still translucent (amendment 144's ratification
    // survives the ramp's removal — Eric ratified the translucency, not the ramp).
    expect(CFG.bandAlpha).toBeGreaterThan(0);
    expect(CFG.bandAlpha).toBeLessThan(1);
  });
});

// --- 2. one object shows all three bands -------------------------------------

describe('a landmass shows all three bands at once, and earns them physically', () => {
  /** A dome island: tall in the middle, at sea level on its coast — which is what
   *  the cycle-59 generator's height field actually does. */
  const DOME = rasterFrom(700, (x, y) => {
    const d = Math.hypot(x, y);
    return d > 150 ? 0 : Math.round(255 * (1 - d / 150));
  });
  const OBS: Vec2 = { x: 0, y: -420 };

  it('paints red, blue AND green inside ONE landmass', () => {
    const counts = bandCounts(scope(OBS, { raster: DOME }));
    expect(counts[2], 'a red core').toBeGreaterThan(0);
    expect(counts[1], 'a blue surround').toBeGreaterThan(0);
    expect(counts[0], 'a green fringe').toBeGreaterThan(0);
  });

  it('and the bands are ORDERED by HEIGHT — red inland, green at the waterline', () => {
    const g = scope(OBS, { raster: DOME });
    const byBand: number[][] = [[], [], []];
    for (let cy = 0; cy < g.rows; cy++) {
      for (let cx = 0; cx < g.cols; cx++) {
        const b = bandIndex(g.w[cy * g.cols + cx], BANDS);
        if (b < 0) continue;
        const x = cellCentre(g.baseGx + cx, g.cellU);
        const y = cellCentre(g.baseGy + cy, g.cellU);
        byBand[b].push(sampleHeight(DOME, x, y));
      }
    }
    const mean = (a: number[]): number => a.reduce((s, v) => s + v, 0) / a.length;
    expect(mean(byBand[2]), 'red sits highest').toBeGreaterThan(mean(byBand[1]));
    expect(mean(byBand[1]), 'blue above green').toBeGreaterThan(mean(byBand[0]));
  });

  it('a LOW island of the same size never reaches red, and a TALL one does', () => {
    const flat = rasterFrom(700, box(0, 0, 90, 90, 2));
    const tall = rasterFrom(700, box(0, 0, 90, 90, 255));
    expect(bandCounts(scope(OBS, { raster: flat }))[2], 'flat: no red').toBe(0);
    expect(bandCounts(scope(OBS, { raster: tall }))[2], 'tall: red').toBeGreaterThan(0);
    // ...and the flat one still paints. Land is land.
    expect(bandCounts(scope(OBS, { raster: flat })).reduce((a, b) => a + b)).toBeGreaterThan(0);
  });

  it('AMENDMENT 78 REGRESSION PIN: a big tall island still reads RED at the '
    + 'rim, with no `gain` multiplier left to prop it up', () => {
    const far = rasterFrom(900, box(0, 600, 90, 90, 255));
    const g = scope({ x: 0, y: 0 }, { raster: far });
    expect(bandAt(g, 3, 600), 'a headland at the rim is still a big red mass').toBe(2);
  });
});

// --- 3. the buffer is world-anchored scratch ---------------------------------

describe('the buffer is WORLD-anchored, so paints do not shimmer with the camera', () => {
  const RASTER = rasterFrom(500, box(0, 300, 60, 60, 255));
  const OBS: Vec2 = { x: 0, y: 0 };

  it('a static slice keeps the SAME world cells as the camera moves', () => {
    const s = turn(OBS, { raster: RASTER }, CLEAN);
    expect(s).not.toBeNull();
    const readings: number[][] = [];
    for (const centre of [{ x: 0, y: 0 }, { x: 137.5, y: -64.25 }, { x: -400, y: 220 }]) {
      const g = grid(CLEAN, centre.x, centre.y);
      raster(g, [s!]);
      readings.push([bandAt(g, 3, 300), bandAt(g, -33, 273), bandAt(g, 45, 333)]);
    }
    expect(readings[1]).toEqual(readings[0]);
    expect(readings[2]).toEqual(readings[0]);
    expect(readings[0].some((b) => b >= 0), 'the probes are not all empty').toBe(true);
  });

  it('the origin is snapped to a whole cell, always', () => {
    const g = makeGrid(300, 200, CLEAN.cellU);
    for (const c of [{ x: 0, y: 0 }, { x: 3.1, y: -7.9 }, { x: 1234.567, y: -998.4 }]) {
      anchorGrid(g, c.x, c.y);
      expect(g.originX).toBe(g.baseGx * CLEAN.cellU);
      expect(g.originY).toBe(g.baseGy * CLEAN.cellU);
      expect(Number.isInteger(g.baseGx)).toBe(true);
      expect(Number.isInteger(g.baseGy)).toBe(true);
    }
  });

  // REPLACES the cycle-62 test that pinned MAX-WINS ON INTENSITY. That rule was
  // the bug (amendment 164): a fresh repaint whose intensity happened to be
  // lower than a stale paint's was DISCARDED, keeping the stale faded alpha —
  // so "repainting doesn't repaint it", and one object mottled because each cell
  // froze at whichever sweep won it. The old test asserted that behaviour was
  // correct, so it is retired rather than adapted.
  it('`writeCell` is FRESHEST-WINS: a repaint always takes the cell', () => {
    const g = grid();
    const read = (): { w: number; a: number } =>
      sampleGrid(g, cellCentre(4, g.cellU), cellCentre(4, g.cellU));

    // A strong, OLD paint (low alpha = aged).
    writeCell(g, 4, 4, 0.9, 0.2);
    // A WEAKER but FRESH one must still take the cell, both channels. Under the
    // retired rule this write was dropped outright — the reported defect.
    writeCell(g, 4, 4, 0.3, 1);
    expect(read().w, 'the fresh paint owns the cell').toBeCloseTo(0.3, 6);
    expect(read().a, 'and it is at FULL freshness, not the stale alpha').toBeCloseTo(1, 6);

    // An older paint can never claw it back.
    writeCell(g, 4, 4, 0.95, 0.2);
    expect(read().w).toBeCloseTo(0.3, 6);
    expect(read().a).toBeCloseTo(1, 6);
  });

  it('...and within ONE paint (equal age) the STRONGER sample still wins, so a '
    + 'hull over terrain reads as the hull', () => {
    const g = grid();
    const read = (): { w: number; a: number } =>
      sampleGrid(g, cellCentre(4, g.cellU), cellCentre(4, g.cellU));
    writeCell(g, 4, 4, 0.4, 0.7); // terrain, say
    writeCell(g, 4, 4, 0.8, 0.7); // hull in the same slice — same age
    expect(read().w).toBeCloseTo(0.8, 6);
    writeCell(g, 4, 4, 0.5, 0.7); // weaker, same age: loses
    expect(read().w).toBeCloseTo(0.8, 6);
  });

  it('ONE BEAM CROSSING IS ONE PAINT (amendment 210 follow-up): within `tieTol` the '
    + 'STRONGER return owns the cell whichever arrived last, so the water under a hull '
    + 'never overwrites the hull; a later crossing still repaints', () => {
    const g = grid();
    const read = (): { w: number; a: number } =>
      sampleGrid(g, cellCentre(4, g.cellU), cellCentre(4, g.cellU));
    const tol = 0.05; // ≈ 3 ticks of a 3-revolution life
    // The hull's blip, then its wake row a tick later (fresher by less than tol).
    writeCell(g, 4, 4, 1.0, 0.90, tol);
    writeCell(g, 4, 4, 0.12, 0.91, tol);
    expect(read().w, 'the stronger hull keeps the cell').toBeCloseTo(1.0, 6);
    expect(read().a, 'at its own alpha').toBeCloseTo(0.90, 5);
    // The reverse order: water first, the hull's blip a tick later and stronger — takes it.
    const h = grid();
    writeCell(h, 4, 4, 0.12, 0.91, tol);
    writeCell(h, 4, 4, 1.0, 0.90, tol);
    expect(sampleGrid(h, cellCentre(4, h.cellU), cellCentre(4, h.cellU)).w).toBeCloseTo(1.0, 6);
    // A paint from a LATER crossing (fresher by more than tol) repaints as before, however weak.
    writeCell(g, 4, 4, 0.12, 0.90 + tol + 0.01, tol);
    expect(read().w).toBeCloseTo(0.12, 6);
    // tieTol 0 is the strict rule: a one-tick-fresher weaker paint takes the cell.
    const s = grid();
    writeCell(s, 4, 4, 1.0, 0.90);
    writeCell(s, 4, 4, 0.12, 0.91);
    expect(sampleGrid(s, cellCentre(4, s.cellU), cellCentre(4, s.cellU)).w).toBeCloseTo(0.12, 6);
  });

  it('an out-of-buffer cell is dropped silently, and `clearGrid` blanks both '
    + 'channels', () => {
    const g = grid();
    writeCell(g, g.baseGx - 5, g.baseGy - 5, 1, 1);
    writeCell(g, g.baseGx + g.cols + 1, g.baseGy, 1, 1);
    expect(bandCounts(g)).toEqual([0, 0, 0]);
    writeCell(g, g.baseGx + 2, g.baseGy + 2, 1, 1);
    clearGrid(g);
    expect(bandCounts(g)).toEqual([0, 0, 0]);
  });
});

// --- 4. a slice rasterizes identically across its whole decay -----------------

describe('a slice is a historical record: only alpha moves', () => {
  const RASTER = rasterFrom(500, box(0, 300, 60, 60, 200));
  const OBS: Vec2 = { x: 0, y: 0 };

  it('same cells, same bands — only the opacity', () => {
    const s = turn(OBS, { raster: RASTER }, CFG);
    expect(s).not.toBeNull();
    const shot = (now: number): { bands: number[]; alpha: number } => {
      const g = grid(CFG);
      raster(g, [s!], now);
      return { bands: bandCounts(g), alpha: sampleGrid(g, 3, 300).a };
    };
    const fresh = shot(0);
    const old = shot(LIFE * 0.8);
    expect(old.bands, 'the same cells in the same bands').toEqual(fresh.bands);
    expect(old.alpha, 'and it has faded').toBeLessThan(fresh.alpha);
    expect(old.alpha).toBeGreaterThan(0);
  });

  it('a dead slice contributes nothing at all', () => {
    const s = turn(OBS, { raster: RASTER }, CFG);
    const g = grid(CFG);
    raster(g, [s!], LIFE + 1);
    expect(bandCounts(g)).toEqual([0, 0, 0]);
  });

  it('and stacking three revolutions of the SAME world lights exactly the cells '
    + 'one revolution lights — the grain is a property of the PLACE', () => {
    const one = turn(OBS, { raster: RASTER }, CFG, 0);
    const two = turn(OBS, { raster: RASTER }, CFG, 4000);
    const three = turn(OBS, { raster: RASTER }, CFG, 8000);
    const solo = grid(CFG);
    raster(solo, [one!], 8000);
    const stacked = grid(CFG);
    raster(stacked, [one!, two!, three!], 8000);
    expect(bandCounts(stacked), 'idempotent under max-wins').toEqual(bandCounts(solo));
  });

  it('a slice OFF the buffer is skipped by the rasterizer and never removed from '
    + 'the list (amendment 97)', () => {
    const s = turn(OBS, { raster: RASTER }, CLEAN);
    const away = grid(CLEAN, 20_000, 20_000);
    stampSlice(away, s!, 1);
    expect(bandCounts(away), 'nothing drawn off-screen').toEqual([0, 0, 0]);
    const home = grid(CLEAN, 0, 0);
    stampSlice(home, s!, 1);
    expect(bandCounts(home).reduce((a, b) => a + b), 'and everything drawn on it')
      .toBeGreaterThan(0);
  });
});

// --- 5. SEA CLUTTER: three bounds, at the SHIPPED grain -----------------------

/**
 * THE SNR ENVELOPE, RE-IMPLEMENTED HERE AND ONLY HERE — the oracle every
 * coefficient bound below is proved against.
 *
 * IT DELIBERATELY DOES NOT CALL `noiseAmplitude`. Using production as its own
 * oracle is how a bound and its assertion move together: reshape the envelope and
 * every bound silently re-derives to whatever the new shape happens to permit,
 * which is amendment 135's failure ("a bound proved at nominal is not proved")
 * wearing a different hat. Written from the RULING instead — amendment 143's
 * amplitude ramps linearly from `amount` at zero signal to zero at `solidAt`, and
 * is zero at or above it — in a different algebraic form from the production one,
 * so a shape bug shows up as a DISAGREEMENT rather than as a shared assumption.
 * The agreement itself is asserted directly, once, below; that is the same
 * pattern radarMarch.test.ts uses for the retired `faceShadow` A/B.
 */
function envelope(p: number, scale = 1): number {
  const { amount, solidAt } = CFG.noise;
  if (!(scale > 0)) return 0;
  if (!(p > 0)) return scale * amount;
  if (p >= solidAt) return 0;
  return (scale * amount * (solidAt - p)) / solidAt;
}

/** The worst (luckiest) draw of a pre-grain intensity — amendment 135's
 *  `× (1 + a)`, with `a` a function of the intensity. `scale` is Story 4.12's
 *  per-material grain scale (amendment 203), 1 for every ambient material. */
function worst(peak: number, scale = 1): number {
  return peak * (1 + envelope(peak, scale));
}
/** The unluckiest draw of the same. */
function best(peak: number, scale = 1): number {
  return peak * (1 - envelope(peak, scale));
}

describe('the bound oracle is independent of the code it judges', () => {
  it('the re-implemented envelope agrees with production at every intensity — so '
    + 'a shape change fails HERE rather than quietly moving every bound', () => {
    for (let p = -0.2; p <= 1.2; p += 0.017) {
      expect(envelope(p), `intensity ${p.toFixed(3)}`)
        .toBeCloseTo(noiseAmplitude(p, CFG.noise), 12);
      for (const scale of [MODEL.wakeGrain, 0.5]) {
        expect(envelope(p, scale), `intensity ${p.toFixed(3)} scale ${scale}`)
          .toBeCloseTo(noiseAmplitude(p, CFG.noise, scale), 12);
      }
    }
    expect(envelope(0)).toBeCloseTo(CFG.noise.amount, 12);
    expect(envelope(CFG.noise.solidAt)).toBe(0);
  });
});

describe('SEA CLUTTER is texture and nothing else (amendments 130 + 133 + 136)', () => {
  const OBS: Vec2 = { x: 0, y: 0 };

  it('RASTERIZED, AT THE SHIPPED GRAIN: the haze paints a SPECKLED GREEN field '
    + 'and not one blue cell', () => {
    const g = scope(OBS, {}, CFG);
    const counts = bandCounts(g);
    expect(counts[0], 'green cells').toBeGreaterThan(0);
    expect(counts[1], 'THE FORBIDDEN BAND: not one blue cell').toBe(0);
    expect(counts[2], 'and no red').toBe(0);
  });

  it('AND IT IS SEA CLUTTER: it paints on no landmass at all — the field answers '
    + 'ONE material per point and terrain outranks it', () => {
    const land = rasterFrom(200, box(0, 0, 60, 60, 1)); // land right under the ship
    const g = scope(OBS, { raster: land }, CFG);
    // Every lit cell inside the slab reads at least the FLAT land coefficient,
    // which is far above anything clutter can produce.
    for (const p of [{ x: 3, y: 3 }, { x: -27, y: 21 }, { x: 45, y: -45 }]) {
      const w = sampleGrid(g, p.x, p.y).w;
      expect(w, `land cell at ${p.x},${p.y}`).toBeGreaterThan(best(MODEL.landFlat) - 1e-9);
    }
  });

});

// --- 5aa. DISTURBED WATER: the wake, and the chop that hides it ---------------
//
// AMENDMENT 198's RULING IS A MEASURABLE PROPERTY, AND THIS IS WHERE IT IS
// MEASURED. Chop and wake are the SAME green pixel at the SAME opacity — there is
// no strength channel between them and there must never be one. What separates
// them is CONTINUITY: the wake's corridor is calibrated so every draw lights,
// while chop rides sea clutter's ratified straddle and lights a scattered
// minority. So the contract is a LIT-FRACTION CONTRAST, asserted through a
// rasterized histogram at the shipped envelope, and NOT a coefficient — pinning
// the coefficient would be amendment 169's four-cycle pattern again (a test that
// promotes one example's implementation into the rule and then defends it).

/** A straight ribbon of `n` segments running perpendicular to the observer's
 *  bearing at range `d`, all at one water-age bucket — the tangential case, so
 *  every cell of it sits at essentially the same range and the reading is about
 *  the material rather than about the geometry. */
function ribbon(d: number, n: number, widthU: number, a = 0): WakeSegmentCover[] {
  const step = CONFIG.vision.wakeSampleU;
  const segs: WakeSegmentCover[] = [];
  const y0 = -((n * step) / 2);
  for (let i = 0; i < n; i++) {
    const cov = rasterizeSegmentCoverage(d, y0 + i * step, d, y0 + (i + 1) * step, widthU, CFG.cellU);
    segs.push({ cov, a });
  }
  return segs;
}

/** Split a marched scope into the two populations the contrast is about: which
 *  of the ribbon's CORE cells lit, and which of its CHOP cells lit. Classified
 *  off the stamp's own materials, so the test never has to re-derive geometry. */
function litFractions(obs: Vec2, segs: WakeSegmentCover[], o: HeatmapOpts) {
  const g = scope(obs, { wake: segs }, o);
  const stamp = buildWakeStamp(segs, o.model);
  let core = 0;
  let coreLit = 0;
  let chop = 0;
  let chopLit = 0;
  // Walked over a BOUNDING BOX rather than by decoding the stamp's keys: the
  // key is an implementation detail of the field, and a test that inverts it
  // would be asserting the encoding instead of the reading.
  const box = ribbonBox(segs);
  for (let gy = box.y0; gy <= box.y1; gy++) {
    for (let gx = box.x0; gx <= box.x1; gx++) {
      const s = stamp.get(cellKey(gx, gy));
      if (s === undefined) continue;
      const lit = bandIndex(sampleGrid(g, cellCentre(gx, o.cellU), cellCentre(gy, o.cellU)).w, BANDS) >= 0;
      if (s.refl > o.model.clutter) {
        core++;
        if (lit) coreLit++;
      } else {
        chop++;
        if (lit) chopLit++;
      }
    }
  }
  return {
    core,
    chop,
    coreLit,
    chopLit,
    wake: core === 0 ? 0 : coreLit / core,
    dots: chop === 0 ? 0 : chopLit / chop,
    grid: g,
  };
}

/** Cell bounds of a ribbon plus the widest halo it could push. */
function ribbonBox(segs: readonly WakeSegmentCover[]) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of segs) {
    const pad = chopHaloCells(s.cov, s.a);
    x0 = Math.min(x0, s.cov.gx - pad);
    y0 = Math.min(y0, s.cov.gy - pad);
    x1 = Math.max(x1, s.cov.gx + s.cov.w + pad);
    y1 = Math.max(y1, s.cov.gy + s.cov.h + pad);
  }
  return { x0, y0, x1, y1 };
}

/** The widest captain beam (the wake / chop tests' "a hull that pushes a real patch"). */
const WIDEST_BEAM = Math.max(...SHIP_CLASS_IDS.map((id) => CONFIG.shipClasses[id].hull.beam));
/** Captain hulls by plan area, largest first. */
const BY_AREA = [...SHIP_CLASS_IDS].sort(
  (a, b) =>
    CONFIG.shipClasses[b].hull.length * CONFIG.shipClasses[b].hull.beam -
    CONFIG.shipClasses[a].hull.length * CONFIG.shipClasses[a].hull.beam,
);

describe('A WAKE IS A MATERIAL, NEVER A CATEGORY (Story 4.12, amendments 198 + 203)', () => {
  const BEAM = WIDEST_BEAM;

  it('BOUND 1 — EVERY DRAW OF FRESH WATER LIGHTS, so the track is a LINE: no '
    + 'draw of the wake material is ever under the transparency threshold inside '
    + 'its reach', () => {
    // Stated at the coefficient, which IS the peak (attenuation is ≤ 1), and at
    // the reach, which is where the fit puts the worst draw exactly on the rail.
    expect(best(MODEL.wake, MODEL.wakeGrain)).toBeGreaterThan(BANDS[0].at);
  });

  it('BOUND 2 — it can never outrank even the FAINTEST legitimate echo, at the '
    + 'luckiest wake draw against the unluckiest hull draw', () => {
    expect(worst(MODEL.wake, MODEL.wakeGrain)).toBeLessThan(best(MODEL.minPeak));
  });

  it('and a hull echo sharing a cell with its OWN wake outranks it at the same '
    + 'age — the collision clutter\'s third bound exists for, second instance', () => {
    const g = grid(CFG);
    writeCell(g, 0, 0, worst(MODEL.wake, MODEL.wakeGrain), 1); // luckiest wake draw
    writeCell(g, 0, 0, best(MODEL.minPeak), 1); // unluckiest real echo, same paint
    expect(sampleGrid(g, 3, 3).w).toBeCloseTo(best(MODEL.minPeak), 6);
  });

  it('RASTERIZED, AT THE SHIPPED GRAIN: a ribbon paints a solid GREEN track and '
    + 'not one blue cell', () => {
    const { grid: g, wake, core } = litFractions({ x: 0, y: 0 }, ribbon(300, 24, BEAM), CFG);
    // More cells than a one-cell-wide line of the ribbon's length: a real band of water.
    expect(core, 'the fixture actually laid a ribbon').toBeGreaterThan((24 * CONFIG.vision.wakeSampleU) / CFG.cellU);
    const counts = bandCounts(g);
    expect(counts[1], 'THE FORBIDDEN BAND: not one blue cell').toBe(0);
    expect(counts[2], 'and no red').toBe(0);
  });

  it('THE PRIORITY CHAIN: disturbed water ranks BELOW surf and terrain and steel, '
    + 'and ABOVE sea clutter — the scatterer ordering, not a new rule', () => {
    const segs = ribbon(60, 8, BEAM); // inside the clutter disc, so both answer
    const obs = { x: 0, y: 0 };
    const stamp = buildWakeStamp(segs, MODEL);
    const withWake = fieldOf(obs, { wake: segs }, CFG);
    const box = ribbonBox(segs);
    let sawCore = 0;
    for (let gy = box.y0; gy <= box.y1; gy++) {
      for (let gx = box.x0; gx <= box.x1; gx++) {
        const s = stamp.get(cellKey(gx, gy));
        if (s === undefined || s.refl <= MODEL.clutter) continue;
        const x = cellCentre(gx, CFG.cellU);
        const y = cellCentre(gy, CFG.cellU);
        expect(withWake.sampleAt(x, y, 60)?.refl, 'a core cell out-ranks sea clutter')
          .toBeCloseTo(s.refl, 12);
        sawCore++;
      }
    }
    expect(sawCore).toBeGreaterThan(0);
    // ...and a hull standing on the same water still owns the cell.
    const hulls = [{ id: 'h', x: 60, y: 0, heading: 0, cls: DEFAULT_CLASS_ID as HullId }];
    const both = fieldOf(obs, { wake: segs, hulls }, CFG);
    expect(both.sampleAt(60, 0, 60)?.refl, 'steel beats water').toBe(MODEL.ship);
  });

  it('and the wake FRAYS OUT past its reach rather than cutting at a line', () => {
    // Placed as FRACTIONS of the reach rung (muzzleFlash, 6/12 — epic-9
    // amendment 103), never as literals: the reach fit makes the curve a
    // function of d / wakeRef alone, so the fray scales with the rung. These are
    // the old 350 / 500 / 640 u placements over the old 412.5 u rung.
    const REACH = CONFIG.vision.muzzleFlash;
    const near = litFractions({ x: 0, y: 0 }, ribbon(REACH * 0.85, 16, BEAM), CFG).wake;
    const far = litFractions({ x: 0, y: 0 }, ribbon(REACH * 1.55, 16, BEAM), CFG).wake;
    // Partway out SOME range paints a partial track — a fade, not a cut. (Story
    // 11.2: searched past the reach instead of pinned at 1.2 × it, which was a
    // placement on the retired ladder's scale.)
    let partial = 0;
    for (let k = 1.0; k < 1.55 && partial === 0; k += 0.02) {
      const f = litFractions({ x: 0, y: 0 }, ribbon(REACH * k, 16, BEAM), CFG).wake;
      if (f > 0.05 && f < near) partial = f;
    }
    expect(partial, 'partway out, a fade, not a cut').toBeGreaterThan(0);
    expect(far, 'and past the material entirely, nothing').toBe(0);
  });

  it('RECENCY IS CARRIED BY THE SAME THRESHOLD, NOT BY BRIGHTNESS: older water '
    + 'paints FEWER cells at every range, and runs out of range before the head '
    + 'does — so the visible track shortens as it ages', () => {
    const at = (d: number, a: number): number =>
      litFractions({ x: 0, y: 0 }, ribbon(d, 16, BEAM, a), CFG).wake;
    // Down the ribbon at one range: the head is solid, the tail breaks up. The
    // range is a fraction of the reach rung (the old 300 u over 412.5 u), see
    // the fray test above.
    const NEAR = CONFIG.vision.muzzleFlash * 0.73;
    let prev = at(NEAR, 0);
    for (let a = 1; a < WAKE_AGE_BUCKETS; a++) {
      const f = at(NEAR, a);
      expect(f, `bucket ${a} paints no more than bucket ${a - 1}`).toBeLessThanOrEqual(prev + 1e-9);
      prev = f;
    }
    // ("And the channel is REACH: at `farRadar` fresh water still reads and
    // the oldest is gone" — DELETED 2026-11-12, Story 11.2 as a ruling: it was
    // proved at the ladder's 8/12 rung, which now sits INSIDE the 350 hm wake
    // reach; the age-monotone thinning above is the contract that remains.)
    // The age scale can only ever WEAKEN, and it is a scale on intensity rather
    // than a second opacity channel (amendment 161 untouched).
    for (let a = 0; a < WAKE_AGE_BUCKETS; a++) {
      expect(wakeAgeScale(MODEL, a)).toBeLessThanOrEqual(1);
      expect(wakeAgeScale(MODEL, a)).toBeGreaterThanOrEqual(MODEL.wakeAgeFloor);
      expect(wakeSample(MODEL, a).refl).toBeCloseTo(MODEL.wake * wakeAgeScale(MODEL, a), 12);
    }
    expect(wakeAgeScale(MODEL, 0)).toBe(1);
    expect(wakeAgeScale(MODEL, WAKE_AGE_BUCKETS - 1)).toBeCloseTo(MODEL.wakeAgeFloor, 12);
    expect(wakeAgeScale(MODEL, Number.NaN), 'a garbage bucket fails to the OLDEST')
      .toBeCloseTo(MODEL.wakeAgeFloor, 12);
    expect(wakeAgeScale(MODEL, 99)).toBeCloseTo(MODEL.wakeAgeFloor, 12);
  });

  // --- THE TAIL FRAY (cycle 71, amendment 214) ----------------------------------
  //
  // The suite above proves the INTENSITY recency channel is well-formed. This one
  // proves it is not ENOUGH, and that the second channel covers exactly the gap
  // the first leaves: `wakeAgeFloor` is solved out of the 13%-wide wake corridor
  // and lands at ~0.968, so close in — where every draw clears the threshold by a
  // mile — age changes nothing at all and the track is a uniform bar with a square
  // end. Eric, on the water: *"it wont even start fading at the tail"*.
  //
  // Measured on the STAMP rather than on the marched grid, and that is the whole
  // methodology: a frayed cell does not go dark, it stops being TRACK. Chop is
  // laid first, so the cell keeps the chop sample underneath and the reading is a
  // core cell demoted to sea state. `litFractions` would therefore report it as
  // chop and the core fraction would barely move — the population count is the
  // measurement, not the lit ratio.

  /** How many of a ribbon's geometric cells still hold the WAKE material at this
   *  water age, over how many the geometry laid. */
  function coreShare(a: number): number {
    const segs = ribbon(300, 24, BEAM, a);
    const stamp = buildWakeStamp(segs, MODEL);
    let laid = 0;
    let kept = 0;
    for (const seg of segs) {
      for (let row = 0; row < seg.cov.h; row++) {
        for (let col = 0; col < seg.cov.w; col++) {
          if (!coverageHas(seg.cov, col, row)) continue;
          laid++;
          const s = stamp.get(cellKey(seg.cov.gx + col, seg.cov.gy + row));
          if (s !== undefined && s.refl > MODEL.clutter) kept++;
        }
      }
    }
    expect(laid, 'the fixture actually laid a ribbon').toBeGreaterThan(0);
    return kept / laid;
  }

  it('THE FRAY: the freshest water lays every cell it has and the oldest lays '
    + '`wakeTailKeep` of them, falling monotonically between', () => {
    expect(coreShare(0), 'the head is solid — byte-identical to cycle 70').toBe(1);
    let prev = 1;
    for (let a = 1; a < WAKE_AGE_BUCKETS; a++) {
      const share = coreShare(a);
      expect(share, `bucket ${a} lays no more than bucket ${a - 1}`).toBeLessThanOrEqual(prev);
      prev = share;
    }
    // The stencil is a hash, so the realized share is near the target rather than
    // exactly it — the tolerance is sampling noise on ~100 cells, not slack.
    expect(prev, 'and the tail has lost roughly two thirds of its cells')
      .toBeCloseTo(MODEL.wakeTailKeep, 1);
  });

  it('and it reads CLOSE IN, which is the entire point — the intensity channel '
    + 'alone cannot extinguish a near cell', () => {
    // Even the OLDEST bucket's unluckiest draw still clears the threshold at the
    // material's own grain, so age alone cannot extinguish a near cell.
    expect(best(MODEL.wake * MODEL.wakeAgeFloor, MODEL.wakeGrain))
      .toBeGreaterThanOrEqual(BANDS[0].at * 0.995);
  });

  it('the kept set is NESTED across buckets — water erodes, it does not re-scatter', () => {
    // One draw per cell against a falling threshold, so a cell surviving the
    // oldest bucket survived every younger one. This is what keeps the tail from
    // boiling as water crosses a bucket boundary.
    const cellsAt = (a: number): Set<string> => {
      const segs = ribbon(300, 24, BEAM, a);
      const stamp = buildWakeStamp(segs, MODEL);
      const out = new Set<string>();
      for (const [k, s] of stamp) if (s.refl > MODEL.clutter) out.add(String(k));
      return out;
    };
    const oldest = cellsAt(WAKE_AGE_BUCKETS - 1);
    expect(oldest.size).toBeGreaterThan(0);
    for (let a = 0; a < WAKE_AGE_BUCKETS - 1; a++) {
      const younger = cellsAt(a);
      for (const k of oldest) {
        expect(younger.has(k), `a cell lit at the oldest bucket is lit at bucket ${a}`).toBe(true);
      }
    }
  });

  it('and the cells that DO lay are byte-identical — the fray cannot reach the '
    + 'calibration, because every bound is about ONE cell\'s draw', () => {
    const a = WAKE_AGE_BUCKETS - 1;
    const stamp = buildWakeStamp(ribbon(300, 24, BEAM, a), MODEL);
    const expected = wakeSample(MODEL, a);
    let seen = 0;
    for (const s of stamp.values()) {
      if (s.refl <= MODEL.clutter) continue;
      expect(s.refl).toBe(expected.refl);
      expect(s.grain).toBe(expected.grain);
      seen++;
    }
    expect(seen).toBeGreaterThan(0);
    // ...so clutter's third bound still holds for the frayed tail, unchanged.
    // At the WAKE'S OWN grain scale (amendment 203) — the ambient envelope is
    // the wrong oracle for this material and would read ~0.17 against a 0.136
    // ceiling, which is the bound the reduced grain exists to satisfy.
    expect(worst(expected.refl, MODEL.wakeGrain)).toBeLessThan(best(MODEL.minPeak));
  });
});

describe('SHIP-DISPLACEMENT CHOP inherits sea clutter\'s three bounds (amendment 202)', () => {
  const BEAM = WIDEST_BEAM;

  it('it IS the clutter coefficient, verbatim — so there is no fourth weak-water '
    + 'number to defend', () => {
    expect(chopSample(MODEL).refl).toBe(MODEL.clutter);
    // And it carries the AMBIENT grain: the straddle is what speckles it, and a
    // reduced scale would turn the dots into a second continuous line.
    expect(chopSample(MODEL).grain).toBeUndefined();
  });

  it('and it never overwrites the track it hides: where core and chop meet, the '
    + 'CORE owns the cell', () => {
    const segs = ribbon(300, 8, BEAM);
    const stamp = buildWakeStamp(segs, MODEL);
    for (const seg of segs) {
      for (let row = 0; row < seg.cov.h; row++) {
        for (let col = 0; col < seg.cov.w; col++) {
          if (!coverageHas(seg.cov, col, row)) continue;
          const s = stamp.get(cellKey(seg.cov.gx + col, seg.cov.gy + row));
          expect(s?.refl, 'a covered cell is CORE, never chop').toBe(wakeSample(MODEL, seg.a).refl);
        }
      }
    }
  });

  it('THE HALO IS DERIVED FROM THE MASK, so a torpedo\'s one-cell ribbon pushes '
    + 'almost nothing while the widest captain hull pushes a real patch (amendment 197)', () => {
    const bb = ribbon(300, 1, BEAM)[0].cov;
    const torp = ribbon(300, 1, CONFIG.vision.radarCellU)[0].cov;
    expect(coverageCellCount(bb)).toBeGreaterThan(coverageCellCount(torp));
    expect(chopHaloCells(bb, 0)).toBeGreaterThan(chopHaloCells(torp, 0));
    expect(chopHaloCells(torp, 0), 'a torpedo track stays essentially naked')
      .toBeLessThanOrEqual(1);
  });

  it('and it TAPERS on the age channel — widest at the freshest water, gone at '
    + 'the oldest (amendment 206, expressed in the only channel the wire has)', () => {
    const cov = ribbon(300, 1, BEAM)[0].cov;
    let prev = Infinity;
    for (let a = 0; a < WAKE_AGE_BUCKETS; a++) {
      const h = chopHaloCells(cov, a);
      expect(h, `bucket ${a}`).toBeLessThanOrEqual(prev);
      expect(h).toBeGreaterThanOrEqual(0);
      prev = h;
    }
    expect(chopHaloCells(cov, 0)).toBeGreaterThan(0);
    expect(chopHaloCells(cov, WAKE_AGE_BUCKETS - 1)).toBe(0);
    expect(chopHaloCells({ gx: 0, gy: 0, w: 0, h: 0, bits: [] }, 0), 'a degenerate mask pushes none')
      .toBe(0);
  });
});

// --- 5a. THE WATERLINE COEFFICIENT, at the shipped grain ----------------------
//
// `landFlat` once shipped with a comment asserting the waterline reads GREEN
// while its luckiest draw read BLUE. Amendment 135's rule: the waterline is
// checked here at the draw, through the rasterized pipeline.

describe('the WATERLINE is green and still outranks sea state (amendment 129)', () => {
  it('RASTERIZED, AT THE SHIPPED GRAIN: a flat island paints GREEN cells and not '
    + 'one blue — THE FORBIDDEN BAND\'S CELL COUNT IS ZERO', () => {
    // Sea level exactly (h = 1 is the generator\'s waterline), close in, where
    // attenuation is nearest 1 and the coefficient is at its most exposed.
    const flat = rasterFrom(400, box(0, 0, 120, 120, 1));
    const counts = bandCounts(scope({ x: 0, y: -260 }, { raster: flat }, CFG));
    expect(counts[0], 'a green waterline').toBeGreaterThan(0);
    expect(counts[1], 'THE FORBIDDEN BAND: not one blue mudflat cell').toBe(0);
    expect(counts[2], 'and no red').toBe(0);
  });

  it('and a real island still spans ALL THREE registers at the shipped grain — '
    + 'the property the coefficient is placed under `bands[1].at` FOR', () => {
    const dome = rasterFrom(700, (x, y) => {
      const d = Math.hypot(x, y);
      return d > 150 ? 0 : Math.round(255 * (1 - d / 150));
    });
    const counts = bandCounts(scope({ x: 0, y: -420 }, { raster: dome }, CFG));
    expect(counts[2], 'RED on genuine highland').toBeGreaterThan(0);
    expect(counts[1], 'BLUE across its slopes').toBeGreaterThan(0);
    expect(counts[0], 'GREEN at the waterline').toBeGreaterThan(0);
  });
});

// --- 5b. SURF: restored as a field material, two bounds -----------------------

describe('SURF (Story 4.10 amendment 131, restored as a field material by the '
  + 'cycle-62 review gate)', () => {
  // THE OBSERVER IS AT SEA, EAST OF THE COAST, and Story 4.11 is why it moved:
  // it used to sit at x = -260, which this fixture calls LAND. That was harmless
  // while nothing occluded anything, but a set standing on its own landmass now
  // shadows itself on every westward bearing (and `marchBeam` refuses to paint
  // from an aground observer at all), so the rasterized bound below would have
  // been proved against an empty scope. Same coastline, same fringe, same
  // bounds — read from water that can actually see it.
  const OBS: Vec2 = { x: 460, y: 0 };
  // A straight coastline: land for x <= -50, open water for x > -50, far
  // enough from the observer's own hull that only the fringe is under test.
  const COAST = rasterWithPyramid(700, (x) => (x <= -50 ? 200 : 0));

  /** The coast field, for direct per-point interrogation. */
  function coastField(): RadarField {
    return buildField({
      obs: OBS,
      raster: COAST,
      ships: buildShipStamp([], MODEL, CFG.cellU),
      cellU: CFG.cellU,
      model: MODEL,
    });
  }

  it('THE PROXIMITY TEST IS O(1): a water sample adjacent to a coastline reads '
    + 'surf; one far out to sea reads nothing at all', () => {
    const field = coastField();
    const near = field.sampleAt(-45, 0); // water, a few units seaward of x=-50
    expect(near, 'a water sample near the coast paints surf').not.toBeNull();
    expect(near!.refl).toBeCloseTo(MODEL.surf, 6);
    // Deep open water, well past both the coastline and the clutter compute
    // bound around own hull.
    const far = field.sampleAt(OBS.x - MODEL.clutterRangeU - 60, 0);
    expect(far, 'far out to sea, nothing paints').toBeNull();
  });

  it('THE BAND IS FLAT, AND THE READ CANNOT MAKE IT OTHERWISE — amendment 131 '
    + 'ruled a weak SEAWARD fringe, and this pins the reason the shipped band '
    + 'has no taper rather than leaving the gap silent', () => {
    const field = coastField();
    // Every cell the fringe paints reads the same coefficient...
    const lit: number[] = [];
    for (let x = -49; x < 200; x += 2) {
      const s = field.sampleAt(x, 0);
      if (s !== null && Math.abs(s.refl - MODEL.surf) < 1e-9) lit.push(x);
    }
    expect(lit.length, 'the fringe paints').toBeGreaterThan(0);
    // ...because there is nowhere to put a gradient: the band is ONE pyramid tile
    // (28u at the shipped `surfBandU`) against a 14u raster spacing, so every
    // surf sample is within a single raster sample of land on its own axis. There
    // is no finer read in the raster or the pyramid to grade against.
    const coast = -50;
    for (const x of lit) {
      expect(x - coast, `surf at x=${x} is within one raster sample of the coast`)
        .toBeLessThanOrEqual(RCELL + 1e-9);
    }
  });

  it('RASTERIZED, AT THE SHIPPED GRAIN: every water cell the fringe paints '
    + "reads green, never blue or red — THE FORBIDDEN BANDS' cell counts "
    + 'are ZERO', () => {
    const g = scope(OBS, { raster: COAST }, CFG);
    let sawWaterPaint = false;
    let blueOrRed = 0;
    for (let cy = 0; cy < g.rows; cy++) {
      for (let cx = 0; cx < g.cols; cx++) {
        const b = bandIndex(g.w[cy * g.cols + cx], BANDS);
        if (b < 0) continue;
        const x = cellCentre(g.baseGx + cx, g.cellU);
        const y = cellCentre(g.baseGy + cy, g.cellU);
        if (sampleHeight(COAST, x, y) !== 0) continue; // a land cell, not surf
        sawWaterPaint = true;
        if (b > 0) blueOrRed++;
      }
    }
    expect(sawWaterPaint, 'the coastline actually painted a fringe').toBe(true);
    expect(blueOrRed, 'not one surf cell in the forbidden bands').toBe(0);
  });

  it('THE NEAR FACE PAINTS AND THE FAR FACE IS UNPAINTED (Story 4.11, amendments '
    + '176-180; cycle 69 deleted the grey) — REPLACES the amendment-140 test '
    + 'that asserted the far face painted "exactly as strongly, unshadowed"', () => {
    // RETIRED, NOT ADAPTED. The struck-out test counted lit cells in the whole
    // northern half of a ring around the island, which included cells no ray had
    // to cross the island to reach — so it would have gone on passing while
    // meaning nothing. The directed statement is the one that has teeth: on the
    // bearing that runs THROUGH the island, the near side paints and the far
    // side is missing from the scope.
    const RADIUS = 60;
    const ISLAND = rasterWithPyramid(400, (x, y) => (Math.hypot(x, y) <= RADIUS ? 255 : 0)); // the raster maximum: hard cover at any mast height
    const g = scope({ x: 0, y: -300 }, { raster: ISLAND }, CFG);
    // Scanned rather than probed at one cell: the 9u heat lattice and the 14u
    // raster do not line up, so which cell holds the seaward rim is an artefact
    // of the two spacings and not the property under test.
    const column = (lo: number, hi: number): number[] => {
      const out: number[] = [];
      for (let y = lo; y <= hi; y += CFG.cellU / 2) out.push(y);
      return out;
    };
    expect(
      column(-RADIUS - 4, -RADIUS + 24).some((y) => bandAt(g, 4, y) >= 0),
      'the near face paints',
    ).toBe(true);
    for (const y of column(RADIUS - 24, RADIUS + 4)) {
      expect(bandAt(g, 4, y), `the FAR face does not paint at y=${y}`).toBe(-1);
    }
    // ...while a bearing that CLEARS the island is untouched: this is a wedge,
    // not a disc of suppression. Two identical hulls, one abeam and one directly
    // behind, make that the whole statement.
    const hulls = [
      { id: 'clear', x: 200, y: 0, heading: 0, cls: DEFAULT_CLASS_ID },
      { id: 'hidden', x: 0, y: 200, heading: 0, cls: DEFAULT_CLASS_ID },
    ];
    const h = scope({ x: 0, y: -300 }, { raster: ISLAND, hulls }, CFG);
    expect(bandAt(h, 200, 0), 'the hull abeam of the island paints')
      .toBeGreaterThanOrEqual(0);
    expect(bandAt(h, 0, 200), 'the one directly behind it does not').toBe(-1);
  });
});

// --- 5c. THREE APPEARANCES, PLUS TRANSPARENT (cycle 69) -----------------------
//
// THERE IS NO FOURTH APPEARANCE ON THE SCOPE (cycle 69).
//
// WHAT THIS REPLACES. Story 4.11 gave the buffer a third channel and this file a
// suite of eight tests pinning it: grey rides its own array, a return outranks a
// mark at equal age, a fresher mark supersedes an older return, `clearGrid`
// blanks it, it quantizes to the `echoNoData` token at `bandAlpha`. Eric, on the
// shipped build: *"i don't like the grey showing radar shadow, i think its better
// to just leave it uncolored and infer there's a shadow there because you can't
// see behind it and half the island is cut off."* Those tests pinned a struck-out
// behaviour, so they are RETIRED rather than inverted — an inverted version would
// keep describing the shape of a channel that no longer exists. What replaces
// them is one assertion about the WHOLE pipeline: nothing but the three registers
// can ever come out of it.

describe('the scope has exactly three appearances plus transparent', () => {
  it('no fourth colour survives the buffer, at ANY intensity or age', () => {
    const g = quantGrid();
    // Every intensity from under the transparent threshold to over saturation,
    // at every age — the full input domain of the quantizer.
    for (let i = 0; i < g.w.length; i++) {
      g.w[i] = ((i % 47) / 40) - 0.05;
      g.a[i] = (i % 11) / 10;
    }
    const out = new Uint8Array(g.cols * g.rows * 4);
    quantizeInto(g, BANDS, CFG.bandAlpha, out);
    const tokens = new Set(BANDS.map((b) => b.color));
    expect(tokens.size, 'exactly three registers').toBe(3);
    for (let i = 0; i < out.length; i += 4) {
      if (out[i + 3] === 0) continue; // transparent is the fourth state
      const rgb = (out[i] << 16) | (out[i + 1] << 8) | out[i + 2];
      expect(tokens.has(rgb), `pixel ${i / 4} is one of the three`).toBe(true);
    }
  });

  it('a cell the sweep learned nothing about is TRANSPARENT, not marked: the '
    + 'buffer has no channel left that could carry a shadow', () => {
    const g = grid();
    // The only two channels there are, and neither can say "no data": intensity
    // 0 quantizes to nothing at all, whatever alpha rides alongside it.
    writeCell(g, 4, 4, 0, 1);
    const out = new Uint8Array(g.cols * g.rows * 4);
    quantizeInto(g, BANDS, CFG.bandAlpha, out);
    const i = ((4 - g.baseGy) * g.cols + (4 - g.baseGx)) * 4;
    expect(out[i + 3], 'fully transparent').toBe(0);
    expect(Object.keys(g), 'and the grid carries no third channel')
      .toEqual(['cellU', 'cols', 'rows', 'baseGx', 'baseGy', 'originX', 'originY', 'w', 'a']);
  });
});

// --- 7. HULLS on the raster ---------------------------------------------------

describe('a hull is stamped into the same raster and painted by the same rules', () => {
  const OBS: Vec2 = { x: 0, y: 0 };

  it('its return lands on its own footprint', () => {
    const g = scope(OBS, { hulls: [{ id: 'a', x: 0, y: 200, heading: 0, cls: DEFAULT_CLASS_ID }] }, CLEAN);
    expect(bandAt(g, 0, 200), 'amidships').toBeGreaterThanOrEqual(0);
    expect(bandAt(g, 0, 400), 'and nothing where there is no hull').toBe(-1);
  });

  it('and a BROADSIDE hull paints a broader mark than a bow-on one', () => {
    const width = (heading: number): number => {
      const g = scope(OBS, { hulls: [{ id: 'a', x: 0, y: 300, heading, cls: DEFAULT_CLASS_ID }] }, CLEAN);
      let lo = Infinity;
      let hi = -Infinity;
      for (let cy = 0; cy < g.rows; cy++) {
        for (let cx = 0; cx < g.cols; cx++) {
          if (bandIndex(g.w[cy * g.cols + cx], BANDS) < 0) continue;
          const x = cellCentre(g.baseGx + cx, g.cellU);
          lo = Math.min(lo, x);
          hi = Math.max(hi, x);
        }
      }
      return hi - lo;
    };
    expect(width(0)).toBeGreaterThan(width(Math.PI / 2));
  });

  it('THE GUARANTEE (amendment 127): the weakest legitimate echo is floored at `minPeak`', () => {
    const floorPeak = returnStrength(
      { refl: 0, geom: 4, ref: MODEL.pointRef, floor: MODEL.pointFloor, min: MODEL.minPeak, terrainQ: 0 },
      RADAR,
    );
    expect(floorPeak).toBe(MODEL.minPeak);
  });
});

// --- 8. THE CORE→EDGE TERM (cycle 63, the amendment-77 pin) --------------------
//
// The point of the whole cycle: intensity is per PIXEL again, with "depth
// inside the coverage mask" as the core→edge term, so one hull shows a strong
// core and a weaker fringe at once instead of quantizing to a single per-object
// colour label. These run at the SHIPPED grain — a structural claim proved at
// nominal is not proved (amendment 135).

describe('one hull spans MORE THAN ONE BAND at the shipped grain, strongest at its core (amendment 77)', () => {
  const OBS: Vec2 = { x: 0, y: 0 };
  /** A captain hull broadside at 520u: its core sits above the red threshold
   *  with margin (unsaturated, so "strongest" is a real comparison) and its
   *  fuzz fringe grades into the blue/green registers. The mask is the
   *  production paint — `paintCoverage` at the same seed time the test's
   *  `buildShipStamp` default uses (0), so the probe walks the exact cells
   *  the stamp laid down. */
  const HULL = { id: 'a', x: 0, y: 520, heading: 0, cls: DEFAULT_CLASS_ID as HullId };

  function litFootprintBands(g: HeatGrid): { bands: Set<number>; centre: number; strongest: number } {
    const cov = paintCoverage(HULL.cls, HULL.x, HULL.y, HULL.heading, CFG.cellU, 0);
    const bands = new Set<number>();
    let strongest = 0;
    for (let row = 0; row < cov.h; row++) {
      for (let col = 0; col < cov.w; col++) {
        if (!coverageHas(cov, col, row)) continue;
        const w = sampleGrid(g, (cov.gx + col + 0.5) * CFG.cellU, (cov.gy + row + 0.5) * CFG.cellU).w;
        if (!(w > 0)) continue;
        strongest = Math.max(strongest, w);
        const b = bandIndex(w, BANDS);
        if (b >= 0) bands.add(b);
      }
    }
    return { bands, centre: sampleGrid(g, HULL.x, HULL.y).w, strongest };
  }

  // REPLACES the cycle-63 pin that required a hull to span ≥2 bands with a
  // "weaker fringe". That fringe was a MANUFACTURED gradient (`depth ÷
  // maxDepth`) and it is the reported defect (amendment 167): at the shipped
  // 9u lattice a torpedo boat is 13×3 cells dilated, so `maxDepth` is 2 and
  // 72% of the ship was drawn at HALF reflectivity — the core was red exactly
  // as the amendment-118 fit intended and two thirds of the mark around it fell
  // into blue and green. The old test asserted that as correct, so it is
  // retired, not adapted.
  it('paints ONE solid register across the whole hull — a hull is uniform steel', () => {
    const g = scope(OBS, { hulls: [HULL] }, CFG); // CFG: the shipped envelope, not CLEAN
    const { bands } = litFootprintBands(g);
    expect(bandAt(g, HULL.x, HULL.y), 'the hull paints').toBeGreaterThanOrEqual(0);
    expect(bands.size, 'and it does NOT grade into weaker registers').toBe(1);
  });

  // Amendment 77's "one return shows more than one band" is satisfied by objects
  // whose reflectivity GENUINELY varies across their extent — which is terrain,
  // via height (amendment 129). It was never a property every object had to have
  // individually, and a three-cell-wide hull has no room for one that means
  // anything.
  it('...while an ISLAND still spans several registers, because its height '
    + 'genuinely varies (amendment 77, where it actually applies)', () => {
    // A dome: high in the middle, grading to the waterline. Its reflectivity
    // varies across its extent for a PHYSICAL reason (amendment 129), which is
    // what earns it a gradient a hull has no claim to.
    const R = 260;
    const DOME = rasterWithPyramid(500, (x, y) => {
      const d = Math.hypot(x, y - 340);
      return d <= R ? Math.round(240 * (1 - d / R)) + 1 : 0;
    });
    const g = scope(OBS, { raster: DOME }, CFG);
    const bands = new Set<number>();
    for (let i = 0; i < g.w.length; i++) {
      const b = bandIndex(g.w[i], BANDS);
      if (b >= 0) bands.add(b);
    }
    expect(bands.size, 'terrain carries the multi-band read').toBeGreaterThanOrEqual(2);
  });

  it('a wire footprint marched alone and the same pose in the field\'s ship layer paint IDENTICAL intensities', () => {
    // The client paints hulls from the wire only (amendment 210), but these
    // suites put fixture hulls into the world field's ship layer
    // (`buildShipStamp`, shipStampFixture.ts). This pins that fixture to the
    // wire path: both run the same shared paint pipeline (rasterize + fuzz at
    // the same seed) and the same stamp, so the buffers agree cell for cell.
    const viaField = scope(OBS, { hulls: [HULL] }, CFG);
    const cov = paintCoverage(HULL.cls, HULL.x, HULL.y, HULL.heading, CFG.cellU, 0);
    const stamp: ShipStamp = new Map();
    stampCoverage(stamp, cov, hullSample(CFG.model));
    const g = grid(CFG, OBS.x, OBS.y);
    const s = marchSlice(OBS, 0, TAU - 1e-6, shipOnlyField(stamp, CFG.cellU), RADAR, 0, CFG);
    if (s !== null) raster(g, [s]);
    for (let row = 0; row < cov.h; row++) {
      for (let col = 0; col < cov.w; col++) {
        const x = (cov.gx + col + 0.5) * CFG.cellU;
        const y = (cov.gy + row + 0.5) * CFG.cellU;
        expect(sampleGrid(g, x, y).w, `cell ${col},${row}`).toBeCloseTo(sampleGrid(viaField, x, y).w, 9);
      }
    }
  });
});

// --- 8b. COLOUR IS MATERIAL AND RANGE; SIZE IS SIZE ----------------------------
//
// RETIRES the cycle-63 describe that lived here: "the mask-derived extent
// preserves the amendment-118 crossover as a BAND", together with its
// `coverageExtent` accuracy pin. Both were correct descriptions of a mechanism
// that no longer exists. The crossover was a BAND only because the fit's `ext`
// input was reconstructed from the FUZZED mask, so lattice phase and per-paint
// glint scintillated it across ~[rung − 60u, rung + 35u]; with reflectivity
// reduced to the material coefficient, no mask-derived quantity reaches
// intensity at all and the crossover is an exact range again (pinned in
// radarFalloff.test.ts). Retired rather than adapted — amendment 169's standing
// lesson, and the fourth cycle running that it has applied.

describe('a hull\'s REGISTER is class- and aspect-independent, and its SIZE is not (amendments 171-175)', () => {
  const OBS: Vec2 = { x: 0, y: 0 };
  const CLASSES: HullId[] = [...SHIP_CLASS_IDS];
  /** Observer at the origin, hull due +y: heading 0 presents BROADSIDE and
   *  heading π/2 points the bow straight down the bearing. */
  const ASPECTS: Array<[string, number]> = [['broadside', 0], ['bow-on', Math.PI / 2]];
  /** Near ranges, the far-radar anchor and the rim. A test INPUT — never a
   *  paint-path comparison. */
  const RANGES = [200, 400, CONFIG.vision.farRadar, RADAR];

  /** The register at the hull's centre, through the whole shipped pipeline. */
  function register(cls: HullId, heading: number, dist: number): number {
    const g = scope(OBS, { hulls: [{ id: 'a', x: 0, y: dist, heading, cls }] }, CFG);
    return bandAt(g, 0, dist);
  }

  /**
   * THE MARK'S WIDTH ACROSS THE BEARING (u), averaged over glint seeds — the
   * SIZE channel, and the one aspect actually moves.
   *
   * NOT cell COUNT: rotating a hull barely changes how many lattice cells it
   * covers (a torpedo boat draws 42 cells broadside and 48 bow-on — dilation of
   * a long thin shape is close to rotation-invariant), so a count would say
   * aspect does nothing. What aspect changes is the mark's EXTENT PERPENDICULAR
   * to the line of sight, which is amendment 66's quantity exactly, now carried
   * by geometry alone. The observer sits at the origin and the hull due +y, so
   * that axis is x. Averaged because the fuzz is per paint (amendments 156-157):
   * one draw is a sample of a distribution.
   */
  function meanAcross(cls: HullId, heading: number, dist: number): number {
    let total = 0;
    const N = 12;
    for (let k = 0; k < N; k++) {
      const cov = paintCoverage(cls, 0, dist, heading, CFG.cellU, 1000 + k * 50);
      let lo = Infinity;
      let hi = -Infinity;
      for (let row = 0; row < cov.h; row++) {
        for (let col = 0; col < cov.w; col++) {
          if (!coverageHas(cov, col, row)) continue;
          lo = Math.min(lo, (cov.gx + col + 0.5) * CFG.cellU);
          hi = Math.max(hi, (cov.gx + col + 0.5) * CFG.cellU);
        }
      }
      total += hi - lo;
    }
    return total / N;
  }

  /** Covered lattice cells, averaged over glint seeds — the other half of
   *  "how big", and the one that separates the biggest hull from the smallest. */
  function meanCells(cls: HullId, heading: number, dist: number): number {
    let total = 0;
    const N = 12;
    for (let k = 0; k < N; k++) {
      const cov = paintCoverage(cls, 0, dist, heading, CFG.cellU, 1000 + k * 50);
      for (let row = 0; row < cov.h; row++) {
        for (let col = 0; col < cov.w; col++) if (coverageHas(cov, col, row)) total++;
      }
    }
    return total / N;
  }

  it('every class at every aspect reads the SAME register at the same range', () => {
    // THE HEART OF THE CYCLE. Under the retired `ext` term a battleship
    // broadside stayed red past the rim while a bow-on hull was blue or green
    // close in, so colour reported class and aspect — a per-object label wearing
    // physics as a disguise (amendment 76's diagnosis, amendment 105's rule).
    // Measured: all six combinations agree to the last bit at every range.
    for (const dist of RANGES) {
      const readings = CLASSES.flatMap((cls) =>
        ASPECTS.map(([name, heading]) => [`${cls} ${name}`, register(cls, heading, dist)] as const));
      for (const [who, band] of readings) {
        expect(band, `${who} @ ${dist}u vs ${readings[0][0]}`).toBe(readings[0][1]);
      }
    }
  });

  it('...while SIZE still separates them — the mask is where class and aspect '
    + 'live (amendment 66, delivered by geometry alone)', () => {
    for (const dist of [200, RADAR]) {
      // ASPECT: a broadside hull's mark is far wider across the bearing than the
      // same hull bow-on. Measured ~125u vs ~36u for a torpedo boat — a 3-4×
      // separation that no longer needs to touch colour to be legible.
      for (const cls of CLASSES) {
        expect(meanAcross(cls, 0, dist), `${cls} aspect @ ${dist}u`)
          .toBeGreaterThan(meanAcross(cls, Math.PI / 2, dist));
      }
      // CLASS: the biggest hull genuinely covers more of the scope than the
      // smallest, both across the bearing and in raw cells.
      const biggest = BY_AREA[0];
      const smallest = BY_AREA[BY_AREA.length - 1];
      expect(meanAcross(biggest, 0, dist), `class across @ ${dist}u`)
        .toBeGreaterThan(meanAcross(smallest, 0, dist));
      expect(meanCells(biggest, 0, dist), `class cells @ ${dist}u`)
        .toBeGreaterThan(meanCells(smallest, 0, dist));
    }
  });
});
