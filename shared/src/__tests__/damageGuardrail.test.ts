// Balance guardrails (HULLCRACKER_NOTES "PROBLEMS SO FAR"): no single hit may
// ever kill an undamaged PLAYER-PILOTED class hull — extended to MAX-STACKED
// catalog ladders (Story 2.8). The law is stated PER SHELL and its scope is
// class hulls only (Story 5.6). The torpedo outrun law is retired (Story 8.9,
// Eric 2026-09-11, AR49).

import { describe, it, expect } from 'vitest';
import {
  CATALOG,
  CONFIG,
  LINE_IDS,
  SHIP_CLASS_IDS,
  effectiveStats,
  type LineId,
} from '../index.js';

/** Every line that writes `path`, and the max-stacked hand that does it. */
function maxStackFor(path: string): LineId[] {
  return LINE_IDS.flatMap((id) =>
    CATALOG[id].tiers.some((t) => t.some((e) => e.kind === 'stat' && e.path === path))
      ? new Array<LineId>(CATALOG[id].cap).fill(id)
      : [],
  );
}

const classHps = SHIP_CLASS_IDS.map((c) => CONFIG.shipClasses[c].hp);
// The one-hit-kill LAW protects player-piloted CLASS hulls only (Story 5.6 —
// see the file header).
const minHullHp = Math.min(...classHps);

/** Stats under N copies of one catalog line (the max-stack computation). */
const stacked = (id: LineId, n = CATALOG[id].cap) =>
  effectiveStats(CONFIG.shipClasses.iowa, new Array<LineId>(n).fill(id));

describe('one-hit-kill guardrail — CONFIG bases (player-piloted CLASSES only, Story 5.6)', () => {
  it('gun burst / contact damage cannot one-hit the lightest hull', () => {
    expect(CONFIG.gun.damage).toBeLessThan(minHullHp);
    expect(CONFIG.gun.contactDamage).toBeLessThan(minHullHp);
  });

  it('torpedo and mine damage cannot one-hit the lightest hull', () => {
    expect(CONFIG.torpedo.damage).toBeLessThan(minHullHp);
    expect(CONFIG.mine.damage).toBeLessThan(minHullHp);
  });

  it('broadside PER-SHELL damage cannot one-hit the lightest hull', () => {
    // The cannon's separate `contactDamage` clause is RETIRED with the weapon
    // (Story 7-5 wave 2): the BROADSIDE BARRAGE has no bodyblock number of its
    // own — every shell bursts like a gun shell — so there is no second scalar
    // to bound. The per-SHELL law is what governs a barrage; the whole-barrage
    // total is deliberately outside it, exactly as a multi-barrel gun CLICK is
    // (see 'THE LAW IS PER SHELL' below).
    expect(CONFIG.broadside.damage).toBeLessThan(minHullHp);
  });
});

describe('one-hit-kill guardrail — THE TWO PICKABLE GUNS (Story 8.15, amendments 103–105)', () => {
  it('the MACHINE GUN, restated PER SHELL: its flat damage at cap × 1 barrel stays under the lightest class hull', () => {
    // The machine gun is a STREAM, so the law is stated per shell — the unit
    // the gate sees — exactly as a multi-barrel cannon click is bounded per
    // shell below. One barrel, direct hit, no burst.
    const capped = stacked('machineGun').equipment.machineGun;
    expect(capped.damage * 1).toBeLessThan(minHullHp);
    expect(CONFIG.machineGun.damage).toBeLessThan(minHullHp);
  });

  it('the FLAK burst and bodyblock stay under the floor at every rung', () => {
    const capped = stacked('flak').equipment.flak;
    expect(capped.damage).toBeLessThan(minHullHp);
    expect(capped.contactDamage).toBeLessThan(minHullHp);
  });
});

// NARROWED, NOT WEAKENED (Story 7-5 wave 1, completed by wave 2). ALL FOUR
// damage ladders this describe was written for are now DELETED — Eric: *"The
// gun is absurdly powerful and does not need damage bonuses"* took three of
// them, and `cannonDamage` left with the cannon — so every damage path has NO
// writer at all and is pinned at its CONFIG base by the first describe in this
// file. The general form is kept as a CATALOG SWEEP precisely because there is
// nothing left to sweep: a future damage line lands under the law
// automatically, on the day it lands, instead of needing a new pin.
describe('one-hit-kill guardrail — MAX-STACKED catalog ladders (Story 2.8; player-classes-only scope per Story 5.6)', () => {

  it('the torpedo / mine damage endpoints (base + the authored steps) all stay under the lightest hull', () => {
    // Story 10.3 (Eric 2026-11-04, rulings 5–6): no single torpedo or mine
    // one-shots a captain at any build (a two-tube salvo is a multi-shell case
    // the per-shell law deliberately does not govern). The endpoint is
    // DERIVED: the line's tier-I base plus every authored damage step.
    const tops = [
      ['lightTorpedo', CONFIG.lightTorpedo.damage],
      ['heavyTorpedo', CONFIG.torpedo.damage],
      ['navalMines', CONFIG.mine.damage],
      ['captiveMines', CONFIG.captiveMines.damage],
      ['foulingMines', CONFIG.foulingMines.damage],
      ['supercavTorpedo', CONFIG.supercavTorpedo.damage],
    ] as const;
    for (const [id, base] of tops) {
      const path = `equipment.${id}.damage`;
      const steps = CATALOG[id].tiers
        .flat()
        .filter((e) => e.kind === 'stat' && e.path === path)
        .reduce((sum, e) => sum + (e as { add: number }).add, 0);
      const got = effectiveStats(CONFIG.shipClasses.iowa, maxStackFor(path)).equipment[id].damage;
      expect(got, path).toBe(base + steps);
      expect(got, path).toBeLessThan(minHullHp);
    }
  });

  it('the drafted ladder endpoints land where the spec ruled them', () => {
    // THE DECK GUN LADDER (Story 9.12): the base plus the authored steps,
    // under the lightest class hull.
    const gunSteps = CATALOG.deckGun.tiers
      .flat()
      .filter((e) => e.kind === 'stat' && e.path === 'equipment.gun.damage')
      .reduce((sum, e) => sum + (e as { add: number }).add, 0);
    expect(stacked('deckGun').equipment.gun.damage).toBe(CONFIG.gun.damage + gunSteps);
    expect(stacked('deckGun').equipment.gun.damage).toBeLessThan(minHullHp);
    // With no cards held, every damage row reads its CONFIG base.
    const bs = effectiveStats(CONFIG.shipClasses.yamato);
    const tb = effectiveStats(CONFIG.shipClasses.iowa);
    expect(bs.equipment.broadside.damage).toBe(CONFIG.broadside.damage);
    expect(tb.equipment.gun.damage).toBe(CONFIG.gun.damage);
    expect(tb.equipment.heavyTorpedo.damage).toBe(CONFIG.torpedo.damage);
    expect(tb.equipment.navalMines.damage).toBe(CONFIG.mine.damage);
    expect(tb.equipment.lightTorpedo.damage).toBe(CONFIG.lightTorpedo.damage);
    expect(tb.equipment.captiveMines.damage).toBe(CONFIG.captiveMines.damage);
    expect(tb.equipment.foulingMines.damage).toBe(CONFIG.foulingMines.damage);
  });

  it('THE LAW IS PER SHELL: a max-stacked multi-barrel CLICK may legitimately exceed the floor', () => {
    // Eric ruling 2026-08-05: "every shell that connects deals full damage; the
    // one-hit-kill law governs a single SHELL, not a single click." What CI
    // enforces is the per-shell law: no single shell of the deck gun, at its
    // cap, reaches the lightest hull. A multi-barrel click is deliberately
    // outside it, and so are the shooter's own mines a burst detonates.
    const perShell = stacked('deckGun').equipment.gun.damage;
    expect(perShell).toBeLessThan(minHullHp); // the law, per SHELL — the thing that holds
  });

  // RETIRED (Story 7-5 wave 2): 'AP falloff can only DECREASE a hit'. The
  // ARMOR-PIERCING doctrine, its falloff table and the whole pierce sweep are
  // deleted with the cannon, so there is no falloff left to bound.

  it('the BROADSIDE obeys the per-shell law at every turret count', () => {
    // The LAW is per SHELL, whatever the turret count.
    const maxed = stacked('broadside');
    expect(maxed.equipment.broadside.damage).toBeLessThan(minHullHp); // the law, per SHELL
  });
});

// STAR SHELLS DEAL DAMAGE AGAIN (Story 8.17, Eric 2026-09-29, amendment 130 —
// SUPERSEDING amendment 39's "structurally damageless" and the flipped pin
// that stood here). The CONFIG field is back; the ladder is Eric's whole
// numbers; and the per-shell law holds at every rung.
describe('star shells DEAL DAMAGE again (amendment 130 — supersedes amendment 39)', () => {
  it('the star-shell damage ladder starts at its CONFIG base and every rung stays under the floor', () => {
    const ladder = [1, 2, 3, 4, 5].map((n) => stacked('starShells', n).equipment.starShells.damage);
    expect(ladder[0]).toBe(CONFIG.starShells.damage);
    expect(ladder[0]).toBeGreaterThan(0); // the flare deals damage (amendment 130)
    for (const d of ladder) expect(d).toBeLessThan(minHullHp);
  });

  it('the old incendiary/dazzle doctrine fields are GONE (amendment 134)', () => {
    for (const gone of ['incendiaryRadiusFactor', 'incendiaryDps', 'dazzleSightFactor']) {
      expect(gone in CONFIG.starShells, gone).toBe(false);
    }
  });
});

// PHOSPHOR SHELLS (Story 8.17, amendment 131): the burst is a per-shell hit
// like any other, and the burn is a slow DoT — neither can one-shot a hull.
describe('phosphor shells stay under the one-hit-kill floor (amendment 131)', () => {
  it('the burst ladder starts at its CONFIG base, and burst plus a whole zone of burn stays under the floor at every rung', () => {
    const rows = [1, 2, 3, 4, 5].map((n) => stacked('phosphorShells', n).equipment.phosphorShells);
    expect(rows[0].damage).toBe(CONFIG.phosphorShells.damage);
    for (const r of rows) {
      expect(r.damage).toBeLessThan(minHullHp);
      // The WHOLE burn a zone can deal to a hull that never leaves it, plus
      // the burst, still clears the lightest class hull by a wide margin.
      expect(r.damage + r.dps * (r.zoneDurationMs / 1000)).toBeLessThan(minHullHp);
    }
  });
});
