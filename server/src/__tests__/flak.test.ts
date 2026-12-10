// THE FLAK GUN (Story 8.15, Eric rulings 2026-09-28, epic-8 amendments 96(f),
// 105 and 106) — the I/O matrix's flak rows through World.step():
//   * one shell per click to the clicked point, bursting in a blast for D hp
//     at the centre falling toward the rim (`rimFactor`, Story 9.12; flat
//     with range since Story 11.1) per hull inside it (`hc`), on a reload;
//   * a hull crossing the path takes the bodyblock hit and stops the shell;
//   * the ORDNANCE side effect (amendment 105): an ENEMY torpedo inside the
//     blast is REMOVED — no boom, no damage, no `hc` — and the shooter's OWN
//     fish are immune; removal re-checks the fish's LIVE point;
//   * a burst chains into armed non-captive mines like any burst;
//   * the reveal carries `w: 'flak'`; a click while reloading is `cooling`.

import { describe, it, expect, vi } from 'vitest';
import {
  CONFIG,
  flakRimFactor,
  hullSilhouette,
  pointPolygonDistance,
  settleBlow,
  transformPolygon,
  type GameEvent,
  type InputMsg,
  type ShellState,
} from '@salvo/shared';
import { World, type ShipRecord } from '../game/world.js';
import { flatRaster } from './islandFixture.js';
import { mountDeckGun, neutralize } from './deckGunFixture.js';

const FLAK = CONFIG.flak;
const SLOT_GUN = 0;

function bareWorld(seed = 16): World {
  const w = new World(seed);
  w.map.islands.length = 0;
  w.map.heightRaster = flatRaster();
  return w;
}

function flakker(w: World, id: string, x = 0, y = 0, heading = 0): ShipRecord {
  // NEUTRAL index (deckGunFixture): this file reads CONFIG.flak verbatim.
  const rec = mountDeckGun(neutralize(w.addShip(id, id.toUpperCase(), 'captain', 'bismarck', undefined, undefined)), 'flak');
  rec.state = { x, y, heading, speed: 0 };
  return rec;
}

function hull(w: World, id: string, x: number, y: number, heading = Math.PI / 2): ShipRecord {
  const rec = neutralize(w.addShip(id, id.toUpperCase(), 'captain', 'yamato', undefined, undefined));
  rec.state = { x, y, heading, speed: 0 };
  return rec;
}

function makeInput(patch: Partial<InputMsg>): InputMsg {
  return { seq: 1, throttle: 0, rudder: 0, aim: 0, fireSeq: 0, aimDist: 0, slot: SLOT_GUN, fireT: 0, actSeq: 0, act: 0, hornSeq: 0, held: false, sec: false, ...patch };
}

/** Click at `dist` along `aim`, then run until the shell resolves. */
function click(w: World, id: string, dist: number, aim = 0, seq = 1): GameEvent[] {
  w.submitInput(id, makeInput({ seq, fireSeq: seq, aimDist: dist, aim }));
  const log: GameEvent[] = [];
  for (let i = 0; i < 60; i++) {
    w.step();
    log.push(...w.tickEvents);
    if (i > 0 && ![...w.shells.values()].some((s) => s.kind === 'shell')) break;
  }
  return log;
}

/** A live torpedo parked at (x, y), running +y slowly, owned by `ownerId`. */
function fish(w: World, id: string, ownerId: string, x: number, y: number): ShellState {
  const s: ShellState = {
    id, ownerId, x, y, vx: 0, vy: 1, distLeft: 5000, bornAt: w.now, kind: 'torp', family: null,
    damage: CONFIG.torpedo.damage, hitRadius: CONFIG.torpedo.hitRadius, targetX: null, targetY: null,
    burstRadius: 0, contactDamage: CONFIG.torpedo.damage, hits: CONFIG.torpedo.hits,
  };
  w.shells.set(id, s);
  return s;
}

const count = (log: readonly GameEvent[], k: string): number => log.filter((e) => e.k === k).length;

/** The rim hit (Story 9.12) on a hull whose NEAREST outline point is `d` u
 *  off the burst centre: settleBlow(D × flakRimFactor(d)) (flat with range,
 *  Story 11.1). */
const falloffAt = (d: number): number =>
  settleBlow(FLAK.damage * flakRimFactor(d, FLAK.burstRadius, FLAK.rimFactor));
/** Every click distance this file uses: inside the flak's Tier I reach. */
const NEAR_CLICK = 300;
/** u — how far the target hull's (the default hull, broadside-on along y,
 *  heading π/2) NEAREST outline point toward a burst dead astern sits short of
 *  its centre: measured off the shared silhouette (Story 10.4 — the traced
 *  hulls have blunt ends, so it is read, never hand-copied). */
const TIP_U = ((): number => {
  const y0 = 1000;
  return y0 - pointPolygonDistance({ x: 0, y: 0 }, transformPolygon(hullSilhouette('yamato'), 0, y0, Math.PI / 2));
})();
/** u — the fixture offset used across this file: inside the blast (read off CONFIG). */
const OFF = 0.6 * FLAK.burstRadius;
/** The fixture used across this file: a broadside-on hull at (300, TIP_U + OFF), stern OFF off the burst. */
const AT_OFF = falloffAt(OFF);

describe('the flak gun — a cannon-pattern burst gun with Eric\'s numbers (amendment 105)', () => {
  it('mounts the flak module in slot 0 with a full pool, its Tier I stats read off CONFIG.flak, its own range dial, the AR44 mask', () => {
    const w = bareWorld();
    const a = flakker(w, 'a');
    expect(a.loadout[SLOT_GUN].equipmentId).toBe('flak');
    expect(a.loadout[SLOT_GUN].state).toEqual({ n: FLAK.maxAmmo, reloadMsLeft: 0 });
    expect(a.stats.equipment.flak).toMatchObject({
      maxAmmo: FLAK.maxAmmo, reloadMs: FLAK.reloadMs, damage: FLAK.damage, burstRadius: FLAK.burstRadius, contactDamage: FLAK.contactDamage,
    });
    expect(a.stats.equipment.flak.rangeU).toBe(CONFIG.flak.rangeU); // its own dial (Story 9.8, ruling 125; a hectometer fact since Story 11.2)
  });

  it('a click at 300 u: the shell bursts AT the click, the falloff hit to a hull inside the blast, one `hc`, `w: flak`', () => {
    const w = bareWorld();
    const a = flakker(w, 'a');
    const b = hull(w, 'b', 300, TIP_U + OFF); // broadside-on, its tip inside the blast, clear of the shell's path
    const log = click(w, 'a', 300);
    expect(count(log, 'burst')).toBe(1);
    const burst = log.find((e) => e.k === 'burst') as { x: number; y: number };
    expect(burst.x).toBeCloseTo(300, 3);
    expect(burst.y).toBeCloseTo(0, 3);
    expect(b.hp).toBe(b.stats.maxHp - AT_OFF);
    expect(count(log, 'hc')).toBe(1);
    expect(count(log, 'sp')).toBe(0);
    expect(a.damageDealt).toBe(AT_OFF);
    for (const e of log) if (e.k === 'shell') expect(e.w).toBe('flak');
    expect(count(log, 'mz')).toBe(1);
    // One round spent from the pool.
    expect(a.loadout[SLOT_GUN].state!.n).toBe(FLAK.maxAmmo - 1);
  });

  it('a second click while reloading is refused `cooling` on the wire; no arc denial exists for any gun', () => {
    const w = bareWorld();
    const a = flakker(w, 'a');
    a.loadout[SLOT_GUN].state = { n: 1, reloadMsLeft: 1e9 }; // the last round, its reload far off — whatever the pool's size
    click(w, 'a', 300);
    w.submitInput('a', makeInput({ seq: 2, fireSeq: 2, aimDist: 300, aim: Math.PI })); // dead astern: still legal
    w.step();
    expect(w.denialsFor('a')).toEqual([{ slot: SLOT_GUN, reason: 'cooling', seq: 2 }]);
    expect(a.loadout[SLOT_GUN].state!.n).toBe(0);
  });

  it('BODYBLOCK: a hull crossing the shell\'s path takes the contact hit, one `hc`, and the shell is consumed (no burst)', () => {
    const w = bareWorld();
    const a = flakker(w, 'a');
    const b = hull(w, 'b', 200, 0); // broadside-on ACROSS the line of fire, 200 u short of the 400 u click
    const log = click(w, 'a', 400);
    expect(b.hp).toBe(b.stats.maxHp - FLAK.contactDamage);
    expect(count(log, 'hc')).toBe(1);
    expect(count(log, 'burst')).toBe(0);
    expect(count(log, 'boom')).toBe(1);
  });

  it('a burst over open water is fall of shot: one `sp`, no `hc`', () => {
    const w = bareWorld();
    flakker(w, 'a');
    const log = click(w, 'a', 300);
    expect(count(log, 'burst')).toBe(1);
    expect(count(log, 'sp')).toBe(1);
    expect(count(log, 'hc')).toBe(0);
  });
});

// EVERY DECK GUN FIRES INTO ITS OWN LIT-UP AREA (Eric ruling 2026-09-29,
// amendment 114): R2.15's reach extension applies to the flak gun exactly as
// to the cannon — own live zone over the far point = the clicked distance; an
// ENEMY's flare, or none, clamps to the gun's own reach (its Tier I dial since
// Story 9.8, ruling 125).
describe('the lit-zone reach — the flak gun fires into its own flare (amendment 114)', () => {
  /** u — a click past the gun's Tier I reach (Story 9.8: derived, never a literal). */
  const FAR = CONFIG.flak.rangeU + 140;
  // THE RIM SEAT (Story 11.2): the reach is longer than the board's radius, so
  // a shot from the origin would be clamped by the map disk first. The gunner
  // sits one hull length inside the WEST rim and fires EAST across the board;
  // `x0` is the seat, and every expectation is a distance from it.
  function litClick(owner: string | null): { w: World; a: ShipRecord; x0: number } {
    const w = bareWorld();
    const x0 = -(w.map.radius - CONFIG.shipClasses.bismarck.hull.length);
    const a = flakker(w, 'a', x0);
    expect(x0 + FAR).toBeLessThan(w.map.radius); // the far click is on the water
    if (owner !== null) {
      w.litZones.set('z1', {
        id: 'z1', ownerId: owner, x: x0 + FAR, y: 0, r: 120, until: 10 * 60 * 1000,
      });
    }
    w.submitInput('a', makeInput({ seq: 1, fireSeq: 1, aimDist: FAR }));
    w.step();
    return { w, a, x0 };
  }

  it('a click past reach into an OWN live lit zone lands the shell at the click', () => {
    const { w, a, x0 } = litClick('a');
    expect(a.stats.equipment.flak.rangeU).toBe(CONFIG.flak.rangeU);
    expect(FAR).toBeGreaterThan(CONFIG.flak.rangeU);
    const shells = [...w.shells.values()];
    expect(shells).toHaveLength(1);
    expect(shells[0].targetX).toBeCloseTo(x0 + FAR, 6);
  });

  it('the same click into an ENEMY zone, or with no zone, clamps to the gun reach', () => {
    for (const owner of ['b', null]) {
      const { w, x0 } = litClick(owner);
      const shells = [...w.shells.values()];
      expect(shells, `owner=${owner}`).toHaveLength(1);
      expect(shells[0].targetX, `owner=${owner}`).toBeCloseTo(x0 + CONFIG.flak.rangeU, 6);
    }
  });
});

describe('the ORDNANCE side effect (amendment 105) — a burst removes ENEMY fish, never the shooter\'s own', () => {
  it('an enemy torpedo inside the blast is REMOVED: no boom, no damage, no `hc`, its water orphaned', () => {
    const w = bareWorld();
    const a = flakker(w, 'a');
    hull(w, 'b', 2000, 2000); // the fish's owner, far away
    const f = fish(w, 'enemy-fish', 'b', 300, FLAK.burstRadius / 2);
    const log = click(w, 'a', 300);
    expect(w.shells.has('enemy-fish')).toBe(false);
    expect(count(log, 'burst')).toBe(1);
    // ONE boom in the whole run: the flak shell's own. The fish left silently.
    expect(log.filter((e) => e.k === 'boom').map((e) => (e as { id: string }).id)).toEqual([]);
    expect(count(log, 'hc')).toBe(0);
    expect(count(log, 'sp')).toBe(1); // a burst that resolved no HULL is fall of shot
    expect(count(log, 'dmg')).toBe(0);
    expect(a.damageDealt).toBe(0);
    expect(f.ownerId).toBe('b'); // (the record is simply gone from flight)
    for (const s of w.ships.values()) expect(s.seenBallistics.has('enemy-fish')).toBe(false);
  });

  it('the shooter\'s OWN fish inside the blast is untouched — and a hull in the same blast still takes its hit', () => {
    const w = bareWorld();
    const a = flakker(w, 'a');
    const b = hull(w, 'b', 300, TIP_U + OFF); // tip inside the blast (see above)
    fish(w, 'own-fish', 'a', 300, -FLAK.burstRadius / 2);
    fish(w, 'enemy-fish', 'b', 300, -FLAK.burstRadius / 2 - 5);
    const log = click(w, 'a', 300);
    expect(w.shells.has('own-fish')).toBe(true); // immune: the owner's own ordnance
    expect(w.shells.has('enemy-fish')).toBe(false); // removed
    expect(b.hp).toBe(b.stats.maxHp - AT_OFF);
    expect(count(log, 'hc')).toBe(1); // the hull, not the fish, earns the mark
  });

  it('a fish OUTSIDE the blast survives; a fish inside is gone the same tick and never steps again', () => {
    const w = bareWorld();
    flakker(w, 'a');
    hull(w, 'b', 2000, 2000);
    fish(w, 'far', 'b', 300, FLAK.burstRadius + 10); // outside the blast
    fish(w, 'near', 'b', 300, FLAK.burstRadius - 10); // inside
    click(w, 'a', 300);
    expect(w.shells.has('far')).toBe(true);
    expect(w.shells.has('near')).toBe(false);
    expect(w.torpWakes.has('near')).toBe(false); // its ribbon detached into the orphan store
  });

  it('a fish never reaches the burst DAMAGE loop: no burstDamage call for it, and a fish-only blast is `sp`, not `hc`', () => {
    const w = bareWorld();
    flakker(w, 'a');
    hull(w, 'b', 2000, 2000);
    fish(w, 'enemy-fish', 'b', 300, FLAK.burstRadius / 2);
    const spy = vi.spyOn(w as unknown as { burstDamage: (shell: unknown, t: { id: string }, at: unknown) => number }, 'burstDamage');
    const log = click(w, 'a', 300);
    expect(w.shells.has('enemy-fish')).toBe(false); // still removed, by the ordnance loop
    expect(spy.mock.calls.some(([, t]) => t.id === 'enemy-fish')).toBe(false);
    expect(count(log, 'sp')).toBe(1);
    expect(count(log, 'hc')).toBe(0);
  });

  it('removal re-checks the fish\'s LIVE point: a fish just inside the rim at memo time that steps just outside before the burst resolves SURVIVES', () => {
    const w = bareWorld();
    flakker(w, 'a', 0, -400); // X: a flak shell in flight this tick (aimed far), built first in the Map
    flakker(w, 'c', 0, 0); //     Y: the resolving flak shell, launched AFTER the fish
    hull(w, 'b', 2000, 2000);
    w.submitInput('a', makeInput({ seq: 1, fireSeq: 1, aimDist: 600, aim: 0 }));
    w.step(); // X launched
    const f = fish(w, 'enemy-fish', 'b', 300, FLAK.burstRadius - 1); // Map order: X, fish, (Y)
    f.vy = 0.001; // parked (speed must be > 0 to stay in flight)
    w.submitInput('c', makeInput({ seq: 1, fireSeq: 1, aimDist: 300, aim: 0 }));
    w.step(); // Y launched
    const y = [...w.shells.values()].find((s) => s.ownerId === 'c' && s.kind === 'shell')!;
    expect(y).toBeDefined();
    let resolved = false;
    for (let i = 0; i < 40 && !resolved; i++) {
      const step = FLAK.shellSpeed * (CONFIG.tick.simDtMs / 1000);
      const left = Math.hypot(y.targetX! - y.x, y.targetY! - y.y);
      if (left <= step) {
        // Y resolves THIS tick: X steps first (memoizing the fish 1 u inside the rim),
        // then the fish runs 3 u out to 2 u past it, then Y bursts.
        f.x = 300;
        f.y = FLAK.burstRadius - 1;
        f.vy = 3 / (CONFIG.tick.simDtMs / 1000);
        resolved = true;
      }
      w.step();
    }
    expect(resolved).toBe(true);
    expect(w.shells.has(y.id)).toBe(false); // Y burst
    expect([...w.shells.values()].some((s) => s.ownerId === 'a' && s.kind === 'shell')).toBe(true); // X still flying: it memoized
    expect(f.y).toBeCloseTo(FLAK.burstRadius + 2, 6);
    expect(w.shells.has('enemy-fish')).toBe(true); // outside the blast when it went off
  });

  it('a burst COVERING a mine off the click pops it — the whole blast lands on mines (Story 9.12, epic-9 amendment 184(i)); one just past the reach is untouched', () => {
    const w = bareWorld();
    flakker(w, 'a');
    const reach = FLAK.burstRadius + CONFIG.mine.hitRadiusU;
    w.mines.set('m1', { id: 'm1', ownerId: 'b', x: 300, y: FLAK.burstRadius / 2, armedAt: 0, kind: 'naval', hp: 1 }); // frail: any blow pops it
    w.mines.set('m2', { id: 'm2', ownerId: 'b', x: 300, y: -(reach + 1), armedAt: 0, kind: 'fouling', hp: CONFIG.mine.hp }); // fouling: no chain from m1's blast
    const log = click(w, 'a', 300);
    expect(w.mines.has('m1')).toBe(false); // inside the blast + the marker
    expect(w.mines.get('m2')!.hp).toBe(CONFIG.mine.hp); // past it
    expect(count(log, 'burst')).toBe(1);
    expect(log.some((e) => e.k === 'boom' && (e as { id: string }).id === 'm1')).toBe(true);
  });

  it('a flak click ON a mine pops it in one shell (mines take no rim term — Story 9.12)', () => {
    const w = bareWorld();
    flakker(w, 'a');
    w.mines.set('m1', { id: 'm1', ownerId: 'b', x: 300, y: 0, armedAt: 0, kind: 'naval', hp: settleBlow(FLAK.damage) }); // exactly one near blow
    const log = click(w, 'a', 300);
    expect(w.mines.has('m1')).toBe(false);
    expect(count(log, 'burst')).toBe(1);
    expect(log.some((e) => e.k === 'boom' && (e as { id: string }).id === 'm1')).toBe(true); // the mine's own blast
  });
});

// THE FLAK BURST RIM (Eric 2026-10-16, Story 9.12, forge weapon-balance-math —
// "rim = half damage"; replaces the flat D − 10 of Story 9.8). A caught hull
// takes settleBlow(D × (1 − rimFactor × clamp01(d / burstRadius))),
// d = the distance from the burst centre to the NEAREST point of its outline
// (0 inside). Every click here is `NEAR_CLICK`. The battleship
// below lies broadside-on along y (heading π/2), so its stern tip sits TIP_U
// short of its centre toward the burst at (300, 0).
describe('the flak burst falls from D at the centre toward the rim (Story 9.12)', () => {
  const D = FLAK.damage;
  const R = FLAK.burstRadius;

  it('a burst CENTRED on a hull deals D', () => {
    const w = bareWorld();
    flakker(w, 'a');
    const b = hull(w, 'b', 300, 0); // the burst point sits inside its outline
    click(w, 'a', NEAR_CLICK);
    expect(b.hp).toBe(b.stats.maxHp - D);
  });

  it('a hull whose outline just reaches the rim takes D × (1 − rimFactor), settled once', () => {
    const w = bareWorld();
    flakker(w, 'a');
    const b = hull(w, 'b', 300, TIP_U + R - 0.01); // nearest point just inside the inclusive rim
    click(w, 'a', NEAR_CLICK);
    expect(b.hp).toBe(b.stats.maxHp - falloffAt(R - 0.01));
    expect(falloffAt(R - 0.01)).toBe(settleBlow(D * (1 - FLAK.rimFactor * ((R - 0.01) / R))));
  });

  it('a hull whose outline sits halfway out takes D × (1 − rimFactor / 2)', () => {
    const w = bareWorld();
    flakker(w, 'a');
    const b = hull(w, 'b', 300, TIP_U + R / 2);
    click(w, 'a', NEAR_CLICK);
    expect(b.hp).toBe(b.stats.maxHp - settleBlow(D * (1 - FLAK.rimFactor / 2)));
  });

  it('BEST RESULT: the NEAREST outline point decides, not the centre (a centre outside the blast still takes the near-tip value)', () => {
    const w = bareWorld();
    flakker(w, 'a');
    const b = hull(w, 'b', 300, TIP_U + OFF); // tip inside the blast; the centre further out
    click(w, 'a', NEAR_CLICK);
    expect(b.hp).toBe(b.stats.maxHp - falloffAt(OFF));
  });

  it('the dial is live: rimFactor 0 makes the whole blast deal D', () => {
    const saved = CONFIG.flak.rimFactor;
    (CONFIG.flak as { rimFactor: number }).rimFactor = 0;
    try {
      const w = bareWorld();
      flakker(w, 'a');
      const b = hull(w, 'b', 300, TIP_U + R - 0.01);
      click(w, 'a', NEAR_CLICK);
      expect(b.hp).toBe(b.stats.maxHp - D);
    } finally {
      (CONFIG.flak as { rimFactor: number }).rimFactor = saved;
    }
  });

  it('a 0-DAMAGE arm deals nothing: resolveBurst\'s `damage > 0` gate skips the victims entirely — no hp, no hitShip, no `dmg` (the burst still fires)', () => {
    const saved = CONFIG.flak.damage;
    (CONFIG.flak as { damage: number }).damage = 0;
    try {
      const w = bareWorld();
      flakker(w, 'a');
      const b = hull(w, 'b', 300, 0); // centred: only the damage dial makes the raw blow 0
      const hitShip = vi.spyOn(w as unknown as { hitShip: (...a: unknown[]) => void }, 'hitShip'); // the credit seat: never reached
      const log = click(w, 'a', NEAR_CLICK);
      expect(count(log, 'burst')).toBe(1);
      expect(b.hp).toBe(b.stats.maxHp);
      expect(hitShip).not.toHaveBeenCalled();
      expect(count(log, 'dmg')).toBe(0);
    } finally {
      (CONFIG.flak as { damage: number }).damage = saved;
    }
  });

  it('FLAK ONLY: a cannon burst catching a hull at its rim still deals its flat damage', () => {
    const w = bareWorld();
    // The cannon row (the drones' gun since Story 10.4), mounted for the contrast.
    const a = mountDeckGun(neutralize(w.addShip('a', 'A', 'captain', 'bismarck', undefined, undefined)), 'gun');
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    expect(a.loadout[SLOT_GUN].equipmentId).not.toBe('flak');
    const b = hull(w, 'b', 300, TIP_U + CONFIG.gun.burstRadius - 0.01); // tip at the cannon's rim
    click(w, 'a', 300);
    expect(b.hp).toBe(b.stats.maxHp - a.stats.equipment.gun.damage);
  });
});
