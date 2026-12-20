// THE TICK'S SHORTCUTS ANSWER AS THE PLAIN RULE DOES.
//
// These places in the World's tick skip work whose answer is already known:
// a sight line found blocked deep through an island is not walked again while
// its two ends stay near where it was asked (signals.ts, `BlockedLine`), a
// crate skips the hulls whose outline box is out of reach (`collectDrops`),
// so does a mine (`checkMineTriggers`), and one walk may prove that the rain
// hides a whole hull (`fogHullAdmits`). Each case here holds the real
// path to the plain rule, restated from the shared predicates.

import { describe, expect, it } from 'vitest';
import {
  CONFIG,
  SHIP_CLASS_IDS,
  dropTouches,
  fogHazeDepth,
  fogHullGrid,
  hullSilhouette,
  mulberry32,
  pointPolygonDistance,
  transformPolygon,
  type Island,
  type Rng,
  type Vec2,
} from '@salvo/shared';
import type { Target } from '@salvo/shared';
import { World, type ShipRecord } from '../game/world.js';
import { checkMineTriggers, type MineState } from '../game/equipment/index.js';
import { BOT_EVENT_KINDS, observe, observeBot } from '../game/perception.js';
import { hullSightOf, losClear } from '../game/signals.js';
import { circleIsland } from './islandFixture.js';
import { RAIN_T, clearFrame, stormFrame, uniformRainFrame } from './rainFixture.js';
import { DT, bareWorld, captain, moveTo } from './worldFixture.js';

const within = (rng: Rng, half: number): number => (rng.next() * 2 - 1) * half;

/** `n` round islands of mixed size scattered over a square of half side `half`. */
function scatter(rng: Rng, n: number, half: number): Island[] {
  return Array.from({ length: n }, () => circleIsland(within(rng, half), within(rng, half), 15 + rng.next() * 120, 24));
}

/** The eye's rule in clear water with no flare up: in hull reach, no island on the line. */
function eyeHas(w: World, me: ShipRecord, p: Vec2): boolean {
  const reach = hullSightOf(me, w.now);
  const dx = p.x - me.state.x;
  const dy = p.y - me.state.y;
  return dx * dx + dy * dy <= reach * reach && losClear(me.state, p, w.map.islands);
}

/** Every observer's contacts and crates equal the plain rule's; returns how many lines were blocked. */
function expectPlainSight(w: World, what: string): number {
  let blocked = 0;
  for (const me of w.ships.values()) {
    const view = observe(w, me.id);
    const hulls = [...w.ships.values()].filter((s) => s.id !== me.id);
    const crates = [...w.drops.values()];
    expect(view.contacts.map((c) => c.id).sort(), `${what}: ${me.id} contacts`)
      .toEqual(hulls.filter((s) => eyeHas(w, me, s.state)).map((s) => s.id).sort());
    expect(view.drops.map((d) => d.id), `${what}: ${me.id} crates`)
      .toEqual(crates.filter((d) => eyeHas(w, me, d)).map((d) => d.id));
    blocked += [...hulls.map((s) => s.state), ...crates].filter((p) => !losClear(me.state, p, w.map.islands)).length;
  }
  return blocked;
}

describe('a remembered blocked line', () => {
  const HALF = 700;

  function scene(seed: number): { w: World; rng: Rng; ships: ShipRecord[] } {
    const w = bareWorld();
    w.setFogFrameForTest(clearFrame(w));
    const rng = mulberry32(seed);
    w.map.islands.push(...scatter(rng, 14, HALF));
    const ships = Array.from({ length: 6 }, (_, k) => captain(w, `s${k}`, within(rng, HALF), within(rng, HALF)));
    for (let k = 0; k < 12; k++) w.drops.set(`d${k}`, { id: `d${k}`, x: within(rng, HALF), y: within(rng, HALF), kind: 'xp' });
    return { w, rng, ships };
  }

  it('never changes what an observer is given: hulls creeping, sailing and jumping among islands, pass after pass', () => {
    let blocked = 0;
    for (const seed of [1, 2, 3]) {
      const { w, rng, ships } = scene(seed);
      for (let pass = 0; pass < 60; pass++) {
        blocked += expectPlainSight(w, `seed ${seed} pass ${pass}`);
        for (const s of ships) {
          const stride = rng.next() < 0.05 ? HALF : rng.next() * 12;
          moveTo(s, s.state.x + within(rng, stride), s.state.y + within(rng, stride));
        }
      }
    }
    expect(blocked).toBeGreaterThan(0);
  });

  it('is asked once while nobody moves: a blocked line through a core costs the second pass no island test', () => {
    const w = bareWorld();
    w.setFogFrameForTest(clearFrame(w));
    w.map.islands.push(circleIsland(0, 0, 100));
    captain(w, 'a', -300, 0);
    captain(w, 'b', 300, 0);
    expect(observe(w, 'a').contacts).toEqual([]);
    const before = w.losTests;
    expect(observe(w, 'a').contacts).toEqual([]);
    expect(w.losTests).toBe(before);
  });

  it('is forgotten when the islands change', () => {
    const w = bareWorld();
    w.setFogFrameForTest(clearFrame(w));
    w.map.islands.push(circleIsland(0, 0, 100));
    captain(w, 'a', -300, 0);
    captain(w, 'b', 300, 0);
    w.drops.set('d', { id: 'd', x: 300, y: 10, kind: 'xp' });
    expectPlainSight(w, 'the island stands');
    expect(observe(w, 'a').contacts).toEqual([]);
    w.map.islands[0] = circleIsland(0, 600, 100); // the same array, other land
    expect(observe(w, 'a').contacts.map((c) => c.id)).toEqual(['b']);
    expect(observe(w, 'a').drops.map((d) => d.id)).toEqual(['d']);
    w.map.islands[0] = circleIsland(0, 0, 100);
    expect(observe(w, 'a').contacts).toEqual([]);
  });
});

describe('a bot\'s world events', () => {
  it('are the full view\'s, in order, less the kinds no bot reads', () => {
    const w = bareWorld();
    w.setFogFrameForTest(clearFrame(w));
    const me = captain(w, 'a', 0, 0);
    captain(w, 'b', 200, 0);
    const near = { x: 100, y: 20, t: w.now };
    const emitted = [
      { k: 'pt', id: 'a', t: w.now, n: 1 }, { k: 'boom', id: 's1', ...near, hit: 'b' }, { k: 'sunk', id: 'b', t: w.now, by: 'a' },
      { k: 'hc', id: 'a', ...near }, { k: 'boom', id: 's2', ...near },
    ];
    (w as unknown as { events: unknown[] }).events = emitted;
    const full = observe(w, me.id).events;
    expect(full.some((e) => !BOT_EVENT_KINDS.has(e.k))).toBe(true);
    const kept = full.filter((e) => BOT_EVENT_KINDS.has(e.k));
    expect(kept.length).toBeGreaterThan(0);
    expect(observeBot(w, me.id).events).toEqual(kept);
  });
});

describe('collectDrops', () => {
  it('gives every crate to the first hull, in ship order, whose outline touches it — crates in placement order', () => {
    let shared = 0;
    let taken = 0;
    const w = bareWorld();
    const beam = 2 * Math.max(...SHIP_CLASS_IDS.flatMap((id) => hullSilhouette(id).map((v) => Math.abs(v.y))));
    const ships = SHIP_CLASS_IDS.slice(0, 3).map((hull, k) => captain(w, `s${k}`, 0, 0, 0, hull));
    for (let seed = 1; seed <= 25; seed++) {
      const rng = mulberry32(seed);
      w.drops.clear();
      // Hulls abreast, a few units of water between them: one crate reaches two.
      ships.forEach((s, k) => moveTo(s, 0, k * (beam + 3)));
      const crates = Array.from({ length: 40 }, (_, k) => ({
        id: `d${k}`, x: within(rng, 120), y: rng.next() * 3 * beam - beam / 2, kind: 'xp' as const,
      }));
      for (const c of crates) w.drops.set(c.id, c);
      const polys = ships.map((s) => transformPolygon(hullSilhouette(s.hullId), s.state.x, s.state.y, s.state.heading));
      const takers = crates.map((c) => polys.map((p, k) => (dropTouches(c, p, CONFIG.drops.radiusU) ? k : -1)).filter((k) => k >= 0));
      w.step();
      expect(w.tickEvents.flatMap((e) => (e.k === 'dp' ? [e.id] : [])), `seed ${seed}`)
        .toEqual(takers.filter((t) => t.length > 0).map((t) => ships[t[0]].id));
      expect([...w.drops.keys()]).toEqual(crates.filter((_, k) => takers[k].length === 0).map((c) => c.id));
      shared += takers.filter((t) => t.length > 1).length;
      taken += takers.filter((t) => t.length > 0).length;
    }
    expect(shared).toBeGreaterThan(0);
    expect(taken).toBeGreaterThan(shared);
  });
});

describe('checkMineTriggers', () => {
  it('trips on the first non-owner hull within the ring, as the outline distance alone says', () => {
    const rng = mulberry32(77);
    let tripped = 0;
    for (let n = 0; n < 400; n++) {
      const hulls: Target[] = SHIP_CLASS_IDS.map((id, k) => ({
        id: `h${k}`, kind: 'hull',
        poly: transformPolygon(hullSilhouette(id), within(rng, 150), within(rng, 150), rng.next() * 6.28),
      }));
      const mine: MineState = { id: 'm', ownerId: 'h0', x: within(rng, 150), y: within(rng, 150), armedAt: 0, kind: 'naval', hp: 1 };
      const radius = rng.next() * 60;
      const want = hulls.find((h) => h.id !== mine.ownerId && pointPolygonDistance(mine, h.poly) <= radius);
      const got = checkMineTriggers(new Map([['m', mine]]), () => hulls, DT, { triggerRadius: () => radius, hostile: () => true });
      expect(got.map((t) => t.victimId), `#${n}`).toEqual(want === undefined ? [] : [want.id]);
      if (want !== undefined) tripped += 1;
    }
    expect(tripped).toBeGreaterThan(0);
    expect(tripped).toBeLessThan(400);
  });
});

describe('fogHullAdmits', () => {
  it('answers as the whole rain on every grid point does — near and far eyes, every bearing, steep and level — both where one walk settles a hidden hull and where it cannot', () => {
    const { hullGridCols: cols, hullGridRows: rows } = CONFIG.fog;
    const gate = new World(31, CONFIG.map.playerCap);
    const ref = new World(31, CONFIG.map.playerCap); // its own memo: neither call can warm the other
    const R = gate.map.radius;
    const rng = mulberry32(0xc0221d);
    const met = { seen: 0, settled: 0, walkedOut: 0 };
    const pts = new Float64Array(2 * cols * rows);
    for (let storm = 0; storm < 12; storm++) {
      const frame = storm % 4 === 3 ? uniformRainFrame(gate, 0.2 + rng.next() * 0.8)
        : stormFrame(gate, rng.next() * 9 * CONFIG.zone.beatMs, within(rng, R * 0.3), within(rng, R * 0.3));
      gate.setFogFrameForTest(frame);
      ref.setFogFrameForTest(frame);
      for (let n = 0; n < 500; n++) {
        const reach = n % 10 === 0 ? 80 : n % 3 === 0 ? 3 * RAIN_T : 8 * RAIN_T; // some eyes are in or beside the hull
        const far = rng.next() * reach;
        const ang = n % 7 === 0 ? (Math.floor(rng.next() * 8) * Math.PI) / 4 : rng.next() * 2 * Math.PI;
        const half = n % 25 === 0 ? R * 1.02 : R * 0.6; // some lie at the rim, or past it
        const ax = within(rng, half);
        const ay = within(rng, half);
        const sightU = far * (0.4 + rng.next());
        const q = {
          ax, ay, cx: ax + Math.cos(ang) * far, cy: ay + Math.sin(ang) * far, heading: rng.next() * 2 * Math.PI,
          lengthU: 40 + rng.next() * 240, beamU: 8 + rng.next() * 30, sightU, hullSightU: sightU + rng.next() * reach,
        };
        fogHullGrid(q.cx, q.cy, q.heading, q.lengthU, q.beamU, cols, rows, pts);
        let want = false;
        for (let k = 0; k < cols * rows; k++) {
          const [px, py] = [pts[2 * k], pts[2 * k + 1]];
          const haze = fogHazeDepth(Math.sqrt((px - ax) ** 2 + (py - ay) ** 2), q.sightU, q.hullSightU, RAIN_T);
          want ||= ref.fogDepthAlong(ax, ay, px, py) <= RAIN_T - haze;
        }
        const before = gate.fogWalks;
        expect(gate.fogHullAdmits(q), `storm ${storm} #${n}`).toBe(want);
        if (want) met.seen += 1;
        else if (gate.fogWalks - before <= 2) met.settled += 1; // one point, then the corridor
        else met.walkedOut += 1;
      }
    }
    expect(Math.min(met.seen, met.settled, met.walkedOut)).toBeGreaterThan(0);
  });
});
