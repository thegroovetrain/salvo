// Geometry helpers for swept-shell collision.
//   - segCircleHit: segment vs circle (islands)
//   - segSegDistance: segment vs segment closest distance (hull capsules)
//   - pointInCircle: containment test
// All operate on plain { x, y } points. Units: world units (u).

import type { Vec2 } from './vec.js';

const EPS = 1e-9;

function clamp01(v: number): number {
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

/** True iff point `p` lies within (or on) the circle of radius `r` at `center`. */
export function pointInCircle(p: Vec2, center: Vec2, r: number): boolean {
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return dx * dx + dy * dy <= r * r;
}

/**
 * Shortest distance from point `p` to segment a->b. Powers mine triggers
 * (distance from a static mine point to a hull's capsule axis segment): the
 * mine fires when that distance minus the capsule radius drops within the
 * trigger radius — a proximity test against the HULL, not the ship's center.
 * A degenerate segment (a == b) reduces to point-to-point.
 */
export function pointSegmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 <= EPS) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = clamp01(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2);
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/**
 * Earliest intersection of segment p0->p1 with the circle (center, r),
 * returned as the parameter t in [0, 1] (t=0 at p0, t=1 at p1), or null
 * if the segment never touches the circle. If p0 starts inside the circle,
 * returns 0 (so swept collision cannot tunnel out of an obstacle).
 */
export function segCircleHit(p0: Vec2, p1: Vec2, center: Vec2, r: number): number | null {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const fx = p0.x - center.x;
  const fy = p0.y - center.y;
  const c = fx * fx + fy * fy - r * r;
  if (c <= 0) return 0; // p0 already inside/on the circle

  const a = dx * dx + dy * dy;
  if (a <= EPS) return null; // degenerate segment (a point) outside the circle

  const b = 2 * (fx * dx + fy * dy);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;

  const t = (-b - Math.sqrt(disc)) / (2 * a); // entry root (smaller)
  if (t < 0 || t > 1) return null;
  return t;
}

/**
 * Fraction t in [0,1] where segment p0->p1 EXITS the circle (center, r): the far
 * crossing (larger quadratic root). Used to terminate a projectile at the map
 * edge when it starts inside the water disk. Returns null when the segment never
 * leaves the circle within its length (stays fully inside), when there is no
 * intersection, or for a degenerate (point) segment. Assumes p0 is at/inside the
 * circle (the map case); if p0 is outside it returns the exit of the chord when
 * one lies in range, else null.
 */
export function segCircleExit(p0: Vec2, p1: Vec2, center: Vec2, r: number): number | null {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const a = dx * dx + dy * dy;
  if (a <= EPS) return null; // degenerate segment (a point)
  const fx = p0.x - center.x;
  const fy = p0.y - center.y;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null; // no intersection at all
  const t = (-b + Math.sqrt(disc)) / (2 * a); // exit root (larger)
  if (t < 0 || t > 1) return null;
  return t;
}

/** The closest-approach answer of `closestApproach`: the two parameters and
 *  the gap vector between the closest points. One scratch, read at once by the
 *  two callers below — nothing is allocated per edge of a coastline scan. */
const APPROACH = { s: 0, t: 0, gx: 0, gy: 0 };

/** Solve the closest approach of a0->a1 and b0->b1 into APPROACH. Degenerate
 *  segments (endpoints equal) are treated as points. */
function closestApproach(a0: Vec2, a1: Vec2, b0: Vec2, b1: Vec2): typeof APPROACH {
  const d1x = a1.x - a0.x;
  const d1y = a1.y - a0.y;
  const d2x = b1.x - b0.x;
  const d2y = b1.y - b0.y;
  const rx = a0.x - b0.x;
  const ry = a0.y - b0.y;
  const a = d1x * d1x + d1y * d1y;
  const e = d2x * d2x + d2y * d2y;
  const c = d1x * rx + d1y * ry;
  const f = d2x * rx + d2y * ry;
  const out = APPROACH;
  out.s = 0;
  out.t = 0;
  if (a > EPS && e > EPS) approachParams(a, e, d1x * d2x + d1y * d2y, c, f);
  else if (e > EPS) out.t = clamp01(f / e);
  else if (a > EPS) out.s = clamp01(-c / a);
  out.gx = a0.x + d1x * out.s - (b0.x + d2x * out.t);
  out.gy = a0.y + d1y * out.s - (b0.y + d2y * out.t);
  return out;
}

/** The parameters for two real (non-degenerate) segments. */
function approachParams(a: number, e: number, b: number, c: number, f: number): void {
  const denom = a * e - b * b;
  let s = denom > EPS ? clamp01((b * f - c * e) / denom) : 0;
  let t = (b * s + f) / e;
  if (t < 0) {
    t = 0;
    s = clamp01(-c / a);
  } else if (t > 1) {
    t = 1;
    s = clamp01((b - c) / a);
  }
  APPROACH.s = s;
  APPROACH.t = t;
}

/** Closest-approach result between two segments: params + distance. */
export interface SegClosest {
  /** Closest-point parameter on segment A (a0->a1), in [0, 1]. */
  s: number;
  /** Closest-point parameter on segment B (b0->b1), in [0, 1]. */
  t: number;
  /** Distance between the closest points. */
  dist: number;
}

/**
 * Closest approach between segment a0->a1 and segment b0->b1: the parameter on
 * each segment plus the gap. `s` (the param on segment A) doubles as the swept
 * hit fraction for shell-vs-hull: a shell segment A sweeping past a hull segment
 * B hits at fraction `s` when `dist <= beam/2 + shellRadius`. Degenerate
 * segments (endpoints equal) are treated as points.
 */
export function segSegClosest(a0: Vec2, a1: Vec2, b0: Vec2, b1: Vec2): SegClosest {
  const { s, t, gx, gy } = closestApproach(a0, a1, b0, b1);
  return { s, t, dist: Math.hypot(gx, gy) };
}

/** Far past the few-ulp difference between a squared length and its Math.hypot. */
const GAP_SLACK = 1 + 1e-7;

/**
 * Exactly `segSegClosest(a0, a1, b0, b1).dist <= within`, for the edge scans
 * that ask nothing else: the square settles every gap that is clearly too
 * wide, and only a near one pays the hypot. (A NaN gap answers false.)
 */
export function segSegWithin(a0: Vec2, a1: Vec2, b0: Vec2, b1: Vec2, within: number): boolean {
  const { gx, gy } = closestApproach(a0, a1, b0, b1);
  if (gx * gx + gy * gy > within * within * GAP_SLACK + 1e-30) return false;
  return Math.hypot(gx, gy) <= within;
}

/**
 * Shortest distance between segment a0->a1 and segment b0->b1.
 * Degenerate segments (endpoints equal) are treated as points.
 * Powers segment-vs-hull-capsule tests: hit iff distance <= beam/2 + shellRadius.
 */
export function segSegDistance(a0: Vec2, a1: Vec2, b0: Vec2, b1: Vec2): number {
  return segSegClosest(a0, a1, b0, b1).dist;
}
