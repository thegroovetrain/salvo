// THE TACTIC KIT — the shared vocabulary every bot tactic row is written in.
//
// The tactic rows live in three files by what they drive: ai/equipment.ts
// (the weapons: gun, Q/E/R lines — the three moved since Story 10.5 in
// ai/movedWeapons.ts) and ai/shift.ts (the class Shifts); the two cooldown
// abilities (HULL REPAIR / SMOKE) are ai/abilities.ts. ai/tacticRegistry.ts
// assembles the slot rows into the TOTAL registry tactics.ts reads.
// Everything more than one of those files needs lives HERE, so the imports
// flow one way and never cycle:
//
//   tacticKit  <-  equipment / shift / abilities  <-  tacticRegistry  <-  tactics
//
// (A cycle would read a `const` row before its module had evaluated it.)
//
// What lives here: the tactic types, the appetite resolver and thresholds,
// aiming (lead solve + scatter + the coastline check), the torpedo shot solve
// (shared by all three torpedo lines), the sector placement (mines), the
// live-contact burst (PHOSPHOR SHELLS, FLASH SHELLS and the FOULING SHELL)
// with its astern-filtered pick, the HUNKER (was DAMAGE CUT until Story 9.9)
// cues and the registry freezer.
//
// No rng is drawn anywhere in a want() — the mind's stream feeds aim scatter
// and nothing else (the determinism pin).

import {
  CONFIG,
  batteryTerrainStop,
  bearing,
  blockedWater,
  hullEnvelope,
  mineDropPoint,
  wrapAngle,
  type EffectiveStats,
  type EquipmentId,
  type Rng,
  type Vec2,
} from '@salvo/shared';
import type { BotMind, BotPosture, BotSelf, BotWorldPort } from './types.js';
import { isActionable, lineBlocked, ownSightU, plotAt, tracksOf, type BotSituation, type BotTrack } from './utility.js';
import type { BotProfile } from './profiles.js';
import { torpedoInbound } from './torpedoThreat.js';
import { scatterMultOf } from './attention.js';
import { TRACK_PERSIST_MS, trackVelocity } from './plot.js';
import { mountedReachOf } from './doctrine.js';
import { torpedoReadyOnTarget } from './torpedoMount.js';

const TAU = Math.PI * 2;

/**
 * THE TORPEDO FAMILY ID UNION the parameterized torpedo tactic is keyed by
 * (Story 8.13). Declared HERE rather than imported from the server's equipment
 * modules because `ai/` is perception-gated — it may not import
 * `game/equipment/**` at all (the ESLint boundary, ai/types.ts) — and it is
 * only a narrowing of `EquipmentId`, so the compiler still refuses a string
 * that is not a real line id.
 */
export type TorpedoLineId = Extract<EquipmentId, 'heavyTorpedo' | 'lightTorpedo'>;

/** u — the range inside which a STANDARD torpedo intercept is CREDIBLE. A 60
 *  u/s fish against a 45 u/s hull needs the target inside knife range or the
 *  lead solution is fiction; beyond this the tube is held. */
export const TORPEDO_CREDIBLE_U = 250;

// ---------------------------------------------------------------------------
// APPETITE — the ship profile's one word about an equipment.
// ---------------------------------------------------------------------------

/** Appetite thresholds. Appetite is how PROACTIVELY this captain reaches for
 *  an equipment: at or above EAGER the weapon is a standing plan; at or above
 *  NEUTRAL it is used reactively (when the situation demands); below NEUTRAL
 *  it is held for emergencies the tactic itself names (a mine on disengage
 *  answers a threat at ANY appetite). */
export const APPETITE_NEUTRAL = 1;
export const APPETITE_EAGER = 2;

/** The neutral eagerness for equipment a profile's table does not name. TOTAL
 *  over EquipmentId — the compile-time forcing function that a new line cannot
 *  land without an appetite. The GUNS are the deliberate exception: slot 0 is
 *  the always-available fallback whichever gun is mounted, so its base sits
 *  below everything else and it is tried LAST — the shipped ladder's ordering,
 *  expressed as data. The three class Shifts sit at the neutral base; a
 *  profile that wants one eagerly says so in ai/profiles.ts `appetite`. */
const BASE_APPETITE: Readonly<Record<EquipmentId, number>> = Object.freeze({
  gun: 0.5,
  machineGun: 0.5,
  flak: 0.5,
  mainBattery: 0.5, // Story 10.4: the captain's slot 0 — the always-available fallback, tried last
  boost: APPETITE_NEUTRAL,
  instantReload: APPETITE_NEUTRAL,
  hunker: APPETITE_NEUTRAL,
  lightTorpedo: APPETITE_NEUTRAL,
  heavyTorpedo: APPETITE_NEUTRAL,
  navalMines: APPETITE_NEUTRAL,
  captiveMines: APPETITE_NEUTRAL,
  foulingMines: APPETITE_NEUTRAL,
  broadside: APPETITE_NEUTRAL,
  starShells: APPETITE_NEUTRAL,
  phosphorShells: APPETITE_NEUTRAL,
  // Story 10.5: the three moved weapons at the neutral base (their belt rows'
  // appetite, carried over — no profile names them).
  supercavTorpedo: APPETITE_NEUTRAL,
  dazzleShells: APPETITE_NEUTRAL,
  foulingShell: APPETITE_NEUTRAL,
});

/** How eager this profile is about one equipment id — the profile's own entry,
 *  else the neutral base. Every line a profile has an opinion about is written
 *  explicitly in ai/profiles.ts. THE one resolver both consumers (the want()
 *  gates, the slot ordering in tactics.ts) read, so an appetite entry always
 *  has at least the ordering as its consumer. */
export function appetiteFor(profile: BotProfile, id: EquipmentId): number {
  return profile.appetite[id] ?? BASE_APPETITE[id];
}

// ---------------------------------------------------------------------------
// THE TACTIC TYPES
// ---------------------------------------------------------------------------

/** A legal shot request: one slot, one bearing, one commanded distance. */
export interface Shot {
  aim: number;
  aimDist: number;
  slot: number;
  /** A LEVEL shot (Story 8.15): the machine gun streams while `held` is true
   *  and ignores a click, so the brain sends `held` and NO fireSeq edge. */
  held?: true;
}

/** How a tactic's output reaches the world: a 'shot' needs a target and is
 *  resolved BELOW chooseShot's target guard; a 'placement' (flare / mine) is
 *  resolved ABOVE it — a placement's own want() decides whether it
 *  needs a target; an 'ability' rides the actSeq channel (chooseAct). */
export type TacticKind = 'shot' | 'placement' | 'ability';

/** Everything a tactic may know when deciding: the bot's own record, its mind
 *  (track store + aim-scatter rng), the folded situation, the narrow port,
 *  the deliberated target (null is legal for placements) and the cached
 *  posture — plus the loadout slot this tactic would fire. */
export interface TacticContext {
  self: BotSelf;
  mind: BotMind;
  sit: BotSituation;
  port: BotWorldPort;
  target: BotTrack | null;
  posture: BotPosture;
  slot: number;
}

/**
 * ONE SLOT ITEM'S BOT TACTIC — the shape every row shares. A fitted slot holds
 * a piece of EQUIPMENT (Story 10.5 deleted the consumable belt and its
 * registry); `tacticFor` is the one lookup, `slotRow`'s bot-side twin.
 */
export interface SlotTactic {
  readonly id: EquipmentId;
  readonly kind: TacticKind;
  /** u — the effective COMMITTED reach at these stats (the band pull's input;
   *  0 = never pulls). For a shot weapon this is the range it is genuinely
   *  worth firing at, not its maximum flight. */
  reachU(stats: EffectiveStats): number;
  /** Spend this equipment now? Appetite modulates PROACTIVITY here and
   *  nothing else. Must draw no rng and write nothing. */
  want(ctx: TacticContext): boolean;
  /** The legal shot, or null (an arc/range/water/doctrine refusal — nothing
   *  consumed). Ability rows always return null. */
  solve(ctx: TacticContext): Shot | null;
}

/** One equipment's bot tactic — the weapon axis (and the Shift slot). */
export interface EquipmentTactic extends SlotTactic {
  readonly id: EquipmentId;
}

/** Freeze every row, then the table — the registries are deep-frozen like the
 *  server's own EQUIPMENT registry. */
export const deepFreezeRows = <T extends object>(rows: T): Readonly<T> => {
  for (const key of Object.keys(rows) as (keyof T)[]) Object.freeze(rows[key]);
  return Object.freeze(rows);
};

// ---------------------------------------------------------------------------
// AIMING — one lead solve, one scatter, one place.
// ---------------------------------------------------------------------------

/** Fixed-point iterations for the intercept solve (converges well inside 3). */
const LEAD_ITERATIONS = 3;

/**
 * The lead-corrected intercept point for a track at `speed` u/s of ordnance,
 * solved from where the plot should be NOW (ai/plot.ts `predictedPos` — the
 * last-known position dead-reckoned on its course since the last refresh)
 * with its course (`trackVelocity` — the disclosed pose, else the bot's
 * estimate from the wake or a paint pair; cycle 165: "course feeds every
 * weapon", Eric 2026-10-02). Only a COURSE-LESS plot cannot be led at all,
 * so its last-known point IS the aim point. A live sighting was refreshed
 * this tick, so its prediction is its position and the solve is the old one.
 */
export function leadPoint(sit: BotSituation, t: BotTrack, speed: number): Vec2 {
  const base = plotAt(sit, t);
  const v = trackVelocity(t);
  if (v === null) return base;
  let tof = 0;
  for (let i = 0; i < LEAD_ITERATIONS; i += 1) {
    const px = base.x + v.vx * tof;
    const py = base.y + v.vy * tof;
    tof = Math.hypot(px - sit.x, py - sit.y) / speed;
  }
  return { x: base.x + v.vx * tof, y: base.y + v.vy * tof };
}

/**
 * THE ONE PLACE MARKSMANSHIP LIVES (competence knob E2): a uniform disc of
 * CONFIG.bots.aimScatterU scaled by range, applied BEFORE any legality check.
 * The mind's rng feeds this and nothing else.
 */
function scatter(p: Vec2, sit: BotSituation, rng: Rng, scatterU: number): Vec2 {
  const o = scatterOffset(Math.hypot(p.x - sit.x, p.y - sit.y), rng, scatterU);
  return { x: p.x + o.x, y: p.y + o.y };
}

/** The scatter's OFFSET alone at `range` u (the same two draws, same order)
 *  — exported so the main battery can HOLD one offset across ticks
 *  (ai/battery.ts) instead of re-drawing it every tick. `scatterU` is the
 *  disc at the reference range: every weapon's `aimScatterU` by default, the
 *  guns' own `gunAimScatterU` from the battery. */
export function scatterOffset(range: number, rng: Rng, scatterU: number = CONFIG.bots.aimScatterU): Vec2 {
  const r = Math.sqrt(rng.next()) * scatterU * (range / CONFIG.bots.aimScatterRefU);
  const a = rng.float(0, TAU);
  return { x: Math.cos(a) * r, y: Math.sin(a) * r };
}

/** The scattered lead solution for one weapon against one track. */
export function aimPoint(mind: BotMind, sit: BotSituation, t: BotTrack, speed: number): Vec2 {
  // The tier's standing multiple (bot difficulty tiers, ai/attention.ts — 1 for Hard).
  return scatter(leadPoint(sit, t, speed), sit, mind.rng, CONFIG.bots.aimScatterU * scatterMultOf(mind));
}

/**
 * THE TERRAIN CHECK — can this flat-trajectory round actually ARRIVE, or does
 * the coastline stop it first (the cycle-99 fix)? A physics question, never a
 * visibility one: firing into fog is a ratified feature (FR16), firing into a
 * rock is a wasted click. Origin is the hull CENTRE (BotSelf carries no hull
 * class), which is the strictly longer segment, so the check can only be
 * conservative.
 */
export function shotReaches(self: BotSelf, sit: BotSituation, p: Vec2): boolean {
  return !lineBlocked(self.state, p, sit.islands);
}

/**
 * THE MAIN BATTERY'S AND SECONDARIES' TERRAIN CHECK (Eric 2026-11-13, epic-11
 * amendment 8): the server's own launch rule (shared `batteryTerrainStop`)
 * over the public height raster — the round passes over the chart's lowest
 * land band and is stopped by higher ground; the coastline alone no longer
 * stops it. From the hull centre, like `shotReaches`. No raster on the
 * situation (a hand-built one) = no terrain.
 */
export function overLandReaches(self: BotSelf, sit: BotSituation, p: Vec2): boolean {
  return sit.raster === undefined || batteryTerrainStop(sit.raster, self.state, p) === null;
}

/** u — the distance to a plot's PREDICTED point (utility.ts plotAt — cycle
 *  165 review, B4): every range, band and placement check reads the same
 *  point the lead solve starts from. Identical to the raw distance for a live
 *  sighting or a course-less plot. */
export function distTo(sit: BotSituation, t: BotTrack): number {
  const p = plotAt(sit, t);
  return Math.hypot(p.x - sit.x, p.y - sit.y);
}

// ---------------------------------------------------------------------------
// THE TORPEDO SHOT — both torpedo lines and the SUPERCAV belt fish.
// ---------------------------------------------------------------------------

/** One torpedo shot solve, shared by all three torpedo lines: lead at THIS
 *  weapon's speed, refuse a blocked line, then CLICK ONLY when the shared
 *  launcher law says a tube fires after this tick's step (Story 10.6 review
 *  gate, ai/torpedoMount.ts) — otherwise no shot this tick, so the next slot
 *  (the main battery) gets it. */
export function solveTorpedoShot(
  ctx: TacticContext,
  speed: number,
  reachU: number,
): Shot | null {
  const t = ctx.target;
  if (t === null || trackVelocity(t) === null) return null; // a course-less plot cannot be led
  // Range is gated on where the plot should be NOW, not its stale paint.
  const d = distTo(ctx.sit, t);
  if (d > reachU) return null;
  const p = aimPoint(ctx.mind, ctx.sit, t, speed);
  const aim = bearing(ctx.self.state, p);
  if (!shotReaches(ctx.self, ctx.sit, p)) return null;
  if (torpedoReadyOnTarget(ctx.self, { aim, aimDist: d })) return { aim, aimDist: d, slot: ctx.slot };
  return null;
}

// ---------------------------------------------------------------------------
// PLACEMENTS AND BURSTS shared across axes.
// ---------------------------------------------------------------------------

/** A MINE DROP: the mine rolls off the stern at the shared `mineDropPoint`
 *  (2026-11-23 — the server ignores the aim), so the only refusal is the water
 *  there (`blockedWater` is the SAME predicate the equipment rows deny with).
 *  The aim fields are sent dead astern / 0 for a sane wire value only. */
export function sternDrop(ctx: TacticContext): Shot | null {
  const p = mineDropPoint(ctx.self.state, hullEnvelope(ctx.self.hullId).hull.length);
  if (blockedWater(p, ctx.port.map.islands, ctx.port.map.radius)) return null;
  return { aim: wrapAngle(ctx.self.state.heading + Math.PI), aimDist: 0, slot: ctx.slot };
}

/** The nearest LIVE, actionable track inside our own truesight bubble — the
 *  target the PHOSPHOR SHELLS row and the engaging FLASH / FOULING SHELL rows
 *  burst on. `keep` narrows the candidates (the astern pick below); the default
 *  keeps every track. The bubble is the bot's EFFECTIVE sight (`ownSightU` —
 *  a flashed bot's clear circle, gate fix F8). */
export function nearestLiveInSight(ctx: TacticContext, keep: (t: BotTrack) => boolean = () => true): BotTrack | null {
  let best: BotTrack | null = null;
  let bestD = Infinity;
  const sight = ownSightU(ctx.sit);
  for (const t of tracksOf(ctx.mind)) {
    if (!t.live || !isActionable(t, ctx.sit.now, ctx.sit.reactionMs) || !keep(t)) continue;
    const d = distTo(ctx.sit, t);
    if (d > sight) continue;
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  return best;
}

/** The nearest LIVE, actionable track inside sight that lies ASTERN of the
 *  bot (Story 9.4, amendment 65 — the disengaging FOULING SHELL's pick):
 *  "astern" = the contact's bearing from the bot is more than 90° off the
 *  bot's heading (behind the beam), read at the plot's predicted point like
 *  every other range check. */
export function nearestLiveAstern(ctx: TacticContext): BotTrack | null {
  return nearestLiveInSight(ctx, (t) => isAstern(ctx, t));
}

/** Is this track behind the bot's beam? |wrap(bearing − heading)| > 90°. */
function isAstern(ctx: TacticContext, t: BotTrack): boolean {
  const off = wrapAngle(bearing(ctx.self.state, plotAt(ctx.sit, t)) - ctx.self.state.heading);
  return Math.abs(off) > Math.PI / 2;
}

/** A burst placed ON a live contact (no lead — the zone is an area), clamped
 *  to `rangeU`. Its callers are the ARCING shells (phosphor, flash, fouling —
 *  Eric 2026-11-13, epic-11 amendment 8: nothing interrupts them en route),
 *  so there is NO coastline gate: a shot over an island now arrives. The
 *  target defaults to the nearest live contact in sight; a row with its own
 *  pick passes it. */
export function burstOnLiveContact(ctx: TacticContext, rangeU: number, target: BotTrack | null = nearestLiveInSight(ctx)): Shot | null {
  const t = target;
  if (t === null) return null;
  const d = distTo(ctx.sit, t);
  if (d > rangeU) return null;
  return { aim: bearing(ctx.self.state, plotAt(ctx.sit, t)), aimDist: d, slot: ctx.slot };
}

// ---------------------------------------------------------------------------
// HOSTILE READS (Story 9.13, amendment 199) — the trigger extensions' cues.
// ---------------------------------------------------------------------------

/** Is this track a HOSTILE worth a defensive press: a captain (an unclassed
 *  paint is assumed a captain), not a wreck, past the reaction gate, and LIVE
 *  or refreshed within one base sweep revolution (a fresh paint)? */
export function isFreshHostile(t: BotTrack, now: number, reactionMs?: number): boolean {
  if (t.sunk || !isActionable(t, now, reactionMs)) return false;
  return t.live || now - t.seenAt <= TRACK_PERSIST_MS;
}

/** Any fresh hostile track whose predicted plot lies within `reachU`?
 *  `keep` narrows the candidates (the radar-only chaser read below). */
export function anyHostileWithin(
  ctx: TacticContext,
  reachU: number,
  keep: (t: BotTrack) => boolean = () => true,
): boolean {
  for (const t of tracksOf(ctx.mind)) {
    if (!isFreshHostile(t, ctx.sit.now, ctx.sit.reactionMs) || !keep(t)) continue;
    if (distTo(ctx.sit, t) <= reachU) return true;
  }
  return false;
}

/** Any fresh hostile inside the MOUNTED gun's reach (amendment 199's "a
 *  hostile in weapon reach"; `effectiveReach.maxU`). */
export function anyHostileInReach(ctx: TacticContext, reachU: number = mountedReachOf(ctx).maxU): boolean {
  return anyHostileWithin(ctx, reachU);
}

/** A RADAR CHASER (amendment 199): a fresh hostile PLOT — painted, not in
 *  sight — inside own radar range. */
export function radarChaser(ctx: TacticContext): boolean {
  return anyHostileWithin(ctx, ctx.sit.stats.radarRange, (t) => !t.live);
}

/**
 * Is this track MOVING AWAY from the bot (amendment 199 — the pursuing
 * FOULING SHELL's pick)? Its course (disclosed or estimated) points more than
 * 90° off the bearing from it to us: v · (self − plot) < 0. A course-less or
 * stopped track is not fleeing.
 */
export function movingAway(sit: BotSituation, t: BotTrack): boolean {
  const v = trackVelocity(t);
  if (v === null || (v.vx === 0 && v.vy === 0)) return false;
  const p = plotAt(sit, t);
  return v.vx * (sit.x - p.x) + v.vy * (sit.y - p.y) < 0;
}

/** At or above the profile's break-off line (a HEALTHY bot, amendment 199's
 *  declined-fight clause). */
export function healthy(sit: BotSituation): boolean {
  return sit.maxHp > 0 && sit.hp / sit.maxHp >= sit.profile.disengageHpFrac;
}

/** THE HARNESS STAMP (Story 9.13): record the tactic row that produced a shot
 *  on the mind's `lastTactic` seat and hand the shot through. A null shot
 *  stamps nothing. */
export function stamped(ctx: TacticContext, row: string, shot: Shot | null): Shot | null {
  if (shot !== null) ctx.mind.lastTactic = row;
  return shot;
}

/** Postures in which HUNKER also fires with a hostile in weapon reach
 *  (amendment 199): pursuing, kiting, fleeing, hiding. */
const REACH_GUARD_POSTURES: readonly BotPosture[] = ['pursue', 'kite', 'disengage', 'hide'];

/** The last seconds before a ram (amendment 199): the ram posture with its
 *  target inside `CONFIG.bots.ramReachU`. */
function preRam(ctx: TacticContext): boolean {
  return ctx.posture === 'ram' && ctx.target !== null && distTo(ctx.sit, ctx.target) <= CONFIG.bots.ramReachU;
}

/**
 * THE HUNKER CUES (amendment 115, extended by amendment 199) — (a) ENGAGED IN
 * COMBAT: the bot's own `engage` posture, with a target; (b) a seen enemy
 * torpedo inbound on a collision line within 150 u (ai/torpedoThreat.ts);
 * (c) the last seconds before a ram; (d) pursuing, kiting, fleeing or hiding
 * with ANY fresh hostile inside the mounted gun's reach. The HUNKER Shift's
 * (the SHIELD BLOCK belt row that shared them left with Story 10.5).
 */
export function hunkerCues(ctx: TacticContext): boolean {
  if (ctx.posture === 'engage' && ctx.target !== null) return true;
  if (torpedoInbound(ctx.self, ctx.mind, ctx.sit.now)) return true;
  if (preRam(ctx)) return true;
  return REACH_GUARD_POSTURES.includes(ctx.posture) && anyHostileInReach(ctx);
}
