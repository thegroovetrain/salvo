import { describe, it, expect } from 'vitest';
import { CONFIG, HULL_IDS, hullEnvelope } from '../constants.js';
import { effectiveStats } from '../sim/stats.js';
import { MAP_RULES, generateMap, islandFromPolygon } from '../sim/map.js';
import {
  applyGroundingDamp,
  groundingSpeedFactor,
  polygonOverlapsSolid,
  resolveShipPose,
  solidEscape,
  type Pose,
  type ShipPoseResult,
} from '../sim/collision.js';
import { coastNormal, islandDistance } from '../sim/island.js';
import {
  closestPointOnPolygon,
  hullSilhouette,
  pointInPolygon,
  pointPolygonDistance,
  polygonMaxRadius,
  segPolygonHit,
  transformPolygon,
} from '../sim/silhouette.js';
import { stepShip } from '../sim/ship.js';
import { wrapAngle } from '../math/angle.js';
import { mulberry32 } from '../math/rng.js';
import type { ShipState } from '../sim/ship.js';
import type { Island } from '../types.js';
import type { Vec2 } from '../math/vec.js';

const TAU = Math.PI * 2;
const DAMP = CONFIG.ship.islandSpeedMult;
const DT = CONFIG.tick.simDtMs / 1000;
const BIG_MAP = 100000; // effectively boundless for island-only cases
// THE worst case from CONFIG: the whole gun family (gun / broadside / star
// shells) plus the torpedo — the previous max() omitted the second gun-family
// member and star shells, so a faster sibling could raise the real worst case
// without this file noticing.
const maxProjSpeed = Math.max(
  CONFIG.gun.shellSpeed,
  CONFIG.broadside.shellSpeed,
  CONFIG.starShells.shellSpeed,
  CONFIG.torpedo.speed,
);
const maxTravel = maxProjSpeed * DT;

type HullId = Parameters<typeof hullSilhouette>[0];

/** A regular-n-gon island fixture — pole lands on its centre; apothem = r·cos(π/n). */
function ngonIsland(cx: number, cy: number, r: number, n = 32): Island {
  const poly: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    poly.push({ x: cx + Math.cos((TAU * i) / n) * r, y: cy + Math.sin((TAU * i) / n) * r });
  }
  return islandFromPolygon(poly);
}

function worldPoly(ship: ShipState, hullId: HullId): Vec2[] {
  return transformPolygon(hullSilhouette(hullId), ship.x, ship.y, ship.heading);
}

/** INDEPENDENT poly-vs-poly overlap oracle (does not reuse collision.ts
 *  internals): any hull edge crossing or starting inside the island polygon,
 *  or the island wholly inside the hull. */
function hullIslandOverlap(poly: readonly Vec2[], isle: Island): boolean {
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    if (segPolygonHit(poly[j], poly[i], isle.poly, 0) !== null) return true;
  }
  return pointInPolygon(isle.poly[0], poly);
}

/** True iff the posed hull is clear of a single island polygon. */
function islandClear(poly: readonly Vec2[], isle: Island): boolean {
  return !hullIslandOverlap(poly, isle);
}

/** True iff the posed hull is clear of EVERY island. The bounding-circle skip
 *  is soundness-trivial (poly ⊆ bounding circle, hull ⊆ polyMax circle) and
 *  keeps the long map-wide drives affordable. */
function clearOfAll(ship: ShipState, hullId: HullId, isles: readonly Island[]): boolean {
  const poly = worldPoly(ship, hullId);
  const polyMax = polygonMaxRadius(hullSilhouette(hullId));
  return isles.every((i) => {
    if (Math.hypot(ship.x - i.x, ship.y - i.y) > polyMax + i.r + 10) return true;
    return islandClear(poly, i);
  });
}

/** Resolve + apply the SHARED grounding damp (exactly what world.ts /
 *  prediction.ts do — one implementation, called with the hull's rated max). */
function resolve(
  prev: Pose,
  s: ShipState,
  isles: readonly Island[],
  hullId: HullId,
  mapR = BIG_MAP,
): ShipPoseResult {
  const res = resolveShipPose(prev, s, isles, mapR, hullSilhouette(hullId));
  applyGroundingDamp(s, res, effectiveStats(hullEnvelope(hullId)).kinematics.maxSpeed);
  return res;
}

/** The speed a contact of this head-on-ness caps `hullId` at (u/s). */
function groundedCap(hullId: HullId, headOn: number): number {
  return effectiveStats(hullEnvelope(hullId)).kinematics.maxSpeed * groundingSpeedFactor(headOn);
}

/** Distance from the map centre to the FURTHEST hull vert at this pose. */
function maxVertRadius(s: ShipState, hullId: HullId): number {
  return Math.max(...worldPoly(s, hullId).map((p) => Math.hypot(p.x, p.y)));
}

/** True iff every vert of the posed hull sits inside the map circle. */
function insideMapCircle(s: ShipState, hullId: HullId, mapR: number): boolean {
  return worldPoly(s, hullId).every((p) => Math.hypot(p.x, p.y) <= mapR + 1e-6);
}

// Collision is SWEPT (sim/shell.ts tests the whole tick's travel segment against
// every obstacle), so the proof that matters: at the worst-case per-tick travel
// from CONFIG, the same primitives shell.ts uses still DETECT an obstacle the
// segment crosses even when neither endpoint is touching it (exactly what a
// point sample would miss).
describe('swept-shell no tunneling (worst case from CONFIG + MAP_RULES)', () => {
  /** The thinnest hull afloat (smallest beam) — the worst case for a hull sweep. */
  function thinnestHull(): { id: HullId; beam: number } {
    let best = { id: HULL_IDS[0], beam: hullEnvelope(HULL_IDS[0]).hull.beam };
    for (const id of HULL_IDS) {
      const beam = hullEnvelope(id).hull.beam;
      if (beam < best.beam) best = { id, beam };
    }
    return best;
  }

  it('detects the fastest projectile crossing the thinnest feature the generator can produce', () => {
    // The height-field generator's minimum local coastline feature: the
    // marching-squares corner clamp bounds it at MIN_FEATURE (~4.9u), so the
    // thinnest crossable land is a rock of that width.
    const rMin = MAP_RULES.MIN_FEATURE / 2;
    expect(maxTravel / 2).toBeGreaterThan(rMin); // both endpoints can sit outside
    const isle = ngonIsland(0, 0, rMin);
    // KNOWN LIMITATION of the radius-0 exact test (reported cross-cutting):
    // segSegClosest returns ~1e-15 float dust at a proper crossing, so
    // segPolygonHit(..., 0) — and therefore islandSegHit — can miss a genuine
    // coastline crossing. collision.ts pads its overlap tests by 1e-9 for this
    // reason; this proof uses the same pad so it pins the SWEPT geometry, not
    // the dust.
    const PAD = 1e-9;
    // Head-on through the centre.
    expect(
      segPolygonHit({ x: -maxTravel / 2, y: 0 }, { x: maxTravel / 2, y: 0 }, isle.poly, PAD),
    ).not.toBeNull();
    // The case a point sample misses: a grazing chord whose BOTH endpoints sit
    // outside the island while the middle of the travel crosses its coastline.
    const offset = rMin - 0.15; // just under the top vertex at (0, rMin)
    const g0 = { x: -maxTravel / 2, y: offset };
    const g1 = { x: maxTravel / 2, y: offset };
    expect(Math.hypot(g0.x, g0.y)).toBeGreaterThan(rMin); // start clear
    expect(Math.hypot(g1.x, g1.y)).toBeGreaterThan(rMin); // end clear
    const t = segPolygonHit(g0, g1, isle.poly, PAD);
    expect(t).not.toBeNull();
    expect(t!).toBeGreaterThan(0);
    expect(t!).toBeLessThan(1);
  });

  it('detects the fastest projectile crossing the thinnest hull broadside', () => {
    const { id, beam } = thinnestHull();
    const radius = CONFIG.gun.shellRadius;
    const poly = hullSilhouette(id);
    // Broadside at the hull's WIDEST station (max |y| vert), the crossing a
    // point sample is most likely to skip over: the projectile starts clear on
    // one side and ends clear on the other within a single tick's travel.
    const widest = poly.reduce((a, p) => (Math.abs(p.y) > Math.abs(a.y) ? p : a), poly[0]);
    const world = transformPolygon(poly, 0, 0, 0); // heading 0 → local frame
    // Demo length — the swept proof must be constructable at ANY CONFIG speed,
    // so it uses the real per-tick travel whenever that is the larger of the
    // two (a future speed retune below the hull's beam must not fail this
    // test's precondition; the sweep behavior under test is unchanged).
    const half = Math.max(maxTravel / 2, beam / 2 + radius + 1);
    const p0 = { x: widest.x, y: -half };
    const p1 = { x: widest.x, y: half };
    // Genuinely swept-only: neither endpoint is inside or within the shell's own
    // radius of the hull, yet the segment passes clean through the beam.
    for (const p of [p0, p1]) {
      expect(pointInPolygon(p, world)).toBe(false);
      expect(pointPolygonDistance(p, world)).toBeGreaterThan(radius);
    }
    const frac = segPolygonHit(p0, p1, world, radius);
    expect(frac).not.toBeNull();
    expect(frac!).toBeGreaterThan(0);
    expect(frac!).toBeLessThan(1);
  });
});

// The map edge is a WALL, not ground (Eric ruling 2026-08-06). Pre-fix this
// block asserted the opposite — `contact: true` plus a full damp on a pure
// boundary press, and a clamp at `mapRadius − polygonMaxRadius` regardless of
// heading. Both assertions are DELIBERATELY inverted here: they encoded the
// two mechanisms of the "pinned in open ocean" bug.
describe('resolveShipPose — boundary clamp (heading-aware, never grounding)', () => {
  it('leaves a ship well inside the map untouched (no contact, no damp)', () => {
    const prev: Pose = { x: 100, y: 0, heading: 0 };
    const s: ShipState = { x: 100, y: 0, heading: 0, speed: 10 };
    const res = resolve(prev, s, [], 'iowa', 900);
    expect(res.contact).toBe(false);
    expect(s).toEqual({ x: 100, y: 0, heading: 0, speed: 10 });
  });

  it('clamps a ship past the edge without reporting grounding or touching speed', () => {
    const prev: Pose = { x: 800, y: 0, heading: 0 };
    const s: ShipState = { x: 900, y: 0, heading: 0, speed: 20 };
    const res = resolve(prev, s, [], 'yamato', 900);
    expect(res.contact).toBe(false); // the edge is not ground
    expect(res.headOn).toBe(0);
    expect(s.speed).toBe(20); // and it costs no way at all
    expect(insideMapCircle(s, 'yamato', 900)).toBe(true);
  });

  it('clamps by the hull FIT at its pose, not by the bounding radius', () => {
    const local = hullSilhouette('yamato');
    const maxR = polygonMaxRadius(local); // ≈62.3 — the old heading-independent wall
    const bow = Math.max(...local.map((p) => p.x)); // reach when driving at the edge
    const beam = Math.max(...local.map((p) => Math.abs(p.y))); // reach when parallel to it
    expect(beam).toBeLessThan(maxR - 30); // the wall stood materially inside the drawn edge

    // Bow-on: the hull stops with its BOW on the boundary, not its bounding circle.
    const head: ShipState = { x: 900, y: 0, heading: 0, speed: 20 };
    resolve({ x: 800, y: 0, heading: 0 }, head, [], 'yamato', 900);
    // (A traced bow is blunt — two verts a hair either side of the centreline —
    // so the centre sits within a few 1e-5 u of `900 − bow`; the EXACT
    // contract is the farthest vert on the circle.)
    expect(Math.hypot(head.x, head.y)).toBeCloseTo(900 - bow, 3);
    expect(maxVertRadius(head, 'yamato')).toBeCloseTo(900, 6); // exactly touching

    // Parallel to the edge: it may come ~(maxR − beam) ≈ 46u closer than before,
    // and the clamp is still exact — the outboard side just kisses the circle.
    const along: ShipState = { x: 900, y: 0, heading: Math.PI / 2, speed: 20 };
    resolve({ x: 800, y: 0, heading: Math.PI / 2 }, along, [], 'yamato', 900);
    expect(Math.hypot(along.x, along.y)).toBeGreaterThan(900 - maxR + 30);
    expect(maxVertRadius(along, 'yamato')).toBeCloseTo(900, 6);
    expect(insideMapCircle(along, 'yamato', 900)).toBe(true); // still impenetrable
  });

  it('holds the edge impenetrable at every heading (sampled all round)', () => {
    for (let h = 0; h < TAU; h += TAU / 64) {
      for (const bearing of [0, 1.1, 2.7, 4.3]) {
        const s: ShipState = {
          x: Math.cos(bearing) * 5000,
          y: Math.sin(bearing) * 5000,
          heading: h,
          speed: 20,
        };
        resolve({ x: 0, y: 0, heading: h }, s, [], 'yamato', 900);
        expect(insideMapCircle(s, 'yamato', 900)).toBe(true);
      }
    }
  });
});

// --- THE OPEN-OCEAN PIN (cycle 59 regression) -------------------------------
// The investigation repro, verbatim: seed 1, battleship at (1200, 0), heading
// 0, full ahead, rudder amidships, driven onto the map edge. Pre-fix it
// settled at distFromCenter = mapRadius − 62.29 (the heading-independent
// bounding radius) doing 0.083 u/s — rudder authority 0.24 deg/s, a
// SIX-MINUTE 90° turn — with the nearest land 368u away, because the boundary
// press reported as grounding and the per-tick damp compounded every tick the
// player held throttle.
// THE HULL HERE IS THE FASTEST ONE (Iowa) since Story 10.4: these cases need a
// hull whose grounded cap (`islandSpeedMult × maxSpeed`) is still at or above
// its steerage speed, and whose flank speed reaches the edge inside the tick
// budget. Only Iowa's does — the other three battleships are slower than the
// retired scaffold classes on the same kinematics row, so a square ram leaves
// them BELOW steerage speed (recorded in the 10.4 report; unruled).
describe('open-ocean pin — pressing the map edge is not grounding', () => {
  const kin = effectiveStats(CONFIG.shipClasses.iowa).kinematics;
  const polyMax = polygonMaxRadius(hullSilhouette('iowa'));

  const map = generateMap(1, 10);
  /** Clearance from the hull's bounding circle to the nearest coastline. */
  const landGap = (s: ShipState): number =>
    Math.min(...map.islands.map((i) => Math.hypot(s.x - i.x, s.y - i.y) - i.r - polyMax));

  /** Drive the repro and return the final state. */
  function pressEdge(ticks: number, rudder: number): ShipState {
    // Start 780 u inside the edge (what x=1200 was on the old 1980 u cap-10
    // disc) so 600 ticks at flank reach it on ANY map radius.
    const s: ShipState = { x: map.radius - 780, y: 0, heading: 0, speed: kin.maxSpeed };
    let prev: Pose = { x: s.x, y: s.y, heading: s.heading };
    for (let t = 0; t < ticks; t++) {
      stepShip(s, { throttle: 1, rudder }, kin, DT);
      resolve(prev, s, map.islands, 'iowa', map.radius);
      expect(insideMapCircle(s, 'iowa', map.radius)).toBe(true); // edge stays a wall
      prev = { x: s.x, y: s.y, heading: s.heading };
    }
    return s;
  }

  it('keeps full way and full helm authority pinned against the edge', () => {
    const s = pressEdge(600, 0);
    // Hard against the edge, bow ON the boundary (not 62.3u inside it) …
    expect(map.radius - Math.hypot(s.x, s.y)).toBeLessThan(polyMax);
    expect(maxVertRadius(s, 'iowa')).toBeCloseTo(map.radius, 6);
    // … in genuinely open water: nothing to ground on for a long way.
    expect(landGap(s)).toBeGreaterThan(100);
    // THE FIX: full way, and therefore full rudder authority.
    expect(s.speed).toBeCloseTo(kin.maxSpeed, 6);
    expect(s.speed / kin.steerageSpeed).toBeGreaterThanOrEqual(1);
  });

  it('turns away from the edge in a few seconds, not six minutes', () => {
    const s = pressEdge(600, 0); // pinned bow-on, heading 0
    let prev: Pose = { x: s.x, y: s.y, heading: s.heading };
    let turnTick = -1;
    for (let t = 0; t < 200; t++) {
      stepShip(s, { throttle: 1, rudder: 1 }, kin, DT);
      resolve(prev, s, map.islands, 'iowa', map.radius);
      expect(insideMapCircle(s, 'iowa', map.radius)).toBe(true);
      prev = { x: s.x, y: s.y, heading: s.heading };
      if (Math.abs(wrapAngle(s.heading)) >= Math.PI / 2) {
        turnTick = t;
        break;
      }
    }
    expect(turnTick).toBeGreaterThanOrEqual(0);
    // Within twice the ideal quarter turn at the hull's full turn rate; the
    // pre-fix pin needed ~6 minutes at 0.24 deg/s, i.e. >7000 ticks.
    expect(turnTick).toBeLessThan((2 * (Math.PI / 2)) / kin.turnRate / DT);
    expect(s.speed).toBeGreaterThan(kin.steerageSpeed); // never lost steerage
  });
});

// --- COASTAL GROUNDING (cycle 59) -------------------------------------------
// The other half of the ruling: driven hard into a REAL generated coastline the
// hull is stopped without penetration, but the directional damp leaves it
// enough way to keep steerage, so helm alone recovers it in bounded time.
// THE HULL HERE IS THE FASTEST ONE (Iowa) since Story 10.4: these cases need a
// hull whose grounded cap (`islandSpeedMult × maxSpeed`) is still at or above
// its steerage speed, and whose flank speed reaches the edge inside the tick
// budget. Only Iowa's does — the other three battleships are slower than the
// retired scaffold classes on the same kinematics row, so a square ram leaves
// them BELOW steerage speed (recorded in the 10.4 report; unruled).
describe('coastal grounding — stopped, never pinned', () => {
  const kin = effectiveStats(CONFIG.shipClasses.iowa).kinematics;
  const map = generateMap(1, CONFIG.match.fillTo); // production ocean size (cap = fillTo)
  const polyMax = polygonMaxRadius(hullSilhouette('iowa'));

  /** A clear start pose on the map-centre side of `isle`, bow at its pole. */
  function rammingStart(isle: Island): ShipState {
    const d = Math.hypot(isle.pole.x, isle.pole.y);
    const u = { x: -isle.pole.x / d, y: -isle.pole.y / d }; // toward map centre
    for (let back = isle.r + polyMax + 20; back < isle.r + polyMax + 500; back += 8) {
      const s: ShipState = {
        x: isle.pole.x + u.x * back,
        y: isle.pole.y + u.y * back,
        heading: Math.atan2(-u.y, -u.x), // bow at the pole
        speed: 0,
      };
      if (clearOfAll(s, 'iowa', map.islands)) return s;
    }
    throw new Error('no clear ramming start found');
  }

  it('grounds on a real coastline, holds steerage, and turns off it in bounded ticks', () => {
    const isle = map.islands.reduce((a, b) => (b.r > a.r ? b : a)); // biggest landmass
    const s = rammingStart(isle);
    let prev: Pose = { x: s.x, y: s.y, heading: s.heading };
    let groundTick = -1;
    let last: ShipPoseResult = { contact: false, headOn: 0 };
    let travel = 0;
    for (let t = 0; t < 900; t++) {
      const before = { x: s.x, y: s.y };
      stepShip(s, { throttle: 1, rudder: 0 }, kin, DT);
      last = resolve(prev, s, map.islands, 'iowa', map.radius);
      expect(clearOfAll(s, 'iowa', map.islands)).toBe(true); // NEVER penetrates
      prev = { x: s.x, y: s.y, heading: s.heading };
      if (last.contact && groundTick === -1) groundTick = t;
      if (t >= 850) travel += Math.hypot(s.x - before.x, s.y - before.y);
    }
    expect(groundTick).toBeGreaterThan(0); // it genuinely drove onto land
    expect(last.contact).toBe(true); // still aground at the end
    expect(last.headOn).toBeGreaterThan(0.5); // a square-ish ram
    // STOPPED: over the last 50 ticks (2.5s) at full throttle it makes barely a
    // hull-width of ground — the rock, not the damp, is what holds it.
    expect(travel).toBeLessThan(20);
    expect(s.speed).toBeLessThanOrEqual(groundedCap('iowa', last.headOn) + 1e-9);
    // … but the cap keeps it at steerage speed, so the helm still answers.
    expect(s.speed).toBeGreaterThanOrEqual(kin.steerageSpeed);

    const h0 = s.heading;
    let freeTick = -1;
    for (let t = 0; t < 200; t++) {
      stepShip(s, { throttle: 1, rudder: 1 }, kin, DT);
      const res = resolve(prev, s, map.islands, 'iowa', map.radius);
      expect(clearOfAll(s, 'iowa', map.islands)).toBe(true);
      prev = { x: s.x, y: s.y, heading: s.heading };
      if (!res.contact && Math.abs(wrapAngle(s.heading - h0)) > 0.5) {
        freeTick = t;
        break;
      }
    }
    expect(freeTick).toBeGreaterThanOrEqual(0);
    expect(freeTick).toBeLessThan(200); // ≤10s of helm, measured ~4s
    expect(s.speed).toBeGreaterThan(kin.steerageSpeed); // and it is making way again
  });

  it('a dead-astern order still backs a rammed hull off (the shipped escape)', () => {
    const rock = ngonIsland(0, 0, 140);
    const s: ShipState = { x: -220, y: 0, heading: 0, speed: kin.maxSpeed };
    let prev: Pose = { x: s.x, y: s.y, heading: s.heading };
    for (let t = 0; t < 60; t++) {
      stepShip(s, { throttle: 1, rudder: 0 }, kin, DT);
      resolve(prev, s, [rock], 'iowa');
      expect(clearOfAll(s, 'iowa', [rock])).toBe(true);
      prev = { x: s.x, y: s.y, heading: s.heading };
    }
    const aground = s.x;
    let freeTick = -1;
    for (let t = 0; t < 120; t++) {
      stepShip(s, { throttle: -1, rudder: 0 }, kin, DT);
      const res = resolve(prev, s, [rock], 'iowa');
      expect(clearOfAll(s, 'iowa', [rock])).toBe(true);
      prev = { x: s.x, y: s.y, heading: s.heading };
      if (!res.contact && s.x < aground - 5) {
        freeTick = t;
        break;
      }
    }
    expect(freeTick).toBeGreaterThanOrEqual(0);
    expect(freeTick).toBeLessThan(120);
  });
});

describe('resolveShipPose — island push-out (nearest-boundary normal)', () => {
  const island = ngonIsland(0, 0, 50);

  it('leaves a clear ship untouched', () => {
    const prev: Pose = { x: 200, y: 0, heading: 0 };
    const s: ShipState = { x: 200, y: 0, heading: 0, speed: 10 };
    const res = resolve(prev, s, [island], 'iowa');
    expect(res.contact).toBe(false);
    expect(s).toEqual({ x: 200, y: 0, heading: 0, speed: 10 });
  });

  it('pushes an overlapping hull OUTWARD off the coast; GRAZING costs no way', () => {
    // A broadside battleship at heading π/2 (the droneMedium chevron this
    // case was written on retired with the drones, Story 10.8): its widest
    // side sits a few u over the island's eastern coastline.
    const prev: Pose = { x: 54, y: 10, heading: Math.PI / 2 };
    const s: ShipState = { x: 52, y: 10, heading: Math.PI / 2, speed: 12 };
    const res = resolve(prev, s, [island], 'bismarck');
    // Push direction = the nearest-boundary normal at the DEEPEST-PENETRATING
    // HULL VERTEX (cycle 59 teleport fix — the centre aim let a bow in one
    // coastal feature take its direction from another). The vertex sits off
    // the centre radial, so the facet-exact normal may tilt from the centre's
    // outward radial by the n-gon facet geometry — still solidly outward.
    const rad = { x: 52 / Math.hypot(52, 10), y: 10 / Math.hypot(52, 10) };
    const disp = { x: s.x - 52, y: s.y - 10 };
    const mag = Math.hypot(disp.x, disp.y);
    expect(mag).toBeGreaterThan(3); // a real correction, not a nudge
    expect(mag).toBeLessThan(10); // minimal-translation push, no teleport
    expect((disp.x * rad.x + disp.y * rad.y) / mag).toBeGreaterThan(0.9); // outward
    // DIRECTIONAL DAMP (Eric ruling 2026-08-06): the hull is travelling ~along
    // the coast (heading π/2 against a near-+x escape normal), so the contact
    // is a graze and costs no way at all. Pre-fix this asserted 12 × 0.25.
    expect(res.contact).toBe(true);
    expect(res.headOn).toBeLessThan(0.2);
    expect(s.speed).toBe(12);
    expect(islandClear(worldPoly(s, 'bismarck'), island)).toBe(true);
  });

  it('applies ONE damp per tick even with multiple island contacts (#64 root cause)', () => {
    const islands: Island[] = [ngonIsland(30, 70, 50), ngonIsland(-30, -70, 50)];
    // A valid prev the ship rotated/moved from; the candidate double-overlaps.
    const prev: Pose = { x: -180, y: -6, heading: 0.7 };
    const s: ShipState = { x: -40, y: -6, heading: 0.7, speed: 12 };
    expect(clearOfAll({ x: prev.x, y: prev.y, heading: prev.heading, speed: 0 }, 'yamato', islands)).toBe(true);
    expect(clearOfAll(s, 'yamato', islands)).toBe(false);
    const res = resolve(prev, s, islands, 'yamato');
    // ONE damp for the whole tick, from the NET escape of both islands — never
    // a per-contact stack (the #64 collapse). The cap is the ruled
    // maxSpeed-relative one, so it is also idempotent by construction.
    expect(res.contact).toBe(true);
    expect(s.speed).toBeCloseTo(Math.min(12, groundedCap('yamato', res.headOn)), 9);
    expect(clearOfAll(s, 'yamato', islands)).toBe(true); // tick ends overlap-free
  });

  it('caps a DEAD-ON ram at islandSpeedMult × rated max, keeping steerage', () => {
    const kin = effectiveStats(CONFIG.shipClasses.iowa).kinematics;
    const rock = ngonIsland(0, 0, 120);
    // Bow pointed at the island centre, driving straight in at full ahead.
    const prev: Pose = { x: -200, y: 0, heading: 0 };
    const s: ShipState = { x: -160, y: 0, heading: 0, speed: kin.maxSpeed };
    const res = resolve(prev, s, [rock], 'iowa');
    expect(res.contact).toBe(true);
    // Square-on to within the n-gon facet geometry: the deepest-vertex aim
    // (cycle 59 teleport fix) reads the facet nearest the BOW, up to half a
    // facet angle (32-gon: ~5.6°, cos ≈ 0.995) off the idealized centre ray.
    expect(res.headOn).toBeGreaterThan(0.99);
    // The ruled cap, at the measured head-on-ness — and within a whisker of
    // the idealized islandSpeedMult × rated max.
    expect(s.speed).toBeCloseTo(kin.maxSpeed * groundingSpeedFactor(res.headOn), 9);
    expect(s.speed).toBeLessThan(kin.maxSpeed * DAMP * 1.05);
    // THE POINT of the cap: even fully aground the hull keeps rudder authority
    // (read on the fastest hull — see the note on the open-ocean pin above)
    // (pre-fix the multiplier drove it to 0.083 u/s = 0.24 deg/s).
    expect(s.speed).toBeGreaterThanOrEqual(kin.steerageSpeed);
  });
});

// --- RAM-AND-ESCAPE on real generated coastlines (cycle 59) -------------------
// The successor of both cycle-51 regressions at once, on the height-field
// generator's REAL hooks and bays (which the capsule generator structurally
// could not produce):
//   (a) the broadside-ram bound — no resolved tick may move the hull further
//       than an unobstructed tick would have (the "slid along the coast"
//       defect made a single tick out-travel free sailing 4x);
//   (b) the cove-escape guarantee — wedged into the deepest concavity, full
//       astern must bring the hull fully clear in bounded ticks, and at NO
//       tick may the silhouette overlap land.
describe('ram-and-escape — real hook/bay coastlines', () => {
  const kin = effectiveStats(CONFIG.shipClasses.iowa).kinematics;
  const polyMax = polygonMaxRadius(hullSilhouette('iowa'));
  const FREE_TRAVEL = kin.maxSpeed * DT; // the most an UNOBSTRUCTED tick can move

  /** Convex hull (monotone chain) of a point set. */
  function convexHull(pts: readonly Vec2[]): Vec2[] {
    const s = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
    const cross = (o: Vec2, a: Vec2, b: Vec2): number =>
      (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lower: Vec2[] = [];
    for (const p of s) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0)
        lower.pop();
      lower.push(p);
    }
    const upper: Vec2[] = [];
    for (let i = s.length - 1; i >= 0; i--) {
      const p = s[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0)
        upper.pop();
      upper.push(p);
    }
    return lower.slice(0, -1).concat(upper.slice(0, -1));
  }

  /** Deepest concavity of an island: the vertex furthest inside its convex
   *  hull, with the outward direction toward the hull (over the bay mouth). */
  function deepestPocket(isle: Island): { v: Vec2; out: Vec2; depth: number } | null {
    const hull = convexHull(isle.poly);
    let best: { v: Vec2; out: Vec2; depth: number } | null = null;
    for (const v of isle.poly) {
      const q = closestPointOnPolygon(v, hull);
      if (q.dist < 1e-6) continue; // on the hull — convex here
      if (!best || q.dist > best.depth) {
        best = { v, out: { x: (q.x - v.x) / q.dist, y: (q.y - v.y) / q.dist }, depth: q.dist };
      }
    }
    return best;
  }

  /** Walk outward along `out` from `v` until the placement pose is clear —
   *  of every island AND of the map boundary (a pocket facing the map edge
   *  could otherwise start the drive outside the disc, and the first legal
   *  boundary clamp would read as a huge "displacement"). */
  function clearStart(v: Vec2, out: Vec2, isles: readonly Island[], mapR: number): ShipState | null {
    for (let back = polyMax + 5; back < polyMax + 400; back += 4) {
      const s: ShipState = {
        x: v.x + out.x * back,
        y: v.y + out.y * back,
        heading: Math.atan2(-out.y, -out.x), // bow at the pocket bottom
        speed: 0,
      };
      if (clearOfAll(s, 'iowa', isles) && insideMapCircle(s, 'iowa', mapR)) return s;
    }
    return null;
  }

  it('wedges into deep bays and backs fully clear, never overlapping, never sliding', () => {
    let pockets = 0;
    let contacts = 0;
    let escapes = 0;
    let worst = 0;
    let ticksDriven = 0;
    const overTravel: number[] = [];
    for (const seed of [1, 7, 33, 90]) {
      const map = generateMap(seed, CONFIG.match.fillTo);
      // The eight deepest pockets on this ocean — the worst concavities the
      // generator actually produced for this seed.
      const cands = map.islands
        .map((isle) => ({ isle, p: deepestPocket(isle) }))
        .filter((c): c is { isle: Island; p: NonNullable<ReturnType<typeof deepestPocket>> } =>
          c.p !== null && c.p.depth > 15)
        .sort((a, b) => b.p.depth - a.p.depth)
        .slice(0, 8);
      for (const { p } of cands) {
        const s = clearStart(p.v, p.out, map.islands, map.radius);
        if (!s) continue;
        pockets++;
        let prev: Pose = { x: s.x, y: s.y, heading: s.heading };
        // Phase 1 — full throttle into the pocket bottom until wedged.
        let wedged = false;
        for (let t = 0; t < 80; t++) {
          stepShip(s, { throttle: 1, rudder: 0 }, kin, DT);
          if (resolve(prev, s, map.islands, 'iowa', map.radius).contact) wedged = true;
          expect(clearOfAll(s, 'iowa', map.islands)).toBe(true); // NEVER overlaps
          const moved = Math.hypot(s.x - prev.x, s.y - prev.y);
          ticksDriven++;
          if (moved > FREE_TRAVEL + 1e-9) overTravel.push(moved);
          if (moved > worst) worst = moved;
          prev = { x: s.x, y: s.y, heading: s.heading };
        }
        if (!wedged) continue; // pocket shallower than the approach — skip
        contacts++;
        const wedge = { x: s.x, y: s.y };
        // Phase 2 — helm order: full astern. Fully clear within 60 ticks (3s).
        for (let t = 0; t < 60; t++) {
          stepShip(s, { throttle: -1, rudder: 0 }, kin, DT);
          const contact = resolve(prev, s, map.islands, 'iowa', map.radius).contact;
          expect(clearOfAll(s, 'iowa', map.islands)).toBe(true);
          prev = { x: s.x, y: s.y, heading: s.heading };
          const retreated = Math.hypot(s.x - wedge.x, s.y - wedge.y) > 2;
          if (!contact && retreated) {
            escapes++;
            break;
          }
        }
      }
    }
    expect(pockets).toBeGreaterThan(10); // real bays genuinely exist and were rammed
    expect(contacts).toBeGreaterThan(5); // the drives genuinely hit rock
    expect(escapes).toBe(contacts); // EVERY wedge backed fully clear in time
    // THE BOUND (the cycle-51 "slid along the coast" regression, restated for
    // arbitrary-topology coastlines). The typical resolved tick moves the hull
    // no further than free sailing; the exception is a slender bow entering a
    // TAPERING notch, where the nearest-boundary normal is almost tangential
    // to the contact wall and the minimal clearing translation is
    // penetration/sin(angle) — a short slide out of the notch. Measured on
    // this deliberately-adversarial harness (the 8 deepest pockets of each
    // ocean, rammed dead-on): 13 of 2080 ticks over free travel, one 33.4u
    // worst, the rest <= ~10u. It must stay RARE and must stay bounded well
    // under a hull length — a jolt, never a teleport across land (the pre-fix
    // naive bisection accepted a 188u pop straight across the island; the
    // exponential-bracket escapeDepth is what holds this bound).
    const msg = `overTravel [${overTravel.map((v) => v.toFixed(2)).join(',')}]/${ticksDriven} worst ${worst.toFixed(2)}u`;
    expect(overTravel.length / ticksDriven, msg).toBeLessThan(0.01);
    expect(worst, msg).toBeLessThanOrEqual(polyMax); // ~half a torpedo-boat length
  });
});

describe('graze-slide — a shallow drive past a single island slides, never sticks', () => {
  // The island sits just above the ship's lane; a straight drive clips its top
  // arc, so the correction is ~perpendicular to travel (a lateral deflect, not
  // a head-on brake). The anti-stick guarantee: overlap-free every tick, no
  // significant backward shove (the boundary normal may carry a small aft
  // component on approach — bounded, never a rewind), and monotone-enough
  // forward progress clear past the island's centre (a wedged ship would
  // freeze at the leading edge instead).
  const island = ngonIsland(0, 0, 50);

  it('slides along the island and past it without sticking or reversing', () => {
    const kin = effectiveStats(CONFIG.shipClasses.warspite).kinematics;
    // A 2 u-deep graze: the hull's side overlaps the island's rim by 2 u.
    const graze = island.r + hullEnvelope('warspite').hull.beam / 2 - 2;
    const s: ShipState = { x: -200, y: graze, heading: 0, speed: kin.maxSpeed };
    let touched = false;
    let maxX = s.x;
    for (let t = 0; t < 800; t++) {
      const prev: Pose = { x: s.x, y: s.y, heading: s.heading };
      stepShip(s, { throttle: 1, rudder: 0 }, kin, DT);
      if (resolve(prev, s, [island], 'warspite').contact) touched = true;
      expect(clearOfAll(s, 'warspite', [island])).toBe(true); // never wedged
      expect(s.x).toBeGreaterThanOrEqual(maxX - 2); // no meaningful backward shove
      maxX = Math.max(maxX, s.x);
    }
    expect(touched).toBe(true); // it was a genuine graze, not a clean miss
    // Slid past the island's widest point rather than sticking at its edge.
    expect(s.x).toBeGreaterThan(island.x);
  });
});

describe('#64 wedge — rotation is blocked by rock (pose-validity rollback)', () => {
  const islands: Island[] = [
    ngonIsland(0, 68, 50), // vertical channel, edge-to-edge gap ≈ 36u
    ngonIsland(0, -68, 50),
  ];
  const overlapsBoth = (s: ShipState): boolean => {
    const poly = worldPoly(s, 'yamato');
    return !islandClear(poly, islands[0]) && !islandClear(poly, islands[1]);
  };

  it('keeps the previous heading when the candidate rotation would jam both islands', () => {
    // A battleship centered in the channel fits at heading 0 but not when turned.
    // Find the smallest rotation that jams BOTH islands (so push-out oscillates
    // and can never clear it — the exact #64 failure the rollback fixes).
    let jam = 0;
    for (let h = 0.05; h <= 1.2; h += 0.05) {
      if (overlapsBoth({ x: 0, y: 0, heading: h, speed: 0 })) {
        jam = h;
        break;
      }
    }
    expect(jam).toBeGreaterThan(0);
    expect(clearOfAll({ x: 0, y: 0, heading: 0, speed: 0 }, 'yamato', islands)).toBe(true);

    const prev: Pose = { x: 0, y: 0, heading: 0 };
    const s: ShipState = { x: 0, y: 0, heading: jam, speed: 10 };
    const res = resolve(prev, s, islands, 'yamato');
    expect(res.contact).toBe(true);
    expect(clearOfAll(s, 'yamato', islands)).toBe(true); // ended overlap-free
    expect(s.heading).toBe(0); // rudder blocked — previous heading kept
    expect(s.x).toBeCloseTo(0, 9); // movement (position) preserved
    expect(s.y).toBeCloseTo(0, 9);
  });

  it('full-reverts to the previous pose when the candidate position is trapped', () => {
    // A 3-island pincer 120° apart around the origin: adjacent coastlines are
    // ~21u apart (a battleship fits no gap), so a candidate at (0,0) overlaps at
    // every heading and push-out oscillates without clearing — branches (i) and
    // (ii) both fail, forcing the full revert.
    const trap: Island[] = [
      ngonIsland(0, 70, 50),
      ngonIsland(-60.6, -35, 50),
      ngonIsland(60.6, -35, 50),
    ];
    const prev: Pose = { x: 0, y: 320, heading: 0 }; // clearly valid, outside the trap
    const s: ShipState = { x: 0, y: 0, heading: 0.5, speed: 8 };
    expect(clearOfAll(s, 'yamato', trap)).toBe(false); // candidate is trapped
    const res = resolve(prev, s, trap, 'yamato');
    expect(res.contact).toBe(true);
    expect(s.x).toBeCloseTo(prev.x, 9);
    expect(s.y).toBeCloseTo(prev.y, 9);
    expect(s.heading).toBeCloseTo(prev.heading, 9);
  });
});

describe('#64 wedge — full astern escapes a placed wedge in bounded ticks', () => {
  const islands: Island[] = [ngonIsland(30, 70, 50), ngonIsland(-30, -70, 50)];
  const kin = effectiveStats(CONFIG.shipClasses.yamato).kinematics;

  it('is a genuine double wedge at placement', () => {
    const s: ShipState = { x: -40, y: -6, heading: 0.7, speed: 0 };
    const poly = worldPoly(s, 'yamato');
    expect(hullIslandOverlap(poly, islands[0])).toBe(true);
    expect(hullIslandOverlap(poly, islands[1])).toBe(true);
  });

  it('backs out within bounded ticks, every resolved tick overlap-free', () => {
    // prev is seeded to the placement pose (valid-by-assumption convention for a
    // ship constructed in place); every subsequent tick's prev is the resolved,
    // overlap-free previous pose.
    const s: ShipState = { x: -40, y: -6, heading: 0.7, speed: 0 };
    let prev: Pose = { x: s.x, y: s.y, heading: s.heading };
    let escapeTick = -1;
    for (let t = 0; t < 600; t++) {
      stepShip(s, { throttle: -1, rudder: 0 }, kin, DT);
      resolve(prev, s, islands, 'yamato');
      expect(clearOfAll(s, 'yamato', islands)).toBe(true);
      prev = { x: s.x, y: s.y, heading: s.heading };
      if (s.x <= -160) {
        escapeTick = t;
        break;
      }
    }
    expect(escapeTick).toBeGreaterThan(0);
    expect(escapeTick).toBeLessThan(600);
  });
});

describe('no-escape invariant: every resolved tick ends overlap-free', () => {
  // A clustered island field; a battleship driven with a wandering rudder must
  // NEVER end a tick overlapping — the property the rollback guarantees.
  const cluster: Island[] = [
    ngonIsland(0, 70, 50),
    ngonIsland(0, -70, 50),
    ngonIsland(150, 0, 45),
    ngonIsland(-150, 20, 45),
  ];
  const kin = effectiveStats(CONFIG.shipClasses.yamato).kinematics;

  function drive(seed: number): void {
    const rng = mulberry32(seed);
    const s: ShipState = { x: -40, y: 0, heading: 0, speed: 8 };
    let prev: Pose = { x: s.x, y: s.y, heading: s.heading };
    for (let i = 0; i < 400; i++) {
      stepShip(s, { throttle: rng.float(-1, 1), rudder: rng.float(-1, 1) }, kin, DT);
      resolve(prev, s, cluster, 'yamato', 900);
      expect(clearOfAll(s, 'yamato', cluster)).toBe(true);
      // The boundary invariant is stated on the HULL, not on its bounding
      // circle: the clamp is heading-aware (cycle 59), so a hull running
      // parallel to the edge legitimately sits closer than
      // `mapRadius − polygonMaxRadius` — while still fitting inside the disc,
      // which is the impenetrability that actually matters.
      expect(insideMapCircle(s, 'yamato', 900)).toBe(true);
      prev = { x: s.x, y: s.y, heading: s.heading };
    }
  }

  it('holds across many random drives through the cluster', () => {
    for (let seed = 1; seed <= 12; seed++) drive(seed);
  });
});

describe('no-escape invariant on a REAL generated map', () => {
  // The post-invariant must hold against actual height-field coastlines, not
  // just n-gon fixtures: ram the biggest landmass, then wander at random — no
  // tick may end with the silhouette overlapping land or outside the boundary.
  it('a long randomized drive never ends a tick overlapping or out of bounds', () => {
    const kin = effectiveStats(CONFIG.shipClasses.yamato).kinematics;
    const polyMax = polygonMaxRadius(hullSilhouette('yamato'));
    for (const seed of [7, 33, 90]) {
      const map = generateMap(seed, CONFIG.match.fillTo);
      const isle = map.islands.reduce((a, b) => (b.r > a.r ? b : a));
      // Start just off the biggest island's coast, on its map-centre side, bow
      // pointed straight at its pole (guaranteed land).
      const d = Math.hypot(isle.x, isle.y);
      const toCentre = { x: -isle.x / d, y: -isle.y / d };
      let s: ShipState | null = null;
      // Up to 1600 u back: on the 10 % archipelago (Story 9.1) the biggest
      // landmass often has a neighbour inside the old 400 u search.
      for (let back = isle.r + polyMax + 20; back < isle.r + polyMax + 1600; back += 8) {
        const cand: ShipState = {
          x: isle.x + toCentre.x * back,
          y: isle.y + toCentre.y * back,
          heading: 0,
          speed: kin.maxSpeed, // already at speed so the ram phase reaches the coast
        };
        cand.heading = Math.atan2(isle.pole.y - cand.y, isle.pole.x - cand.x);
        if (clearOfAll(cand, 'yamato', map.islands)) {
          s = cand;
          break;
        }
      }
      expect(s).not.toBeNull(); // valid start
      const ship = s as ShipState;
      const rng = mulberry32(seed * 7919);
      let prev: Pose = { x: ship.x, y: ship.y, heading: ship.heading };
      let contacts = 0;
      // RAM UNTIL THE COAST IS REACHED, then wander: the start can sit up to
      // 1,600 u off the coast on the archipelago (Story 9.1), further than a
      // fixed 30 s ram at flank covers, so the ram phase ends on the first
      // contact (bounded) rather than on a tick count.
      let ramming = true;
      for (let t = 0; t < 2400; t++) {
        if (ramming && (contacts > 0 || t >= 1800)) ramming = false;
        const throttle = ramming ? 1 : rng.float(-1, 1); // ram first, wander after
        stepShip(ship, { throttle, rudder: ramming ? 0 : rng.float(-1, 1) }, kin, DT);
        if (resolve(prev, ship, map.islands, 'yamato', map.radius).contact) contacts++;
        expect(clearOfAll(ship, 'yamato', map.islands)).toBe(true);
        expect(insideMapCircle(ship, 'yamato', map.radius)).toBe(true); // hull-exact edge invariant
        prev = { x: ship.x, y: ship.y, heading: ship.heading };
      }
      expect(contacts).toBeGreaterThan(0); // the drive genuinely exercised collision
    }
  });
});

describe('anti-teleport: no single resolve teleports the center', () => {
  it('a deep single-island overlap resolves within the penetration bound', () => {
    const island = ngonIsland(0, 0, 70);
    const poly = hullSilhouette('iowa');
    const polyMax = polygonMaxRadius(poly);
    const prev: Pose = { x: 0, y: -140, heading: Math.PI / 2 };
    const s: ShipState = { x: 0, y: -60, heading: Math.PI / 2, speed: 5 };
    const cand = { x: s.x, y: s.y };
    resolve(prev, s, [island], 'iowa');
    const moved = Math.hypot(s.x - cand.x, s.y - cand.y);
    // Strict upper bound on a legitimate push: separating the bounding circles
    // (isle.r + polyMax) certainly separates the polygons.
    expect(moved).toBeLessThanOrEqual(island.r + polyMax + 1e-3);
    expect(clearOfAll(s, 'iowa', [island])).toBe(true);
  });
});

// --- PUSH-OUT TELEPORT (cycle 59 finding) -------------------------------------
// The push DIRECTION used to come from the hull CENTRE (island.ts coastNormal
// at ship.x/y). With the bow poked into one coastal feature while the centre's
// nearest coast lay ABEAM, the normal ran near-PARALLEL to the penetrated arm,
// and escapeDepth's "first clearing translation" was where that arm ENDED —
// measured 209.6u due west in ONE tick on seed 555555, and ~1 jump ≥35u per
// ~6,000 contact-ticks across production seeds. The existing anti-teleport cap
// (`isle.r + polyMax − dc`) never bound: it scales with ISLAND radius (~300u
// on a big landmass), not with per-tick motion. Both halves of the fix are
// pinned below: the DEEPEST-PENETRATING-VERTEX aim (escapeAim) and the
// TICK-SCALED push limit `|speed|·dt + beam` that falls through to the
// rollback ladder instead of translating feature-lengths.

/** The tick-scaled per-push limit the resolver enforces (mirrors pushLimit). */
function tickPushLimit(hullId: HullId, spd: number): number {
  return Math.abs(spd) * DT + hullEnvelope(hullId).hull.beam;
}

describe('push-out teleport — the arm graze (deterministic repro, synthetic coast)', () => {
  it('resolves a bow-in-arm overlap within a tick-scaled bound', () => {
    // Originally a pose on seed 555555's coastline at the 2800 u / 2.5 % ocean;
    // Story 9.1 (2026-10-07) regenerated every ocean, so the geometry is now
    // BUILT rather than found: an east-west coastal arm to the NORTH of the
    // hull and a separate block of land 41 u EAST of the centre, so the
    // centre's nearest coast (east) does not describe what the bow is in
    // (the arm). The retired centre aim pointed due WEST, parallel to the arm,
    // and one 2 u step ahead resolved 209.6 u west in a single tick.
    const kin = effectiveStats(CONFIG.shipClasses.warspite).kinematics;
    const half = CONFIG.shipClasses.warspite.hull.length / 2;
    const prev: Pose = { x: 0, y: 0, heading: -Math.PI / 2 + 0.17 }; // bow north, a hair east of straight up
    // The arm's south coast sits 0.5 u ABOVE the bow tip at `prev` (bow a hair
    // inside), so the 2 u step ahead puts it ~2.5 u in.
    const bowY = -half * Math.cos(0.17);
    const arm = islandFromPolygon([
      { x: -900, y: bowY + 0.5 },
      { x: 900, y: bowY + 0.5 },
      { x: 900, y: bowY - 300 },
      { x: -900, y: bowY - 300 },
    ]);
    const block = islandFromPolygon([
      { x: 41.2 + half, y: -40 },
      { x: 41.2 + half + 300, y: -40 },
      { x: 41.2 + half + 300, y: 260 },
      { x: 41.2 + half, y: 260 },
    ]);
    const map = { islands: [arm, block], radius: BIG_MAP };
    const s: ShipState = {
      x: prev.x + Math.cos(prev.heading) * 2,
      y: prev.y + Math.sin(prev.heading) * 2,
      heading: prev.heading,
      speed: kin.maxSpeed,
    };
    const c0 = { x: s.x, y: s.y };
    const res = resolve(prev, s, map.islands, 'warspite', map.radius);
    const moved = Math.hypot(s.x - c0.x, s.y - c0.y);
    // Kinematic-free bound: the resolver may translate at most one tick's own
    // travel plus one tick-scaled push (or roll back — also inside the bound).
    expect(moved).toBeLessThanOrEqual(
      kin.maxSpeed * DT + tickPushLimit('warspite', kin.maxSpeed) + 1e-6,
    );
    expect(res.contact).toBe(true);
    expect(clearOfAll(s, 'warspite', map.islands)).toBe(true);
  });
});

// The ram-and-escape suite drives scripted HEAD-ON rams; the teleport fired
// under sustained PARALLEL contact — a hull grinding along a coastline with
// its bow catching arms that the centre's nearest coast does not describe.
// This drive reproduces that geometry: full throttle along the coasts of
// every big landmass of seed 7 with a wandering, coast-biased rudder.
// Pre-fix, THIS controller on THIS seed produced per-tick jumps of 111.4u
// (torpedoBoat) and 137.3u (mineLayer). The bound asserted on EVERY tick is
// structural: the tick's own kinematic travel plus at most two tick-scaled
// pushes (two passes / two features) — 24.8u for a torpedoBoat at full speed,
// 46u for a mineLayer, both far under the smallest observed teleport (35u).
describe('sustained parallel coastal grind — every tick is tick-scaled', () => {
  const GRIND_SEED = 7;
  const map = generateMap(GRIND_SEED, CONFIG.match.fillTo);

  /** A clear start pose just off coastline vertex `vi`, roughly tangential. */
  function grindStart(isle: Island, vi: number, hullId: HullId): ShipState | null {
    const polyMax = polygonMaxRadius(hullSilhouette(hullId));
    const kin = effectiveStats(hullEnvelope(hullId)).kinematics;
    const v = isle.poly[vi];
    const d0 = Math.hypot(v.x - isle.x, v.y - isle.y);
    const out = { x: (v.x - isle.x) / d0, y: (v.y - isle.y) / d0 };
    for (let back = polyMax + 5; back < polyMax + 300; back += 6) {
      const cand: ShipState = {
        x: v.x + out.x * back,
        y: v.y + out.y * back,
        heading: Math.atan2(out.x, -out.y), // tangential: grind, not ram
        speed: kin.maxSpeed,
      };
      const inBounds = Math.hypot(cand.x, cand.y) < map.radius - polyMax - 5;
      if (inBounds && clearOfAll(cand, hullId, map.islands)) return cand;
    }
    return null;
  }

  /** Drive one island's coast for `ticks`; assert the per-tick bound; return
   *  how many ticks reported land contact. */
  function grindIsland(
    s: ShipState,
    isle: Island,
    hullId: HullId,
    rng: ReturnType<typeof mulberry32>,
    ticks: number,
  ): number {
    const polyMax = polygonMaxRadius(hullSilhouette(hullId));
    const kin = effectiveStats(hullEnvelope(hullId)).kinematics;
    let prev: Pose = { x: s.x, y: s.y, heading: s.heading };
    let contacts = 0;
    for (let t = 0; t < ticks; t++) {
      // Coast-biased wander: steer back toward the island whenever the gap
      // opens, so contact is sustained and mostly parallel.
      const toward = islandDistance(s, isle) > polyMax + 12 ? 0.6 : 0;
      const dh = wrapAngle(Math.atan2(isle.y - s.y, isle.x - s.x) - s.heading);
      const rudder = Math.max(-1, Math.min(1, rng.float(-0.5, 0.5) + toward * Math.sign(dh)));
      stepShip(s, { throttle: 1, rudder }, kin, DT);
      const spd = Math.abs(s.speed); // what the resolver's pushLimit sees
      if (resolve(prev, s, map.islands, hullId, map.radius).contact) contacts++;
      const moved = Math.hypot(s.x - prev.x, s.y - prev.y);
      const bound = spd * DT + 2 * tickPushLimit(hullId, spd) + 1e-6;
      expect(moved, `${hullId} tick ${t}: ${moved.toFixed(1)}u`).toBeLessThanOrEqual(bound);
      expect(clearOfAll(s, hullId, map.islands)).toBe(true);
      prev = { x: s.x, y: s.y, heading: s.heading };
    }
    return contacts;
  }

  // Two hulls: the fastest (the largest per-tick travel) and the default hull.
  // (Warspite is left out on cost alone — every hull vertex is tested against
  // every coast vertex each tick, and its trace carries three times the others'.)
  it('grinds every big coastline with the fastest hull and the default hull inside the bound', () => {
    // rng stream ids match the cycle-59 investigation sweep (torpedoBoat 0,
    // mineLayer 2), which is where the pre-fix 111.4u / 137.3u jumps live.
    for (const [hullId, rngIdx] of [
      ['iowa', 0],
      ['bismarck', 2],
    ] as const) {
      const rng = mulberry32(GRIND_SEED * 31 + rngIdx);
      let contactTicks = 0;
      for (const isle of map.islands) {
        if (isle.r < 60) continue;
        const vi = Math.floor(rng.float(0, isle.poly.length)) % isle.poly.length;
        const s = grindStart(isle, vi, hullId);
        if (!s) continue;
        contactTicks += grindIsland(s, isle, hullId, rng, 700);
      }
      // The drive genuinely ground the coast — sustained contact, not misses.
      expect(contactTicks).toBeGreaterThan(500);
    }
  });
});

// --- BITE PROOF: the pose-validity rollback anchor is load-bearing. Feeding
//     the resolver the CANDIDATE pose as `prev` (no valid anchor to roll back
//     to — behaviorally the pre-P1 push-only resolver) leaves overlap ticks
//     that the real prev-anchored rollback never does. ------------------------
describe('bite proof — without the rollback anchor, push-only resolution wedges', () => {
  const channel: Island[] = [ngonIsland(0, 68, 50), ngonIsland(0, -68, 50)];
  const kin = effectiveStats(CONFIG.shipClasses.yamato).kinematics;

  /** Creep forward with hard rudder in the tight channel; report whether any
   *  resolved tick ended overlapping. */
  function driveRudder(withAnchor: boolean): boolean {
    const s: ShipState = { x: 0, y: 0, heading: 0, speed: 8 };
    let prev: Pose = { x: s.x, y: s.y, heading: s.heading };
    let everOverlapped = false;
    for (let t = 0; t < 80; t++) {
      stepShip(s, { throttle: 0.3, rudder: 1 }, kin, DT);
      const anchor = withAnchor ? prev : { x: s.x, y: s.y, heading: s.heading };
      resolve(anchor, s, channel, 'yamato');
      if (!clearOfAll(s, 'yamato', channel)) everOverlapped = true;
      prev = { x: s.x, y: s.y, heading: s.heading };
    }
    return everOverlapped;
  }

  it('anchored rollback: every tick overlap-free; anchor-less: overlaps at some tick', () => {
    expect(driveRudder(true)).toBe(false); // rollback never leaves a tick overlapping
    expect(driveRudder(false)).toBe(true); // push-only (no valid anchor) wedges — bite confirmed
  });

  it('anchored rollback clears the jam pose; anchor-less leaves it overlapping', () => {
    // The exact both-islands-jammed candidate from the rotation-blocked test.
    let jam = 0;
    for (let h = 0.05; h <= 1.2; h += 0.05) {
      const t: ShipState = { x: 0, y: 0, heading: h, speed: 0 };
      const poly = worldPoly(t, 'yamato');
      if (!islandClear(poly, channel[0]) && !islandClear(poly, channel[1])) {
        jam = h;
        break;
      }
    }
    expect(jam).toBeGreaterThan(0);

    const anchored: ShipState = { x: 0, y: 0, heading: jam, speed: 0 };
    resolve({ x: 0, y: 0, heading: 0 }, anchored, channel, 'yamato');
    expect(clearOfAll(anchored, 'yamato', channel)).toBe(true);

    const anchorless: ShipState = { x: 0, y: 0, heading: jam, speed: 0 };
    resolve({ x: 0, y: 0, heading: jam }, anchorless, channel, 'yamato');
    expect(clearOfAll(anchorless, 'yamato', channel)).toBe(false); // can't escape the jam
  });
});

// --- coastNormal sanity on the fixtures the suite drives against --------------
describe('coastNormal on an n-gon fixture', () => {
  it('is the outward radial to within the facet angle', () => {
    const island = ngonIsland(0, 0, 50);
    for (const [px, py] of [
      [30, 0],
      [0, -30],
      [21, 21],
    ] as const) {
      const n = coastNormal({ x: px, y: py }, island);
      const d = Math.hypot(px, py);
      // Inside → toward the boundary, i.e. ~outward radial for a near-circle.
      expect((n.nx * px) / d + (n.ny * py) / d).toBeGreaterThan(0.98);
    }
  });
});

describe('solidEscape — the minimal push-out off a solid', () => {
  const block = islandFromPolygon([
    { x: -10, y: -10 },
    { x: 10, y: -10 },
    { x: 10, y: 10 },
    { x: -10, y: 10 },
  ]);
  // A 4×2 box straddling the block's east face by 2 u.
  const box: Vec2[] = [
    { x: 8, y: -1 },
    { x: 12, y: -1 },
    { x: 12, y: 1 },
    { x: 8, y: 1 },
  ];

  it('pushes along the face normal by the minimal clearing distance', () => {
    expect(polygonOverlapsSolid(box, 0, 0, block)).toBe(true);
    const esc = solidEscape(box, block, 50);
    expect(esc).not.toBeNull();
    if (esc === null) return;
    expect(esc.nx).toBeCloseTo(1, 6);
    expect(esc.ny).toBeCloseTo(0, 6);
    expect(polygonOverlapsSolid(box, esc.nx * esc.depth, esc.ny * esc.depth, block)).toBe(false);
    expect(polygonOverlapsSolid(box, esc.nx * esc.depth * 0.95, esc.ny * esc.depth * 0.95, block)).toBe(true);
  });

  it('answers null when no push within the cap clears the solid', () => {
    expect(solidEscape(box, block, 0.5)).toBeNull();
  });
});
