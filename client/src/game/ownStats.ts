// THE OWN SHIP'S DERIVED STATS: `applyOwnStats` re-pins everything read off
// `effectiveStats()` (the boon desync firewall) whenever a frame changes the
// own class or cards.

import {
  cardBehaviors,
  CONFIG,
  effectiveStats,
  type EffectiveStats,
  hullSilhouette,
  type IndexBonus,
  type ShiftId,
  type ShipClassId,
} from '@salvo/shared';
import { ownReachFromStats } from '../render/projectiles.js';
import type { OwnMineRings } from '../render/mines.js';
import { hazeHaloU } from '../render/hazeHalo.js';
import type { Game } from './gameTypes.js';
import { slotIdsFor } from './ownState.js';

/**
 * Adopt the server-authoritative own class + upgrade counts (first frame or
 * any change to either): recompute the cached effective stats and swap every
 * consumer — the predictor's kinematics (re-inits via forceSnap, absorbed by
 * the next reconcile; collision radius stays CLASS-based, hull size does not
 * upgrade), the own-hull visual + wake stern offset, the radar rings/sweep
 * period, the camera base zoom (derived from radarRange, the one ruler), and
 * the fog sight hole (rebaked via the same path as a resize). Guessed
 * localStorage config was used until here; this is the desync firewall.
 */
/** Shallow-compare the six ShipConfig kinematics fields. */
function sameKinematics(a: EffectiveStats['kinematics'], b: EffectiveStats['kinematics']): boolean {
  return (
    a.maxSpeed === b.maxSpeed &&
    a.reverseSpeed === b.reverseSpeed &&
    a.accel === b.accel &&
    a.decel === b.decel &&
    a.turnRate === b.turnRate &&
    a.steerageSpeed === b.steerageSpeed
  );
}

/** True when any fog/radar/zoom-driving stat differs. */
function visionChanged(a: EffectiveStats, b: EffectiveStats): boolean {
  return (
    a.sightRange !== b.sightRange ||
    a.hullSightRange !== b.hullSightRange ||
    a.radarRange !== b.radarRange ||
    a.sweepPeriodMs !== b.sweepPeriodMs
  );
}

/**
 * Recompute + apply the own effective stats. Work is scoped to what actually
 * changed: a shipCooldown grant must not hard-snap the predictor or rebake the
 * fog — those on every kill read as a hitch exactly when the player is
 * maneuvering. The predictor only SNAPS on a real class change (first-frame
 * localStorage correction); an upgrade that touches kinematics swaps the
 * config in place and lets the next reconcile replay pending inputs under it.
 */
export function applyOwnStats(g: Game, cls: ShipClassId, cards: readonly string[], shift: ShiftId, bonus: IndexBonus): void {
  // FAIL-OPEN ON THE CLASS TABLE, BEFORE ANY MUTATION (cycle 91 review gate).
  // This is the PRIMARY site — gating boonCopy/upgradeMenu alone did not make an
  // unresolvable `cls` survivable, because this function threw first. Worse, it
  // assigned `g.ownClass` BEFORE the throw, poisoning it for the rest of the
  // match: `wakeHulls` and `computeAimPreview` both feed it to `hullEnvelope`,
  // whose `.hull` read then threw on EVERY render frame — a permanently frozen
  // picture with input still being sampled, which is most of the symptom this
  // cycle exists to remove. Returning before the first assignment keeps the
  // previously-applied build in place and leaves every consumer coherent.
  if (!Object.hasOwn(CONFIG.shipClasses, cls)) return;
  const classChanged = cls !== g.ownClass;
  const prev = g.ownStats;
  g.ownClass = cls;
  const spec = CONFIG.shipClasses[cls];
  // The card ids fold FAIL-CLOSED inside `effectiveStats` (Story 8.1): unknown
  // ids are silently dropped, never a throw — a junk id on the wire must not
  // take the client down. Cards are the ONLY stat modifier, and this is the same
  // call the server caches; since 8.1 the fold counts copies per line and walks
  // the CATALOG's order, so the wire list's order cannot move a number.
  // The exhausted hull's BONUS POINTS (`you.ib`, Story 10.7 R5) ride the same
  // call, exactly as the server folds `ShipRecord.indexBonus`.
  const stats = effectiveStats(spec, cards, undefined, bonus);
  g.ownStats = stats;
  // Own loadout follows the authoritative class + cards + SEAT SHIFT (Story
  // 1.6 / 2.5, slot 1 since 10.4):
  // the slot activate-vs-prime split, HUD chips, and ammo fallback all read
  // from here — derived via the SAME shared slot-effect replay the server
  // applies incrementally (slotsWithCards), so slot ids agree by construction.
  g.ownSlots = slotIdsFor(stats, cards, cls, shift);
  // A PRIME CANNOT OUTLIVE ITS SLOT (review patch P8): a prime left standing on
  // a slot that holds nothing would swallow every click that follows — the
  // wire carries a slot holding nothing, the server denies it, and the player
  // has no way to see why. The gun is slot 0 and is never null, so this is a
  // no-op for every fit that does not take a primed slot away.
  if ((g.ownSlots[g.keyboard.primedSlot] ?? null) === null) g.keyboard.revertToGun();
  // Boost numbers ride the same stats swap: the DURATION off the stats row (it
  // is a whitelisted stat path), the FACTOR straight off CONFIG — the +25 % is a
  // proportion of the post-fold cap and no card addresses it (amendment 55), so
  // it never sat in the row.
  g.predictor.setBoostStats(CONFIG.boost.factor, stats.equipment.boost.durationMs);
  // Behavior-boon hooks ride it too (Story 2.5): the predictor folds these
  // per tick in the SAME boost-then-hooks order the server steps with.
  g.predictor.setBoons(cardBehaviors(cards));
  // ...and the hull pass's own MASS (Story 9.5): the ARMOR index since Story
  // 10.3 (ruling 2 — mass = ARMOR), the same number the server's resolver
  // splits the push by. HUNKER's temporary bonus adds no mass.
  g.predictor.setOwnMass(stats.armor);
  // Story 2.9 — the OWN doctrine modes fan out to the on-water renderer, which
  // is how our own ordnance gets its identity from LAUNCH (an enemy's has to
  // earn it from observable behavior). Deliberately ABOVE the vision-change
  // early-return below: a doctrine swap moves no vision stat, so gating it on
  // one would leave the water lying about the build we just fitted.
  // HOMING IS A TIER STAT PER LINE since epic-8 amendment 80 (ACOUSTIC HOMING
  // is deleted), so the own-fire art asks each fitted line whether ITS fish
  // steers — zero at tier I, above zero from tier II. The SUPERCAV TORPEDO is
  // absent by construction: it never homes at any build (amendment 74).
  g.projectiles.setOwnModes({
    lightTorpedo: stats.equipment.lightTorpedo.homingTurnRate > 0,
    heavyTorpedo: stats.equipment.heavyTorpedo.homingTurnRate > 0,
  });
  // Story 11.2: an own track's lifetime comes from its own weapon's reach /
  // its own fish's run (the owner is not always sent his own boom).
  g.projectiles.setOwnReach(ownReachFromStats(stats));

  if (classChanged || !sameKinematics(prev.kinematics, stats.kinematics)) {
    g.predictor.setClassConfig(stats.kinematics, hullSilhouette(cls), classChanged);
  }
  if (classChanged) {
    g.ownView.setHullId(cls);
    g.ownBattery.reset(cls); // Story 10.4: a new hull's turrets start at rest, loaded
    g.ownLaunchers.reset(cls); // Story 10.6: the launchers come back with the next own frame
    // The wake tracker needs no class hook: a class change respawns the hull,
    // and `WakeSources` re-provisions a source whose class moved (its ring
    // capacity is derived from that class's top speed).
  }
  if (!classChanged && !visionChanged(prev, stats)) return;
  g.radar.setRanges(stats.sightRange, stats.radarRange, stats.sweepPeriodMs);
  // the haze halo is the wounded-smoke / muzzle-flash reach (its own fact, Story 11.2)
  g.countermeasure.setHaloU(hazeHaloU());
  g.fogField.setHaloU(hazeHaloU()); // the fog haze ends at the same reach
  // The fog-of-war hole is the PLAIN-HULL reach (Story 11.2, R20).
  g.fog.setSightRange(stats.sightRange, stats.radarRange, stats.hullSightRange);
  // The projectile culls read the named eye reaches (shells / torpedoes,
  // Story 11.2) under the whiteout law, never a stat — nothing to plumb here.
  // The hole radius may have moved: rebake the fog against the current viewport
  // at the current zoom (exactly what the resize handler does). The camera no
  // longer follows radar (Story 9.8 ruling 127: framings are absolute spans).
  g.fog.rebake(g.stage.app.screen.width, g.stage.app.screen.height, g.camera.zoom);
}

/**
 * The own-mine ring parameters for the frame timestamped `t`: our THREE
 * EFFECTIVE mine rows (the very numbers the server reads off our stats when one
 * of our mines trips or blasts), stamped with the FRAME's own time so the
 * arming window is measured on the clock that owns it — an estimated local
 * serverNow() charges the mine for the transport delay and holds the dim late.
 *
 * ALL THREE ROWS TRAVEL, and the SPRITE picks (Story 8.13, epic-8 amendment
 * 76): a hull may be carrying naval, captive and fouling racks at the same
 * time, so there is no single "our blast radius" any more. Each own mine's wire
 * view carries the kind it was laid as, and render/mines.ts reads that kind's
 * row. Nothing is derived here — `effectiveStats` (`deriveMineRings`) already
 * produced the captive's tier-derived trip ring and the contact kinds'
 * 2/3-of-blast ones. The old `acquire` channel is gone with the SELF-PROPELLED
 * doctrine that fed it.
 */
export function ownMineRingParams(g: Game, t: number): OwnMineRings {
  const e = g.ownStats.equipment;
  return {
    rows: { naval: e.navalMines, captive: e.captiveMines, fouling: e.foulingMines },
    now: t,
  };
}
