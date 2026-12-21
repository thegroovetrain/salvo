// COMBAT-BOT TACTICS (Story 6.4, wave 3) — THE HANDS. Everything a bot
// actually DOES with the target and posture wave 2 handed it: where the helm
// goes, which weapon (if any) fires, and where it is aimed.
//
// This is the `BotBrain` the driver plugs in place of wave 1's neutral
// stand-in. Its whole world model is `mind.view` + `mind.contacts` (the
// fogged perception the driver captures for this bot every live tick) plus
// the bot's OWN record (`BotSelf` — its pose, hp, stats, loadout pools and
// economy, which is exactly the `OwnShip` a human client is sent). It reads
// NO world collection: the port hands it the clock, the map (islands +
// radius, which every client rebuilds from the seed) and the live storm
// ring, and nothing else. `world.js` is not imported here AT ALL — not even
// as a type — and the eslint boundary bans it for the whole directory.
//
// DELIBERATION RUNS ON THE DECISION CADENCE, THE HANDS RUN EVERY TICK
// (review-gate FIX 1): decide() is called every tick, but target reselection,
// posture choice and boon spends only happen when the driver passes
// `deliberate: true` (this bot's CONFIG.bots.decisionCadenceMs stagger slot).
// Between deliberations the cached target KEY is re-resolved against the
// live track store — so steering and firing follow the freshest plot — and
// the safety layers (ring escape, the un-beach machine, avoidance) are
// re-evaluated every tick regardless of the cached posture.
//
// THE MATHS WERE PORTED FROM the retired PvE fleet AI (drones.ts, deleted at
// Story 10.8), THE MODULE WAS NOT (spec: "port the maths, not the module").
// The 3-iteration fixed-point lead solve, the boundary bias and the un-beach
// trip were re-implemented against the perception view because a bot may not
// read `world.ships`. Since Story 9.13 the STEERING maths live in
// ai/navigate.ts (graded avoidance on the nav grid, routes, the ring flow
// field, patrol).
//
// THE RING IS BOTH A FLOOR AND A CEILING. It escapes as a BEARING OVERRIDE
// when the hull is wet (priority 1 below), and — since the storm-chatter fix —
// it also CONSTRAINS every bearing the postures choose while the hull is dry
// (see navigate.ts ringClamped): a heading whose reversal-time run would end
// outside the ring is rotated to the edge of the legal cone instead — or, when
// that edge runs into land, handed to the ring's flow field (Story 9.13). Without that second
// half the storm was only ever a post-hoc override, which is why a `disengage`
// flee — a pure reciprocal of the bearing to the threat, with no ring term at
// all — sailed straight through the rim and then bounced on it.
//
// STEERING PRIORITY — highest first, and the order is the policy:
//   1. RING ESCAPE. Outside the live ring — or DEPARTING for the revealed next
//      ring in time (Story 9.13, amendment 200(1)) — descend the target
//      ring's flow field around the land (ai/navigate.ts) at full ahead,
//      and keep doing so until the hull is a full-ahead turn radius INSIDE the
//      rim (ringEscaping's deadband — releasing exactly on the boundary is
//      what produced the ~2.2s in-and-out limit cycle Eric watched).
//      It outranks every other BEARING a hull under way can choose — including
//      the un-beach manoeuvre's exit-heading HOLD, which yields to it: the
//      storm does not miss. The one thing it does NOT outrank is the astern
//      BURST, and that is a correction rather than a demotion: the burst
//      commands astern, so "steer the bow at the ring centre" moved a backing
//      hull AWAY from the ring while it was at it. A hull aground cannot
//      escape a storm by steering; getting off the rock IS the escape, and the
//      ring governs again the instant the burst releases (~<= 4s later, and
//      pinned).
//      IT DOES NOT OUTRANK AVOIDANCE, and the header used to claim it did.
//      helmFor composes the ESCAPE BEARING like any other track term, weighted
//      by `helmLeft = max(0, 1 − |avoid|)`, so in principle two saturated
//      coastline/mine/boundary terms could take the whole helm from a hull in
//      the storm. That is LATENT, not live: measured over 3707 outside-the-
//      ring bot-ticks, `helmLeft === 0` occurred ZERO times. The composition is
//      deliberately left alone — re-ordering avoidance near a coastline is how
//      bots get beached, and no evidence asks for it.
//   2. UN-BEACHING, in THREE STAGES (arm on sustained contact, back off under
//      a captured rudder, then hold the exit heading) — see updateManoeuvre.
//      The contact is read off the simulation's own bit
//      (BotSelf.landContact), never inferred from speed, because grounding
//      here is a speed CAP and a beached hull still makes 8.75-11.25 u/s. A
//      permanently beached bot is the single most visible failure this story
//      can ship (the fleet AI shipped exactly that once), so this outranks
//      every combat consideration below it.
//   3. POSTURE. engage / pursue / disengage / reposition, per profile.
//   4. AVOIDANCE — coastlines (since Story 9.13 the graded multi-ray fan on
//      the nav grid, ai/navigate.ts), the map edge, other hulls, and MINES
//      THE BOT CAN SEE (a bot
//      sinking itself on a mine it was looking at reads as broken, so the mine
//      bias is not optional). It does not replace the posture bearing, but it
//      does TAKE THE HELM IN PROPORTION TO ITS OWN PRESSURE rather than merely
//      nudging a saturated track term: see helmFor for the measurement that
//      forced that, and for why it is the same defect as the un-beach one seen
//      one step earlier.
//
// THE ARC OPENING (Story 10.12, Eric 2026-11-11, R2 "always angle off"): with
// its target's plot inside own main-battery reach and a clear line of fire, a
// hull closing, kiting, holding its band or running on the DIRECT bearing
// turns the posture's bearing just far enough off the target for every turret
// to bear (ai/arcs.ts, over the shared arc test). It is part of the POSTURE
// bearing: the ring clamp and every avoidance term still get the last word.
// Never while following a route round land or steering for a cover point,
// never in `ram`, a ring run, the un-beach stages, `hold` or `reposition` —
// and a hull holding station is dead in the water, so it does not turn at
// all.
//
// THE REAR-QUARTER DOGFIGHT (Eric ruling C1) is geometry, not flavour: the
// torpedo's bow ±30° arc means a hull sitting behind a Torpedo Boat denies its
// best weapon while its own 360° gun stays live. The SAME manoeuvre against a
// Mine Layer sails you up the astern ±60° mine sector, so a `duelist` does not
// tail one — see wantsRearQuarter().
//
// ONE WEAPON PER TICK, THROUGH THE EQUIPMENT AXIS (Eric ruling 2026-08-20):
// chooseShot iterates the bot's ACTUAL FITTED SLOTS through `tacticFor` — the
// EQUIPMENT_TACTICS table in ai/tacticRegistry.ts — never
// a hull-keyed weapon ladder — so an equipment
// ACQUIRED into the WEAPON ROW (Story 8.5) works exactly like a seeded fit —
// there is no native per-hull fit left for it to differ from. Ordering
// comes from the ship profile's APPETITE table (gun lowest: the fallback);
// the placement class (flare / mine) is resolved ABOVE the
// target === null guard, because siting a sensor was most valuable when
// nothing is tracked. Every legality gate (arcs, ranges, water, the
// coastline check on every flat-trajectory round) lives with its weapon in
// the tactic's solve(), so `fireSlot` is null unless every check passed and
// the driver's fireSeq advances exactly when a legal shot was requested.

import {
  CONFIG,
  SLOT_GUN,
  angleDiff,
  bearing,
  lineClear,
  wrapAngle,
  abilityCode,
  stepShip,
  type EffectiveStats,
  type EquipmentId,
  type Vec2,
} from '@salvo/shared';
import type { BotBrain, BotDecision, BotMind, BotSelf, BotSupplyDrop, BotWorldPort, UnbeachState } from './types.js';
import { profileOf, type BotProfile } from './profiles.js';
import { chooseSpend, type BotSpendState } from './spending.js';
import { slotAppetite, tacticFor } from './tacticRegistry.js';
import { chooseCooldownAbility } from './abilities.js';
import { distTo, leadPoint, shotReaches, type Shot, type TacticContext } from './tacticKit.js';
import { noteTorpedoes } from './torpedoThreat.js';
import { attendTo, attentionCoversAll, gunKeyOf, hitCfgOf, noteMines, reactionMsOf } from './attention.js';
import { batteryAim, planSecondaries, secTarget, turretPoseOf, type SecondariesPlan } from './battery.js';
import { openArcBearing } from './arcs.js';
import { gunBand, kiteHoldOf, ownLitZones, selfIdOf } from './doctrine.js';
import { atCover } from './cover.js';
import { coverUsable } from './posture.js';
import { probeExit } from './unbeachProbe.js';
import { crateApproachThrottle, noteSupplyCrates, routeFailedToward, supplyCrateTarget, supplyBarsOf, supplyGoalOf, supplyNoteSighted, supplySighted, supplySteerPoint, waitingForSupply, type SupplyReading } from './supplyDrops.js';
import { laneDrop, laneSighted } from './drops.js';
import {
  RUDDER_GAIN,
  avoidHulls,
  avoidIslands,
  avoidMines,
  avoidReachU,
  bandOrbit,
  boundaryBias,
  clampUnit,
  composeRudder,
  departureDue,
  hullLengthU,
  kiteBearing,
  navOf,
  nearestRayHitU,
  sideRayHitU,
  patrolBearing,
  patrolDisc,
  reachedAshoreGoal,
  ringClamped,
  ringGoalOf,
  ringRunBearing,
  steerToward,
  turnRadiusU,
  type NavCtx,
} from './navigate.js';
import {
  choosePosture,
  foldView,
  ownReachU,
  plotAt,
  pullBand,
  ringEscaping,
  selectTargetKey,
  type BotPosture,
  type BotSituation,
  type BotTrack,
} from './utility.js';

/** Cruise throttle while holding an engagement band (a bot in its band is
 *  keeping station, not charging). */
const CRUISE_THROTTLE = 0.6;
/** Burst throttle when no probed order is on the mind (never in practice:
 *  beginBurst always stores one). */
const UNBEACH_THROTTLE = -1;
/** u — how far astern of a peer a `duelist` steers for. Just outside the
 *  Torpedo Boat's 56.3u full-ahead turn radius, so the station is reachable by
 *  a turn rather than an endless spiral. */
const REAR_QUARTER_U = 90;

/** The bot's helm intent for this tick. */
interface Helm {
  throttle: number;
  rudder: number;
}


// ---------------------------------------------------------------------------
// THE SELF-READ — the bot's own record (BotSelf, the structural view world.ts
// hands in) folded into the two plain values wave 2's pure modules speak.
// BotSelf is BY CONSTRUCTION only fields a human client is sent about its own
// hull, so nothing below this line can touch anything else.
// ---------------------------------------------------------------------------

/** The mind's resolved profile ROW, with the harness's spend overrides
 *  applied (BotMind.spendRandom): a copy whose `spend` alone is flipped, so
 *  temperament is byte-identical and chooseSpend's existing fork does the
 *  rest. The shipped path (false) returns the frozen row itself. */
export function profileRowOf(mind: BotMind): BotProfile {
  const row = profileOf(mind.profile);
  if (mind.spendRandom === true && row.spend !== 'random') return { ...row, spend: 'random' };
  return row;
}

/** Everything targeting/posture needs about the bot itself. */
export function situationOf(self: BotSelf, mind: BotMind, port: BotWorldPort): BotSituation {
  return {
    now: port.now,
    x: self.state.x,
    y: self.state.y,
    hp: self.hp,
    maxHp: self.stats.maxHp,
    stats: self.stats,
    speed: self.state.speed,
    heading: self.state.heading,
    profile: profileRowOf(mind),
    ring: port.zoneLiveRing,
    islands: port.map.islands,
    raster: port.map.heightRaster,
    waterR: port.map.radius,
    gunId: self.loadout[SLOT_GUN]?.equipmentId ?? null, // the band's anchor (Story 9.8, ruling 126)
    // Story 9.13: own class (ram exit, cover arrival), own lit zones (the
    // lit-target bonus, amendment 204) and the ring departure (200(1)).
    hullId: self.hullId,
    ownLitZones: ownLitZones(mind.view?.litZones, selfIdOf(self), port.now),
    departing: departingNow(self, mind, port),
    dazzledUntil: self.dazzledUntil ?? 0, // the bot's own flash mark (gate fix F8 — ownSightU)
    // Bot difficulty tiers (amendment 59, ai/attention.ts): the tier's hit
    // dials and reaction gate; both undefined (the live defaults) for Hard.
    hitCfg: hitCfgOf(mind),
    reactionMs: reactionMsOf(mind),
  };
}

/** THE DEPARTURE RULE, once per bot per tick (fix wave P16): the fold's
 *  situation and the decision's both read it, so the answer is memoised on
 *  the mind by server ms. */
function departingNow(self: BotSelf, mind: BotMind, port: BotWorldPort): boolean {
  if (mind.departingAt === port.now) return mind.departing === true;
  const due = departureDue({ x: self.state.x, y: self.state.y, stats: self.stats, speed: self.state.speed }, port, navOf(port));
  mind.departingAt = port.now;
  mind.departing = due;
  return due;
}

/** Everything the card-spend policy needs about the bot's own economy. */
export function spendStateOf(self: BotSelf): BotSpendState {
  return {
    bankedLevels: self.bankedLevels,
    offer: self.offer,
    cards: self.cards,
    // The five slot contents, so the scorer can skip a card `spendCard` would
    // refuse (Story 8.14 review, F4) — a self-read like every other field here.
    slotIds: self.loadout.map((s) => s.equipmentId),
  };
}

// ---------------------------------------------------------------------------
// WEAPONS — the EQUIPMENT AXIS. Every row's want/solve/reach lives with its
// item (ai/equipment.ts weapons, ai/shift.ts Shifts), assembled by
// ai/tacticRegistry.ts; this file only walks the bot's ACTUAL
// FITTED SLOTS through those registries, in appetite order.
// ---------------------------------------------------------------------------

/** One fitted slot, ranked by the profile's appetite for what it holds. */
interface RankedSlot {
  slot: number;
  id: EquipmentId;
  appetite: number;
}

/**
 * The bot's fitted slots in the order this PROFILE reaches for them: appetite
 * descending, slot index as the deterministic tie-break. Capability is read
 * from the LOADOUT, never from the hull — an acquired R-slot weapon ranks
 * exactly like a native fit.
 */
function rankedSlots(self: BotSelf, profile: BotProfile): RankedSlot[] {
  const out: RankedSlot[] = [];
  for (let i = 0; i < self.loadout.length; i += 1) {
    const id = self.loadout[i].equipmentId;
    if (id === null) continue;
    out.push({ slot: i, id, appetite: slotAppetite(profile, id) });
  }
  out.sort((a, b) => b.appetite - a.appetite || a.slot - b.slot);
  return out;
}

/** Readiness is `n > 0` — the pool, which is exactly what `consume()` tests.
 *  The mine's 2-round rack is why this is the pool and not "not reloading":
 *  a bot may legitimately drop its second mine while the first rebuilds. */
function slotReady(self: BotSelf, slot: number): boolean {
  const state = self.loadout[slot].state;
  return state !== null && state.n > 0;
}

/** Run one KIND of tactic over the ranked slots: first ready slot whose
 *  tactic both wants and legally solves wins the tick. */
function firePass(
  kind: 'shot' | 'placement',
  ranked: readonly RankedSlot[],
  base: TacticContext,
): Shot | null {
  for (const r of ranked) {
    const tactic = tacticFor(r.id);
    if (tactic === undefined || tactic.kind !== kind) continue; // unknown id: fail closed
    if (!slotReady(base.self, r.slot)) continue;
    const ctx: TacticContext = { ...base, slot: r.slot };
    if (!tactic.want(ctx)) continue;
    const shot = tactic.solve(ctx);
    if (shot !== null) return shot;
  }
  return null;
}

/**
 * The one weapon this tick. PLACEMENTS (flare / mine) are resolved
 * ABOVE the target guard — a placement's want() may fire exactly when
 * nothing is tracked, and a withdrawing layer's mine wants no target at all.
 * Shots need a target; the gun's low base appetite keeps it the last resort,
 * so heavy ordnance is always offered the tick first.
 */
function chooseShot(
  self: BotSelf,
  mind: BotMind,
  port: BotWorldPort,
  sit: BotSituation,
  target: BotTrack | null,
  posture: BotPosture,
  ranked: readonly RankedSlot[] = rankedSlots(self, sit.profile),
): Shot | null {
  const base: TacticContext = { self, mind, sit, port, target, posture, slot: -1 };
  const placed = firePass('placement', ranked, base);
  if (placed !== null) return placed;
  if (target === null) return null;
  return firePass('shot', ranked, base);
}

/**
 * The ability press, if any, as its WIRE CODE (`InputMsg.act`, Story 10.5):
 * first the class Shift's 'ability' row (the speed boost on the way out or
 * into a fight, INSTANT RELOAD, HUNKER) off its slot, then the two cooldown
 * abilities (ai/abilities.ts — HULL REPAIR, SMOKE). Abilities ride the actSeq
 * channel, so this composes with a shot in the same tick; one press a tick.
 */
function chooseAct(
  self: BotSelf,
  mind: BotMind,
  port: BotWorldPort,
  sit: BotSituation,
  target: BotTrack | null,
  posture: BotPosture,
  ranked: readonly RankedSlot[] = rankedSlots(self, sit.profile),
): number | null {
  for (const r of ranked) {
    const tactic = tacticFor(r.id);
    if (tactic === undefined || tactic.kind !== 'ability') continue; // unknown id: fail closed
    if (!slotReady(self, r.slot)) continue;
    if (!tactic.want({ self, mind, sit, port, target, posture, slot: r.slot })) continue;
    mind.lastTactic = r.id; // harness readout (Story 9.13)
    return abilityCode('shift');
  }
  const ability = chooseCooldownAbility({ self, mind, sit, port, target, posture, slot: -1 });
  if (ability === null) return null;
  mind.lastTactic = ability; // harness readout (Story 9.13)
  return abilityCode(ability);
}

/**
 * The READY shot-weapon reaches for the band pull: every fitted 'shot' slot
 * with rounds in the pool contributes its tactic's effective reach. Exported
 * for the band-pull tests — the "only while loaded" clause is this list.
 *
 * The lookup goes through `tacticFor`, so the registry stays the authority
 * on what is a shot (the SUPERCAV, FLASH and FOULING SHELL rows included
 * since they became slot weapons, Story 10.5).
 */
export function readyShotReaches(self: BotSelf, stats: EffectiveStats): number[] {
  const out: number[] = [];
  for (let i = 0; i < self.loadout.length; i += 1) {
    const id = self.loadout[i].equipmentId;
    if (id === null || !slotReady(self, i)) continue;
    const tactic = tacticFor(id);
    if (tactic !== undefined && tactic.kind === 'shot') out.push(tactic.reachU(stats)); // unknown id: skipped
  }
  return out;
}

// ---------------------------------------------------------------------------
// STEERING
// ---------------------------------------------------------------------------

/** Which stage of the un-beach manoeuvre is driving the helm this tick. */
type Manoeuvre = 'none' | 'astern' | 'hold';

/** Fold this tick's land contact into the arming dwell, and report whether it
 *  has now tripped. Any tick out of contact resets it, so only water the hull
 *  is genuinely pressing into can arm the manoeuvre. */
function tripped(self: BotSelf, mind: BotMind): boolean {
  if (!self.landContact) {
    mind.stuckMs = 0;
    return false;
  }
  mind.stuckMs += CONFIG.tick.simDtMs;
  return mind.stuckMs >= CONFIG.bots.stuckMs;
}

/**
 * Stage 1: THE BURST — the PROBED exit order (fix wave P19, ai/unbeachProbe.ts:
 * every ahead / astern × rudder order rolled forward through the shared
 * stepShip + resolveShipPose, the one that actually frees the hull taken),
 * captured now so it cannot flap. It was hard-coded full astern, which is dead
 * in a notch or a narrowing strait: the stern is against land too.
 *
 * A RETRY RE-PROBES WITHOUT THE ORDER THAT FAILED. `mind.unbeach` surviving
 * with `holdUntil === 0` means the previous burst FAILED (see endBurst) — the
 * hull is still aground, or got off without making real ground — so the next
 * probe skips that order rather than repeating it.
 */
function beginBurst(self: BotSelf, mind: BotMind, port: BotWorldPort): void {
  const prev = mind.unbeach;
  // `holdUntil === 0` is precisely "the last burst failed". A state carrying a
  // real hold came off a SUCCESSFUL burst — a hull that got clear and then
  // grounded again somewhere else deserves a fresh probe with every order.
  const failed = prev?.holdUntil === 0 ? prev : null;
  // Every order that has failed on this grounding (consecutive failed bursts)
  // is skipped; once all have failed the set starts over.
  const tried = failed === null ? [] : [...(failed.failedOrders ?? []), { throttle: failed.throttle, rudder: failed.rudder }];
  const exit = failed === null
    ? probeExit(self, port, [], CONFIG.bots.unbeachProbeTicks)
    : probeExit(self, port, tried, CONFIG.bots.unbeachProbeRetryTicks, true);
  mind.stuckMs = 0;
  mind.unbeachUntil = port.now + CONFIG.bots.unbeachAsternMaxMs;
  mind.unbeach = {
    throttle: exit.throttle,
    rudder: exit.rudder,
    failedOrders: exit.reset ? [] : tried,
    exitHeading: exit.exitHeading,
    fromX: self.state.x,
    fromY: self.state.y,
    holdUntil: 0,
    holdHeading: 0,
  };
}

/**
 * HAS THE BURST DONE ITS JOB? Both halves are required: the hull is off the
 * rock AND it has made `unbeachClearU` of ground away from where it stuck. The
 * second half is what stops the burst ending the instant the resolver lets go,
 * which would put the helm ahead again with the bow still against the coast.
 * Plain displacement is a safe stand-in for sternway here because the burst
 * commands full astern throughout and no hull can carry more than ~4.25u
 * forward after that order (see CONFIG.bots.unbeachClearU).
 */
function burstCleared(self: BotSelf, mind: BotMind): boolean {
  const u = mind.unbeach;
  if (u === undefined || u === null) return true;
  if (self.landContact) return false;
  return Math.hypot(self.state.x - u.fromX, self.state.y - u.fromY) >= CONFIG.bots.unbeachClearU;
}

/** u — how far the hull has come from where its burst armed. */
function burstMovedU(self: BotSelf, u: UnbeachState): number {
  return Math.hypot(self.state.x - u.fromX, self.state.y - u.fromY);
}

/**
 * End the burst — into stage 2 if it worked, into a RETRY if it did not.
 *
 * A burst FAILED (fix wave P19(b)) when the hull is still touching land OR it
 * got off having moved less than `unbeachClearU`: either way there is no exit
 * line worth committing to, so the hold is skipped, the state survives as the
 * failed-order marker beginBurst re-probes without, and the dwell re-arms a
 * fresh burst after one `stuckMs` (a burst the probe predicted would move
 * less than that is still attempted — the best of a bad set — and judged
 * here). A burst that WORKED opens the hold: after an AHEAD burst it holds
 * the probed order's end heading; after an ASTERN one it keeps backing
 * (backingHold) — never an ahead hold on whatever heading it is on (ruled
 * 2026-10-17).
 */
function endBurst(self: BotSelf, mind: BotMind, port: BotWorldPort): void {
  mind.unbeachUntil = 0;
  const u = mind.unbeach;
  if (u === undefined || u === null) return;
  if (self.landContact || burstMovedU(self, u) < CONFIG.bots.unbeachClearU) return; // failed: retry, do not hold
  // An ASTERN exit backs out on its own ceiling (backingHold releases it
  // early); `unbeachHoldMs` governs the ahead hold only.
  u.holdUntil = port.now + (u.throttle < 0 ? CONFIG.bots.unbeachBackoutMs : CONFIG.bots.unbeachHoldMs);
  u.holdHeading = u.exitHeading;
}

/**
 * THE UN-BEACH STATE MACHINE. Three stages, and the middle two exist because
 * one number could not do both jobs:
 *
 *   ARM   — `CONFIG.bots.stuckMs` of SUSTAINED land contact, off the
 *           simulation's own bit (`BotSelf.landContact`), never a speed
 *           guess: grounding is a directional speed CAP, so a dead-on beached
 *           hull still holds `islandSpeedMult x maxSpeed` (11.25/10.00/8.75
 *           u/s by class) and no "am I going nowhere" threshold can separate
 *           that from a slow turn in open water. The bit is ONE TICK STALE by
 *           construction (botsTick sits ahead of resolveCollisions in
 *           STEP_ORDER), which is 50ms against a 1500ms dwell.
 *   ASTERN — full astern until the hull is CLEAR and has made real sternway
 *           (burstCleared), with `unbeachAsternMaxMs` as a ceiling. It ran for
 *           `stuckMs` — 1500ms — before this split, which is less sternway
 *           than a Battleship's own forward way takes to kill: its measured
 *           net displacement over one such burst was +3.21u, i.e. DEEPER IN
 *           THE ROCK, and it was the one hull the first grounding fix did not
 *           help (272.2s worst run against 10-13s for the other two).
 *   HOLD  — `unbeachHoldMs` committed to the exit heading, target-seek
 *           suppressed (avoidance stays live). Without it a bot reverses off
 *           cleanly, re-seeks a bearing that still runs through the same
 *           island and drives straight back in — the metronome, which is why
 *           fixing only the arming half DOUBLED land-contact episodes.
 *           SKIPPED ENTIRELY when the burst ends still aground (endBurst):
 *           there is no exit heading to commit to, and the next attempt
 *           alternates its exit direction instead (beginBurst). That pocket
 *           case is what the first campaign of this cycle left behind — a
 *           single 218s pin on a Battleship, 12% of ALL land contact measured
 *           across 1000 bot-matches, in one hull.
 *
 * THE PROBED MACHINE (Story 9.13 fix wave P19, orchestrator readings under
 * amendment 192, 2026-10-17): the burst sends the PROBED order
 * (ai/unbeachProbe.ts — the first attempt scores displacement over
 * CONFIG.bots.unbeachProbeTicks, a retry END CLEARANCE first over
 * unbeachProbeRetryTicks, skipping every order already failed on this
 * grounding); a burst ending aground or short of unbeachClearU is FAILED; an
 * AHEAD exit holds the probe's end heading for unbeachHoldMs, an ASTERN exit
 * keeps backing on its own ceiling, CONFIG.bots.unbeachBackoutMs, released
 * early once the turn toward the wanted bearing fits or the line to the goal
 * (route waypoint, else patrol waypoint) is clear on the grid.
 *
 * The dwell keeps accumulating THROUGH the hold, deliberately: a committed
 * exit heading that happens to run onto another rock must be able to re-arm.
 * It does not accumulate during the burst — that stage already owns the rock.
 *
 * A DEATH MID-MANOEUVRE NEVER SURVIVES THE LIFE (review-gate fix): the
 * driver releases the whole un-beach state — burst clock, dwell, failed-exit
 * marker and any exit-heading hold — alongside the view when the hull goes
 * non-afloat (BotController.releasePerLifeState). The shipped code relied on
 * the respawn TELEPORT tripping burstCleared's displacement test, which did
 * release the stale burst but released it INTO a 3s hold pointed at wherever
 * the bot happened to die; a respawn now starts with a clean helm.
 */
function updateManoeuvre(self: BotSelf, mind: BotMind, port: BotWorldPort): Manoeuvre {
  const now = port.now;
  if (mind.unbeachUntil > 0) {
    if (now < mind.unbeachUntil && !burstCleared(self, mind)) return 'astern';
    endBurst(self, mind, port);
  }
  if (tripped(self, mind)) {
    beginBurst(self, mind, port);
    return 'astern';
  }
  return holdStage(self, mind, now);
}

/** The hold stage, or none — releasing a spent hold or a failed-order marker
 *  the hull has left behind. A `holdUntil === 0` state is the marker
 *  beginBurst re-probes without, so it is kept until the hull is off the land
 *  AND has made real ground from where that burst armed. */
function holdStage(self: BotSelf, mind: BotMind, now: number): Manoeuvre {
  const u = mind.unbeach;
  if (u === undefined || u === null) return 'none';
  if (now < u.holdUntil) return 'hold';
  if (u.holdUntil > 0 || (!self.landContact && burstMovedU(self, u) >= CONFIG.bots.unbeachClearU)) mind.unbeach = null;
  return 'none';
}

/** Should a `duelist` take the rear quarter of this target? Only with a
 *  disclosed course to get behind. (The Mine Layer exclusion retired with the
 *  class — Story 10.4: no hull lays mines by class any more; a mine rack is a
 *  card any of the four may carry, and a sighted hull discloses no build.) */
function wantsRearQuarter(profile: BotProfile, t: BotTrack): boolean {
  return profile.id === 'duelist' && t.heading !== null;
}

/** The point a bot steers AT: the target's plot point, or its rear quarter.
 *  The plot point is the PREDICTED position (utility.ts plotAt — cycle 165
 *  review, B4: the helm steers at the same point the guns lead from); a
 *  caller without a situation reads the plot's last-known position. */
export function approachPoint(profile: BotProfile, t: BotTrack, sit?: Pick<BotSituation, 'now' | 'waterR'>): Vec2 {
  const p = sit === undefined ? { x: t.x, y: t.y } : plotAt(sit, t);
  if (!wantsRearQuarter(profile, t)) return p;
  const rear = wrapAngle((t.heading ?? 0) + Math.PI);
  return { x: p.x + Math.cos(rear) * REAR_QUARTER_U, y: p.y + Math.sin(rear) * REAR_QUARTER_U };
}

/** Band holding at the GUN's doctrine band (Story 9.13, amendment 198 —
 *  ai/doctrine.ts gunBand; the profile only nudges it), with the BAND PULL
 *  (Eric ruling 2026-08-20) applied here: a READY fitted weapon whose reach
 *  lies below the band's near edge tugs that edge halfway toward its reach
 *  (utility.ts pullBand). The main battery's band follows the hit bar for
 *  the target's class (Story 11.9 R4). The beam-on orbit is ai/navigate.ts
 *  bandOrbit. */
function bandBearing(self: BotSelf, sit: BotSituation, t: BotTrack): number {
  const band = pullBand(gunBand(sit.profile, sit.stats, sit.gunId, false, t.cls, sit.hitCfg), readyShotReaches(self, sit.stats));
  return bandOrbit(self.state, approachPoint(sit.profile, t, sit), band);
}

/** This tick's nav context (ai/navigate.ts). */
function navCtxOf(self: BotSelf, mind: BotMind, port: BotWorldPort, deliberate: boolean): NavCtx {
  return { pos: self.state, heading: self.state.heading, mind, nav: navOf(port), now: port.now, hullU: hullLengthU(self.hullId), deliberate };
}

/** The mind's cover point when it is still usable (inside the live ring and
 *  the revealed next ring — posture.ts coverUsable, fix wave P2), else null:
 *  between deliberations a stale point is never steered for. */
function usableCover(mind: BotMind, port: BotWorldPort, sit: BotSituation): Vec2 | null {
  const p = mind.coverPoint ?? null;
  return coverUsable(sit, p, port.zoneNextRing()) ? p : null;
}

/** NO TARGET (amendments 200(3), 202): siege / trapper make for their cover
 *  point; everyone else runs the routed, cover-weighted patrol inside the
 *  always-safe disc (pre-reveal) or the revealed next ring. The live-centre
 *  patrol and its orbit are retired. */
function idleBearing(ctx: NavCtx, port: BotWorldPort, sit: BotSituation): number {
  const cover = usableCover(ctx.mind, port, sit);
  if (sit.profile.holdsInCover && cover !== null) return steerToward(ctx, cover);
  return patrolBearing(ctx, port, sit, avoidReachU(sit.stats));
}

/** THE SUPPLY RUN (Story 12.4, ai/supplyDrops.ts): a target-less
 *  `reposition` with a supply goal on its mind steers (routed) for the
 *  charted spot — once landed, for the nearest SIGHTED or REMEMBERED crate
 *  in its circle; else the idle bearing. */
function supplyOrIdleBearing(ctx: NavCtx, port: BotWorldPort, sit: BotSituation, posture: BotPosture): number {
  const goal = seekingSupply(ctx.mind, null, posture);
  if (goal === null) return idleBearing(ctx, port, sit);
  return steerToward(ctx, supplySteerPoint(goal, supplySighted(ctx.mind.view, goal, ctx.now), ctx.pos, ctx.now, ctx.mind.supplyCrates));
}

/** The supply goal the helm follows this tick: only a `reposition` with NO
 *  target (posture.ts clause 5 — a target always outranks a drop). */
function seekingSupply(mind: BotMind, target: BotTrack | null, posture: BotPosture): BotSupplyDrop | null {
  if (target !== null || posture !== 'reposition') return null;
  return mind.supplyGoal ?? null;
}

/** THE LANE NUDGE (Story 10.9, ai/drops.ts): a target-less bot under way —
 *  on patrol or on a supply run (Story 12.4) — takes the nearest sighted
 *  crate lying in the lane of the bearing it already wants — the direct
 *  bearing to it, when the grid line is clear (a crate behind land is not
 *  "on the line"; the goal's route is kept, so the bearing falls straight
 *  back once the crate is gone). Never while holding. */
function laneNudged(ctx: NavCtx, posture: BotPosture, goal: number): number {
  if (posture === 'hold') return goal;
  const crate = laneDrop(ctx.pos, goal, laneSighted(ctx.mind.view, ctx.pos));
  return crate !== null && lineClear(ctx.nav.grid, ctx.pos, crate) ? bearing(ctx.pos, crate) : goal;
}

/** THE BREAK-OFF (disengage / hide, amendment 199): steer (routed) for the
 *  cover point when there is one, else the reciprocal of the threat. */
function fleeBearing(ctx: NavCtx, port: BotWorldPort, sit: BotSituation, target: BotTrack | null): number {
  const cover = usableCover(ctx.mind, port, sit);
  if (cover !== null) return steerToward(ctx, cover);
  if (target === null) return idleBearing(ctx, port, sit);
  return wrapAngle(bearing(ctx.pos, plotAt(sit, target)) + Math.PI);
}

/** The bearing the POSTURE wants, before the arcs and the storm get a say. */
function postureBearing(
  ctx: NavCtx,
  self: BotSelf,
  port: BotWorldPort,
  sit: BotSituation,
  target: BotTrack | null,
  posture: BotPosture,
): number {
  if (posture === 'disengage' || posture === 'hide') return fleeBearing(ctx, port, sit, target);
  if (target === null) return laneNudged(ctx, posture, supplyOrIdleBearing(ctx, port, sit, posture));
  return targetBearing(ctx, self, port, sit, target, posture);
}

/** KITE / SHADOW: the hold off ai/doctrine.ts kiteHoldOf — a main-battery
 *  hull at its bar standoff for the target's class (Story 11.9 R6). */
function kiteFor(self: BotSelf, sit: BotSituation, target: BotTrack): number {
  const k = kiteHoldOf(sit.stats, sit.gunId, target.cls, ownReachU(sit), sit.hitCfg);
  return kiteBearing(self.state, plotAt(sit, target), k.reachU, k.holdU);
}

/** The posture's bearing ON A TARGET. */
function targetBearing(ctx: NavCtx, self: BotSelf, port: BotWorldPort, sit: BotSituation, target: BotTrack, posture: BotPosture): number {
  if (posture === 'reposition' || posture === 'hold') return idleBearing(ctx, port, sit);
  if (posture === 'pursue') return steerToward(ctx, approachPoint(sit.profile, target, sit));
  if (posture === 'ram') return bearing(ctx.pos, ramPoint(self, sit, target));
  if (posture === 'kite') return kiteFor(self, sit, target);
  return bandBearing(self, sit, target);
}

/** Is the posture's bearing a DIRECT one on (or off) its target — the legs
 *  the arc opening applies to? Closing (`pursue`, unless it is following a
 *  route round land), `kite`, `engage`, and a break-off on the plain
 *  reciprocal (no cover point to steer for). Everything else — `ram`,
 *  `hold`, `reposition`, a ring run — is not. */
function directOnTarget(ctx: NavCtx, port: BotWorldPort, sit: BotSituation, posture: BotPosture): boolean {
  if (posture === 'disengage' || posture === 'hide') return usableCover(ctx.mind, port, sit) === null;
  if (posture === 'pursue') return (ctx.mind.route?.waypoints.length ?? 0) === 0;
  return posture === 'kite' || posture === 'engage';
}

/** Is the target's plot inside own main-battery reach with a clear line of
 *  fire to `aimAt` (the coastline check every flat round takes, on the point
 *  the guns will actually aim at)? */
function inGunRange(self: BotSelf, sit: BotSituation, target: BotTrack, aimAt: Vec2): boolean {
  return distTo(sit, target) <= ownReachU(sit) && shotReaches(self, sit, aimAt);
}

/**
 * THE ARC OPENING (R2, see the header): the posture's bearing `want`, turned
 * the least it takes for every turret to bear on the main battery's LEAD
 * point (tacticKit `leadPoint` at the shell speed, no scatter — where the
 * guns aim, not the plot) — when the hull has a battery, the target is in gun
 * range and the bearing is a direct one. Otherwise `want` untouched. Read
 * AFTER postureBearing, so the route test sees this tick's route.
 */
function arcOpened(ctx: NavCtx, self: BotSelf, port: BotWorldPort, sit: BotSituation, target: BotTrack | null, posture: BotPosture, want: number): number {
  if (target === null || (self.turrets ?? []).length === 0) return want;
  if (!directOnTarget(ctx, port, sit, posture)) return want;
  const lead = leadPoint(sit, target, CONFIG.mainBattery.shellSpeed);
  if (!inGunRange(self, sit, target, lead)) return want;
  return openArcBearing(self.hullId, self.state, lead, want, self.state.heading);
}

/** THE RAM POINT (Story 9.5, amendment 77): the lead intercept of the target's
 *  plot at the speed the bot will actually close at — the greater of its
 *  rated max and its live speed (a ram runs full ahead, and a boosted hull
 *  closes faster than its rating). The same solve the guns lead with; a
 *  course-less plot is simply its point. */
function ramPoint(self: BotSelf, sit: BotSituation, target: BotTrack): Vec2 {
  const speed = Math.max(sit.stats.kinematics.maxSpeed, Math.max(0, self.state.speed)); // sternway closes nothing
  return leadPoint(sit, target, speed);
}

/** The bearing the helm wants, applying the priority order in the header:
 *  the ring run (the target ring's flow field), the un-beach hold, else the
 *  posture's bearing — with its arcs opened (arcOpened) — under the
 *  land-aware ring clamp (ai/navigate.ts). The
 *  astern stage never asks: it steers on its captured rudder (see helmFor).
 *
 *  THE HOLD IS DELIBERATELY NOT CLAMPED. It is the un-beach machine's
 *  committed exit heading, chosen to get a hull OFF a rock, and bending it
 *  toward the ring is how a bot re-beaches on the same coast. Ring escape
 *  already outranks it; the constraint is for headings a bot chose freely. */
function desiredBearing(
  ctx: NavCtx,
  self: BotSelf,
  port: BotWorldPort,
  sit: BotSituation,
  target: BotTrack | null,
  posture: BotPosture,
  stage: Manoeuvre,
  escaping: boolean,
): number {
  const pos = self.state;
  if (escaping) return ringRunBearing(pos, ctx.nav, ringGoalOf(port));
  if (stage === 'hold') return ctx.mind.unbeach?.holdHeading ?? pos.heading;
  const want = postureBearing(ctx, self, port, sit, target, posture);
  return ringClamped(pos, sit, arcOpened(ctx, self, port, sit, target, posture, want), ctx.nav, ringGoalOf(port));
}

/** HOLD stations at zero throttle (amendment 199); holding a band
 *  (engage) cruises; everything else — a `ram` included — is full ahead. */
function throttleFor(posture: BotPosture): number {
  if (posture === 'hold') return 0;
  return posture === 'engage' ? CRUISE_THROTTLE : 1;
}

/** The helm's base throttle: a `hold` that is escaping or un-beaching steers
 *  like any other at full ahead. */
function baseThrottle(posture: BotPosture): number {
  return posture === 'hold' ? 1 : throttleFor(posture);
}

/** u — how close to a supply spot counts as ON it: two own hull lengths (the
 *  station slack the beacon farm used). */
function supplySlackU(self: BotSelf): number {
  return 2 * hullLengthU(self.hullId);
}

/** Dead in the water this tick: HOLD always (amendment 199), a supply run
 *  waiting on its spot for the landing (Story 12.4), and a HIDE that has
 *  reached its cover point (the orchestrator's reading under 199 — the
 *  posture stays `hide` and re-evaluates every deliberation). */
function sitsStill(self: BotSelf, mind: BotMind, port: BotWorldPort, target: BotTrack | null, posture: BotPosture): boolean {
  if (posture === 'hold') return true;
  const supply = seekingSupply(mind, target, posture);
  if (supply !== null) return waitingForSupply(supply, self.state, port.now, supplySlackU(self), reachedAshoreGoal(navCtxOf(self, mind, port, false), supply));
  if (posture !== 'hide') return false;
  return atCover({ x: self.state.x, y: self.state.y, hullLength: hullLengthU(self.hullId) }, mind.coverPoint);
}

/**
 * Throttle + rudder for this tick: the desired bearing, with every avoidance
 * term composed onto the rudder by the helmLeft rule (ai/navigate.ts
 * composeRudder: avoidance claims the helm in proportion to its own pressure —
 * the plain sum it replaced turned a saturated track TOWARD the land the probe
 * had just found; measured over the 60 s bow-on beaching drill 41.6 % ->
 * 8.0 % ticks in contact). Islands are the graded multi-ray fan on the nav
 * grid (Story 9.13, amendment 192(c)); mines, hulls and the map edge keep
 * their point kernels.
 *
 * THE ASTERN STAGE TAKES NO AVOIDANCE AT ALL: every avoidance term is a
 * FORWARD-sense bias, and rudder authority is scaled by a SIGNED speed, so
 * while making sternway those terms would fight the very turn the burst
 * captured its rudder to make. HOLD — and a HIDE at its cover point — (not
 * escaping, not un-beaching) sits dead in the water: throttle 0, rudder 0, no
 * wake; a `hold` posture
 * that is escaping or un-beaching steers like any other at full ahead.
 */
function helmFor(
  self: BotSelf,
  mind: BotMind,
  port: BotWorldPort,
  sit: BotSituation,
  target: BotTrack | null,
  posture: BotPosture,
  deliberate: boolean,
): Helm {
  const stage0 = updateManoeuvre(self, mind, port);
  if (stage0 === 'astern') return burstHelm(mind);
  const escaping = ringEscaping(sit, posture === 'ringRun');
  if (!escaping && stage0 === 'none' && sitsStill(self, mind, port, target, posture)) return { throttle: throttleFor('hold'), rudder: 0 };
  const ctx = navCtxOf(self, mind, port, deliberate);
  const back = stage0 === 'hold' && !escaping ? backingHold(ctx, self, port, sit, target, posture) : null;
  if (back !== null) return back;
  const stage = settledStage(stage0, mind);
  const want = desiredBearing(ctx, self, port, sit, target, posture, stage, escaping);
  const track = clampUnit(angleDiff(self.state.heading, want) * RUDDER_GAIN);
  const avoid =
    avoidIslands(self, ctx.nav.grid, want) + avoidMines(self, mind, port.now) + boundaryBias(self.state, port.map.radius)
    + avoidHulls(self, mind, posture);
  const base = escaping ? baseThrottle(posture) : Math.min(baseThrottle(posture), crateThrottle(self, mind, port, target, posture));
  const damped = entryDamped(self, mind, port, want, deliberate);
  return { throttle: damped ? Math.min(base, CRUISE_THROTTLE) : base, rudder: composeRudder(track, avoid) };
}

/** THE CRATE APPROACH (Story 12.4 orbit fix, ai/supplyDrops.ts
 *  crateApproachThrottle): steering for a supply crate that lies inside the
 *  hull's turning circle, the fastest ahead step that can reach it; else no
 *  cap (1). */
function crateThrottle(self: BotSelf, mind: BotMind, port: BotWorldPort, target: BotTrack | null, posture: BotPosture): number {
  const goal = seekingSupply(mind, target, posture);
  if (goal === null) return 1;
  const crate = supplyCrateTarget(goal, supplySighted(mind.view, goal, port.now), self.state, port.now, mind.supplyCrates);
  return crate === null ? 1 : crateApproachThrottle(self.state, crate, self.stats.kinematics);
}

/** The burst's helm: the PROBED order (fix wave P19); the stage keeps its
 *  historical name. */
function burstHelm(mind: BotMind): Helm {
  return { throttle: mind.unbeach?.throttle ?? UNBEACH_THROTTLE, rudder: mind.unbeach?.rudder ?? 0 };
}

/** A hold the backing check just released steers as no manoeuvre. */
function settledStage(stage: Manoeuvre, mind: BotMind): Manoeuvre {
  return stage === 'hold' && mind.unbeach === null ? 'none' : stage;
}

/**
 * THE BACKING HOLD (fix wave P19(b), ruled 2026-10-17): after a successful
 * ASTERN burst the hold keeps backing on the probed order — a long hull in a
 * dead-end inlet must back all the way out before it can turn — until the
 * posture's wanted line is clear on the nav grid for one avoidance reach, or
 * `unbeachHoldMs` runs out. Null when this is not a backing hold, or when the
 * line has just cleared (the hold is then released and the helm steers).
 */
function backingHold(
  ctx: NavCtx,
  self: BotSelf,
  port: BotWorldPort,
  sit: BotSituation,
  target: BotTrack | null,
  posture: BotPosture,
): Helm | null {
  const u = ctx.mind.unbeach;
  if (u === undefined || u === null || u.throttle >= 0) return null;
  const want = desiredBearing(ctx, self, port, sit, target, posture, 'none', false);
  const reach = avoidReachU(self.stats);
  const goal = ctx.mind.route?.waypoints[0] ?? ctx.mind.patrolWaypoint ?? { x: self.state.x + Math.cos(want) * reach, y: self.state.y + Math.sin(want) * reach };
  if (turnFits(ctx, self, want) || lineClear(ctx.nav.grid, self.state, goal)) {
    ctx.mind.unbeach = null;
    return null;
  }
  return { throttle: u.throttle, rudder: u.rudder };
}

/** Does the turn toward `want` fit — the avoidance fan's rays on that side
 *  of the bow clear for one own turn radius (the backing hold's early
 *  release, orchestrator reading under amendment 192)? */
function turnFits(ctx: NavCtx, self: BotSelf, want: number): boolean {
  const r = turnRadiusU(self.stats);
  const side = angleDiff(self.state.heading, want) >= 0 ? 1 : -1;
  return sideRayHitU(ctx.nav.grid, self.state.x, self.state.y, self.state.heading, r, side) >= r;
}

/**
 * ENTRY DAMPING (fix wave P20, the grounding investigation; orchestrator
 * reading under amendment 192): a long hull reversing course or rounding a
 * route corner at full ahead beside a coast drives into the notch it is
 * turning past. On a deliberation where the turn left exceeds 90° AND the
 * avoidance fan has a ray blocked within one own turn radius, the helm runs
 * at cruise until the next deliberation.
 */
function entryDamped(self: BotSelf, mind: BotMind, port: BotWorldPort, want: number, deliberate: boolean): boolean {
  if (deliberate) {
    const r = turnRadiusU(self.stats);
    const turning = Math.abs(angleDiff(self.state.heading, want)) > Math.PI / 2;
    const tight = turning && nearestRayHitU(navOf(port).grid, self.state.x, self.state.y, self.state.heading, r) < r;
    mind.entryDampUntil = tight ? port.now + CONFIG.bots.decisionCadenceMs : 0;
  }
  return port.now < (mind.entryDampUntil ?? 0);
}

// ---------------------------------------------------------------------------
// THE BRAIN
// ---------------------------------------------------------------------------

/**
 * Fold a FRESH view into contact memory. The driver observes every live tick
 * and stamps `viewAt`, so under the driver the fold runs every tick — but the
 * equality test still earns its keep: a test (or a frozen tick) that hands
 * the brain a view it did NOT capture this tick must not re-run the memory
 * prune or re-credit Hit Calls against it.
 *
 * Returns the tick's SITUATION, built once here and handed on to the
 * decision: nothing it reads (the bot's own record, the port, the view's lit
 * zones, the tier) is touched by the fold.
 */
function ingest(self: BotSelf, mind: BotMind, port: BotWorldPort): BotSituation {
  const sit = situationOf(self, mind, port);
  if (mind.view === null || mind.viewAt !== port.now) return sit;
  // Cycle 165: the bot's OWN beam — this tick's angle and the one it remembered
  // from its last fold, as a client compares consecutive frames — and its
  // situation feed the sweep-miss drop.
  const beam = { sweepAngle: self.sweepAngle, lastSweep: mind.lastSweep };
  // No fog on the site: radar sees through fog (amendment 210 retired
  // amendment 169's fogged-plot exemption from the sweep-miss rule).
  const site = { ...sit, raster: port.map.heightRaster };
  foldView(mind, mind.view, port.now, { beam, site });
  mind.lastSweep = self.sweepAngle;
  // Story 8.15, amendment 115: the seen-torpedo table (HUNKER's (was DAMAGE CUT until Story 9.9) inbound trigger).
  noteTorpedoes(mind, self, port.now);
  noteMines(mind, port.now); // a late-noticing tier's first-seen table (ai/attention.ts)
  // Story 12.4: the crates seen in the supply goal's circle (Eric
  // 2026-11-19, "Remember if it's not expensive").
  if (mind.supplyGoal) {
    const memory = (mind.supplyCrates ??= []);
    noteSupplyCrates(mind.supplyGoal, memory, supplyNoteSighted(mind.view, mind.supplyGoal, memory), self.state, port.map.islands);
  }
  return sit;
}

/** The trigger half of a decision. A LEVEL shot (the machine gun, Story 8.15)
 *  becomes `held: true` with NO fireSlot — so no fireSeq edge and `slot` 0 on
 *  the wire; every other shot is the ordinary click on its slot. With NO shot
 *  this tick a battery hull still writes its main battery's HELD AIM on its
 *  target (Story 10.4, ai/battery.ts) — the aim is what the turrets chase, so
 *  it is held even while every turret reloads or none bears yet. The
 *  secondaries level (`sec`) rides along on the same aim — on a live hull in
 *  their reach, or, with no shot this tick, on the mine they are SWEEPING
 *  (Story 10.12: the aim is then the mine's marker). */
function triggerOf(
  self: BotSelf,
  mind: BotMind,
  sit: BotSituation,
  target: BotTrack | null,
  shot: Shot | null,
  plan: SecondariesPlan,
): Pick<BotDecision, 'aim' | 'aimDist' | 'fireSlot' | 'held' | 'sec'> {
  const sec = plan.ready && secTarget(sit, target);
  if (shot !== null) {
    const held = shot.held === true;
    return { aim: shot.aim, aimDist: shot.aimDist, fireSlot: held ? null : shot.slot, held, sec };
  }
  if (plan.sweep !== null) return sweepTrigger(self, mind, sit.now, plan.sweep);
  // The HELD aim: the battery's (the torpedo hold retired with the traverse,
  // Story 11.1 — ai/torpedoMount.ts).
  const hold = target === null ? null : batteryAim(self, mind, sit, target);
  if (hold !== null) return { aim: hold.aim, aimDist: hold.aimDist, fireSlot: null, held: false, sec };
  return { aim: idleAim(self, sit, target), aimDist: 0, fireSlot: null, held: false, sec };
}

/** THE SWEEP's trigger (Story 10.12): the aim on the mine's centre, measured
 *  from the hull centre AS THE SERVER WILL RESOLVE IT — the next-tick pose
 *  (ai/battery.ts turretPoseOf: the server steps the hull before it reads the
 *  aim), else the current pose — the secondaries held, nothing clicked.
 *  Stamps the harness readout. */
function sweepTrigger(self: BotSelf, mind: BotMind, now: number, mine: Vec2): Pick<BotDecision, 'aim' | 'aimDist' | 'fireSlot' | 'held' | 'sec'> {
  mind.lastTactic = 'sweep'; // harness readout (Story 10.12)
  const pose = turretPoseOf(self, mind, now);
  const aimDist = Math.hypot(mine.x - pose.x, mine.y - pose.y);
  return { aim: bearing(pose, mine), aimDist, fireSlot: null, held: false, sec: true };
}

/** THE NEXT-TICK POSE (Story 10.12, BotMind.nextPose): where this hull will
 *  be when the server steps its turrets this tick — the shared `stepShip`
 *  from its own state under the helm this decision submits, at its rated
 *  kinematics. Read by the main battery's on-target check (ai/battery.ts). */
function stampNextPose(self: BotSelf, mind: BotMind, now: number, helm: Helm): void {
  const next = stepShip({ ...self.state }, helm, self.stats.kinematics, CONFIG.tick.simDtMs / 1000);
  mind.nextPose = { x: next.x, y: next.y, heading: next.heading, speed: next.speed, at: now };
}

/**
 * THE DELIBERATION — the decision-cadence work: reselect the target (cached
 * as its track KEY so every later tick re-resolves the freshest plot) and
 * re-choose the posture. The one writer of both cached fields.
 *
 * The OUTGOING posture is fed back in: it is the latch for the ring-escape
 * deadband (see utility.ts's ringEscaping), so escape releases one full-ahead
 * turn radius INSIDE the rim rather than exactly on it.
 */
function deliberateNow(self: BotSelf, mind: BotMind, sit: BotSituation, port: BotWorldPort): void {
  const pick = selectTargetKey(mind, sit);
  const focus = attendTo(mind, pick, sit.now); // a tiered bot's FOCUS (ai/attention.ts); Hard: the pick
  mind.targetKey = attentionCoversAll(mind) ? focus : pick; // Normal: the helm keeps the raw pick, its guns the focus (gunTargetOf)
  refreshSupplyGoal(self, mind, sit, port);
  mind.posture = choosePosture(sit, resolveTarget(mind), mind.posture, postureInputs(mind, port));
}

/** THE SUPPLY GOAL (Story 12.4, ai/supplyDrops.ts — every bot, Eric
 *  2026-11-19 "Every bot") for this deliberation: the kept goal (still due,
 *  or landed with sighted crates left in its circle), else the nearest
 *  charted drop still to land inside the disc the bot patrols; null when
 *  there is none (or no chart). A drop the router failed on is released and
 *  barred for the router's retry clock (supplyBarsOf); a spot on a
 *  non-navigable cell is ON at its snapped anchor (reachedAshoreGoal). The
 *  helm sails for it only when there is no target (posture.ts clause 5). */
function refreshSupplyGoal(self: BotSelf, mind: BotMind, sit: BotSituation, port: BotWorldPort): void {
  const drops = port.supplyDrops?.() ?? [];
  const ctx = navCtxOf(self, mind, port, false);
  const prev = mind.supplyGoal ?? null;
  const reading: SupplyReading = {
    pos: sit,
    now: port.now,
    // Read only of the previous goal's circle, once it has landed (keptGoal).
    sighted: prev === null ? [] : supplySighted(mind.view, prev, port.now),
    remembered: mind.supplyCrates,
    slackU: supplySlackU(self),
    heldAshore: (spot) => reachedAshoreGoal(ctx, spot),
    routeFailed: (goal) => routeFailedToward(mind.route, goal),
  };
  mind.supplyBars = supplyBarsOf(drops, mind.supplyBars ?? [], prev, reading);
  mind.supplyGoal = drops.length === 0 ? null : supplyGoalOf(drops, patrolDisc(port, sit), { ...reading, bars: mind.supplyBars }, prev);
  // A new goal, or none: what was remembered was another drop's.
  if (mind.supplyGoal !== prev && mind.supplyCrates) mind.supplyCrates.length = 0;
}

/** The extended chain's inputs (Story 9.13, amendment 193): the mind (latch,
 *  ram exit, cover), the zone clock and next ring (amendment 190), the grid. */
function postureInputs(mind: BotMind, port: BotWorldPort): Parameters<typeof choosePosture>[3] {
  return { mind, targetKey: mind.targetKey, zone: port.zonePhase(), nextRing: port.zoneNextRing(), grid: navOf(port).grid };
}

/** The cached target key resolved against the LIVE track store — a pruned or
 *  sunk key yields no target until the next deliberation re-picks. */
function resolveTarget(mind: BotMind): BotTrack | null {
  return mind.targetKey === null ? null : mind.contacts.get(mind.targetKey) ?? null;
}

/** The track every SHOT aims at (bot difficulty tiers): Normal's focus,
 *  resolved like the target; everyone else's target itself. */
function gunTargetOf(mind: BotMind, target: BotTrack | null): BotTrack | null {
  const key = gunKeyOf(mind);
  if (key === mind.targetKey) return target;
  return key === null ? null : mind.contacts.get(key) ?? null;
}

/** Where the bot points when it is not shooting — at its target if it has one,
 *  else straight ahead. Aim is only consumed by a firing/priming tick, but a
 *  coherent value keeps the input stream honest. */
function idleAim(self: BotSelf, sit: BotSituation, target: BotTrack | null): number {
  return target === null ? self.state.heading : bearing(self.state, plotAt(sit, target));
}

/**
 * THE COMBAT BRAIN. Every tick: fold what was seen, then turn the cached
 * deliberation into a helm order, at most one shot and at most one ability
 * press. On a `deliberate` tick (the decision cadence — defaulted true so a
 * single-decision test IS a deliberation) it first reselects target and
 * posture, and only then may it also spend a banked level. Steering safety
 * (ring escape, un-beaching, avoidance) lives in helmFor and runs every tick
 * regardless of the cached posture.
 */
export const COMBAT_BRAIN: BotBrain = {
  decide(self: BotSelf, mind: BotMind, port: BotWorldPort, deliberate = true): BotDecision {
    const sit = ingest(self, mind, port);
    if (deliberate) deliberateNow(self, mind, sit, port);
    const target = resolveTarget(mind);
    const posture = mind.posture;
    const helm = helmFor(self, mind, port, sit, target, posture, deliberate);
    stampNextPose(self, mind, port.now, helm);
    const guns = gunTargetOf(mind, target); // Normal: its FOCUS (ai/attention.ts); else the target
    const plan = planSecondaries(self, mind, sit, guns, posture); // before the shot: a sweep holds the battery's click
    // The fitted slots in appetite order, ranked ONCE for the shot and the
    // press: nothing between the two reads touches the loadout or the profile.
    const ranked = rankedSlots(self, sit.profile);
    const shot = chooseShot(self, mind, port, sit, guns, posture, ranked);
    return {
      throttle: helm.throttle,
      rudder: helm.rudder,
      ...triggerOf(self, mind, sit, guns, shot, plan),
      act: chooseAct(self, mind, port, sit, target, posture, ranked),
      spendChoice: deliberate ? chooseSpend(sit.profile, spendStateOf(self), undefined, mind.spendRng) : null,
    };
  },

  /**
   * THE HELD DECISION (Story 7-6 wave 4) — the 'endgame' engage gate's
   * pre-release tick. Perception still folds (parity: a captain waiting out
   * the storm still watches the scope, and the memory it builds is what makes
   * the release competent), the helm runs the FULL every-tick safety stack —
   * ring escape, un-beaching, island avoidance — through the same helmFor the
   * live brain uses, and levels are still spent on the decision cadence. What
   * never happens: a target (targetKey is FORCED null every tick, so the
   * postures that chase one are unreachable), a shot, or an ability press.
   */
  decideHeld(self: BotSelf, mind: BotMind, port: BotWorldPort, deliberate = true): BotDecision {
    const sit = ingest(self, mind, port);
    mind.targetKey = null; // unconditional: a held bot NEVER carries a target
    if (deliberate) {
      refreshSupplyGoal(self, mind, sit, port);
      mind.posture = choosePosture(sit, null, mind.posture, postureInputs(mind, port));
    }
    const helm = helmFor(self, mind, port, sit, null, mind.posture, deliberate);
    return {
      throttle: helm.throttle,
      rudder: helm.rudder,
      aim: self.state.heading,
      aimDist: 0,
      fireSlot: null,
      act: null,
      held: false,
      spendChoice: deliberate ? chooseSpend(sit.profile, spendStateOf(self), undefined, mind.spendRng) : null,
    };
  },
};
