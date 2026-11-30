// The UNIVERSAL STANDARD GUN (Story 1.4, Eric rulings 2026-07-21): 360° (no
// arc), single shot on a 3s reload (a 1-round pool), burst-at-the-clicked-point
// hit rule with bodyblock interception + the proximity exception, hull-
// silhouette-edge spawn (no dead ring), owner burst immunity, and kill credit
// through the burst path. Exercised through the REAL seams: the sinking-
// activation gate for directed shell construction, and full World steps for
// resolution (events collected off tickEvents / buildFrame).

import { describe, it, expect } from 'vitest';
import {
  isAfloat,
  CONFIG,
  damageMultiplierFor,
  hullSilhouette,
  inArc,
  pointPolygonDistance,
  transformPolygon,
  wrapAngle,
  type BallisticEvent,
  type BoomEvent,
  type BurstEvent,
  type DamageEvent,
  type GameEvent,
  type HullId,
  gunReachU as sharedGunReachU,
  FAMILY_SLOT,
} from '@salvo/shared';
import { clampToArc, gunTarget } from '../game/combat.js';
import type { ShipRecord } from '../game/world.js';
import { World } from '../game/world.js';
import { fitClassWeapons } from './classWeapons.js';
import { buildFrame } from '../game/frames.js';
import { circleIsland } from './islandFixture.js';

const HALF_PI = Math.PI / 2;
const SLOT_GUN = 0;

/** What the damage gate LANDS for a raw blow `raw` from `by` on `victim` —
 *  the one armor curve (× damageMultiplierFor(victim ARMOR − attacker POWER),
 *  floored, never below 1). No shipped hull sits at index 100 since Story
 *  10.4, so every expectation reads it rather than the raw row number. */
const blow = (raw: number, victim: ShipRecord, by: ShipRecord): number =>
  raw > 0 ? Math.max(1, Math.floor(raw * damageMultiplierFor(victim.stats.armor - by.stats.power))) : 0;

describe('clampToArc (kept for the torpedo bow arc)', () => {
  it('returns the aim unchanged when already inside the arc', () => {
    expect(clampToArc(HALF_PI, HALF_PI, 0.5)).toBeCloseTo(HALF_PI, 9);
  });

  it('clamps to the near edge when the aim is outside the arc', () => {
    const center = HALF_PI;
    const halfArc = 0.4;
    const clamped = clampToArc(HALF_PI + 1, center, halfArc);
    expect(clamped).toBeCloseTo(wrapAngle(center + halfArc), 9);
    expect(inArc(clamped, center, halfArc + 1e-9)).toBe(true);
  });
});

/** A gun-click input aimed at `aim` with a click distance of `aimDist`.
 *  fireT defaults to the no-claim sentinel (zero latency compensation). */
const gunInput = (aim: number, aimDist = 1000, fireSeq = 1, seq = 1, fireT = 0) =>
  ({ seq, throttle: 0, rudder: 0, aim, fireSeq, aimDist, slot: SLOT_GUN as 0, fireT, actSeq: 0, act: 0, hornSeq: 0, held: false, sec: false });

/** A bare world (islands cleared) with one ship pinned at the origin. */
function armed(seed = 5, hullId: HullId = 'bismarck'): { w: World; a: ShipRecord } {
  const w = new World(seed);
  w.map.islands.length = 0;
  const a = w.addShip('a', 'A', 'captain', hullId, undefined, undefined);
  // THE CLASS WEAPON IS A CARD NOW (Story 8.10, amendment 62): the interim
  // spawn seed is deleted and a hull comes up with gun + Shift and an EMPTY
  // weapon row, so this fixture fits it explicitly through the same applyCard
  // path a real pick takes. Every case below keeps its subject.
  fitClassWeapons(w, a);
  mountDeckGun(a);
  a.state = { x: 0, y: 0, heading: 0, speed: 0 };
  return { w, a };
}

/**
 * THE RIM SEAT (Story 11.2). Every gun reach is longer than the board's
 * radius on the hectometer ruler, so a shot from the origin at full reach
 * leaves the water and the aim clamp (inside the map disk) bites before the
 * range clamp does. A RANGE case seats its gunner one hull length inside the
 * SOUTH rim and fires NORTH (aim HALF_PI) across the whole board. Returns
 * the seat's y.
 */
function seatSouth(w: World, a: ShipRecord): number {
  const y = -(w.map.radius - a.cls.hull.length);
  a.state = { x: 0, y, heading: 0, speed: 0 };
  return y;
}

/** Ticks a shell needs to fly `distU`, plus a few to resolve the burst. */
const flightTicks = (distU: number): number =>
  Math.ceil((distU / CONFIG.gun.shellSpeed) * (1000 / CONFIG.tick.simDtMs)) + 5;

/**
 * THE DECK GUN ON THE BENCH (Story 10.4). A captain's slot 0 is the MAIN
 * BATTERY now; the cannon row (`'gun'`) survives as the PvE drones' gun. This
 * suite guards that ROW's mechanics — 360°, the burst hit rule, the parallel
 * straddle, the lit lift, the D1 back-date — so the fixture mounts it into
 * slot 0 directly (full pool), exactly the slot a drone carries it in. The
 * main battery's own behaviour is pinned in its own suite.
 */
function mountDeckGun(a: ShipRecord): void {
  a.loadout[SLOT_GUN] = { equipmentId: 'gun', state: { n: a.stats.equipment.gun.maxAmmo, reloadMsLeft: 0 } };
}

/** ONE BARREL — the PvE fleet gun's mount (`cls.gun` keeps one; the player
 *  cannon fires TWO at every tier since Eric 2026-10-16, Story 9.12). The
 *  single-shell geometry and hit-rule cases below pin the zero-offset shell
 *  exactly (on the click, no straddle); the two-shell volley is pinned in the
 *  multi-barrel and BARREL describes. Same stats-side override the
 *  effective-range case uses. */
function oneBarrel(a: ShipRecord): void {
  a.stats = { ...a.stats, equipment: { ...a.stats.equipment, gun: { ...a.stats.equipment.gun, barrels: 1 } } };
}

/** `armed` with the single-barrel mount (see `oneBarrel`). */
function armedOne(seed = 5, hullId: HullId = 'bismarck'): { w: World; a: ShipRecord } {
  const r = armed(seed, hullId);
  oneBarrel(r.a);
  return r;
}

/** Collect every event across `n` steps. */
function stepCollect(w: World, n: number): GameEvent[] {
  const out: GameEvent[] = [];
  for (let i = 0; i < n; i++) {
    w.step();
    out.push(...w.tickEvents);
  }
  return out;
}

const boomsOf = (events: GameEvent[]): BoomEvent[] =>
  events.filter((e): e is BoomEvent => e.k === 'boom');
const burstsOf = (events: GameEvent[]): BurstEvent[] =>
  events.filter((e): e is BurstEvent => e.k === 'burst');
const dmgsOf = (events: GameEvent[]): DamageEvent[] =>
  events.filter((e): e is DamageEvent => e.k === 'dmg');
const shellsOf = (events: GameEvent[]): BallisticEvent[] =>
  events.filter((e): e is BallisticEvent => e.k === 'shell');

// ---------- directed activation: 360°, single shot, shell construction --------

describe('gun activation — 360°, never out-of-arc', () => {
  it.each([
    ['over the bow', 0],
    ['to port', HALF_PI],
    ['dead astern', Math.PI],
    ['to starboard', -HALF_PI],
  ])('fires %s (aim %f) — every bearing activates', (_label, aim) => {
    const { w, a } = armed();
    a.input = gunInput(aim, 300);
    expect(w.sinkingActivationGate(a, SLOT_GUN)).toEqual({ ok: true });
    const [shell] = [...w.shells.values()];
    // Velocity points exactly along the aim — no arc clamp anywhere.
    expect(shell.vx).toBeCloseTo(Math.cos(aim) * CONFIG.gun.shellSpeed, 6);
    expect(shell.vy).toBeCloseTo(Math.sin(aim) * CONFIG.gun.shellSpeed, 6);
  });

  it('the ONLY denial is an empty pool (the shot cooldown)', () => {
    const { w, a } = armed();
    a.input = gunInput(0, 300);
    expect(w.sinkingActivationGate(a, SLOT_GUN)).toEqual({ ok: true }); // pool 1 -> 0
    expect(w.sinkingActivationGate(a, SLOT_GUN)).toEqual({ ok: false, reason: 'no-ammo' });
    expect(a.loadout[SLOT_GUN].state).toEqual({ n: 0, reloadMsLeft: a.stats.equipment.gun.reloadMs });
  });
});

describe('gun shell construction — the burst hit rule rides the projectile', () => {
  it('carries target point, burstRadius, contactDamage, damage from CONFIG', () => {
    const { w, a } = armedOne();
    a.input = gunInput(HALF_PI, 300);
    w.sinkingActivationGate(a, SLOT_GUN);
    const [shell] = [...w.shells.values()];
    expect(shell.kind).toBe('shell');
    expect(shell.damage).toBe(CONFIG.gun.damage);
    expect(shell.contactDamage).toBe(CONFIG.gun.contactDamage);
    expect(shell.burstRadius).toBe(CONFIG.gun.burstRadius);
    expect(shell.hitRadius).toBe(CONFIG.gun.shellRadius);
    // Target = ship CENTER + unit(aim) × aimDist (inside range: unclamped).
    expect(shell.targetX).toBeCloseTo(0, 6);
    expect(shell.targetY).toBeCloseTo(300, 6);
  });

  it('gunTarget clamps the click to the effective range, measured from the CENTER', () => {
    const { w, a } = armedOne();
    const y0 = seatSouth(w, a);
    // The clamp is the EFFECTIVE folded reach — read off stats, never CONFIG.
    const reach = a.stats.equipment.gun.rangeU;
    a.input = gunInput(HALF_PI, 2 * w.map.radius); // a click past every reach
    expect(gunTarget(a, w.map.radius).y).toBeCloseTo(y0 + reach, 6);
    w.sinkingActivationGate(a, SLOT_GUN);
    const [shell] = [...w.shells.values()];
    expect(shell.targetY).toBeCloseTo(y0 + reach, 6); // center-measured — the muzzle never extends reach
    expect(shell.targetX).toBeCloseTo(0, 6);
  });

  it('the beyond-max clamp uses the EFFECTIVE range (ship.stats.equipment.gun.rangeU), not CONFIG', () => {
    // The legacy gunRange upgrade died in the 2.8 strip; the clamp still reads
    // the cached effective stats, so a stats-side range change moves it.
    const { w, a } = armed();
    const y0 = seatSouth(w, a);
    // Widened, but still short of the far rim, so the RANGE clamp is the one
    // that bites (the aim is also clamped inside the map disk).
    const widened = CONFIG.gun.rangeU * 1.1;
    expect(y0 + widened).toBeLessThan(w.map.radius);
    a.stats = { ...a.stats, equipment: { ...a.stats.equipment, gun: { ...a.stats.equipment.gun, rangeU: widened } } };
    a.input = gunInput(HALF_PI, 50000);
    w.sinkingActivationGate(a, SLOT_GUN);
    const [shell] = [...w.shells.values()];
    expect(shell.targetY).toBeCloseTo(y0 + widened, 6);
    expect(widened).toBeGreaterThan(CONFIG.gun.rangeU);
  });
});

describe('gun shell spawn — hull silhouette edge, NO dead ring', () => {
  function spawnFor(hullId: HullId, aim: number): { shell: { x: number; y: number }; a: ShipRecord } {
    const { w, a } = armedOne(5, hullId);
    a.input = gunInput(aim, 400);
    expect(w.sinkingActivationGate(a, SLOT_GUN)).toEqual({ ok: true });
    const [shell] = [...w.shells.values()];
    return { shell, a };
  }

  it.each([
    ['torpedoBoat bow', 'bismarck', 0],
    ['torpedoBoat abeam', 'bismarck', HALF_PI],
    ['torpedoBoat astern', 'bismarck', Math.PI],
    ['battleship bow', 'yamato', 0],
    ['battleship abeam', 'yamato', HALF_PI],
    ['battleship quarter', 'yamato', (3 * Math.PI) / 4],
    ['mineLayer astern (transom notch bearing)', 'warspite', Math.PI],
  ] as const)('%s: spawns just outside the silhouette boundary', (_label, hullId, aim) => {
    const { shell, a } = spawnFor(hullId, aim);
    const poly = transformPolygon(hullSilhouette(hullId), a.state.x, a.state.y, a.state.heading);
    const d = pointPolygonDistance({ x: shell.x, y: shell.y }, poly);
    expect(d).toBeGreaterThan(0); // strictly outside the own hull
    expect(d).toBeLessThanOrEqual(2 * CONFIG.gun.shellRadius + 1); // ...but hugging the edge
  });

  it('REGRESSION (1.3 deferred dead ring): an abeam battleship shell spawns at ~beam/2, not length/2', () => {
    const { shell } = spawnFor('yamato', HALF_PI);
    const bb = CONFIG.shipClasses.yamato.hull;
    expect(shell.y).toBeLessThanOrEqual(bb.beam / 2 + 2 * CONFIG.gun.shellRadius + 1); // ~20u
    expect(shell.y).toBeLessThan(bb.length / 2); // the old 62u+ offset is gone
  });
});

// ---------- World integration: burst resolution --------------------------------

describe('World combat — burst at the clicked point', () => {
  it('a click on an enemy bursts at the click point: ONE burst event + a victim-private dmg', () => {
    const { w, a } = armedOne(1);
    const b = w.addShip('b', 'B', undefined, undefined, undefined, undefined);
    b.state = { x: 0, y: 100, heading: 0, speed: 0 };
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    w.submitInput('a', gunInput(HALF_PI, 100));
    const events = stepCollect(w, 25);
    const bursts = burstsOf(events);
    expect(bursts).toHaveLength(1);
    expect(bursts[0].x).toBeCloseTo(0, 4);
    expect(bursts[0].y).toBeCloseTo(100, 4);
    expect(b.hp).toBe(b.stats.maxHp - blow(a.stats.equipment.gun.damage, b, a)); // full burst damage
    expect(dmgsOf(events)).toEqual([
      { k: 'dmg', id: 'b', amount: blow(a.stats.equipment.gun.damage, b, a), hp: b.hp },
    ]);
  });

  it('a burst catches SEVERAL: every hull within burstRadius takes full damage, one dmg each', () => {
    const { w, a } = armedOne(1);
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    // Two enemies flanking the click point, hulls ~7.5u from it (inside the
    // 15u blast) but 7.5u clear of the shell's flight line (no interception).
    const b = w.addShip('b', 'B', undefined, undefined, undefined, undefined);
    b.state = { x: 12, y: 200, heading: HALF_PI, speed: 0 };
    const c = w.addShip('c', 'C', undefined, undefined, undefined, undefined);
    c.state = { x: -12, y: 200, heading: HALF_PI, speed: 0 };
    w.submitInput('a', gunInput(HALF_PI, 200));
    const events = stepCollect(w, 45);
    expect(burstsOf(events)).toHaveLength(1); // ONE burst event, ever
    const dmgs = dmgsOf(events);
    expect(dmgs.map((e) => e.id).sort()).toEqual(['b', 'c']); // one victim-private dmg each
    for (const dmg of dmgs) expect(dmg.amount).toBe(blow(a.stats.equipment.gun.damage, b, a));
    expect(b.hp).toBe(b.stats.maxHp - blow(a.stats.equipment.gun.damage, b, a));
    expect(c.hp).toBe(c.stats.maxHp - blow(a.stats.equipment.gun.damage, c, a));
  });

  it('bodyblock FAR from the target: interceptor takes contactDamage, NO burst, shell stops', () => {
    const { w, a } = armedOne(1);
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    const b = w.addShip('b', 'B', undefined, undefined, undefined, undefined); // crosses the flight line 200u short of the click
    b.state = { x: 0, y: 300, heading: HALF_PI, speed: 0 };
    w.submitInput('a', gunInput(HALF_PI, 500));
    const events = stepCollect(w, 60);
    expect(burstsOf(events)).toEqual([]); // bodyblocking kills the burst
    const boom = boomsOf(events).find((e) => e.hit === 'b');
    expect(boom).toBeDefined();
    expect(boom!.y).toBeLessThan(300); // stopped at b's hull, well short of the 500u click
    expect(b.hp).toBe(b.stats.maxHp - blow(a.stats.equipment.gun.contactDamage, b, a)); // the SMALLER contact damage
    expect(dmgsOf(events)).toEqual([
      { k: 'dmg', id: 'b', amount: blow(a.stats.equipment.gun.contactDamage, b, a), hp: b.hp },
    ]);
  });

  it('bodyblock NEAR the target (proximity exception): full burst at the TARGET, no double-dipping', () => {
    const { w, a } = armedOne(1);
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    const b = w.addShip('b', 'B', undefined, undefined, undefined, undefined); // hull straddles the click point itself
    // A long shot, well inside the folded reach and on the water.
    const click = 0.4 * a.stats.equipment.gun.rangeU;
    b.state = { x: 0, y: click - 5, heading: HALF_PI, speed: 0 };
    w.submitInput('a', gunInput(HALF_PI, click));
    const events = stepCollect(w, flightTicks(click));
    const bursts = burstsOf(events);
    expect(bursts).toHaveLength(1);
    expect(bursts[0].y).toBeCloseTo(click, 4); // burst ALWAYS centers on the target xy
    // Burst damage only — never contact + burst on the same shell.
    expect(b.hp).toBe(b.stats.maxHp - blow(a.stats.equipment.gun.damage, b, a));
    expect(dmgsOf(events)).toEqual([
      { k: 'dmg', id: 'b', amount: blow(a.stats.equipment.gun.damage, b, a), hp: b.hp },
    ]);
  });

  it('the OWNER is never damaged by its own burst (click inside/at the own hull)', () => {
    const { w, a } = armedOne(1);
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    w.submitInput('a', gunInput(HALF_PI, 5)); // click right at the own hull
    const events = stepCollect(w, 10);
    expect(burstsOf(events)).toHaveLength(1); // it DOES burst at the click point...
    expect(a.hp).toBe(a.stats.maxHp); // ...harmlessly (owner immunity)
    expect(dmgsOf(events)).toEqual([]);
  });

  it('POINT-BLANK inside the muzzle: a battleship click 40u off the bow still bursts there (no inner dead ring)', () => {
    // REGRESSION: a click nearer than the ~64u muzzle-spawn distance used to
    // spawn the shell PAST the target flying outward → splash, never bursting —
    // a ~64u inner dead zone. The shell now spawns AT the click, so the next
    // tick bursts there (independent of muzzle velocity, standardized at
    // 850 u/s for the whole gun family — Eric 2026-11-22; the 500 was 2026-07-25).
    const { w, a } = armedOne(1, 'yamato');
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    // Hulls are SOLID since Story 9.5: the enemy cannot sit inside the
    // battleship's beam any more, so it stands bow-on to the click — its tip
    // 12 u from (40,0), clear of the battleship's flank there.
    const b = w.addShip('b', 'B', undefined, undefined, undefined, undefined);
    b.state = { x: 40, y: 12 + b.cls.hull.length / 2, heading: -HALF_PI, speed: 0 }; // tip 12 u off the click
    w.submitInput('a', gunInput(0, 40)); // 40u off the bow — well inside the muzzle
    const events = stepCollect(w, 5);
    const bursts = burstsOf(events);
    expect(bursts).toHaveLength(1);
    expect(bursts[0].x).toBeCloseTo(40, 3);
    expect(bursts[0].y).toBeCloseTo(0, 3);
    expect(b.hp).toBe(b.stats.maxHp - blow(a.stats.equipment.gun.damage, b, a)); // full burst
  });

  it('aimDist 0 bursts at the OWN center: owner immune, an adjacent enemy still takes full damage', () => {
    // Hulls are SOLID since Story 9.5: nothing can stand inside the gun's
    // 15 u burst of a battleship's centre without being inside the
    // battleship, so the shooter is a torpedo boat and the enemy stands
    // bow-on to its beam, tip 7 u from the burst point.
    const { w, a } = armedOne(1, 'bismarck');
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    const b = w.addShip('b', 'B', undefined, undefined, undefined, undefined);
    // Tip just clear of the shooter's half-beam, inside the 15 u burst.
    b.state = { x: 0, y: a.cls.hull.beam / 2 + 2 + b.cls.hull.length / 2, heading: -HALF_PI, speed: 0 };
    w.submitInput('a', gunInput(HALF_PI, 0)); // aimDist 0 — target = own center
    const events = stepCollect(w, 5);
    const bursts = burstsOf(events);
    expect(bursts).toHaveLength(1);
    expect(bursts[0].x).toBeCloseTo(0, 3);
    expect(bursts[0].y).toBeCloseTo(0, 3);
    expect(a.hp).toBe(a.stats.maxHp); // owner immune to its own burst
    expect(b.hp).toBe(b.stats.maxHp - blow(a.stats.equipment.gun.damage, b, a));
  });

  it('MAP EDGE: a rim ship firing outward at an in-range point bursts at the clamped point, not the rim', () => {
    // REGRESSION (Fix 4): gunTarget now clamps the click inside the water disk,
    // so an in-range shot past the rim bursts just inside the edge instead of
    // the map-edge crossing winning and silently expiring the shell.
    const { w, a } = armedOne(1);
    const R = w.map.radius;
    a.state = { x: R - 200, y: 0, heading: 0, speed: 0 };
    expect(R - 200 + 300).toBeGreaterThan(R); // the click WOULD land past the rim
    expect(a.stats.equipment.gun.rangeU).toBeGreaterThan(300); // ...but 300u is within effective range
    w.submitInput('a', gunInput(0, 300));
    const events = stepCollect(w, 90);
    const bursts = burstsOf(events);
    expect(bursts).toHaveLength(1); // it bursts, not expires
    expect(Math.hypot(bursts[0].x, bursts[0].y)).toBeLessThanOrEqual(R); // in-bounds
    expect(bursts[0].x).toBeCloseTo(R - 1, 0); // clamped just inside the rim
  });

  it('kill credit flows through the burst path: sunk by the firer, kill + banked point', () => {
    const { w, a } = armedOne(1);
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    const b = w.addShip('b', 'B', undefined, undefined, undefined, undefined);
    b.state = { x: 0, y: 100, heading: 0, speed: 0 };
    b.hp = blow(a.stats.equipment.gun.damage, b, a); // one burst finishes it
    w.submitInput('a', gunInput(HALF_PI, 100));
    const events = stepCollect(w, 25);
    expect(isAfloat(b.lifecycle)).toBe(false);
    expect(a.kills).toBe(1);
    expect(b.deaths).toBe(1);
    expect(a.bankedLevels).toBe(1); // the kill banked an upgrade point
    expect(events.some((e) => e.k === 'sunk' && e.id === 'b' && e.by === 'a')).toBe(true);
  });

  it('an island short of the click point stops the shell dead: boom, no damage, no burst', () => {
    const { w, a } = armedOne(2);
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    const b = w.addShip('b', 'B', undefined, undefined, undefined, undefined);
    b.state = { x: 0, y: 300, heading: 0, speed: 0 };
    w.map.islands.push(circleIsland(0, 100, 30));
    w.submitInput('a', gunInput(HALF_PI, 300));
    const events = stepCollect(w, 60);
    expect(burstsOf(events)).toEqual([]);
    expect(dmgsOf(events)).toEqual([]);
    expect(b.hp).toBe(b.stats.maxHp);
    const [boom] = boomsOf(events);
    expect(boom.hit).toBeUndefined();
    expect(boom.y).toBeLessThan(100); // splashed on the rock's near face
  });

  it('an island INSIDE the would-be blast still bursts (proximity exception, plain radius query)', () => {
    const { w, a } = armedOne(2);
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    // Island surface reaches to within burstRadius of the 500u click point.
    w.map.islands.push(circleIsland(0, 480, 30));
    w.submitInput('a', gunInput(HALF_PI, 500));
    const events = stepCollect(w, 90);
    const bursts = burstsOf(events);
    expect(bursts).toHaveLength(1);
    expect(bursts[0].y).toBeCloseTo(500, 4); // bursts at the TARGET, not the island face
    expect(boomsOf(events)).toEqual([]);
  });

  it('a clean click with nothing near the target bursts there (no boom, no dmg)', () => {
    const { w } = armedOne(3);
    w.submitInput('a', gunInput(HALF_PI, 200));
    const events = stepCollect(w, 60);
    expect(burstsOf(events)).toEqual([expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) })]);
    expect(burstsOf(events)[0].x).toBeCloseTo(0, 4);
    expect(burstsOf(events)[0].y).toBeCloseTo(200, 4);
    expect(boomsOf(events)).toEqual([]);
    expect(dmgsOf(events)).toEqual([]);
  });
});

// ---------- EVERY SHELL THAT CONNECTS DEALS DAMAGE (Eric ruling 2026-08-05) ---
//
// A TWIN/TRIPLE MOUNT fires `barrels` real shells per click, each with its own
// burst point, and at fighting range those bursts OVERLAP (3° apart, 15u blast:
// they separate only past ~573u of a 660u base range). Story 2.8's review added
// a same-click salvo ledger that held one victim to ONE application per click —
// so two of the three shells did nothing and the two rare MOUNT cards added no
// single-target damage at all. (Since Eric 2026-10-16, Story 9.12, the
// cannon fires TWO barrels at EVERY tier — `CONFIG.gun.barrels`, no barrel
// rungs; the pins below fire the twin on its ±6 u tracks.)
//
// RULING (2026-08-05): "everything that connects should deal damage." The
// ledger, the tag, and both gates are DELETED. The one-hit-kill law governs a
// single SHELL, not a single click. What survives untouched is the PER-SHELL
// rule: one shell hits one hull at most once (contact XOR burst, never both).

describe('multi-barrel click — every shell that connects deals its own damage', () => {
  /** A twin-mount gun: the CANNON ladder at tier II (ONE deckGun card; two
   *  barrels at every tier since Story 9.12). The geometry below is built on
   *  the twin's ±6 u tracks, so it stays two. */
  function twinMount(seed = 11): { w: World; a: ShipRecord } {
    const { w, a } = armed(seed);
    w.applyCard(a, 'deckGun');
    // The twin is a FIXTURE: the geometry below is built on two ±6 u tracks,
    // so the mount is set to two barrels here rather than read off the dial.
    a.stats = { ...a.stats, equipment: { ...a.stats.equipment, gun: { ...a.stats.equipment.gun, barrels: 2 } } };
    return { w, a };
  }

  it('TWO shells fly, both burst, and a hull inside every burst takes BOTH applications', () => {
    const { w, a } = twinMount();
    const b = w.addShip('b', 'B', undefined, undefined, undefined, undefined);
    b.state = { x: 0, y: 100, heading: 0, speed: 0 }; // at the click point: inside both bursts
    w.submitInput('a', gunInput(HALF_PI, 100));
    const events = stepCollect(w, 30);
    expect(shellsOf(events)).toHaveLength(2); // a real 2-shell volley...
    expect(burstsOf(events)).toHaveLength(2); // ...each bursting at its own point
    // ...and TWO damage applications, one per connecting shell (the deleted
    // ledger allowed exactly one).
    const dmgs = dmgsOf(events).filter((e) => e.id === 'b');
    expect(dmgs).toHaveLength(2);
    for (const d of dmgs) expect(d.amount).toBe(blow(a.stats.equipment.gun.damage, b, a));
    expect(b.hp).toBe(b.stats.maxHp - 2 * blow(a.stats.equipment.gun.damage, b, a));
    // A tier-II twin mount is 2 × its tier damage into the hull — a real bite, not a kill.
    expect(isAfloat(b.lifecycle)).toBe(true);
  });

  it('AREA THROUGHPUT still holds: two hulls straddling the fan each take their own hits', () => {
    const { w, a } = twinMount(12);
    const b = w.addShip('b', 'B', undefined, undefined, undefined, undefined);
    b.state = { x: 12, y: 200, heading: HALF_PI, speed: 0 };
    const c = w.addShip('c', 'C', undefined, undefined, undefined, undefined);
    c.state = { x: -12, y: 200, heading: HALF_PI, speed: 0 };
    w.submitInput('a', gunInput(HALF_PI, 200));
    const events = stepCollect(w, 45);
    const dmgs = dmgsOf(events);
    // Each hull sits inside BOTH parallel bursts at this geometry, so each
    // takes TWO applications — and neither one's hits were spent on the
    // other. The counts are the discriminating assertion: under the deleted
    // ledger BOTH of these were exactly 1, so this test fails outright if the
    // salvo rule is ever restored.
    const hitsOn = (id: string) => dmgs.filter((e) => e.id === id);
    expect(hitsOn('b')).toHaveLength(2);
    expect(hitsOn('c')).toHaveLength(2);
    expect(b.hp).toBe(b.stats.maxHp - 2 * blow(a.stats.equipment.gun.damage, b, a));
    expect(c.hp).toBe(c.stats.maxHp - 2 * blow(a.stats.equipment.gun.damage, c, a));
  });

  it('CONTACT from one shell and BURST from another both land on the same hull', () => {
    // The victim lies athwart the tracks at 250u under a 300u click, angled so
    // the geometry splits the volley: one barrel's shell strikes its hull well short
    // of that barrel's burst point (an interception OUTSIDE the would-be blast —
    // a bodyblock, contactDamage), while another barrel's burst point lands
    // within blast radius of the same hull (full damage). Both connected, so
    // both are paid. The no-double-dipping rule they respect is PER SHELL:
    // neither shell hit this hull twice.
    const { w, a } = twinMount(14);
    const b = w.addShip('b', 'B', undefined, undefined, undefined, undefined);
    b.state = { x: -29, y: 250, heading: Math.PI / 4, speed: 0 };
    w.submitInput('a', gunInput(HALF_PI, 300));
    const events = stepCollect(w, 45);
    const amounts = dmgsOf(events).filter((e) => e.id === 'b').map((e) => e.amount);
    // EXACTLY two applications from a two-shell click: one bodyblock and one
    // burst. The LENGTH is what pins the per-shell rule — a shell that
    // double-dipped (contact AND burst on this same hull) would push this to
    // three with a duplicate. (x -29 is the three-barrel case's -35 shifted
    // onto the twin's ±6 tracks: the same hull-to-track geometry.) The
    // deleted ledger would have allowed only the first, so the pair also fails
    // if the salvo rule returns.
    expect(amounts).toHaveLength(2);
    expect([...amounts].sort((x, y) => x - y)).toEqual([blow(a.stats.equipment.gun.contactDamage, b, a), blow(a.stats.equipment.gun.damage, b, a)].sort((x, y) => x - y));
    expect(b.hp).toBe(b.stats.maxHp - blow(a.stats.equipment.gun.contactDamage, b, a) - blow(a.stats.equipment.gun.damage, b, a));
  });
});

// ---------- R2.16: BARREL fires PARALLEL, and straddles -----------------------
//
// Story 7-5 wave 2 replaced the 3° angular fan with PARALLEL TRACKS
// CONFIG.gun.barrelSpacingU apart under the shared straddle law
// (sim/spread.ts parallelOffsets — the same call the client's aim preview
// makes). The server FANNED while the client already PREVIEWED parallel for one
// commit; these cases are what stops that from happening again.

describe('BARREL fires PARALLEL, and straddles (R2.16)', () => {
  /** Fire one gun click of `barrels` shells at range `range` up the +y axis and
   *  return the live shells (fire control runs AFTER stepShells, so a single
   *  step leaves the whole volley in the water). 2 barrels is the PRODUCTION
   *  cannon at every tier (`CONFIG.gun.barrels`, Eric 2026-10-16, Story 9.12 —
   *  no barrel rungs); 1 is the PvE fleet gun; 3 is the fold's clamp ceiling,
   *  set on the stats row so the straddle law's ODD case stays pinned. */
  function volley(range: number, barrels: number, seed: number) {
    const { w, a } = armed(seed);
    if (barrels !== CONFIG.gun.barrels) {
      a.stats = { ...a.stats, equipment: { ...a.stats.equipment, gun: { ...a.stats.equipment.gun, barrels } } };
    }
    expect(a.stats.equipment.gun.barrels).toBe(barrels);
    w.submitInput('a', gunInput(HALF_PI, range));
    w.step();
    return [...w.shells.values()];
  }

  it('THE TRACKS ARE PARALLEL: lateral separation is CONSTANT with range (a fan is not)', () => {
    // Aim is +y, so the lateral axis is x and every burst point shares one y.
    for (const range of [200, 600]) {
      const shells = volley(range, 3, 21);
      expect(shells).toHaveLength(3);
      const xs = shells.map((s) => s.targetX!).sort((p, q) => p - q);
      const ys = shells.map((s) => s.targetY!);
      for (const y of ys) expect(y).toBeCloseTo(range, 6); // same range: not a fan arc
      expect(xs[1] - xs[0]).toBeCloseTo(CONFIG.gun.barrelSpacingU, 9);
      expect(xs[2] - xs[1]).toBeCloseTo(CONFIG.gun.barrelSpacingU, 9);
      // Every shell flies the SAME bearing — the fan's signature is that they
      // do not, and this is what a re-introduced angular step would break.
      const dirs = shells.map((s) => Math.atan2(s.vy, s.vx));
      for (const d of dirs) expect(d).toBeCloseTo(HALF_PI, 9);
    }
  });

  it('the MUZZLES are offset with the targets — a track, not a converging cone', () => {
    const shells = volley(400, 3, 22);
    const spread = (vals: number[]) => Math.max(...vals) - Math.min(...vals);
    // The muzzle spread equals the target spread: both are the same straddle
    // offsets applied to both ends of the track.
    expect(spread(shells.map((s) => s.x))).toBeCloseTo(spread(shells.map((s) => s.targetX!)), 6);
    // ...and every shell flies the same distance.
    const lengths = shells.map((s) => s.distLeft);
    for (const l of lengths) expect(l).toBeCloseTo(lengths[0], 6);
  });

  it('ODD count puts one shell EXACTLY on the click; EVEN straddles it with none on it', () => {
    const odd = volley(300, 3, 23).map((s) => s.targetX!);
    expect(odd.some((x) => Math.abs(x) < 1e-9)).toBe(true); // the middle shell
    const even = volley(300, 2, 24).map((s) => s.targetX!).sort((p, q) => p - q);
    expect(even.every((x) => Math.abs(x) > 1e-9)).toBe(true); // nothing on the click
    expect(even[1] - even[0]).toBeCloseTo(CONFIG.gun.barrelSpacingU, 9);
    expect(even[0] + even[1]).toBeCloseTo(0, 9); // symmetric about it
  });

  it('a SINGLE barrel is byte-identical to the pre-wave-2 geometry (one shell, on the click)', () => {
    const shells = volley(300, 1, 25);
    expect(shells).toHaveLength(1);
    expect(shells[0].targetX).toBeCloseTo(0, 9);
    expect(shells[0].targetY).toBeCloseTo(300, 6);
  });

  it('SIGNALS DO NOT MOVE: a multi-barrel gun salvo still collapses to ONE mz', () => {
    const { w, a } = armed(26);
    expect(a.stats.equipment.gun.barrels).toBe(CONFIG.gun.barrels); // the production mount, Tier I
    w.submitInput('a', gunInput(HALF_PI, 300));
    w.step();
    expect(w.shells.size).toBe(CONFIG.gun.barrels); // every barrel's shell...
    expect(w.tickEvents.filter((e) => e.k === 'mz')).toHaveLength(1); // ...one flash
  });
});

// ---------- R2.15: the STAR-SHELL GUN REACH ----------------------------------

describe('the star-shell gun reach (R2.15) — an OWN lit zone extends the gun', () => {
  // Reaches are longer than the board's radius (Story 11.2), so the gunner
  // sits at the south rim and fires NORTH (`seatSouth`); every expectation is
  // a distance up the aim line from the seat.
  const ZONE_R = 120;
  const FAR_FUTURE = 10 * 60 * 1000;

  /** A click distance past the gunner's CURRENT gun reach, still on the water. */
  function pastReach(w: World, a: ShipRecord): number {
    const dist = a.stats.equipment.gun.rangeU + 2 * ZONE_R;
    expect(a.state.y + dist + ZONE_R).toBeLessThan(w.map.radius);
    return dist;
  }

  /** A live lit zone owned by `by`, `dist` up the aim line from the gunner. */
  function light(w: World, a: ShipRecord, by: string, dist: number, r = ZONE_R): void {
    w.litZones.set('z1', { id: 'z1', ownerId: by, x: a.state.x, y: a.state.y + dist, r, until: FAR_FUTURE });
  }

  /** A world with one rim-seated gunner, a click distance past its reach, and
   *  a live lit zone on that click owned by `by`. */
  function litBoard(by: string, seed = 31) {
    const { w, a } = armed(seed);
    const y0 = seatSouth(w, a);
    const dist = pastReach(w, a);
    light(w, a, by, dist);
    return { w, a, y0, dist };
  }

  it('a click BEYOND gun range but inside your OWN live zone flies the whole way', () => {
    const { w, y0, dist } = litBoard('a');
    w.submitInput('a', gunInput(HALF_PI, dist));
    w.step();
    const shell = [...w.shells.values()][0];
    expect(shell.targetY).toBeCloseTo(y0 + dist, 6);
  });

  it('THE SAME CLICK inside an ENEMY’s zone is clamped to gun range (own flares only)', () => {
    const { w, a, y0, dist } = litBoard('b'); // the zone belongs to someone else
    w.submitInput('a', gunInput(HALF_PI, dist));
    w.step();
    const shell = [...w.shells.values()][0];
    expect(shell.targetY).toBeCloseTo(y0 + a.stats.equipment.gun.rangeU, 6);
  });

  it('an out-of-range click with NO zone at all is clamped exactly as before', () => {
    const { w, a } = armed(32);
    const y0 = seatSouth(w, a);
    w.submitInput('a', gunInput(HALF_PI, pastReach(w, a)));
    w.step();
    expect([...w.shells.values()][0].targetY).toBeCloseTo(y0 + a.stats.equipment.gun.rangeU, 6);
  });

  it('an EXPIRED own zone licenses nothing (live means live)', () => {
    const { w, a, y0, dist } = litBoard('a', 33);
    w.litZones.get('z1')!.until = 0; // already dead when the click resolves
    w.submitInput('a', gunInput(HALF_PI, dist));
    w.step();
    expect([...w.shells.values()][0].targetY).toBeCloseTo(y0 + a.stats.equipment.gun.rangeU, 6);
  });

  it('the zone extends the GUN ONLY — a beyond-range STAR SHELL still clamps to its own range', () => {
    const { w, a } = armed(34, 'yamato');
    const y0 = seatSouth(w, a);
    const slot = a.loadout.findIndex((s) => s.equipmentId === 'starShells');
    expect(slot).toBeGreaterThan(0);
    // THE FLARE'S REAL REACH IS LONGER THAN THE BOARD IS WIDE (Story 11.2), so
    // its range clamp can never bite on the water. Same stats-side override
    // the effective-range case uses: the flare is cut to the gun row's reach,
    // so the clamp under test lands on the board.
    const flareReach = a.stats.equipment.gun.rangeU;
    a.stats = { ...a.stats, equipment: { ...a.stats.equipment, starShells: { ...a.stats.equipment.starShells, rangeU: flareReach } } };
    const dist = pastReach(w, a);
    light(w, a, 'a', dist);
    w.submitInput('a', { ...gunInput(HALF_PI, dist), slot: slot as 0 });
    w.step();
    const shell = [...w.shells.values()][0];
    expect(flareReach).toBeLessThan(dist);
    expect(shell.targetY).toBeCloseTo(y0 + flareReach, 6);
  });

  // THE PROMOTION IS REAL, NOT A MIRROR (Story 7-5 wave 2 cleanup). R2.15
  // shipped implemented TWICE — this legality gate and the client's aim preview
  // (render/weaponArc.ts weaponReachU) — agreeing only because an agent copied
  // one into the other, which is exactly the desync class effectiveStats() and
  // sim/spread.ts exist to prevent. The rule now lives in shared/src/sim/aim.ts
  // and BOTH sides call it. This case drives a REAL World gun click and asserts
  // the shell's burst distance is what the SHARED function says; the client has
  // the matching pin on its side (weaponArc.test.ts), so the two agree
  // TRANSITIVELY through one function rather than by discipline. It fails the
  // moment the server re-grows a private copy of the rule.
  it('the fired reach IS the shared gunReachU, over every branch of the rule', () => {
    type Case = { inRange: boolean; zoneR: number | null; offLine: boolean };
    const cases: Case[] = [
      { inRange: true, zoneR: ZONE_R, offLine: false }, // in range — the zone is irrelevant
      { inRange: false, zoneR: ZONE_R, offLine: false }, // lifted
      { inRange: false, zoneR: null, offLine: false }, // clamped: no own zone at all
      { inRange: false, zoneR: 5, offLine: true }, // clamped: the click misses the zone
    ];
    for (const [i, c] of cases.entries()) {
      const { w, a } = armed(40 + i);
      const y0 = seatSouth(w, a);
      const far = pastReach(w, a);
      const aimDist = c.inRange ? 300 : far;
      if (c.zoneR !== null) light(w, a, 'a', far, c.zoneR);
      // The zone that misses is offset off the aim line so the burst point
      // falls outside it (same distance up the line, wrong bearing).
      if (c.offLine) w.litZones.get('z1')!.x = 400;
      w.submitInput('a', gunInput(HALF_PI, aimDist));
      w.step();
      const shell = [...w.shells.values()][0];
      const want = sharedGunReachU(
        { x: 0, y: y0 },
        HALF_PI,
        aimDist,
        a.stats.equipment.gun.rangeU,
        w.map.radius,
        [...w.litZones.values()].map((z) => ({ x: z.x, y: z.y, r: z.r })),
      );
      // The shell flies to min(click, reach) — the reach is the CLAMP, so an
      // in-range click still bursts at the click. Comparing against the shared
      // reach is what makes this a parity pin rather than a range restatement.
      expect(shell.targetY, `case ${i}`).toBeCloseTo(y0 + Math.min(aimDist, want), 6);
    }
  });

  it('BARREL still straddles at the extended reach (the two features compose)', () => {
    const { w, a } = armed(35);
    const y0 = seatSouth(w, a);
    w.applyCard(a, 'deckGun'); // tier II: the twin barrel (Eric 2026-10-02, amendment 232)
    const dist = pastReach(w, a); // past the tier II reach the card just granted
    light(w, a, 'a', dist);
    w.submitInput('a', gunInput(HALF_PI, dist));
    w.step();
    const shells = [...w.shells.values()];
    expect(shells).toHaveLength(a.stats.equipment.gun.barrels);
    for (const s of shells) expect(s.targetY).toBeCloseTo(y0 + dist, 6);
    const xs = shells.map((s) => s.targetX!).sort((p, q) => p - q);
    expect(xs[1] - xs[0]).toBeCloseTo(CONFIG.gun.barrelSpacingU, 9);
  });
});

// ---------- World fire control: one shot per click, single-shot pool -----------

describe('World fire control — one shot per click (fireSeq), single-shot pool', () => {
  it('REGRESSION: one fireSeq increment fires exactly ONE volley (one shell per barrel) even when the ' +
    'same input re-applies for 20 ticks', () => {
    const { w, a } = armed();
    w.submitInput('a', gunInput(HALF_PI, 300));
    const events = stepCollect(w, 20);
    expect(shellsOf(events)).toHaveLength(a.stats.equipment.gun.barrels);
  });

  it('a click during the reload is consumed, not queued (no deferred shot after reload)', () => {
    const { w, a } = armed();
    w.submitInput('a', gunInput(HALF_PI, 300, 1, 1));
    stepCollect(w, 1); // volley 1 out — the single-shot pool is empty, reloading
    w.submitInput('a', gunInput(HALF_PI, 300, 2, 2)); // click mid-reload, empty pool
    // Step well past the reload end: the mid-reload click must NOT fire late.
    const events = stepCollect(w, CONFIG.gun.reloadMs / CONFIG.tick.simDtMs + 20);
    expect(shellsOf(events)).toHaveLength(0);
    // A FRESH click after the reload fires again (the pool refilled).
    w.submitInput('a', gunInput(HALF_PI, 300, 3, 3));
    expect(shellsOf(stepCollect(w, 2))).toHaveLength(a.stats.equipment.gun.barrels);
  });

  it('a click while dead is consumed — no shot on the respawn tick', () => {
    const { w, a } = armed();
    w.respawnEnabled = false;
    w.sinkShip('a');
    // Story 5.2: a click while SINKING would legitimately fire (amendment 10),
    // so ride out the window first — this test pins the genuinely-dead click.
    w.step(CONFIG.ship.sinkingWindowMs);
    w.submitInput('a', gunInput(HALF_PI, 300, 1, 1)); // click while dead
    w.step();
    expect(shellsOf([...w.tickEvents])).toHaveLength(0); // the dead click never fired
    expect(a.lastFireSeq).toBe(1); // ...but it WAS consumed
    // And the stale click stays consumed across the respawn: no shot fires on
    // (or after) the revive tick.
    w.respawnEnabled = true;
    a.respawnAt = w.now + CONFIG.tick.simDtMs;
    const events = stepCollect(w, 10);
    expect(isAfloat(a.lifecycle)).toBe(true); // it respawned along the way
    expect(shellsOf(events)).toHaveLength(0);
  });

  it('the shell event still reaches other observers through the perception seam', () => {
    const { w, a } = armed(1);
    const b = w.addShip('b', 'B', undefined, undefined, undefined, undefined);
    b.state = { x: 0, y: 100, heading: 0, speed: 0 };
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    w.submitInput('a', gunInput(HALF_PI, 100));
    w.step();
    expect(w.tickEvents.some((e) => e.k === 'shell')).toBe(true);
    expect(buildFrame(w, 'b').events.filter((e) => e.k === 'shell')).toHaveLength(a.stats.equipment.gun.barrels);
  });
});

// ---------- D1: back-dated fire (story 1.5 — firing under latency) --------------

const DT_MS = CONFIG.tick.simDtMs;
// NINE FIXED-ROLE SLOTS (Story 8.5): a hull's class weapon arrives as its
// SPAWN SEED's card and lands in the FIRST weapon slot (2) — the Torpedo
// Boat's torpedo and the Mine Layer's mine rack alike.
const SLOT_TORPEDO = 2;
/** The Mine Layer's mine slot — the same first weapon slot. */
const SLOT_MINE_ML = FAMILY_SLOT.mine; // the E slot since Story 10.5 (families)

/** A weapon-slot click input (torpedo/mine are direction-only; aimDist ignored). */
const slotInput = (slot: number, fireSeq = 1, seq = 1, fireT = 0) =>
  ({ seq, throttle: 0, rudder: 0, aim: 0, fireSeq, aimDist: 0, slot, fireT, actSeq: 0, act: 0, hornSeq: 0, held: false, sec: false });

describe('D1 back-dated fire — honest pre-step, never a teleport', () => {
  it('an honored claim pre-advances the shell by comp along its velocity; the WIRE reveal (frames/perception) shows it further along its flight', () => {
    // Twin worlds, identical except the claim: the sentinel shot pins the
    // muzzle; the back-dated shot must sit exactly comp further along v.
    const mk = (fireT: number) => {
      const { w, a } = armed(7);
      w.setRtt('a', 80); // allowance = min(80+30, 150) = 110
      a.state = { x: 0, y: 0, heading: 0, speed: 0 };
      w.submitInput('a', gunInput(HALF_PI, 400, 1, 1, fireT));
      w.step(); // fires during this step at now = 50
      return { w, a, shell: [...w.shells.values()][0] };
    };
    const plain = mk(0); // sentinel: zero compensation
    const back = mk(10); // claimed 40ms ago at now=50 => comp 40 (within allowance)
    expect(plain.shell.bornAt).toBe(DT_MS); // fired "now"
    expect(back.shell.bornAt).toBe(10); // honored claim
    const comp = DT_MS - 10;
    expect(back.shell.x).toBeCloseTo(plain.shell.x + plain.shell.vx * (comp / 1000), 6);
    expect(back.shell.y).toBeCloseTo(plain.shell.y + plain.shell.vy * (comp / 1000), 6);
    // WIRE-REAL reveal: clients learn of the shell via perception.ballisticScan
    // (the world-tick shell event is dropped by signals.ts — never on the
    // wire). The reveal carries the shell's CURRENT (pre-stepped) position with
    // t = reveal time, so the back-date manifests as the shell materializing
    // further along its flight — AR3's "slightly ahead of the muzzle".
    const ev = shellsOf(buildFrame(back.w, 'a').events)[0];
    expect(ev.x).toBeCloseTo(back.shell.x, 6);
    expect(ev.y).toBeCloseTo(back.shell.y, 6);
    expect(ev.t).toBe(back.w.now);
  });

  it('fireT: 0 (sentinel) with a measured RTT compensates NOTHING — bornAt = now, no pre-step', () => {
    const { w, a } = armed(7);
    w.setRtt('a', 120);
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    w.submitInput('a', gunInput(HALF_PI, 400, 1, 1, 0));
    w.step();
    const [shell] = [...w.shells.values()];
    expect(shell.bornAt).toBe(w.now);
    // Wire reveal via the real frames path: still at the muzzle.
    const ev = shellsOf(buildFrame(w, 'a').events)[0];
    expect({ x: ev.x, y: ev.y }).toEqual({ x: shell.x, y: shell.y });
  });

  it('no measured RTT (null) => zero compensation even for a plausible claim', () => {
    const { w, a } = armed(7);
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    w.submitInput('a', gunInput(HALF_PI, 400, 1, 1, 10)); // claim 40ms ago, but never pinged
    w.step();
    expect([...w.shells.values()][0].bornAt).toBe(w.now);
  });

  it('SPAWN-TICK TERMINAL: a close click within comp·shellSpeed survives the spawn tick at the target point; the burst resolves NEXT tick', () => {
    const { w, a } = armedOne(7);
    w.setRtt('a', 150); // allowance = min(150+30, 150) = 150 (the ceiling)
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    w.submitInput('a', { ...slotInput(0, 0, 1), aimDist: 0 }); // no click; just advance time
    for (let i = 0; i < 4; i++) w.step(); // now = 200
    // Click 60u off the bow (just past the ~54u muzzle) claiming 150ms ago:
    // comp 150 => 19.5u of pre-flight >= the ~8u muzzle->target leg — the
    // pre-step reaches the target point ON the spawn tick.
    w.submitInput('a', gunInput(0, 60, 1, 2, 100));
    w.step(); // now = 250, bornAt = 100
    // Spawn tick: the shell is left ALIVE at the terminal (target) point — no
    // burst, no damage resolves inside fireControl.
    expect(burstsOf([...w.tickEvents])).toEqual([]);
    expect(w.shells.size).toBe(1);
    const [shell] = [...w.shells.values()];
    expect(shell.x).toBeCloseTo(60, 4);
    expect(shell.y).toBeCloseTo(0, 4);
    // WIRE-REAL: the reveal reaches a client frame (frames -> perception ->
    // ballisticScan) after the spawn tick, BEFORE the burst — the invariant
    // "shell event, then burst" holds even for maximally-compensated
    // point-blank shots (the 1.4 muzzleOrTarget one-tick-deferred precedent).
    const revealFrame = buildFrame(w, 'a');
    expect(shellsOf(revealFrame.events)).toHaveLength(1);
    expect(burstsOf(revealFrame.events)).toEqual([]);
    // Next tick: the normal stepShells sweep resolves the burst at the click.
    w.step();
    const bursts = burstsOf([...w.tickEvents]);
    expect(bursts).toHaveLength(1);
    expect(bursts[0].x).toBeCloseTo(60, 4);
    expect(bursts[0].y).toBeCloseTo(0, 4);
    expect(w.shells.size).toBe(0);
  });

  it('NARROW ESCAPE: the pre-step flies through the CURRENT world — an island now in the way stops the shot NEXT tick (no rewind kill)', () => {
    const { w, a } = armedOne(7);
    w.setRtt('a', 150);
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    const b = w.addShip('b', 'B', undefined, undefined, undefined, undefined); // the "escaped" victim, now safely behind a rock
    b.state = { x: 0, y: 40, heading: 0, speed: 0 };
    w.map.islands.push(circleIsland(0, 15, 5));
    w.submitInput('a', { ...slotInput(0, 0, 1), aimDist: 0 });
    for (let i = 0; i < 4; i++) w.step(); // now = 200
    w.submitInput('a', gunInput(HALF_PI, 40, 1, 2, 100)); // click ON b, back-dated 150ms
    w.step();
    // Spawn tick: pre-step ran into the island and stopped there — the shell
    // is left alive at the rock's near face, nothing has resolved yet.
    expect(burstsOf([...w.tickEvents])).toEqual([]);
    expect(dmgsOf([...w.tickEvents])).toEqual([]);
    expect(w.shells.size).toBe(1);
    // Next tick: the sweep resolves the island stop against the live world.
    w.step();
    const events = [...w.tickEvents];
    expect(burstsOf(events)).toEqual([]); // no burst — the rock ate it
    expect(dmgsOf(events)).toEqual([]); // no rewind kill
    expect(b.hp).toBe(b.stats.maxHp);
    const [boom] = boomsOf(events);
    expect(boom.hit).toBeUndefined();
    expect(boom.y).toBeGreaterThan(5); // splashed on the island's near face...
    expect(boom.y).toBeLessThan(16); // ...well short of b's hull at y≈35+
    expect(w.shells.size).toBe(0);
  });

  it('SAME-TICK MUTUAL FIRE: both back-dated point-blank shots survive the spawn tick and resolve next tick — a mutual kill cannot depend on ships-map iteration order', () => {
    const { w, a } = armed(7);
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    const b = w.addShip('b', 'B', undefined, undefined, undefined, undefined);
    b.state = { x: 0, y: 20, heading: 0, speed: 0 };
    a.hp = 1; // one burst sinks either hull
    b.hp = 1;
    w.setRtt('a', 150);
    w.setRtt('b', 150);
    w.submitInput('a', { ...slotInput(0, 0, 1), aimDist: 0 });
    w.submitInput('b', { ...slotInput(0, 0, 1), aimDist: 0 });
    for (let i = 0; i < 4; i++) w.step(); // now = 200
    // Both click the OTHER hull's center with a maximal 150ms back-date: each
    // pre-step reaches its terminal outcome on the spawn tick.
    w.submitInput('a', gunInput(HALF_PI, 20, 1, 2, 100));
    w.submitInput('b', gunInput(-HALF_PI, 20, 1, 2, 100));
    w.step();
    // Spawn tick: BOTH volleys alive (one shell per barrel each), no damage —
    // had a's pre-step resolved its burst inside fireControl, b (iterated
    // later) would already be dead and never fire.
    expect(w.shells.size).toBe(a.stats.equipment.gun.barrels + b.stats.equipment.gun.barrels);
    expect(isAfloat(a.lifecycle)).toBe(true);
    expect(isAfloat(b.lifecycle)).toBe(true);
    // Next tick: both resolve against the tick-start hull list — mutual kill.
    w.step();
    expect(w.shells.size).toBe(0);
    expect(isAfloat(a.lifecycle)).toBe(false);
    expect(isAfloat(b.lifecycle)).toBe(false);
  });

  it('TORPEDO: bornAt back-dates and pre-advances the fish; FR7 owner immunity holds through the pre-step', () => {
    const mk = (fireT: number) => {
      const { w, a } = armed(7);
      w.setRtt('a', 80);
      a.state = { x: 0, y: 0, heading: 0, speed: 0 };
      for (const l of a.launchers) l.a = Math.PI / 2; // trained on the beam (R28: never dead ahead)
      w.submitInput('a', { ...slotInput(SLOT_TORPEDO, 1, 1, fireT), aim: Math.PI / 2, aimDist: 300 }); // a torpedo click names its area (Story 10.6)
      w.step();
      return { w, a, torp: [...w.shells.values()][0] };
    };
    const plain = mk(0);
    const back = mk(10); // comp 40 at now=50
    expect(back.torp.kind).toBe('torp');
    expect(back.torp.bornAt).toBe(10);
    const comp = DT_MS - 10;
    expect(back.torp.x).toBeCloseTo(plain.torp.x + plain.torp.vx * (comp / 1000), 6);
    // FR7: the pre-step ran against CURRENT hulls including the owner's own —
    // permanent owner immunity means the fish is alive and the owner unhurt.
    expect(back.w.shells.size).toBe(1);
    expect(back.a.hp).toBe(CONFIG.shipClasses.bismarck.hp);
  });

  it('MINE (Story 2.8 aimed weapon): an honored fireT claim back-dates the arm clock (armedAt = fireT + armDelay)', () => {
    // The 2.8 flip of the 1.8 no-compensation pin: mines ride the CLICK
    // channel again, so the D1-validated fire time is the placement time and
    // the 3s arm delay counts from it.
    const { w, a } = armed(7, 'warspite'); // the mine rack, in the mine slot (Story 10.5)
    for (let i = 0; i < 40; i++) w.step(); // give the clock room to back-date into
    w.setRtt('a', 80); // allowance = min(80+30, 150) = 110
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    const claim = w.now + CONFIG.tick.simDtMs - 100; // 100ms back from the apply tick — within allowance
    w.submitInput('a', { ...slotInput(SLOT_MINE_ML, 1, 1, claim), aim: Math.PI, aimDist: 40 });
    w.step();
    const [mine] = [...w.mines.values()];
    expect(mine.armedAt).toBe(claim + CONFIG.mine.armDelay);
  });

  it('MINE without a claim: armedAt = now + armDelay (the click baseline)', () => {
    const { w, a } = armed(7, 'warspite');
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    w.submitInput('a', { ...slotInput(SLOT_MINE_ML, 1, 1, 0), aim: Math.PI, aimDist: 40 });
    w.step();
    expect([...w.mines.values()][0].armedAt).toBe(w.now + CONFIG.mine.armDelay);
  });

  it('lastFireT advances ONLY on a successful activation — denials never consume monotonicity', () => {
    const { w, a } = armed(7);
    w.setRtt('a', 80);
    a.state = { x: 0, y: 0, heading: 0, speed: 0 };
    w.submitInput('a', gunInput(HALF_PI, 400, 1, 1, 10));
    w.step(); // fires: accepted fire time = 10 (comp 40 at now=50)
    expect(a.lastFireT).toBe(10);
    // Click again mid-reload (empty pool): denied — lastFireT must not move.
    w.submitInput('a', gunInput(HALF_PI, 400, 2, 2, 60));
    w.step();
    expect(a.lastFireT).toBe(10);
    // After the reload a fresh honored click advances it.
    const ticks = CONFIG.gun.reloadMs / DT_MS + 2;
    for (let i = 0; i < ticks; i++) w.step();
    const claim = w.now + DT_MS - 40;
    w.submitInput('a', gunInput(HALF_PI, 400, 3, 3, claim));
    w.step();
    expect(a.lastFireT).toBe(claim);
  });
});
