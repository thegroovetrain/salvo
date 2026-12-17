// THE GUN DOCTRINE (Story 9.13, epic-9 amendment 198) — the band the MOUNTED
// GUN owns, and the reach every deck-gun solve honours.
//
// Eric 2026-10-17: the gun owns its band on the FULL-DAMAGE radius and the
// profile only nudges it; the 9.8 stopgap profile fractions retire.
//   cannon      — stand off CONFIG.bots.gunBand.cannon of its range, lead;
//   machine gun — HOLD FIRE and close until inside the band's max, then stream;
//   flak        — close to inside the band's max, aim at the predicted centre.
// Every edge is a fraction of the gun's own folded `rangeU` (so a RANGE card
// moves the band for free), shifted by the profile's signed `bandNudge`.
//
// THE LIT LIFT (amendments 187 and 198): a deck-gun shot whose map-clamped aim
// point lies inside one of the bot's OWN live star-shell lit zones is legal
// past `rangeU` and deals full damage. `effectiveReach` mirrors the server's
// one rule (shared `gunReachU` / `pointInLitZone`, server guns.ts
// `attenRangeFor`) so a bot never solves a shot its own gun refuses — and an
// enemy's flare lifts nothing.
//
// Pure: no rng, no writes. Own-flare identity is the `by` the lit-zone row
// carries (the firer's ship id — a human client knows its own id).

import {
  CONFIG,
  clampInsideMap,
  pointInLitZone,
  type EffectiveStats,
  type LitZoneView,
  type EquipmentId,
  type HullId,
  type Vec2,
} from '@salvo/shared';
import type { BotSelf } from './types.js';
import type { BotProfile } from './profiles.js';
import type { TacticContext } from './tacticKit.js';
import { barRangeU, type HitChanceCfg } from './hitChance.js';

/** The slot-0 guns — the only weapons the lit lift serves: the captain's MAIN
 *  BATTERY (Story 10.4) and the three deck-gun rows (kept for reference,
 *  amendment 6; no hull mounts one since Story 10.8). */
export type DeckGun = 'gun' | 'machineGun' | 'flak' | 'mainBattery';

/** The gun mounted in slot 0: the main battery, the machine gun and flak by
 *  their own ids, anything else (the cannon, an empty or unknown slot) the
 *  cannon. */
export function mountedGun(gunId: EquipmentId | null | undefined): DeckGun {
  return gunId === 'machineGun' || gunId === 'flak' || gunId === 'mainBattery' ? gunId : 'gun';
}

/** The CONFIG.bots.gunBand key for a slot-0 gun: the cannon's row is `cannon`,
 *  and the MAIN BATTERY flies today's cannon shell, so it holds the cannon's
 *  band too (Story 10.4 orchestrator reading) over its own folded reach. */
function bandKey(gun: DeckGun): keyof typeof CONFIG.bots.gunBand {
  return gun === 'gun' || gun === 'mainBattery' ? 'cannon' : gun;
}

/** u — a deck gun's folded reach. */
export function gunRangeU(stats: EffectiveStats, gun: DeckGun): number {
  return stats.equipment[gun].rangeU;
}

/** The profile's signed in/out nudge, a fraction of range (amendment 198).
 *  Read structurally so a profile row without the field reads 0. */
function bandNudgeOf(profile: BotProfile): number {
  const n = (profile as { bandNudge?: number }).bandNudge;
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
}

/** The doctrine band, in world units. `holdFireAboveU` is the MG / flak HOLD
 *  rule (no stream or burst beyond it unless lit-exempt); Infinity for the
 *  cannon, which fires at any range its row allows (attenuated). */
export interface GunBand {
  min: number;
  max: number;
  holdFireAboveU: number;
}

/**
 * u — THE BAR STANDOFF (Story 11.9 R5/R6, Eric 2026-11-16: "Hold at 90 % of
 * bar range"): `CONFIG.bots.barStandoffFrac` × the bar range for a SIDE-ON
 * hull of `targetCls` (the R3 blip model when the class is unknown or there
 * is no target) at reach `rangeU`. The main battery's band far edge at zero
 * nudge, the ceiling of every band edge, and a battery hull's kite hold.
 * `cfg` = a tiered bot's hit dials (its tier's BASE scatter — bot difficulty
 * tiers, ai/attention.ts hitCfgOf); absent = the live dials (Hard).
 */
export function barStandoffU(targetCls: HullId | null, rangeU: number, cfg?: HitChanceCfg): number {
  return CONFIG.bots.barStandoffFrac * barRangeU(targetCls, rangeU, undefined, cfg);
}

/**
 * u — THE LEGACY FAR EDGE (Story 11.9 R7, Eric 2026-11-16: "Keep the old
 * trigger"): the mounted gun's band far edge as it stood before the hit bar —
 * `(CONFIG.bots.gunBand[<gun>][1] + profile nudge) × rangeU`, clamped to
 * [0, rangeU]. Speed Boost's charging-in trigger reads it.
 */
export function legacyBandMaxU(profile: BotProfile, stats: EffectiveStats, gunId?: EquipmentId | null): number {
  const gun = mountedGun(gunId);
  const rangeU = gunRangeU(stats, gun);
  const maxFrac = CONFIG.bots.gunBand[bandKey(gun)][1];
  return Math.min(rangeU, Math.max(0, (maxFrac + bandNudgeOf(profile)) * rangeU));
}

/** The band's edge function: `(f + nudge) × base`, on [0, ceil]. */
function edgeFn(nudge: number, base: number, ceil: number): (f: number) => number {
  return (f) => Math.min(ceil, Math.max(0, (f + nudge) * base));
}

/** The main battery's edge function (Story 11.9 R4/R5): edges are fractions
 *  of `B = barStandoffU / maxFrac`, so the far edge (maxFrac) lands on the
 *  bar standoff for a zero nudge; every edge is clamped to ≤ the standoff (a
 *  positive nudge never pushes it out; a negative one still moves it in) and
 *  to [0, rangeU]. A far fraction of 0 keeps the reach as the base. */
function batteryEdgeFn(nudge: number, rangeU: number, maxFrac: number, targetCls: HullId | null, cfg?: HitChanceCfg): (f: number) => number {
  const standoff = barStandoffU(targetCls, rangeU, cfg);
  const base = maxFrac > 0 ? standoff / maxFrac : rangeU;
  return edgeFn(nudge, base, Math.min(rangeU, standoff));
}

/**
 * THE GUN'S BAND (amendment 198): CONFIG.bots.gunBand[<mounted gun>] × rangeU,
 * both edges shifted by `profile.bandNudge × rangeU` and kept on [0, rangeU];
 * for the machine gun and flak the near edge is 0 (they close, never open)
 * and the far edge is also the hold-fire line — EXCEPT while SHADOWING
 * (`shadowing`: the `kite` posture, Eric 2026-10-17, epic-9 amendment 205),
 * when the hold line is lifted to the gun's full `rangeU`: a shadowing bot
 * does not close, so it may fire attenuated at range. The band edges (where
 * the helm holds station) do not move. THE MAIN BATTERY's edges follow the
 * hit bar (`batteryEdgeFn`, Story 11.9 R4/R5 — `targetCls` the current
 * target's class, null = the blip model): far edge = the bar standoff at
 * zero nudge, never beyond it; the MG / flak / deck-gun rows read `rangeU`
 * as before. `cfg` = a tiered bot's hit dials (barStandoffU); absent = live.
 */
export function gunBand(
  profile: BotProfile,
  stats: EffectiveStats,
  gunId?: EquipmentId | null,
  shadowing = false,
  targetCls: HullId | null = null,
  cfg?: HitChanceCfg,
): GunBand {
  const gun = mountedGun(gunId);
  const rangeU = gunRangeU(stats, gun);
  const [minFrac, maxFrac] = CONFIG.bots.gunBand[bandKey(gun)];
  const nudge = bandNudgeOf(profile);
  const edge = gun === 'mainBattery' ? batteryEdgeFn(nudge, rangeU, maxFrac, targetCls, cfg) : edgeFn(nudge, rangeU, rangeU);
  const max = edge(maxFrac);
  if (bandKey(gun) === 'cannon') return { min: Math.min(max, edge(minFrac)), max, holdFireAboveU: Infinity };
  return { min: 0, max, holdFireAboveU: shadowing ? rangeU : max };
}

/** What a deck-gun solve needs to know about reach. */
export interface EffectiveReach {
  /** u — the row's own reach (`rangeU`). */
  maxU: number;
  // `fullU` (the full-damage radius off `CONFIG.gunAttenuation`) — RETIRED
  // 2026-11-12 with range attenuation (Story 11.1).
  /** Is a shot at `p` exempt from the reach? True iff the map-clamped point
   *  lies inside an OWN live lit zone. */
  litExempt(p: Vec2): boolean;
}

/** The inputs of `effectiveReach` — all self-reads or the bot's own view. */
export interface ReachInput {
  stats: EffectiveStats;
  /** The bot's OWN live lit zones (see `ownLitZones`). */
  ownLitZones: readonly LitZoneView[];
  /** The firing hull's centre (the server measures reach from it). */
  origin: Vec2;
  /** The public map radius; omitted = no clamp. */
  mapRadius?: number;
}

/** THE REACH (amendments 187/198) for one deck gun. */
export function effectiveReach(input: ReachInput, weapon: DeckGun): EffectiveReach {
  const maxU = gunRangeU(input.stats, weapon);
  const zones = input.ownLitZones;
  const mapRadius = input.mapRadius;
  return {
    maxU,
    litExempt: (p) => {
      if (zones.length === 0) return false;
      const q = mapRadius === undefined ? p : clampInsideMap(input.origin, p, mapRadius);
      return pointInLitZone(q, zones);
    },
  };
}

/** This hull's own id, read off its self-read record (World hands the
 *  ShipRecord itself; a human client knows its own id). Null when a
 *  hand-built self carries none — then no zone is own. */
export function selfIdOf(self: BotSelf): string | null {
  const id = (self as { readonly id?: unknown }).id;
  return typeof id === 'string' ? id : null;
}

/** The OWN live lit zones in a view: `by` is this hull and `until > now`. */
export function ownLitZones(
  zones: readonly LitZoneView[] | undefined,
  selfId: string | null,
  now: number,
): LitZoneView[] {
  if (zones === undefined || selfId === null) return [];
  return zones.filter((z) => z.by === selfId && z.until > now);
}

/** The reach of `weapon` in a tactic context (own zones off the mind's view). */
export function reachOf(ctx: TacticContext, weapon: DeckGun): EffectiveReach {
  return effectiveReach(
    {
      stats: ctx.sit.stats,
      ownLitZones: ownLitZones(ctx.mind.view?.litZones, selfIdOf(ctx.self), ctx.sit.now),
      origin: { x: ctx.sit.x, y: ctx.sit.y },
      mapRadius: ctx.sit.waterR,
    },
    weapon,
  );
}

/** The MOUNTED gun's slot-0 id in a tactic context (the situation's copy,
 *  else the loadout's own). */
function mountedIdOf(ctx: TacticContext): EquipmentId | null | undefined {
  return ctx.sit.gunId !== undefined ? ctx.sit.gunId : ctx.self.loadout[0]?.equipmentId;
}

/** The MOUNTED gun's reach in a tactic context. */
export function mountedReachOf(ctx: TacticContext): EffectiveReach {
  return reachOf(ctx, mountedGun(mountedIdOf(ctx)));
}

/** The MOUNTED gun's doctrine band in a tactic context — the hold line
 *  lifted while the bot is shadowing (`kite`, amendment 205); the main
 *  battery's bar base read for the context's target (Story 11.9 R4). */
export function mountedBandOf(ctx: TacticContext): GunBand {
  return gunBand(ctx.sit.profile, ctx.sit.stats, mountedIdOf(ctx), ctx.posture === 'kite', ctx.target?.cls ?? null, ctx.sit.hitCfg);
}

/** u — the MOUNTED gun's legacy far edge in a tactic context (Story 11.9 R7:
 *  Speed Boost's charging-in trigger — `legacyBandMaxU`). */
export function mountedLegacyMaxOf(ctx: TacticContext): number {
  return legacyBandMaxU(ctx.sit.profile, ctx.sit.stats, mountedIdOf(ctx));
}

/** The KITE hold: the plot is held at `holdU`, closed on past `reachU`. */
export interface KiteHold {
  holdU: number;
  reachU: number;
}

/**
 * THE KITE HOLD (Story 11.9 R6, Eric 2026-11-16: "Kite at the bar range"):
 * a MAIN-BATTERY hull holds at its bar standoff (`barStandoffU` — the band's
 * own far edge) and closes past the bar range, so a kiting bot keeps
 * clearing the hit bar as it backs off; every other gun holds at
 * CONFIG.bots.kiteHoldFrac × `reachU` and closes past `reachU`, as before.
 * `targetCls` null = the R3 blip model. `cfg` = a tiered bot's hit dials
 * (barStandoffU); absent = live.
 */
export function kiteHoldOf(stats: EffectiveStats, gunId: EquipmentId | null | undefined, targetCls: HullId | null, reachU: number, cfg?: HitChanceCfg): KiteHold {
  if (mountedGun(gunId) !== 'mainBattery') return { holdU: CONFIG.bots.kiteHoldFrac * reachU, reachU };
  const rangeU = gunRangeU(stats, 'mainBattery');
  return { holdU: barStandoffU(targetCls, rangeU, cfg), reachU: barRangeU(targetCls, rangeU, undefined, cfg) };
}
