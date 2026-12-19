// THE HIT CHANCE (Story 11.9, Eric 2026-11-16, rulings R1–R4): the chance
// that ONE main-battery shell lands inside the target's outline, as the bot
// can know it before it clicks.
//
// WHAT IS COUNTED (R2): two independent errors around the bot's LEAD point —
//   - its competence WOBBLE: tacticKit `scatterOffset`'s uniform disc, radius
//     `CONFIG.bots.gunAimScatterU × range / aimScatterRefU`;
//   - the REAL DISPERSION: shared `dispersedPoint`'s truncated bell on the
//     `dispersionAxes(range)` ellipse, its long axis on the line of fire.
// The target's outline sits at the lead point. The held, already-drawn offset
// is NOT used: the bot knows its skill, not its own error. Range is the held
// aim distance from the hull centre (orchestrator ruling).
//
// THE TARGET (R3, amended 2026-11-16): a contact with a known class AND
// heading is its real hull silhouette at its heading; a known class with no
// heading (a remembered class on a radar paint) is THAT hull SIDE-ON; only a
// contact with no class is judged SIDE-ON as the hull with the smallest
// silhouette area of SHIP_CLASS_IDS (the blip model — the hard case). The
// main-battery band (ai/doctrine.ts) reads the same model, so the band and
// the fire check never disagree on the target.
//
// THE QUADRATURE. A fixed Kronecker lattice of LATTICE_N points in the 4-D
// unit cube (the generalized golden-ratio R4 sequence — deterministic, no
// rng) pushed through the SAME inverse laws the samplers use: the wobble's
// radius √u and uniform angle (scatterOffset), the dispersion's shared
// `bellRadius(u, sigmas)` and uniform angle (dispersedPoint). Every point
// carries equal weight; the chance is the share of landings inside the
// outline. Above the dispersion floor every landing offset is range × a fixed
// vector, so for an outline star-shaped about its centre the chance is
// exactly non-increasing in range (the tests check it per class).
//
// SYMMETRY. Both error laws are invariant under a reflection across the line
// of fire and under a half turn, so the chance depends only on the target's
// aspect folded into [0°, 90°] (0 = end-on, 90 = side-on).
//
// COST. Memoized by (dials, model, aspect bucket, range bucket): a bot's
// per-tick question is a Map lookup once its cell has been met. Pure apart
// from the module-level memo (a cache of a pure function). Server-only: the
// transcendentals here never touch a client. No `world.js`.

import {
  CONFIG,
  SHIP_CLASS_IDS,
  bellRadius,
  dispersionAxes,
  hmToU,
  hullSilhouette,
  polygonArea,
  transformPolygon,
  type DispersionCfg,
  type HullId,
  type Vec2,
} from '@salvo/shared';

/** The dials the chance reads (CONFIG's, unless a caller passes its own). */
export interface HitChanceCfg {
  dispersion: DispersionCfg;
  /** u — the guns' wobble disc radius at `aimScatterRefU`. */
  gunAimScatterU: number;
  /** u — the range the wobble is quoted at. */
  aimScatterRefU: number;
}

/** The live dials (read at the call, so a harness arm moves them). */
export function liveHitChanceCfg(): HitChanceCfg {
  return {
    dispersion: CONFIG.dispersion,
    gunAimScatterU: CONFIG.bots.gunAimScatterU,
    aimScatterRefU: CONFIG.bots.aimScatterRefU,
  };
}

/** Lattice points (equal weights). */
const LATTICE_N = 4096;
/** u — the range bucket of the memo (2 hm). */
export const RANGE_BUCKET_U = hmToU(2);
/** rad — the aspect bucket of the memo (5°). */
const ASPECT_BUCKET = (5 * Math.PI) / 180;
/** rad — side-on: the hull's long axis across the line of fire. */
export const SIDE_ON = Math.PI / 2;

/** The R4 Kronecker steps: 1/φ₄^i, φ₄ the positive root of x⁵ = x + 1. */
function kroneckerSteps(dims: number): number[] {
  let g = 2;
  for (let i = 0; i < 64; i += 1) g = Math.pow(1 + g, 1 / (dims + 1));
  return Array.from({ length: dims }, (_, i) => 1 / Math.pow(g, i + 1));
}

/** The lattice in [0,1)^4, column-wise. */
const UNIT = ((): Float64Array[] => {
  const steps = kroneckerSteps(4);
  const cols = steps.map(() => new Float64Array(LATTICE_N));
  for (let n = 0; n < LATTICE_N; n += 1) {
    for (let d = 0; d < 4; d += 1) {
      const v = 0.5 + (n + 1) * steps[d];
      cols[d][n] = v - Math.floor(v);
    }
  }
  return cols;
})();

/** The unit wobble (√u radius, uniform angle) and the unit dispersion
 *  (bell radius, uniform angle; x along the line of fire, y across). */
interface Lattice {
  wx: Float64Array;
  wy: Float64Array;
  dx: Float64Array;
  dy: Float64Array;
}

const TAU = 2 * Math.PI;

/** Unit wobble — tacticKit scatterOffset's law. Fixed. */
const WOBBLE = ((): Pick<Lattice, 'wx' | 'wy'> => {
  const wx = new Float64Array(LATTICE_N);
  const wy = new Float64Array(LATTICE_N);
  for (let n = 0; n < LATTICE_N; n += 1) {
    const r = Math.sqrt(UNIT[0][n]);
    const a = TAU * UNIT[1][n];
    wx[n] = Math.cos(a) * r;
    wy[n] = Math.sin(a) * r;
  }
  return { wx, wy };
})();

/** Unit dispersion per `sigmas` (dispersedPoint's law via the shared bellRadius). */
const BELL_BY_SIGMAS = new Map<number, Lattice>();

function latticeFor(sigmas: number): Lattice {
  const hit = BELL_BY_SIGMAS.get(sigmas);
  if (hit !== undefined) return hit;
  const dx = new Float64Array(LATTICE_N);
  const dy = new Float64Array(LATTICE_N);
  for (let n = 0; n < LATTICE_N; n += 1) {
    const r = bellRadius(UNIT[2][n], sigmas);
    const a = TAU * UNIT[3][n];
    dx[n] = r * Math.cos(a);
    dy[n] = r * Math.sin(a);
  }
  const out = { ...WOBBLE, dx, dy };
  BELL_BY_SIGMAS.set(sigmas, out);
  return out;
}

/** The outline's bounding box (a cheap reject before the polygon test). */
function boxOf(poly: readonly Vec2[]): [number, number, number, number] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of poly) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return [x0, y0, x1, y1];
}

/** Reused edge columns of the outline under test (`shareInside`): vertex i's
 *  x / y and its PREVIOUS vertex's (the edge the crossing test walks). */
let edgeAx = new Float64Array(64);
let edgeAy = new Float64Array(64);
let edgeBx = new Float64Array(64);
let edgeBy = new Float64Array(64);

/** Load `poly`'s edges into the columns, in `pointInPolygon`'s own order
 *  (edge i runs from vertex i back to vertex i − 1, the last for i = 0). */
function loadEdges(poly: readonly Vec2[]): number {
  const n = poly.length;
  if (n > edgeAx.length) {
    edgeAx = new Float64Array(n);
    edgeAy = new Float64Array(n);
    edgeBx = new Float64Array(n);
    edgeBy = new Float64Array(n);
  }
  for (let i = 0, j = n - 1; i < n; j = i++) {
    edgeAx[i] = poly[i].x;
    edgeAy[i] = poly[i].y;
    edgeBx[i] = poly[j].x;
    edgeBy[i] = poly[j].y;
  }
  return n;
}

/** The shared `pointInPolygon` crossing test over the loaded edge columns —
 *  the SAME comparisons and the same arithmetic per edge, in the same order,
 *  so it answers exactly as the shared function does for every point. */
function insideEdges(px: number, py: number, n: number): boolean {
  let inside = false;
  for (let i = 0; i < n; i += 1) {
    const ay = edgeAy[i];
    const by = edgeBy[i];
    if (ay > py === by > py) continue;
    const ax = edgeAx[i];
    if (px < ((edgeBx[i] - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** Is (`px`, `py`) inside `poly`, by the edge-column path `shareInside`
 *  runs? Exported for its equivalence test against the shared
 *  `pointInPolygon` — nothing else calls it. */
export function outlineHolds(poly: readonly Vec2[], px: number, py: number): boolean {
  return insideEdges(px, py, loadEdges(poly));
}

/** The landing share inside `poly` (fire frame) for the given error sizes. */
function shareInside(poly: readonly Vec2[], lat: Lattice, along: number, across: number, wobble: number): number {
  const [x0, y0, x1, y1] = boxOf(poly);
  const n = loadEdges(poly);
  const { dx, dy, wx, wy } = lat;
  let inside = 0;
  for (let k = 0; k < LATTICE_N; k += 1) {
    const px = along * dx[k] + wobble * wx[k];
    const py = across * dy[k] + wobble * wy[k];
    if (px < x0 || px > x1 || py < y0 || py > y1) continue;
    if (insideEdges(px, py, n)) inside += 1;
  }
  return inside / LATTICE_N;
}

/**
 * THE CHANCE, unmemoized: one shell at `rangeU` against a hull whose LOCAL
 * outline (bow at +x, centred) is `outline`, its heading `aspectRad` relative
 * to the line of fire (0 = end-on, π/2 = side-on). In [0, 1]; a non-finite
 * or negative range, a non-finite aspect or a degenerate outline reads 0.
 */
export function hitChance(rangeU: number, outline: readonly Vec2[], aspectRad: number, cfg: HitChanceCfg = liveHitChanceCfg()): number {
  if (!Number.isFinite(rangeU) || rangeU < 0 || !Number.isFinite(aspectRad) || outline.length < 3) return 0;
  const { alongU, acrossU } = dispersionAxes(rangeU, cfg.dispersion);
  const wobble = (cfg.gunAimScatterU * rangeU) / cfg.aimScatterRefU;
  if (!Number.isFinite(wobble) || wobble < 0) return 0;
  const poly = transformPolygon(outline, 0, 0, aspectRad);
  const share = shareInside(poly, latticeFor(cfg.dispersion.sigmas), alongU, acrossU, wobble);
  return Number.isFinite(share) ? share : 0;
}

/** The R3 blip model: the hull with the smallest silhouette area. */
export const BLIP_CLASS: HullId = SHIP_CLASS_IDS.reduce((best, id) =>
  Math.abs(polygonArea(hullSilhouette(id))) < Math.abs(polygonArea(hullSilhouette(best))) ? id : best,
);

/** An aspect folded into [0, π/2] (the two symmetries in the header). */
export function foldAspect(rel: number): number {
  const a = ((rel % Math.PI) + Math.PI) % Math.PI;
  return a > Math.PI / 2 ? Math.PI - a : a;
}

/** One dial set's memos (a harness arm gets its own): the six dial VALUES
 *  that identify it, the chance memo, and the bar-range memo — by hull model,
 *  then bar, then range. */
interface DialMemos {
  readonly dials: readonly number[];
  readonly chance: Map<number, number>;
  readonly bar: Map<HullId, Map<number, Map<number, number>>>;
}

/** Every dial set seen, in first-seen order (a handful: the live dials and
 *  one per bot tier). Found by comparing the six values — no key is built. */
const DIAL_MEMOS: DialMemos[] = [];

/** Do `m`'s dials equal `cfg`'s six values? (`Object.is`, so a set is its
 *  own match whatever its values.) */
function sameDials(m: DialMemos, cfg: HitChanceCfg): boolean {
  const d = cfg.dispersion;
  const v = m.dials;
  return Object.is(v[0], d.alongFrac) && Object.is(v[1], d.acrossFrac) && Object.is(v[2], d.floorU)
    && Object.is(v[3], d.sigmas) && Object.is(v[4], cfg.gunAimScatterU) && Object.is(v[5], cfg.aimScatterRefU);
}

/** The memos of `cfg`'s dial set (keyed on its VALUES, never the object). */
function memosOf(cfg: HitChanceCfg): DialMemos {
  for (const m of DIAL_MEMOS) if (sameDials(m, cfg)) return m;
  const d = cfg.dispersion;
  const made: DialMemos = {
    dials: [d.alongFrac, d.acrossFrac, d.floorU, d.sigmas, cfg.gunAimScatterU, cfg.aimScatterRefU],
    chance: new Map(),
    bar: new Map(),
  };
  DIAL_MEMOS.push(made);
  return made;
}

/** `map`'s entry for `key`, made empty on first ask. */
function entryOf<K, IK, IV>(map: Map<K, Map<IK, IV>>, key: K): Map<IK, IV> {
  let m = map.get(key);
  if (m === undefined) {
    m = new Map();
    map.set(key, m);
  }
  return m;
}

/** A hull class for the memo, or the blip model for none. */
function modelOf(cls: HullId | null): HullId {
  return cls ?? BLIP_CLASS;
}

/**
 * THE CHANCE for a hull CLASS (null = the R3 blip model, side-on whatever the
 * aspect given), memoized on the nearest 2 hm range bucket and 5° aspect
 * bucket — the value IS the chance at the bucket's centre point.
 */
export function classHitChance(cls: HullId | null, rangeU: number, aspectRad: number, cfg: HitChanceCfg = liveHitChanceCfg()): number {
  if (!Number.isFinite(rangeU) || rangeU < 0 || !Number.isFinite(aspectRad)) return 0;
  const model = modelOf(cls);
  const aspectK = Math.round(foldAspect(cls === null ? SIDE_ON : aspectRad) / ASPECT_BUCKET);
  const rangeK = Math.round(rangeU / RANGE_BUCKET_U);
  const key = (SHIP_CLASS_IDS.indexOf(model) * 64 + aspectK) * 1e6 + rangeK;
  const memo = memosOf(cfg).chance;
  const hit = memo.get(key);
  if (hit !== undefined) return hit;
  const chance = hitChance(rangeK * RANGE_BUCKET_U, hullSilhouette(model), aspectK * ASPECT_BUCKET, cfg);
  memo.set(key, chance);
  return chance;
}

/** What a bot knows of its target, for the chance. */
export interface TargetModel {
  cls: HullId | null;
  heading: number | null;
}

/**
 * THE CHANCE OF A SHOT the bot is about to click: `t`'s class at its heading
 * relative to the line of fire `fireBearing` (rad, the UNWOBBLED lead
 * bearing); a known class with no heading (a remembered class on a radar
 * paint) is THAT hull side-on; no class is the blip model side-on (R3 as
 * amended 2026-11-16 — the band reads the same model). `rangeU` is the held
 * aim distance.
 */
export function shotHitChance(t: TargetModel, fireBearing: number, rangeU: number, cfg: HitChanceCfg = liveHitChanceCfg()): number {
  if (t.cls === null || t.heading === null) return classHitChance(t.cls, rangeU, SIDE_ON, cfg);
  return classHitChance(t.cls, rangeU, t.heading - fireBearing, cfg);
}

/** The largest bucket index k ≤ kMax whose side-on chance clears `bar`, by
 *  bisection (the chance is non-increasing in range — header); −1 = none. */
function lastClearing(cls: HullId | null, kMax: number, bar: number, cfg: HitChanceCfg): number {
  const clears = (k: number): boolean => classHitChance(cls, k * RANGE_BUCKET_U, SIDE_ON, cfg) >= bar;
  if (!clears(0)) return -1;
  let lo = 0;
  let hi = kMax + 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (clears(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * u — THE BAR RANGE (R4): the largest range ≤ `rangeU` at which a SIDE-ON
 * hull of class `cls` (null = the R3 blip model) still clears `bar` — `rangeU`
 * itself when the chance there clears it, else the last 2 hm bucket that
 * does; 0 when not even point blank does (the bar is unreachable). Memoized.
 */
export function barRangeU(cls: HullId | null, rangeU: number, bar: number = CONFIG.bots.hitBar, cfg: HitChanceCfg = liveHitChanceCfg()): number {
  if (!Number.isFinite(rangeU) || rangeU <= 0 || !Number.isFinite(bar)) return 0;
  const memo = entryOf(entryOf(memosOf(cfg).bar, modelOf(cls)), bar);
  const hit = memo.get(rangeU);
  if (hit !== undefined) return hit;
  let out: number;
  if (classHitChance(cls, rangeU, SIDE_ON, cfg) >= bar) out = rangeU;
  else {
    const k = lastClearing(cls, Math.floor(rangeU / RANGE_BUCKET_U), bar, cfg);
    out = k < 0 ? 0 : Math.min(rangeU, k * RANGE_BUCKET_U);
  }
  memo.set(rangeU, out);
  return out;
}
