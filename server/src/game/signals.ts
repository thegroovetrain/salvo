// The SIGNAL REGISTRY — one declarative home per spatial signal (Story 1.1).
// Every channel that can put per-observer spatial knowledge into a frame is a
// row here: the 18 GameEvent kinds plus the contact-like frame channels
// (`contact`, `mine`, `litzone`, `burnzone`, `foulzone` and `cloud` — pseudo
// event types: not GameEvents, but the invariant suite iterates them like
// everything else; the RADAR BUOY's `buoy` channel was deleted with the buoy
// in Story 8.16, and the DECOY BUOY's `decoy` channel that took its seat was
// deleted with the buoys and the drone drops' `dp` row in Story 10.5,
// epic-10 amendment 11; the SMOKE SCREEN's `smoke` channel joined in
// Story 8.18 and became the MULTI-SPECTRAL COUNTERMEASURE's `cloud` channel
// in Story 9.3; the FOULING SHELL's `foulzone` channel joined in Story 9.4 on
// the burn zone's gate). RAIN IS NOT A CHANNEL (Story 9.10, Eric 2026-10-15;
// the storm-eye rain since Story 11.6): the field is public weather both
// sides derive from the welcome seed, the zone clock and the revealed rings;
// it reaches perception only as the OPTICAL-DEPTH GATE inside the sight
// predicates (`eyeHolds` / `hullHeld` below) — nothing per-observer about
// rain ever rides a frame, and the declared exceptions stay at SIX.
// perception.ts's observe()/observeSpectator() are the ONLY callers of a row's
// visible()/materialize(); nothing spatial leaves the server outside a row.
//
// THE SIGHT RULE (one rule for everything OPTICAL): a point is SIGHT-clear
// from the observer iff the segment observer→point crosses no island
// COASTLINE (losClear: islandBlocksSegment — bounding-circle broadphase,
// `core` early-out, then the exact polygon test). `sightClear` is the ONE
// predicate every sight-tier site calls — contacts, shells, booms, spawns,
// sinks, the mz/sm halos and the foghorn muffle (wake water is a RADAR
// return at every range since amendment 210 — it never reads sightClear).
// SINCE THE STORY 11.2 FOLLOW-UP the eye gates (`eyeHolds`) ask that same
// rule through the context's island BROADPHASE INDEX (`ctx.los` — shared
// sim/islandIndex.ts: only the islands a ray can touch, the reference's own
// per-island tests) and test in the order plain distance → islands → rain,
// with the rain half answered by the World's bounded gate (`ctx.fogAdmits`):
// the same booleans as `losClear` + the whole optical-depth walk, at a cost
// that no longer grows with islands the ray cannot touch or with rain it
// need not read. A context without the index (a hand-built test context)
// takes the reference island scan.
// THE RAIN GATE (Story 11.6, Eric 2026-11-14; it replaces Story 9.10's fog
// toll): every sight comparison on those same sites goes through `eyeHolds`,
// which asks whether the optical depth τ of the rain on the ray observer →
// point is at most T (`SightField.fogAdmits` — the World's `fogSightAdmits`).
// The reach is an unchanged range CAP — rain never widens anything and no
// longer adds distance; NO own-bank exemption (rain the observer stands in
// counts). THE HULL ROW (`contact`) asks it of the hull's sight GRID
// (`hullHeld` → `SightField.fogHullAdmits`), with the DISTANCE HAZE added
// (Eric 2026-11-15): the hull is held while ANY grid point passes. Radar, zone circles, the foghorn and the storm never
// read the field.
// ALL island-geometry branching stays inside losClear: no visible()/
// materialize() row may iterate polygon edges itself, or the rows blow the
// ESLint complexity ceiling. THE ONE EXCEPTION (Story 4.11, amendment 179):
// the RADAR blip gate's occlusion term is the shared height-aware shadow
// march (visibilityTo over the height raster) rather than binary island LOS —
// see blipGate.
//
// A SMOKE SCREEN (MULTI-SPECTRAL COUNTERMEASURE) cloud OCCLUDES SIGHT LIKE
// RAIN (Story 11.6 scope add, Eric 2026-11-14 — superseding Story 9.3
// session 2's "it hides nothing, just draw it on top of ships"): every live
// cloud THE OBSERVER HOLDS adds optical depth to every eye line through its
// spray disc, so the weather term of `eyeHolds` / `hullHeld` is
// τ_rain + τ_smoke ≤ T — one answer from the World's gate (`fogSightAdmits` /
// `fogHullAdmits`, the shared `smokeDepthAlong`). HELD = the `cloud` row
// delivered it to that observer, this tick or an earlier one
// (`ShipRecord.heldClouds`, written by perception's cloud scan BEFORE the
// eye rows run): the client charges exactly the clouds it was sent, so the
// server never hides a hull behind smoke the client cannot draw. THE OWNER
// IS BLINDED TOO (it always holds its own cloud; no owner exemption on any
// eye line). SMOKE NEVER BLOCKS RADAR: no radar, wake, zone-circle or
// foghorn gate reads a cloud, and an owned star-shell zone (`ownZoneCovers`
// — lit from above) is not an eye line either. THE CLOUD ROW ITSELF is
// delivered on the rain alone (`eyeHoldsThroughRain`): smoke never hides
// smoke. The server still places and times the cloud and delivers
// {id,x,y,t0,lifeMs,r0,r1} through the `cloud` row. (History: Story 8.18's
// smoke and cycle 174's pixel cloud blocked sight AND radar — retired.)
//
// Rows see a NARROW SignalContext (the ActivationContext pattern from
// equipment/index.ts) — the observer's ship record, tick time, islands for LOS,
// and the ships map for victim/wreck lookups — never a Colyseus type. The
// `mode` discriminator lets one row serve both the fogged observe() path and
// the unfogged observeSpectator() path; fogged rows never relax fog.
//
// KEY INSERTION ORDER IS LOAD-BEARING: frames go out via msgpack, and JSON/
// msgpack key order follows object insertion order. Every materialize() below
// builds its wire object in the exact historical field order (Contact:
// id,x,y,heading,speed,cls; BallisticEvent: k,id,x,y,vx,vy,t; stripped boom:
// k,id,x,y; MineView: id,x,y,own,by,c (the kind rides EVERY row since cycle
// 162, PV 68); LitZoneView, BurnZoneView and FoulZoneView (Story 9.4):
// id,x,y,r,until,by (the lit zone's `phos`/`daz` tail is DELETED, Story
// 8.17); CloudView: id,x,y,t0 (Story 9.3 — 8.18's SmokeView seat); SplashEvent/HitCallEvent: k,id,x,y;
// MuzzleEvent: k,x,y — Story 4.3; SmokeEvent: k,x,y,tier — Story 4.4;
// FoghornEvent: k,h then self? (honker) / x,y (spectator) / b,v (fogged
// listener) — Story 4.5; SunkEvent: k,id,by?,seen? — the public
// register, absent keys OMITTED). Do not reorder keys — `by` (Story 1.12) is
// appended LAST on mine and on both zone views, so the historical prefix
// stays byte-stable.

import {
  CONFIG,
  bearing,
  encodeTurretAngles,
  encodeLauncherAngles,
  hullBlocks,
  isAfloat,
  isSinking,
  islandBlocksSegment,
  type IslandIndex,
  paintCoverage,
  paintedAt,
  wrapAngle,
  wrapPositive,
  type BallisticEvent,
  type BlipEvent,
  type BoomEvent,
  type BurstEvent,
  type Contact,
  type DamageEvent,
  type DropPickupEvent,
  type DropState,
  type DropView,
  paintDiscCoverage,
  type FoghornEvent,
  type GameEvent,
  type GhostPaint,
  type HealEvent,
  type HeightRaster,
  type HitCallEvent,
  type HullCoverage,
  type HullId,
  type Island,
  type LitZoneView,
  type BurnZoneView,
  type FoulZoneView,
  effectiveHullSight,
  hullEnvelope,
  effectiveSight,
  whiteoutReach,
  type MineView,
  type MuzzleEvent,
  type BoonFitEvent,
  type PointEvent,
  type ShellState,
  type SmokeEvent,
  type SpawnEvent,
  type SplashEvent,
  type SunkEvent,
  type TorpedoUpdateEvent,
  type Vec2,
  paintSegmentCoverage,
  cloudOutlineRadius,
  type CloudView,
  type WakeBlipEvent,
  type WakeRibbon,
} from '@salvo/shared';
import type { BurnZone, FoulZone, FogHullQuestion, LitZone, ShipRecord, StoredCloud } from './world.js';
import { isParticipant } from './participants.js';
import type { PaintKind } from './paintSalt.js';
import type { MineState } from './equipment/index.js';

// ---------------------------------------------------------------------------
// The narrow per-observer context rows receive (imitates equipment's
// ActivationContext).
// ---------------------------------------------------------------------------

interface SignalContextBase {
  /** The observing client's id (== its ship id whenever it has a ship). */
  observerId: string;
  /** Server time this tick (ms) — stamped on blips and ballistic reveals. */
  now: number;
  /** Island landmasses for the one LOS rule (bounding circle + coastline). */
  islands: readonly Island[];
  /** The map's quantized height raster + max-height pyramid — the radar blip
   *  gate's ONLY occlusion input (Story 4.11: the shared shadow march). The
   *  raster alone rides the context, never the whole GameMap (the narrow-
   *  context principle above); no other row may read it — every optical
   *  sensor keeps binary island LOS through `islands`. */
  readonly heightRaster: HeightRaster;
  /** Ship records by id — victim/wreck lookups (boom stripping, sunk gating). */
  ships: ReadonlyMap<string, ShipRecord>;
  /** All ACTIVE star-shell lit zones (Story 1.7) — the owned-zone truesight
   *  source (ownZoneCovers) and the litzone row's scan subjects. */
  litZones: ReadonlyMap<string, LitZone>;
  /** All ACTIVE phosphor burning zones (Story 8.17) — the burnzone row's
   *  scan subjects and NOTHING else: no reveal source reads them (a burning
   *  zone is a hazard, not a light — amendment 131). */
  burnZones: ReadonlyMap<string, BurnZone>;
  /** All ACTIVE FOULING SHELL foul zones (Story 9.4) — the foulzone row's
   *  scan subjects and NOTHING else: no reveal source reads them (a foul
   *  zone is a slow patch, not a light — amendment 63). */
  foulZones: ReadonlyMap<string, FoulZone>;
  /** Every LIVE MULTI-SPECTRAL COUNTERMEASURE cloud this tick (Story 9.3 —
   *  World.clouds, snapshotted by perception per observer pass): the `cloud`
   *  channel's scan subjects and NOTHING else. What a cloud HIDES (Story
   *  11.6, Eric 2026-11-14: smoke occludes sight like rain, the owner's too,
   *  never radar) is not read from this list: it is inside `fogAdmits` /
   *  `fogHullAdmits` below. Rides both paths uniformly. */
  readonly clouds: readonly StoredCloud[];
  /**
   * THE WEATHER GATE on a ray (Story 11.6 — `World.fogSightAdmits` bound by
   * perception.ts): does the eye at A see the point B through the rain AND
   * the smoke right now — total optical depth τ_rain + τ_smoke of A → B at
   * most T, the smoke being the clouds THIS observer holds
   * (`ShipRecord.heldClouds`) — read by every sight comparison through `eyeHolds`. Rides both
   * paths uniformly; the spectator path never calls it (spectators are
   * unfogged). Never a radar input (amendment 149; smoke never blocks radar).
   */
  readonly fogAdmits: (ax: number, ay: number, bx: number, by: number) => boolean;
  /**
   * THE RAIN ALONE on a ray (`World.fogRainAdmits`): `fogAdmits` without the
   * smoke term. Read by ONE site — the `cloud` row's sight arm
   * (`discSighted`): a cloud's own visibility is never occluded by smoke.
   */
  readonly fogRainAdmits: (ax: number, ay: number, bx: number, by: number) => boolean;
  /**
   * THE WEATHER GATE on a HULL (Story 11.6 — `World.fogHullAdmits`): does the
   * eye see ANY point of the hull's sight grid through the rain, the smoke
   * and the distance haze (the question carries the eye, the hull's pose and
   * true size, and the observer's two reaches). Read by the `contact` row
   * alone (`hullHeld`); inert on the spectator path.
   */
  readonly fogHullAdmits: (q: FogHullQuestion) => boolean;
  /**
   * THE WEATHER GATE on a HAZED POINT (2026-11-20, epic-12 amendment 10 —
   * `World.fogHazedAdmits`): the hull gate's one-point form — τ = rain + this
   * observer's held smoke + the DISTANCE HAZE of A → B between `sightU` and
   * `hullSightU`, at most T. ONE caller: the `drop` row (`crateHeld`) — a
   * crate is seen by the hull rule, asked of its centre.
   */
  readonly fogHazedAdmits: (ax: number, ay: number, bx: number, by: number, sightU: number, hullSightU: number) => boolean;
  /**
   * THE ISLAND BROADPHASE INDEX of `islands` (Story 11.2 follow-up — shared
   * sim/islandIndex.ts, `World.islandIndex` taken once per pass by
   * perception.ts): the sight gates ask it instead of scanning every island.
   * The answer is `losClear(a, b, islands)`'s, exactly — it only skips
   * islands and edges the segment provably cannot touch. OPTIONAL: a context
   * without one (a hand-built test context) takes the reference scan.
   */
  readonly los?: IslandIndex;
  /** Ship id → stable per-match track id (World.pseudonymFor — the server-
   *  private stream; see World.trackIds for the honest correlation bound).
   *  The `return` blip payload carries no id at all (amendment 152), so no
   *  row consults this today — it rides the context so identity resolution
   *  stays one seam for any future row that needs it. */
  pseudonymOf(shipId: string): string;
  /** EVERY live wake ribbon (Story 4.12 — World.wakeRibbons: ships' active
   *  ribbons, running torpedoes', and detached water still ageing out). The
   *  wake scan's subject list, riding the context the way the height raster
   *  does. Inert on the spectator path (spectators get no radar). */
  readonly wakes: readonly WakeRibbon[];
  // (`dropoutSeed` and `wakeKeyOf`, the radar dropout roll's seed and its
  // wake target key — Story 9.8 — were REMOVED 2026-11-12, Story 11.2, R8:
  // the dropout is gone; Story 11.4's strength model replaces it.)
  /**
   * THE PAINT SALT (Story 11.2 review gate, F1): the room-private salt of
   * one radar paint — a keyed hash of the paint's own inputs (`words` = paint
   * time + exact pose), bound by perception.ts to `World.paintSaltFor`. The
   * `blip` and `wk` shapers pass it to the shared paint pipeline so the
   * mask's fuzz cannot be replayed from a pose a contact row discloses (see
   * game/paintSalt.ts). Observer-free: the same paint salts the same for
   * every observer.
   */
  paintSaltOf(kind: PaintKind, words: readonly number[]): number;
}

/** The fogged observe() path: rows apply full fog-of-war. observe() fail-closes
 *  before any row runs when the observer has no ship, so `me` is always set. */
export interface FoggedSignalContext extends SignalContextBase {
  mode: 'fogged';
  me: ShipRecord;
}

/** The unfogged observeSpectator() path (dead-in-active or finished phase —
 *  gated by frames.ts, never here). `me` is the spectator's ship record when
 *  one still exists (it carries the ballistic reveal memory); a client with no
 *  record gets no ballistic reveals (fail-closed). */
export interface SpectatorSignalContext extends SignalContextBase {
  mode: 'spectator';
  me: ShipRecord | undefined;
}

export type SignalContext = FoggedSignalContext | SpectatorSignalContext;

// ---------------------------------------------------------------------------
// SignalSpec — one registry row.
// ---------------------------------------------------------------------------

/**
 * One spatial signal, declaratively: may THIS observer perceive the subject,
 * and what exact wire shape does it receive. `S` is the row's subject (a
 * world-emitted GameEvent for forwarded kinds; a live ShipRecord / ShellState /
 * MineState for the scan-driven channels); `O` is the materialized wire shape.
 * materialize() is only ever called after visible() passes.
 *
 * THE `counterIntel` SEAM IS DELETED (Story 7-5 wave 2): the old decoy buoy's
 * radar-double lie was its only implementer and its only caller. CHAFF's
 * server-generated fakes (Story 8.16) and their perception carve-out were
 * retired with the CHAFF line (Story 9.2, epic-9 amendment 31): no false
 * signal leaves perception today.
 */
export interface SignalSpec<S = unknown, O = unknown> {
  /** Registry key: a GameEvent `k`, or a pseudo-type for a non-event frame
   *  channel (`contact` / `mine` / `litzone`). */
  readonly eventType: string;
  /** The fog-of-war predicate — the anti-cheat gate for this signal. */
  visible(ctx: SignalContext, subject: S): boolean;
  /** Wire-shape the subject for this observer. KEY ORDER IS LOAD-BEARING. */
  materialize(ctx: SignalContext, subject: S): O;
}

// ---------------------------------------------------------------------------
// Shared predicates (the vision math every row builds on).
// ---------------------------------------------------------------------------

/**
 * True iff the segment a→b crosses no island coastline — THE sight rule's
 * occlusion (sightClear below is this from the observer's own state). The
 * flare has NO island term at all — see ownZoneCovers.
 *
 * THE ANTI-CHEAT CHOKEPOINT: this must stay EXACT — an approximation that
 * over-blocks hides a contact the observer has earned, one that under-blocks
 * leaks a contact behind land. `islandBlocksSegment` is exact (its bounding-
 * circle broadphase and `core` early-out only skip work in cases whose answer
 * is already decided), and it is the ONLY island-geometry branching on this
 * path — every visible()/materialize() row delegates here rather than
 * iterating polygon edges, which is what keeps those rows under ESLint
 * complexity 10.
 */
export function losClear(a: Vec2, b: Vec2, islands: readonly Island[]): boolean {
  for (const isle of islands) {
    if (islandBlocksSegment(a, b, isle)) return false;
  }
  return true;
}

/**
 * THE sight predicate: may observer `me` see point `b` optically? Iff no
 * island coastline lies on the segment (losClear from the observer's own
 * state). Every sight-tier gate calls this — the contact row, pointSighted,
 * the named point reaches, shipSees, the mz/sm halos and the foghorn muffle. No cloud term and no rain term
 * HERE: the weather (rain, and since Story 11.6 the SMOKE SCREEN clouds) is
 * its own gate — it lives in `eyeHolds` beside this, never here (a ray lost
 * in rain or smoke is still island-clear, and the foghorn muffle reads the
 * islands alone). Takes
 * the RECORD, not a Vec2, so every caller threads the observer's own state
 * the same way.
 */
export function sightClear(me: ShipRecord, b: Vec2, islands: readonly Island[]): boolean {
  return losClear(me.state, b, islands);
}

/**
 * THE SIGHT FIELD (Story 9.10; Story 11.6): everything a sight comparison
 * reads besides the observer — the islands for LOS and the rain gate thunks.
 * `SignalContextBase` satisfies it structurally, so every row passes its
 * `ctx`.
 */
export interface SightField {
  readonly islands: readonly Island[];
  /** The weather gate on a ray: τ_rain + τ_smoke of A → B ≤ T (see `SignalContextBase.fogAdmits`). The observer is ALWAYS the A end. */
  readonly fogAdmits: (ax: number, ay: number, bx: number, by: number) => boolean;
  /** The rain alone on a ray (see `SignalContextBase.fogRainAdmits`) — the cloud row's sight arm only. */
  readonly fogRainAdmits: (ax: number, ay: number, bx: number, by: number) => boolean;
  /** The weather gate on a hull's sight grid (see `SignalContextBase.fogHullAdmits`). */
  readonly fogHullAdmits: (q: FogHullQuestion) => boolean;
  /** The weather gate on a hazed point (see `SignalContextBase.fogHazedAdmits`). */
  readonly fogHazedAdmits: (ax: number, ay: number, bx: number, by: number, sightU: number, hullSightU: number) => boolean;
  /** OPTIONAL: the broadphase index of `islands` (see `SignalContextBase.los`). */
  readonly los?: IslandIndex;
}

/** Island LOS from the observer over the field: its broadphase index when it
 *  carries one (asking the observer's own recent blockers first —
 *  `ShipRecord.losHints`, an order of asking only), else the reference scan —
 *  one answer either way (see `SignalContextBase.los`). */
function fieldClear(field: SightField, me: ShipRecord, b: Vec2): boolean {
  return field.los !== undefined ? field.los.losClear(me.state, b, me.losHints) : losClear(me.state, b, field.islands);
}

/**
 * The two cheap terms every eye test starts with: is `p` inside `range` of
 * the observer (plain squared distance, boundary inclusive) on an
 * island-clear ray. Written `!(d2 <= r²)` so a non-finite range REJECTS
 * (fail-closed: a NaN range sees nothing, never everything), and a ZERO range
 * rejects even `d = 0` (gate fix F4: a whited-out observer must not sight a
 * point at its own centre — a co-located hull, a cloud it stands in, an event
 * on its own hull).
 */
function inReachAndClear(field: SightField, me: ShipRecord, p: Vec2, range: number): boolean {
  const dx = p.x - me.state.x;
  const dy = p.y - me.state.y;
  if (!(range > 0)) return false;
  if (!(dx * dx + dy * dy <= range * range)) return false;
  return fieldClear(field, me, p);
}

/**
 * ONE BLOCKED LINE, remembered: the two ends it was asked at and the squared
 * slack both may move by with the line certain to stay blocked
 * (`IslandIndex.blockedSlack` — it runs deep through an island's core). -1 =
 * no such certainty; `wait` then counts the asks left before it is tried
 * again.
 */
interface BlockedLine {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  slack2: number;
  wait: number;
}

/** One observer's blocked lines, by SUBJECT object (a hull record, a crate),
 *  all taken against one island index. Both maps are weak: a ship that
 *  leaves or a crate taken off the water takes its lines with it, so the
 *  store is never larger than the observers x subjects afloat. */
interface BlockedLines {
  index: IslandIndex;
  lines: WeakMap<object, BlockedLine>;
}
const BLOCKED_LINES = new WeakMap<ShipRecord, BlockedLines>();

/** A slack (u) below this is not worth a certificate: the two hulls' own way
 *  would spend it within a tick or two. */
const MIN_SLACK_U = 3;
/** Asks a line without a certificate waits before one is looked for again. */
const SLACK_RETRY_ASKS = 10;

/** This observer's blocked lines against `index` — a new index (the islands
 *  changed) starts an empty store. */
function blockedLinesOf(me: ShipRecord, index: IslandIndex): WeakMap<object, BlockedLine> {
  const held = BLOCKED_LINES.get(me);
  if (held !== undefined && held.index === index) return held.lines;
  const lines = new WeakMap<object, BlockedLine>();
  BLOCKED_LINES.set(me, { index, lines });
  return lines;
}

/** Have both ends moved no farther than the line's slack? (NaN: no.) */
function stillBlocked(c: BlockedLine, a: Vec2, b: Vec2): boolean {
  const ax = a.x - c.ax;
  const ay = a.y - c.ay;
  const bx = b.x - c.bx;
  const by = b.y - c.by;
  return ax * ax + ay * ay <= c.slack2 && bx * bx + by * by <= c.slack2;
}

/** Remember that a->b was just found blocked. */
function noteBlocked(lines: WeakMap<object, BlockedLine>, subject: object, index: IslandIndex, a: Vec2, b: Vec2): void {
  let c = lines.get(subject);
  if (c === undefined) {
    c = { ax: 0, ay: 0, bx: 0, by: 0, slack2: -1, wait: 0 };
    lines.set(subject, c);
  }
  if (c.wait > 0) {
    c.wait -= 1;
    return;
  }
  const slack = index.blockedSlack(a, b);
  const sure = slack >= MIN_SLACK_U;
  c.ax = a.x;
  c.ay = a.y;
  c.bx = b.x;
  c.by = b.y;
  c.slack2 = sure ? slack * slack * SLACK_SHADE : -1;
  c.wait = sure ? 0 : SLACK_RETRY_ASKS;
}
/** Shades the squared slack under its float dust. */
const SLACK_SHADE = 1 - 1e-9;

/**
 * `inReachAndClear` for a subject asked about tick after tick (a hull, a
 * crate — `subject` is its own long-lived object): the same two terms and the
 * same answer, but a line found blocked deep through an island's core is not
 * walked again while neither end has moved past its slack. Only a BLOCKED
 * line is ever remembered, so the shortcut can only say what the island test
 * would say (fail-closed by construction). Cost only: the store lives outside
 * the ship record and nothing reads it but this.
 */
function inReachAndClearOf(field: SightField, me: ShipRecord, p: Vec2, range: number, subject: object): boolean {
  const index = field.los;
  if (index === undefined) return inReachAndClear(field, me, p, range);
  const dx = p.x - me.state.x;
  const dy = p.y - me.state.y;
  if (!(range > 0) || !(dx * dx + dy * dy <= range * range)) return false;
  const lines = blockedLinesOf(me, index);
  const c = lines.get(subject);
  if (c !== undefined && stillBlocked(c, me.state, p)) return false;
  if (fieldClear(field, me, p)) return true;
  noteBlocked(lines, subject, index, me.state, p);
  return false;
}

/**
 * THE one EYE test for a POINT (Story 9.10; Story 11.2; the rain gate since
 * Story 11.6): is point `p` held by the observer's eye at `range` — within
 * `range` (an unchanged cap, boundary inclusive), on an island-clear ray, AND
 * through the weather: the optical depth τ of the ray observer → p — the
 * rain's plus that of every live SMOKE SCREEN cloud the observer holds
 * (Story 11.6 scope add, Eric 2026-11-14; the observer's own cloud
 * included) — at most T
 * (`field.fogAdmits`). Every point site calls this — every point reach and
 * the mz/sm halos. A HULL asks `hullHeld` instead; a CLOUD's own disc asks
 * `eyeHoldsThroughRain` (smoke never hides smoke).
 *
 * CHEAPEST REJECT FIRST, EXACT WORK LAST (Story 11.2 follow-up — the three
 * terms are a pure AND, so the order changes the cost and never the answer):
 *   1. the plain squared distance;
 *   2. island line of sight (`fieldClear` — a broadphase, then the exact
 *      coastline test on the islands the ray can touch);
 *   3. the rain (`fogAdmits`), only for a ray in range and island-clear.
 * With no rain the gate answers without a walk, so the pre-rain gates are
 * byte-identical. Radar has NO inner edge (amendment 210, Eric 2026-10-21):
 * a hull the rain hides inside the bubble is no contact, yet the beam still
 * paints it — rain is never a radar input (amendment 149).
 */
function eyeHolds(field: SightField, me: ShipRecord, p: Vec2, range: number): boolean {
  if (!inReachAndClear(field, me, p, range)) return false;
  return field.fogAdmits(me.state.x, me.state.y, p.x, p.y);
}

/**
 * `eyeHolds` with the RAIN ALONE as the weather term (`field.fogRainAdmits`)
 * — the same range cap and island line of sight, no smoke. ONE caller: the
 * `cloud` row's sight arm (`discSighted`). Ruling (Story 11.6): a cloud's own
 * visibility is not occluded by smoke — you can always see a smoke cloud you
 * would otherwise see (its own depth, or a nearer cloud's, never hides it).
 */
function eyeHoldsThroughRain(field: SightField, me: ShipRecord, p: Vec2, range: number, subject: object): boolean {
  if (!inReachAndClearOf(field, me, p, range, subject)) return false;
  return field.fogRainAdmits(me.state.x, me.state.y, p.x, p.y);
}

/**
 * THE one EYE test for a HULL (Story 11.6, Eric 2026-11-14 — "you see the
 * parts of a ship the rain lets through"; ONE TIER since Eric 2026-11-15 —
 * the anonymous plain hull is gone, a hull is crisp to the class-and-name
 * sight and FADES to gone at the hull sight): is `ship` held by the
 * observer's eye. RANGE AND ISLAND LINE OF SIGHT ARE THE HULL'S CENTER'S:
 * the cap is the observer's HULL sight (`hullSightU`, inclusive), and an
 * island hides a hull by its center ray — no "half behind an island" rule.
 * THE WEATHER is asked of the hull's sight GRID: held while ANY of the
 * `CONFIG.fog.hullGridCols × hullGridRows` points of the shared `fogHullGrid`
 * over the hull's true pose and its class's TRUE `hullEnvelope(...).hull`
 * length × beam has τ = rain + held smoke + DISTANCE HAZE ≤ T
 * (`field.fogHullAdmits`; haze = the shared `fogHazeDepth` of the eye →
 * point distance between `sightU` and `hullSightU`). The client draws each
 * part from the same grid on the same field with the same haze.
 */
function hullHeld(field: SightField, me: ShipRecord, ship: ShipRecord, sightU: number, hullSightU: number): boolean {
  const s = ship.state;
  if (!inReachAndClearOf(field, me, s, hullSightU, ship)) return false;
  const hull = hullEnvelope(ship.hullId).hull;
  return field.fogHullAdmits({
    ax: me.state.x, ay: me.state.y, cx: s.x, cy: s.y, heading: s.heading, lengthU: hull.length, beamU: hull.beam, sightU, hullSightU,
  });
}

/**
 * THE HULL RULE ON A CRATE (Eric 2026-11-20, epic-12 amendment 10 — "the xp
 * crates and wrecks are not mines and they should be able to be visually seen
 * by the same rules other ships are"; asked which ship rule: "Exactly like a
 * hull"): `hullHeld` with the crate in the hull's place — the SAME range cap
 * (the observer's HULL sight, inclusive) and island line of sight on the
 * centre, the SAME optical depth τ = rain + held smoke + DISTANCE HAZE
 * (`fogHazeDepth` between `sightU` and `hullSightU`) against the same T.
 * THE ONE DIFFERENCE IS THE SHAPE: a hull asks the weather of its true-size
 * sight GRID because it is drawn part by part (the A+D dissolve); a crate is
 * one small mark (a 15 u disc — under one rain march step) drawn with ONE
 * alpha, so the weather is asked of its CENTRE alone (`field.fogHazedAdmits`,
 * one walk, the hull gate's own machinery) — the point the client fades it
 * by. So a crate is held exactly where a hull's grid point at that spot is.
 */
function crateHeld(field: SightField, me: ShipRecord, p: Vec2, sightU: number, hullSightU: number): boolean {
  if (!inReachAndClearOf(field, me, p, hullSightU, p)) return false;
  return field.fogHazedAdmits(me.state.x, me.state.y, p.x, p.y, sightU, hullSightU);
}

/**
 * The observer's EFFECTIVE sight radius this tick: the SHARED `effectiveSight`
 * (sim/sight.ts) over its stats and its dazzle mark. A FLASH SHELLS burst
 * (Story 8.17, amendment 132; RESTORED by Story 10.9 beside the FOULING
 * SHELL, epic-10 amendments 2 and 4; RE-CUT as the WHITEOUT by amendment 5)
 * sets `dazzledUntil = hit + FLASH_WINDOW_MS` (World.applyFlash); while it is
 * in the future the observer's truesight is the whiteout's CLEAR CIRCLE — 0
 * through ramp + hold, then linear from 0 to `sightRange` across clearMs —
 * for bots and captains alike. Else `stats.sightRange`. The hull's own wire field
 * OwnShip.dazzledUntil reads the same mark and the client's mirror calls the
 * same shared function, so the server's shrunken sight and the client's
 * honest fog hole agree by construction. (Story 9.3 removed the 8.18
 * in-smoke argument — a cloud never scales sight.) THE one place the
 * sight RADIUS enters perception — every sight-tier predicate below and
 * every reach derived from it calls this, so a future sight modifier lands
 * in the shared function and nowhere else. RAIN does NOT scale this radius:
 * it is a gate on the RAY's optical depth, asked in `eyeHolds`. No radar
 * gate reads this radius at all since amendment 210 (the radar paints from
 * the observer's hull out to radar range — no inner edge).
 * Never re-derived here: one derivation, both sides.
 */
export function sightOf(me: ShipRecord, now: number): number {
  return effectiveSight(me.stats, me.dazzledUntil, now);
}

/**
 * The observer's EFFECTIVE HULL sight this tick (Story 11.2; the one hull
 * tier since Story 11.6): the shared `effectiveHullSight` —
 * `stats.hullSightRange` under the SAME whiteout factor as `sightOf`, so the
 * two reaches clear together and this one is never under the other. THE
 * RANGE CAP of the `contact` row, and the far end of its distance haze.
 */
export function hullSightOf(me: ShipRecord, now: number): number {
  return effectiveHullSight(me.stats, me.dazzledUntil, now);
}

/**
 * A NAMED EYE REACH for this observer this tick (Story 11.2, R4 / R18): one
 * of the `CONFIG.vision` eye facts (`splashSight`, `shellSight`,
 * `torpedoSight`, `mineSight`) under THE whiteout law — the
 * shared `whiteoutReach`, the one curve `sightOf` and `hullSightOf` run, so a
 * flashed hull is blinded at every eye reach together. The facts are the same
 * for every observer (no stat writes them), so nothing about a build rides a
 * gate that uses one.
 */
function eyeReach(me: ShipRecord, reachU: number, now: number): number {
  return whiteoutReach(reachU, me.dazzledUntil, now);
}

/**
 * THE one point-by-eye test (Story 11.2): `p` within `reach` of the observer
 * + SIGHT-clear (island LOS) + through the rain (`eyeHolds`). Every point
 * gate below is this at its own reach.
 */
function pointSeenWithin(me: ShipRecord, p: Vec2, field: SightField, reach: number): boolean {
  return eyeHolds(field, me, p, reach);
}

/**
 * CLASS-REACH test for a point: within the observer's effective CLASS-AND-NAME
 * sight (`sightOf`, inclusive, rain-gated) + SIGHT-clear. Since Story 11.2
 * this is THE IDENTITY GATE — the reach at which a roster id or a class may
 * be attached to a point: the boom's victim id, the sunk row's `seen` stamp
 * and the spawn row (whose payload IS a roster id). Positions without an
 * identity ride their own named reach (the helpers below).
 */
function pointSighted(me: ShipRecord, p: Vec2, field: SightField, now: number): boolean {
  return pointSeenWithin(me, p, field, sightOf(me, now));
}

/**
 * SPLASH-REACH test for a point (Story 11.2, R4 / R18 —
 * `CONFIG.vision.splashSight`): where an explosion — a boom or a burst — is
 * seen by eye. POSITION ONLY: no row may attach an identity on this gate (see
 * `pointSighted`). Whiteout-scaled, rain-gated, island LOS.
 */
function splashSeen(me: ShipRecord, p: Vec2, field: SightField, now: number): boolean {
  return pointSeenWithin(me, p, field, eyeReach(me, CONFIG.vision.splashSight, now));
}

/**
 * The eye reach of a live PROJECTILE by kind (Story 11.2, R4 / R18): a shell
 * in the air at `CONFIG.vision.shellSight`, a torpedo — a wake just under the
 * surface — at `CONFIG.vision.torpedoSight`. (HISTORY: Story 4.9's `detect`
 * rung carried the torpedo and the mine at `sight × detectFactor`; retired
 * 2026-11-12 with the ladder.) Whiteout-scaled like every eye reach.
 */
function projectileSeen(me: ShipRecord, shell: ShellState, field: SightField, now: number): boolean {
  const reachU = shell.kind === 'torp' ? CONFIG.vision.torpedoSight : CONFIG.vision.shellSight;
  return pointSeenWithin(me, shell, field, eyeReach(me, reachU, now));
}

/**
 * THE MUZZLE-FLASH / WOUNDED-SMOKE REACH (Story 11.2, R18):
 * `CONFIG.vision.muzzleFlash`, its own fact — THE one resolver, both the `mz`
 * and `sm` rows call it. The same for EVERY observer and NOT whiteout-scaled:
 * a flash is a light source, not an illuminated object, so a dazzle does not
 * change how far it carries (the ratified reading; it never went through
 * `sightOf`). HISTORY (superseded 2026-11-12): the reach was `radarRange ×
 * muzzleFlashFactor`, the ladder's 6/12 rung, "observer-scaled" (Eric
 * 2026-08-16) through a radar stat no card writes. Neither row carries any
 * identity (`mz` is a bare {k,x,y}, `sm` a bare {k,x,y,tier}).
 */
function muzzleFlashReach(): number {
  return CONFIG.vision.muzzleFlash;
}

/**
 * True iff a lit zone OWNED by this observer covers point `p` (Story 1.7):
 * dist(p, zone center) ≤ zone radius, boundary INCLUSIVE. "Lit from above" —
 * deliberately NO island-LOS term on any zone path (an island between the
 * observer and a lit point never blocks the reveal; the flare hangs over the
 * water), and no cloud term (amendment 142's flare-blinding term stays
 * retired; Story 11.6's smoke occlusion is on EYE LINES only, and a zone
 * lit from above is not one).
 * FIRER-ONLY by construction: only zones whose ownerId is the observer
 * count, so a non-owner NEVER gains contacts/mines/ballistics from someone
 * else's zone. Feeds the contact/mine/ballistic rows as an OR beside their
 * sight gates.
 */
export function ownZoneCovers(ctx: SignalContext, p: Vec2): boolean {
  const me = ctx.me;
  if (!me || ctx.litZones.size === 0) return false; // no flare is up: nothing to walk (asked per point, per observer)
  for (const zone of ctx.litZones.values()) {
    if (zone.ownerId !== me.id) continue;
    const dx = p.x - zone.x;
    const dy = p.y - zone.y;
    if (dx * dx + dy * dy <= zone.r * zone.r) return true;
  }
  return false;
}

/** Anything carrying a radar sweep window — a ShipRecord: sweptThisTick
 *  reads exactly these two fields. */
interface SweepWindow {
  sweepAngle: number;
  prevSweepAngle: number;
}

/**
 * True iff the observer's beam crossed `brg` this tick: the half-open window
 * [prevSweepAngle, sweepAngle), wrap-safe. Start-inclusive + strict `<` at the
 * end means each bearing is painted exactly once per revolution.
 */
function sweptThisTick(me: SweepWindow, brg: number): boolean {
  const window = wrapPositive(me.sweepAngle - me.prevSweepAngle);
  return wrapPositive(brg - me.prevSweepAngle) < window;
}

/**
 * True iff the observer's beam crossed ANY bearing of the disc (centre `c`,
 * radius `r`) this tick — sweptThisTick widened from a point to the disc's
 * bearing span, bearing(observer, c) ± asin(min(1, r/d)). Two arcs meet iff
 * the span's start lies in the beam window [prev, cur) or the window's start
 * lies in the span. An observer INSIDE the disc (d ≤ r) is surrounded by it:
 * any sweep (a non-empty window) counts. The `cloud` row's radar clause.
 */
function sweptDiscThisTick(me: ShipRecord, c: Vec2, r: number): boolean {
  const window = wrapPositive(me.sweepAngle - me.prevSweepAngle);
  const d = Math.hypot(c.x - me.state.x, c.y - me.state.y);
  if (window <= 0) return false;
  if (d <= r) return true;
  const half = Math.asin(Math.min(1, r / d));
  const spanStart = bearing(me.state, c) - half;
  return wrapPositive(spanStart - me.prevSweepAngle) < window || wrapPositive(me.prevSweepAngle - spanStart) <= 2 * half;
}

/**
 * THE ship-blip gate (one function, three callers — FR10's temporal
 * indistinguishability by construction): dist ≤ radar (no inner edge —
 * amendment 210) ∧ the observer's beam crossed the point's bearing this tick ∧ the target is
 * at least PARTIALLY illuminated under the height-aware radar shadow (Story
 * 4.11, amendment 179 — the shared `visibilityTo` march over the height
 * raster replaced binary island LOS on this one gate; a partially shadowed
 * hull still returns something and is therefore disclosed, and only vis = 0 —
 * past the residual reach, or behind hard cover ≥ mast height — deletes the
 * blip). No cloud term (smoke NEVER blocks radar — Story 9.3 session 2, kept
 * by Story 11.6; 8.18's in-bubble smoke clause and cycle 174's radarClear are
 * retired; the gate is byte-identical to pre-8.18). The march is the SAME
 * shared function the client's beam march runs (the story's one-
 * implementation constraint), which is what keeps the scope and the gate
 * from ever disagreeing. TERM ORDER IS LOAD-BEARING FOR COST: range →
 * swept-this-tick → shadow march, so the expensive march runs only for
 * candidates already in this tick's beam wedge. Do not fork it, and do not
 * give a non-ship subject its own height: observer and target are both at
 * mast height (amendment 101), which is what makes the model symmetric.
 */
function blipGate(ctx: FoggedSignalContext, p: Vec2): boolean {
  return radarPaints(ctx, ctx.me, p);
}

/** The three paint terms from the observer's own hull, in blipGate's cost order: range → this
 *  tick's beam window → the height-aware shadow march. (The fourth, the
 *  DROPOUT roll of Story 9.8, was REMOVED 2026-11-12 — Story 11.2, R8: every
 *  in-range, swept, unshadowed subject paints every sweep.) THE RANGE TERM: within the antenna's radar range
 *  (the hull's `stats.radarRange`; inclusive `<=`) — and nothing
 *  else. THERE IS NO
 *  INNER EDGE (amendment 210, Eric 2026-10-21: "The server needs to return
 *  the entire sweep ... I always get radar information"): the radar paints
 *  from the observer's hull outward, inside the sight radius too, so a hull
 *  the eye has (contact) ALSO paints, and a hull the eye has lost to fog or a
 *  low island still paints. HISTORY (superseded): the old `inRadarAnnulus`
 *  excluded d ≤ sightOf (amendment 163's "dark to both"); the client then
 *  synthesized echoes for sighted hulls (amendments 88/154) — both retired.
 *  The two sensors keep their OWN island rules: the eye binary LOS, radar
 *  the height-aware shadow march (blipGate). Point-based so a non-ship
 *  subject (a wake segment) runs the IDENTICAL test.
 *  Zero distance (or NaN): nothing to bear on — atan2(0, 0) is an arbitrary
 *  0 and visibilityTo fails open at length 0 — so a subject on the antenna's
 *  own point is never a return; a non-finite range fails closed. */
function radarPaints(ctx: FoggedSignalContext, me: ShipRecord, p: Vec2): boolean {
  const at = me.state;
  const dx = p.x - at.x;
  const dy = p.y - at.y;
  const d2 = dx * dx + dy * dy;
  const rangeU = me.stats.radarRange;
  if (!(d2 > 0 && d2 <= rangeU * rangeU)) return false;
  if (!mayBeSwept(me, dx, dy)) return false; // provably off the beam: no atan2
  return sweptThisTick(me, bearing(at, p)) && paintedAt(ctx.heightRaster, at.x, at.y, p.x, p.y);
}

/** THE blip wire shaper (one function, two callers — FR10's wire
 *  indistinguishability by construction). KEY ORDER IS LOAD-BEARING: the wire
 *  emits k,t,gx,gy,w,h,bits — THE SERVER RASTERIZES THE HULL (cycle 63,
 *  amendment 152): the true silhouette polygon at the paint pose, projected
 *  onto the shared radar grid (CONFIG.vision.radarCellU) and FUZZED per paint
 *  (dilation + glint, amendments 156-157) by the shared `paintCoverage`, as a
 *  world-anchored coverage footprint carrying NO id, NO class, NO heading, NO
 *  extent and no exact position. Identity never leaves the server — there is
 *  no correlation handle across sweeps. GEOMETRY ONLY, observer-independent:
 *  the mask is a pure function of (hull, pose, grid, paint tick), never of
 *  boons, hp, damage state, or the observer — every observer painting this
 *  hull this tick receives the identical mask, and the client computes all
 *  intensity. A genuine paint passes the ship's position and LIVE pose; the
 *  a non-ship radar subject passes its own position and its frozen
 *  cls/heading (a radar reflector reports true stationary values) — byte-for-
 *  byte the same shape either way, because both run through this one shaper
 *  and the one shared rasterizer+fuzz pipeline (amendment 11 by construction).
 *
 *  THE MASK IS FUZZED PER PAINT (cycle-63 review gate, amendments 156-157):
 *  `paintCoverage` dilates the sharp rasterization and jitters its fringe on a
 *  seed derived from (tick time, exact pose) — never from any ship identity —
 *  so class is inferable with skill, never readable (amendment 68), and the
 *  jitter can never become the cross-sweep correlation handle amendment 152
 *  removed. Still observer-independent: the seed has no observer term, so
 *  every observer painting this hull this tick receives the identical mask —
 *  which is why the one-slot memo below is sound: consecutive observers whose
 *  beams gate the same hull in the same tick reuse the mask instead of
 *  re-rasterizing it (cycle-63 review gate note; a full per-(ship, tick)
 *  cache is not warranted — expected hulls-in-wedge per observer per tick is
 *  well under one, amendment 153). */
interface MaskMemo {
  salts: SignalContext['paintSaltOf'];
  cls: HullId;
  x: number;
  y: number;
  heading: number;
  t: number;
  mask: HullCoverage;
}
let lastMask: MaskMemo | null = null;

/** The memoized paint pipeline: (pose, tick) → wire mask. Pure per key. */
function paintMask(ctx: SignalContext, cls: HullId, p: Vec2, heading: number): HullCoverage {
  const t = ctx.now;
  const m = lastMask;
  // `salts` is in the key: the memo is module-level, and two Worlds (two
  // rooms in one process) salt the same pose differently.
  if (m !== null && m.salts === ctx.paintSaltOf && m.cls === cls && m.x === p.x && m.y === p.y && m.heading === heading && m.t === t) {
    return m.mask;
  }
  // THE SALT (Story 11.2 review gate, F1): room-private, per paint.
  const salt = ctx.paintSaltOf('hull', [t, p.x, p.y, heading]);
  const mask = paintCoverage(cls, p.x, p.y, heading, CONFIG.vision.radarCellU, t, salt);
  lastMask = { salts: ctx.paintSaltOf, cls, x: p.x, y: p.y, heading, t, mask };
  return mask;
}

function blipShape(ctx: SignalContext, p: Vec2, cls: HullId, heading: number): BlipEvent {
  return { k: 'blip', t: ctx.now, ...paintRect(ctx, p, cls, heading) };
}

/** THE COVERAGE RECT — the blip's payload minus `k` and `t` (`GhostPaint`,
 *  cycle 162), in the SAME key order the blip carries it (gx,gy,w,h,bits).
 *  One caller since CHAFF's retirement (Story 9.2): blipShape. */
function paintRect(ctx: SignalContext, p: Vec2, cls: HullId, heading: number): GhostPaint {
  const c = paintMask(ctx, cls, p, heading);
  return { gx: c.gx, gy: c.gy, w: c.w, h: c.h, bits: c.bits };
}

// ---------------------------------------------------------------------------
// Contact-like channels (pseudo event types — synced state, not GameEvents).
// ---------------------------------------------------------------------------

/**
 * `contact` — true-sight tier: another hull still on the water (afloat OR
 * sinking) within the observer's effective sight range (boundary INCLUSIVE)
 * + SIGHT-clear (island LOS), OR the hull's CENTER inside a lit zone the
 * observer OWNS (Story 1.7 — firer-only truesight parity, "lit from above":
 * no island term on the zone path). Live position/heading/
 * speed straight from the sim.
 * Spectators (unfogged) see every such hull — including, in the finished
 * phase, their own.
 *
 * ONE HULL TIER (Eric 2026-11-15 — the anonymous plain hull of Story 11.2 is
 * REMOVED): "sight range" for a HULL is the observer's HULL sight
 * (`hullSightOf` — `CONFIG.vision.hullSight`), and between its class-and-name
 * sight (`sightOf`) and that reach the hull FADES: a distance haze joins the
 * rain and the smoke in the one optical depth (`hullHeld`). The payload is
 * the full contact at every distance EXCEPT the health step `hb`, which
 * rides only within the class-and-name reach (`nameTagHeld`, Story 12.3);
 * identity-bearing EVENTS (the boom's victim id, `sunk.seen`, the spawn row)
 * stay on the class-and-name reach.
 */
/** THE FOGGED CONTACT PREDICATE: the observer's own effective reaches (the
 *  one derivation) on the hull's center, the weather and the haze asked of
 *  the hull's sight grid (`hullHeld`, Story 11.6); the owned-zone OR is
 *  untouched (a flare lights from above). */
function fullContactSeen(ctx: FoggedSignalContext, ship: ShipRecord): boolean {
  const me = ctx.me;
  return hullHeld(ctx, me, ship, sightOf(me, ctx.now), hullSightOf(me, ctx.now)) || ownZoneCovers(ctx, ship.state);
}

/**
 * THE NAME-TAG REACH (Story 12.3, Eric 2026-11-19): is `ship` where an honest
 * client draws its nameplate — and with it the hull health bar? The server
 * twin of the client's `plateInSight` (client/src/render/rainSight.ts): the
 * hull's CENTER within the observer's effective class-and-name sight
 * (`sightOf` — the shared whiteout-scaled `effectiveSight` the client's
 * `RainEye.sightU` is), boundary INCLUSIVE, by plain distance. No island or
 * weather term of its own: it only ever narrows a row `contactSignal.visible`
 * already passed. An OWN LIT ZONE does not widen it — a zone-lit hull beyond
 * the name reach draws no plate on the client either. A spectator has no eye
 * (the client's null `RainEye`): every plate shows, so every row carries the
 * step, as it carries every other identity-bearing field.
 */
function nameTagHeld(ctx: SignalContext, ship: ShipRecord): boolean {
  if (ctx.mode === 'spectator') return true;
  const me = ctx.me;
  const reach = sightOf(me, ctx.now);
  const dx = ship.state.x - me.state.x;
  const dy = ship.state.y - me.state.y;
  return dx * dx + dy * dy <= reach * reach;
}

const contactSignal: SignalSpec<ShipRecord, Contact> = {
  eventType: 'contact',
  visible(ctx, ship) {
    // Afloat OR SINKING (Story 5.2, amendment 15 seam 3 — perceivability): a
    // sinking hull is still a participant and still a target, a contact under
    // the unchanged sight/LOS rules for its whole window. NOTHING in the
    // payload discloses the window (amendment 16): materialize builds the
    // same {id,x,y,heading,speed,cls} as for any live hull, so an observer
    // reads only the visible deceleration — no enemy-facing sinking channel.
    if (!isAfloat(ship.lifecycle) && !isSinking(ship.lifecycle)) return false;
    if (ctx.mode === 'spectator') return true;
    if (ship.id === ctx.me.id) return false;
    return fullContactSeen(ctx, ship);
  },
  materialize(ctx, ship) {
    const s = ship.state;
    // `cls` is the full HullId. (The self-private `aggro` mark of Story 5.6,
    // amendment 40, retired with the PvE fleet at Story 10.8 — nothing hunts
    // an observer any more.)
    const base = { id: ship.id, x: s.x, y: s.y, heading: s.heading, speed: s.speed, cls: ship.hullId };
    // THE TURRET ANGLES (Story 10.4, contract §7): `tu` appended after the
    // base keys, one whole degree per turret off its rest bearing
    // (`encodeTurretAngles`), and ONLY for a hull that has a battery (OMITTED,
    // not `[]`). ANGLES ONLY: never a reload, heat or readiness. Not a
    // seventh perception exception: it rides this row, which only runs once
    // contactSignal.visible has passed, so it widens no disclosure (the
    // `sinkingUntil` shape, applied to a Contact). Spectators get it through
    // the same row.
    const turreted = ship.turrets.length === 0 ? base : { ...base, tu: encodeTurretAngles(ship.turrets, ship.hullId) };
    // THE LAUNCHER ANGLES (Story 10.6, I7): `lu` appended directly after
    // `tu`, the same whole-degree codec (`encodeLauncherAngles`), PRESENT
    // ONLY while the hull holds a torpedo (it then mounts one or two
    // launchers) — OMITTED otherwise, never `[]`. ANGLES ONLY: never a tube,
    // a reload or a readiness bit. Under EXACTLY `tu`'s gate — this row,
    // which only runs once contactSignal.visible has passed — so not a
    // seventh exception.
    const mounted = ship.launchers.length === 0 ? turreted : { ...turreted, lu: encodeLauncherAngles(ship.launchers) };
    // THE HULL HEALTH STEP (Story 12.3, Eric 2026-11-18, epic-12 amendment
    // 2(e) + (g); TIGHTENED by Eric 2026-11-19 — "only where drawn"): `hb`
    // appended LAST, and ONLY within the observer's NAME-TAG reach
    // (`nameTagHeld` — the reach the client draws the plate and its bar in).
    // In the hazed band out to the hull sight the row OMITS the key (absent,
    // never a sentinel): the hull fades there with no plate, so its health
    // would be a number nothing draws. The shared `hullBlocks` of this hull's
    // hp over its own maxHp — A STEP ONLY: never the hp, a fraction or a
    // damage amount. Inside this row's own gate AND the name reach, so not a
    // seventh exception; a radar paint and every event stay health-blind. A
    // SINKING hull reads 1, the step of any afloat hull under the last
    // threshold, so the window stays undisclosed (amendment 16).
    if (!nameTagHeld(ctx, ship)) return mounted;
    return { ...mounted, hb: hullBlocks(ship.hp, ship.stats.maxHp) };
  },
};

/**
 * `mine` — contact-like state (NOT events), recomputed every tick exactly like
 * contacts. The owner sees ALL its own mines always (own field awareness, even
 * under fog); everyone else sees a mine only when it is within the MINE eye
 * reach (`CONFIG.vision.mineSight`, Story 11.2 R4 / R18 — a mine sits low in
 * the water; whiteout-scaled, rain-gated; Story 4.9's detect rung before) + island-LOS — OR inside a lit zone the
 * observer OWNS (Story 1.7 truesight parity, no LOS on the zone path). Mines
 * NEVER radar-paint, and arm state makes no difference to visibility. A
 * static persistent entity synced this way cannot suffer event-lifecycle
 * staleness (a triggered/despawned mine simply drops out of the next frame's
 * list). Spectators see every mine.
 */
const mineSignal: SignalSpec<MineState, MineView> = {
  eventType: 'mine',
  visible(ctx, mine) {
    if (ctx.mode === 'spectator') return true;
    return (
      mine.ownerId === ctx.me.id ||
      pointSeenWithin(ctx.me, mine, ctx, eyeReach(ctx.me, CONFIG.vision.mineSight, ctx.now)) ||
      ownZoneCovers(ctx, mine)
    );
  },
  materialize(ctx, mine) {
    // KEY ORDER IS LOAD-BEARING (msgpack): id,x,y,own,by,c. `by` (Story 1.12)
    // is the dropper's ship id — roster-resolved to the dropper's personal hue
    // for every observer (a deliberate intel grant, Eric 2026-07-23).
    //
    // `c` — THE MINE'S KIND, FOR EVERY OBSERVER (Eric ruling 2026-10-01,
    // "Everyone sees the kind"; cycle 162, PV 68). This SUPERSEDES Story
    // 8.13's own-only rule (epic-8 amendment 76), under which the key was
    // stripped for every non-owner: the marker on the water now draws the
    // kind's own glyph in the dropper's hue for whoever sees it (owner,
    // enemy, spectator alike), so every materialized row carries it, LAST.
    // ANTI-CHEAT: this row is already sight-gated (visible() above — owner
    // always, else the mine eye reach + island LOS, else an owned flare), so the kind is
    // a field on a delivered row, not a new delivery: it discloses nothing
    // beyond the mine's presence, and the perception exception count stays
    // at SIX.
    return { id: mine.id, x: mine.x, y: mine.y, own: mine.ownerId === ctx.observerId, by: mine.ownerId, c: mine.kind };
  },
};

/**
 * `drop` — THE CRATE's sight channel (Story 10.9, epic-10 amendment 18;
 * RE-GATED 2026-11-20, epic-12 amendment 10 — Eric: "the xp crates and wrecks
 * are not mines and they should be able to be visually seen by the same rules
 * other ships are", and of the ship rules, "Exactly like a hull").
 * Contact-like state (NOT events), recomputed every tick: a fogged observer
 * sees a crate — its position AND its kind `c` (`'xp'` or `'wreck'`) — iff
 * THE CONTACT PREDICATE holds with the crate in the hull's place
 * (`crateHeld`, the twin of `fullContactSeen`): the crate's centre within the
 * observer's effective HULL sight (`hullSightOf`, whiteout-scaled) on an
 * island-clear ray, through τ = rain + held smoke + the distance haze between
 * its class-and-name sight (`sightOf`) and that reach — OR the centre inside
 * a lit zone the observer OWNS (`ownZoneCovers`, lit from above — the hull
 * row's own OR). A drop has no owner, so nobody is "always" told. Spectators
 * see every crate. The client draws it above the fog with the hull's fade
 * (client render/drops.ts). HISTORY: until 2026-11-20 the gate was the mine's
 * shape at its own 15 hm point reach (`vision.crateKindSight`, Story 11.2 —
 * RETIRED). The crate's radar paint is NOT here — it rides the `blip` row's
 * own gate as an anonymous disc rect (`dropPaint`, below), unchanged, so
 * radar never learns what a return IS.
 * Materialized `{id,x,y,c}`: `c` is the crate's KIND the glyph draws — no
 * amount exists until pickup (Eric 2026-11-08) — a field on a row sight
 * already admitted, never a delivery of its own, so the perception exception
 * count stays SIX. Nothing on the row says HOW it was held or how faded it
 * is: the client re-derives the fade from public weather, its own held
 * clouds and its own reaches, exactly as for a hull.
 */
const dropSignal: SignalSpec<DropState, DropView> = {
  eventType: 'drop',
  visible(ctx, drop) {
    if (ctx.mode === 'spectator') return true;
    const me = ctx.me;
    return crateHeld(ctx, me, drop, sightOf(me, ctx.now), hullSightOf(me, ctx.now)) || ownZoneCovers(ctx, drop);
  },
  materialize(_ctx, drop) {
    // KEY ORDER IS LOAD-BEARING (msgpack): id,x,y,c (the mine row's `c`).
    return { id: drop.id, x: drop.x, y: drop.y, c: drop.kind };
  },
};

/**
 * `litzone` — contact-like state (NOT events), recomputed every tick exactly
 * like mines (Story 1.7). The OWNER (firer) always sees its own zones; any
 * other fogged observer sees a zone iff its CENTER is within the observer's
 * effective radar range — deliberately NO island LOS and NO sweep gate (a
 * 10s flare in the sky, not a hull paint; zone-CENTER distance, not
 * circle-edge, keeps the rule one comparison). Invisible beyond radar range.
 * Spectators see all. ONLY the circle rides this row — the firer's truesight
 * parity inside it flows through the contact/mine/ballistic rows
 * (ownZoneCovers), never here. `by` is the firer's ship id
 * (roster-resolvable — the 1.12 personal-hue hook).
 */
const litZoneSignal: SignalSpec<LitZone, LitZoneView> = {
  eventType: 'litzone',
  visible: zoneCircleVisible, // the gate below, shared with the burning zone (Story 8.17)
  materialize(_ctx, zone) {
    // KEY ORDER IS LOAD-BEARING (msgpack): id,x,y,r,until,by. The two doctrine
    // flags that used to trail (`phos`/`daz`, Story 2.9 amendment 50) are
    // DELETED with the verbs (Story 8.17, amendment 134): a lit zone only
    // lights, so a flare costs exactly its pre-2.9 bytes again.
    return {
      id: zone.id,
      x: zone.x,
      y: zone.y,
      r: zone.r,
      until: zone.until,
      by: zone.ownerId,
    };
  },
};

/** The LIT ZONE's visibility gate, hoisted so the burning zone (amendment
 *  135(f)) and the foul zone (Story 9.4, amendment 63) can share it
 *  BYTE-FOR-BYTE: spectators always; the owner always;
 *  otherwise iff the zone's CENTRE is within the observer's effective radar
 *  range — deliberately NO island LOS and NO sweep gate. */
function zoneCircleVisible(ctx: SignalContext, zone: { ownerId: string; x: number; y: number }): boolean {
  if (ctx.mode === 'spectator') return true;
  const me = ctx.me;
  if (zone.ownerId === me.id) return true;
  const dx = zone.x - me.state.x;
  const dy = zone.y - me.state.y;
  const radar = me.stats.radarRange;
  return dx * dx + dy * dy <= radar * radar; // no LOS, no sweep gate
}

/**
 * `burnzone` — the PHOSPHOR SHELLS burning zone (Story 8.17, Eric ruling
 * 2026-09-29, epic-8 amendments 131 / 135(f)): contact-like state (NOT
 * events), recomputed every tick exactly like lit zones, through the LIT
 * ZONE's visibility gate byte-for-byte (`zoneCircleVisible`): the OWNER always
 * sees its own zones; any other fogged observer sees a zone iff its CENTER is
 * within the observer's effective radar range — no island LOS, no sweep gate
 * (a burning patch of sea is as visible as a flare in the sky — counterplay
 * over concealment); spectators see all.
 *
 * A HAZARD ONLY: this row carries the CIRCLE and nothing else. Unlike the lit
 * zone, NOTHING inside a burning zone is revealed by it — no contact, mine or
 * ballistic row reads `burnZones` (ownZoneCovers iterates `litZones` alone),
 * so a hull standing in the firer's own fire but outside the firer's sight
 * stays dark to the firer (amendment 135(e)). The zone's `dps` is server-
 * private (a build read); `by` is the firer's ship id (personal hue).
 */
const burnZoneSignal: SignalSpec<BurnZone, BurnZoneView> = {
  eventType: 'burnzone',
  visible: zoneCircleVisible,
  materialize(_ctx, zone) {
    // KEY ORDER IS LOAD-BEARING (msgpack): id,x,y,r,until,by — the lit zone's
    // exact shape. `dps` NEVER rides (it is the firer's tier, a build leak).
    return {
      id: zone.id,
      x: zone.x,
      y: zone.y,
      r: zone.r,
      until: zone.until,
      by: zone.ownerId,
    };
  },
};

/**
 * `foulzone` — the FOULING SHELL foul zone (Story 9.4, Eric ruling
 * 2026-10-11, epic-9 amendments 61–68): contact-like state (NOT events),
 * recomputed every tick exactly like burn zones, through the BURN ZONE's
 * visibility gate byte-for-byte (`zoneCircleVisible` — amendment 63): the
 * OWNER always sees its own zones; any other fogged observer sees a zone iff
 * its CENTER is within the observer's effective radar range — no island LOS,
 * no sweep gate; spectators see all. Rejected at the spec step: the mine's
 * gate (sight + LOS) and "sighted AND radar-painted". Drawn as a circle,
 * never a radar return.
 *
 * A HAZARD ONLY: this row carries the CIRCLE and nothing else. Nothing inside
 * a foul zone is revealed by it — no contact, mine or ballistic row reads
 * `foulZones` — and the slow it deals reaches each victim ONLY through its
 * own private `OwnShip.fouledUntil` (frames.toOwnShip), never through this
 * row. `by` is the firer's ship id (personal hue); `r` rides so the client
 * stays dumb.
 */
const foulZoneSignal: SignalSpec<FoulZone, FoulZoneView> = {
  eventType: 'foulzone',
  visible: zoneCircleVisible,
  materialize(_ctx, zone) {
    // KEY ORDER IS LOAD-BEARING (msgpack): id,x,y,r,until,by — the burn
    // zone's exact shape. `ownerId` rides only as `by`.
    return {
      id: zone.id,
      x: zone.x,
      y: zone.y,
      r: zone.r,
      until: zone.until,
      by: zone.ownerId,
    };
  },
};


/**
 * `cloud` — the MULTI-SPECTRAL COUNTERMEASURE cloud (Story 9.3 — 8.18's
 * `smoke` seat): contact-like state (NOT events), recomputed every tick like
 * mines, in Map-insertion (press) order. This row is only how each client
 * learns there is a cloud to paint; what the cloud HIDES (Story 11.6: it
 * occludes sight like rain) lives in the weather gate (`eyeHolds` /
 * `hullHeld`), never here — but a cloud hides things only from an observer
 * this row has delivered it to (perception's cloud scan marks it held). THE DELIVERY GATE senses the cloud's SPRAY
 * DISC (centre, radius `cloudOutlineRadius(age, cloud)` — the cloud's own
 * STAMPED r0 → r1 over its stamped life, Story 10.6), sensor-based as amendment 51 ruled ("If I can see smoke particles
 * in my sight range, I want them composited … If it's detected by my radar,
 * I want my radar to paint it"): SPECTATORS always; the OWNER always (you
 * made it); otherwise iff the disc is
 *   (a) SIGHTED — its nearest point is within the observer's effective sight
 *       (d − r ≤ sightOf, inclusive) on an ISLAND-clear segment to that
 *       nearest rim point (`losClear`; the observer itself when inside), or
 *   (b) RADAR-DETECTED — its nearest point is within `stats.radarRange`
 *       (inclusive) ∧ the beam crossed the disc's bearing span this tick
 *       (`sweptDiscThisTick`) ∧ the centre is shadow-visible (`visibilityTo`
 *       over the height raster > 0 — one march).
 * NO lit-zone term (a flare lights hulls, not weather). Radar delivery is
 * per-sweep, so the channel is intermittent by design — the client HOLDS a
 * cloud once received until its life ends (a cloud is stationary and fully
 * derived from {id,x,y,t0,lifeMs,r0,r1}, so holding discloses nothing new).
 *
 * THIS IS A CHANNEL WITH ITS OWN ORACLE, NOT A DECLARED PERCEPTION EXCEPTION
 * (the litzone / burnzone / foulzone precedent): its gate is a per-row
 * predicate the invariant suite re-derives independently (verifyClouds), and
 * never reaches past the sight bubble or this tick's radar. The declared
 * exceptions are exactly SIX — sp, hc, mz, sunk, sm, fh — rows that reach
 * beyond every gate (the rain is a GATE inside the sight predicates, never
 * a channel: the field is public weather derived on both sides from the
 * welcome seed and the zone clock). materialize() emits
 * `{id, x, y, t0, lifeMs, r0, r1}` and NOTHING else (the disc's size and life
 * are the cloud's stamped own — Story 10.6, I6), no owner (a cloud tells
 * you nothing about who made it — the mz/sm anonymity posture), no `until`.
 */

/** The point of the disc (centre `c`, radius `r`) nearest the observer at
 *  `o`: c − r·unit(c − o); `o` itself when it stands inside the disc. */
function nearestRimPoint(o: Vec2, c: Vec2, r: number): Vec2 {
  const dx = c.x - o.x;
  const dy = c.y - o.y;
  const d = Math.hypot(dx, dy);
  if (d <= r) return { x: o.x, y: o.y };
  return { x: c.x - (r * dx) / d, y: c.y - (r * dy) / d };
}

/** Clause (a): the disc's nearest point within sight on an island-clear
 *  segment. `d` is the observer→centre distance, `r` the disc radius.
 *  The segment to the nearest rim point passes the RAIN gate
 *  (`eyeHoldsThroughRain` — its plain test is the old `d − r ≤ sightOf`),
 *  observer first like every other ray (Story 11.6: no own-bank exemption —
 *  an observer standing in rain pays for it on that segment too). THE RAIN
 *  ALONE — never the smoke (Story 11.6 ruling): a cloud's own visibility is
 *  not occluded by smoke, its own or another's. */
function discSighted(ctx: FoggedSignalContext, cloud: StoredCloud, d: number, r: number): boolean {
  const me = ctx.me;
  const sight = sightOf(me, ctx.now);
  if (d - r > sight) return false;
  const rim = nearestRimPoint(me.state, cloud, r);
  return eyeHoldsThroughRain(ctx, me, rim, sight, cloud);
}

/** Clause (b): the disc's nearest point within radar range, its bearing span
 *  swept this tick, and the centre shadow-visible (cost order). */
function discRadarDetected(ctx: FoggedSignalContext, cloud: StoredCloud, d: number, r: number): boolean {
  const me = ctx.me;
  if (d - r > me.stats.radarRange) return false;
  if (!sweptDiscThisTick(me, cloud, r)) return false;
  // (Story 9.8's dropout roll at the centre distance was REMOVED 2026-11-12 —
  // Story 11.2, R8.)
  return paintedAt(ctx.heightRaster, me.state.x, me.state.y, cloud.x, cloud.y);
}

/** The fogged half of the cloud gate: the disc sighted or radar-detected. */
function cloudSensed(ctx: FoggedSignalContext, cloud: StoredCloud): boolean {
  const r = cloudOutlineRadius(ctx.now - cloud.bornAt, cloud); // the cloud's STAMPED disc (Story 10.6, I6)
  const d = Math.hypot(cloud.x - ctx.me.state.x, cloud.y - ctx.me.state.y);
  return discSighted(ctx, cloud, d, r) || discRadarDetected(ctx, cloud, d, r);
}

const cloudSignal: SignalSpec<StoredCloud, CloudView> = {
  eventType: 'cloud',
  visible(ctx, cloud) {
    if (ctx.mode === 'spectator') return true;
    if (cloud.ownerId === ctx.me.id) return true;
    return cloudSensed(ctx, cloud);
  },
  materialize(_ctx, cloud) {
    // KEY ORDER IS LOAD-BEARING (msgpack): id,x,y,t0,lifeMs,r0,r1 — the
    // shared CloudView declaration order (the three Story 10.6 keys, the
    // cloud's STAMPED life and disc, APPENDED — I6: under this row's own
    // gate, a bigger cloud is visible to whoever can already see the cloud).
    // ALWAYS a fresh bare object: `ownerId` and `until` live on the store
    // record and may never ride along by accident — and NO own-flag either.
    return { id: cloud.id, x: cloud.x, y: cloud.y, t0: cloud.bornAt, lifeMs: cloud.lifeMs, r0: cloud.r0, r1: cloud.r1 };
  },
};

// ---------------------------------------------------------------------------
// Perception-generated event channels (scan-driven, never forwarded raw).
// ---------------------------------------------------------------------------

/**
 * `blip` — the radar tier: dist ≤ radar (no inner edge — amendment 210: a
 * sighted hull is a contact AND a blip) ∧ shadow-visible (Story 4.11:
 * `visibilityTo` over the height raster > 0 — partial illumination
 * discloses; only full shadow deletes) ∧ the observer's beam crossed the
 * target's bearing this tick (the half-open window [prev, cur) — wrap-safe,
 * each bearing painted exactly once per revolution). Paints carry position-
 * at-paint-time; the server keeps no blip history (phosphor decay is client
 * render math). ONLY SHIPS AND DROPS PAINT — torpedoes and mines never appear
 * on radar (the ship scan iterates ships only, by construction; the AIRDROP
 * is the one non-ship subject, Story 10.9 — see `dropPaint` below: the same
 * four gate terms, materialized as nothing but the fuzzed disc rect). A ship inside a lit
 * zone the observer OWNS paints too (amendment 210 ruling (a) — the entire
 * sweep; the old "already a FULL contact — never doubled" exclusion of
 * Story 1.7 is retired, so the zone has no term in this row). No cloud term
 * on the radar half (smoke never blocks radar — a hull inside anyone's
 * cloud paints like any hull; the contact half's eye gate reads the smoke). The row is self-contained: the scan
 * tests contact and blip independently. Spectators get live contacts
 * instead, never blips.
 *
 * COUNTER-INTEL IS DELETED (Story 7-5 wave 2), and so — with the buoys,
 * Story 10.5 — are the non-ship additions to the blip subsequence (the DECOY
 * BUOY's anonymous paint and the RADAR BUOY's second antenna).
 */
const blipSignal: SignalSpec<ShipRecord, BlipEvent> = {
  eventType: 'blip',
  visible(ctx, target) {
    // Blips are perception-generated, never world-emitted: a world-dispatched
    // 'blip' event (not a live ShipRecord) fails this shape guard — fail-closed.
    if (!('state' in target)) return false;
    if (ctx.mode !== 'fogged') return false;
    const me = ctx.me;
    // Afloat OR SINKING (Story 5.2, amendment 15 seam 3): a sinking hull
    // still paints under the identical range/sweep/shadow gate — the blip
    // payload carries pose only, so nothing discloses the window here either.
    if ((!isAfloat(target.lifecycle) && !isSinking(target.lifecycle)) || target.id === me.id) return false;
    // The observer's OWN radar, and nothing else (the radar buoy's relay and
    // its own-scope `src` tag were deleted with the buoy in Story 8.16).
    return blipGate(ctx, target.state);
  },
  materialize(ctx, target) {
    // Live pose (Story 4.2, FR14): hull id, heading, and the raw signed speed
    // scalar at paint time — never a derived cap or boost flag (build leak).
    // In `return` grammar the pose feeds the server-side raster ONLY — the
    // wire carries the coverage footprint, nothing else (amendment 152).
    return blipShape(ctx, target.state, target.hullId, target.state.heading);
  },
};

/**
 * THE AIRDROP'S RADAR PAINT (Story 10.9, epic-10 amendment 18, R3 — "on
 * radar it is an anonymous small blip"). The `blip` row's SECOND SUBJECT
 * TYPE, not a new event kind and not a seventh exception: the crate's centre
 * runs the IDENTICAL gate a hull runs (`blipGate` — range → swept
 * this tick → height-aware shadow march), and what leaves is a `BlipEvent` carrying NOTHING but the fuzzed
 * coverage rect of its DISC (`paintDiscCoverage` — the hull mask's fuzz law
 * over a disc of `CONFIG.drops.radiusU`, seeded from (tick, centre) with no
 * identity term). No id, no rolls, no "crate" flag: a client reads a small
 * round return that never moves and infers a crate by size and stillness, or
 * does not (that is the ruling). Null when the gate fails — nothing about the
 * drop is emitted. The caller (perception's drop paint scan) runs this on the
 * FOGGED path only and only while the radar is on, and merges the result into
 * the blip subsequence BEFORE its payload-only sort, so a frame's blip order
 * can never tell a hull's paint from a crate's.
 *
 * Exported narrowly so `blipGate` stays module-private: one file owns the
 * radar gate, and this row comment can state its terms.
 */
export function dropPaint(ctx: FoggedSignalContext, drop: DropState): BlipEvent | null {
  if (!blipGate(ctx, drop)) return null;
  const c = paintDiscCoverage(drop.x, drop.y, CONFIG.drops.radiusU, CONFIG.vision.radarCellU, ctx.now);
  // The one blip key order (k,t,gx,gy,w,h,bits) — byte-for-byte blipShape's.
  return { k: 'blip', t: ctx.now, gx: c.gx, gy: c.gy, w: c.w, h: c.h, bits: c.bits };
}

// ---------------------------------------------------------------------------
// `wk` — RADAR WAKES (Story 4.12, amendments 194-196/200/205).
// ---------------------------------------------------------------------------

/**
 * One wake ribbon SEGMENT offered to the `wk` row by perception's wake scan
 * (the scan walks each ribbon via the shared eachWakeSegment and copies the
 * scratch into this shape). `x`/`y` is the segment MIDPOINT — the gate's one
 * test point, named so the shared point predicates (radarOriginPaints, bearing)
 * read it directly. `ax..by` are the endpoints the rasterizer projects;
 * `widthU` is the SOURCE-derived turbulent-core width (a hull's own beam, one
 * radar cell for a torpedo — carried on the ribbon, derived exactly once in
 * shared sim/wake.ts). The `ax` key doubles as the row's fail-closed shape
 * guard: a world-emitted `wk` WIRE event ({k,t,a,gx,...}) reaching this row
 * via tickEvents dispatch has no `ax` and is dropped — wake events are
 * perception-generated ONLY, never forwarded.
 */
export interface WakeSubject {
  /** Segment midpoint (u) — the per-segment gate's test point. */
  x: number;
  y: number;
  /** Older endpoint (u). */
  ax: number;
  ay: number;
  /** Newer endpoint (u). */
  bx: number;
  by: number;
  /** Quantized water-age bucket, 0..WAKE_AGE_BUCKETS-1 (the recency channel). */
  bucket: number;
  /** Turbulent-core width (u), derived from the source. */
  widthU: number;
}

/** Cached per-ribbon bounding circle (see wakeBounds): the bound depends only
 *  on the RIBBON, never the observer, so N observers amortize ONE recompute
 *  per ribbon mutation instead of paying the O(samples) scan each (measured:
 *  the uncached recompute was the single largest wake-scan cost in a full
 *  room). The validity key is (head, count, newest sample, oldest sample):
 *  every ribbon mutation moves at least one of these — append moves count or
 *  head, prune moves head and count, the applyBoon upsize replays into a NEW
 *  object (fresh WeakMap key) — and the endpoint samples guard test-style
 *  direct ring writes. `rad < 0` encodes "no live bound" (sub-2-sample or
 *  all-non-finite). */
interface RibbonBoundsMemo {
  head: number;
  count: number;
  tNew: number;
  xNew: number;
  yNew: number;
  xOld: number;
  yOld: number;
  cx: number;
  cy: number;
  rad: number;
}
const RIBBON_BOUNDS = new WeakMap<WakeRibbon, RibbonBoundsMemo>();

/** NaN-tolerant slot equality for the memo key (a corrupt stored sample may
 *  legitimately be NaN; NaN !== NaN would otherwise thrash the cache). */
function slotEq(a: number, b: number): boolean {
  return a === b || (Number.isNaN(a) && Number.isNaN(b));
}

function boundsMemoValid(m: RibbonBoundsMemo, r: WakeRibbon, newest: number, oldest: number): boolean {
  return (
    m.head === r.head &&
    m.count === r.count &&
    slotEq(m.tNew, r.ts[newest]) &&
    slotEq(m.xNew, r.xs[newest]) &&
    slotEq(m.yNew, r.ys[newest]) &&
    slotEq(m.xOld, r.xs[oldest]) &&
    slotEq(m.yOld, r.ys[oldest])
  );
}

/** Conservative per-ribbon bounding circle over the LIVE samples (centre +
 *  radius covering every segment midpoint AND the width-grown ribbon), or
 *  null for a sub-2-sample ribbon (which can hold no segment). Non-finite
 *  stored samples are skipped exactly as the segment walk skips them.
 *  Memoized per ribbon mutation (RIBBON_BOUNDS above) — a pure cost device,
 *  never a rule. */
function wakeBounds(r: WakeRibbon): RibbonBoundsMemo | null {
  if (r.count < 2) return null;
  const newest = (r.head + r.count - 1) % r.cap;
  const oldest = r.head;
  const memo = RIBBON_BOUNDS.get(r);
  if (memo !== undefined && boundsMemoValid(memo, r, newest, oldest)) return memo.rad < 0 ? null : memo;
  const fresh = buildBoundsMemo(r, newest, oldest);
  RIBBON_BOUNDS.set(r, fresh);
  return fresh.rad < 0 ? null : fresh;
}

/**
 * Does any of this ribbon's water lie within `u` of (`x`, `y`)? Conservative:
 * false only when the point is farther than `u` from the ribbon's bounding
 * circle (so from every live segment); a sub-2-sample ribbon has no water. A
 * non-finite point answers true. Cost only — the draft's own geometry
 * (`draftLift`) decides.
 */
export function wakeMayReach(r: WakeRibbon, x: number, y: number, u: number): boolean {
  const b = wakeBounds(r);
  if (b === null) return false;
  const lim = b.rad + u + WEDGE_DISC_SLACK_U;
  return !((b.cx - x) * (b.cx - x) + (b.cy - y) * (b.cy - y) > lim * lim);
}

/** The uncached bound scan (wakeBounds' slow path): AABB over the finite live
 *  samples → centre + covering radius (+ half the core width), or the `rad:
 *  -1` dead marker when every stored sample was non-finite. */
function buildBoundsMemo(r: WakeRibbon, newest: number, oldest: number): RibbonBoundsMemo {
  const [minX, minY, maxX, maxY] = wakeAabb(r);
  const hw = (maxX - minX) / 2;
  const hh = (maxY - minY) / 2;
  const dead = minX > maxX; // every stored sample was non-finite
  return {
    head: r.head,
    count: r.count,
    tNew: r.ts[newest],
    xNew: r.xs[newest],
    yNew: r.ys[newest],
    xOld: r.xs[oldest],
    yOld: r.ys[oldest],
    cx: dead ? 0 : minX + hw,
    cy: dead ? 0 : minY + hh,
    rad: dead ? -1 : Math.sqrt(hw * hw + hh * hh) + r.widthU / 2,
  };
}

/** AABB over a ribbon's finite live samples — [minX, minY, maxX, maxY];
 *  inverted (min > max) when every stored sample was non-finite. */
function wakeAabb(r: WakeRibbon): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let n = 0; n < r.count; n++) {
    const i = (r.head + n) % r.cap;
    const x = r.xs[i];
    const y = r.ys[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

/**
 * One-slot per-(observer, sweep window) wedge memo for the CONSERVATIVE
 * swept prefilter below: the window's edge directions rotated OUTWARD by a
 * margin (1e-3 rad) that dwarfs any atan2/wrap rounding, as unit vectors, so
 * the prefilter's two cross products can only ever OVER-accept. Observers
 * are scanned sequentially, so one slot amortizes the trig to once per
 * observer per tick. `wide` disables the prefilter for a window too wide for
 * a two-half-plane wedge test (impossible from the real ~4.5°/tick sweep;
 * reachable only from directed-test windows) — fail open, decide nothing.
 */
interface WedgeMemo {
  me: SweepWindow;
  prev: number;
  cur: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  wide: boolean;
}
let lastWedge: WedgeMemo | null = null;
const WEDGE_MARGIN = 1e-3; // rad
/** Slack (u) on a disc tested against the wedge: past any float dust of the cross products. */
const WEDGE_DISC_SLACK_U = 1e-3;

function wedgeFor(me: SweepWindow): WedgeMemo {
  const m = lastWedge;
  if (m !== null && m.me === me && m.prev === me.prevSweepAngle && m.cur === me.sweepAngle) return m;
  const window = wrapPositive(me.sweepAngle - me.prevSweepAngle);
  const a = me.prevSweepAngle - WEDGE_MARGIN;
  const b = me.prevSweepAngle + window + WEDGE_MARGIN;
  const next: WedgeMemo = {
    me,
    prev: me.prevSweepAngle,
    cur: me.sweepAngle,
    ax: Math.cos(a),
    ay: Math.sin(a),
    bx: Math.cos(b),
    by: Math.sin(b),
    wide: window + 2 * WEDGE_MARGIN >= Math.PI,
  };
  lastWedge = next;
  return next;
}

/** CONSERVATIVE pre-reject for the swept clause (a pure cost device, never a
 *  rule): `false` PROVES sweptThisTick would answer false (the margin-grown
 *  wedge strictly contains the true half-open window); `true` decides
 *  nothing — the exact production predicate still runs. Two cross products
 *  against the memoized wedge edges replace an atan2 per candidate segment
 *  (measured: the bearing atan2 over every in-range segment was the
 *  second-largest wake-scan cost in a full room). */
function mayBeSwept(me: SweepWindow, dx: number, dy: number): boolean {
  const w = wedgeFor(me);
  if (w.wide) return true;
  return w.ax * dy - w.ay * dx >= 0 && w.bx * dy - w.by * dx <= 0;
}

/**
 * THE PER-SEGMENT WAKE GATE (the blipGate mirror — see the wk row's doc for
 * the full rationale): dist ≤ radar ∧ swept this tick ∧ the amendment-179
 * shadow march (Story 9.8's dropout roll REMOVED 2026-11-12, Story 11.2,
 * R8) — exactly as a hull, at EVERY distance, for ship and torpedo
 * water alike. NO INNER BOUND (amendment 210, Eric 2026-10-21: the server
 * returns the entire sweep). HISTORY (superseded): the per-source inner
 * bound (`wakeInnerBound` — sight for ship water, detect for torpedo water,
 * cycle-69 review gate P2) and the in-bubble torpedo-water clause that used
 * the eye's binary LOS + weather gate are retired; in-bubble water is a radar
 * return like any other. No cloud term (smoke never blocks radar). Clause
 * order is blipGate's cost order.
 */
function wakeGate(ctx: FoggedSignalContext, seg: WakeSubject): boolean {
  const me = ctx.me;
  const dx = seg.x - me.state.x;
  const dy = seg.y - me.state.y;
  const d2 = dx * dx + dy * dy;
  if (!(d2 > 0)) return false; // nothing to bear on (see radarPaints)
  if (d2 > me.stats.radarRange * me.stats.radarRange) return false;
  if (!sweptThisTick(me, bearing(me.state, seg))) return false;
  return paintedAt(ctx.heightRaster, me.state.x, me.state.y, seg.x, seg.y);
}

/**
 * THE RIBBON BROADPHASE (Story 4.12 spec: "cost scales with what the beam
 * crossed rather than with track length"): may ANY segment of this ribbon
 * pass the per-segment gate for this observer this tick? CONSERVATIVE ONLY —
 * a `true` here decides nothing (every disclosed segment still passes the
 * full per-segment gate); a `false` must be PROVABLY safe. Two culls, each
 * a superset bound of a gate clause (the old inner-bound cull died with the
 * inner bound — amendment 210):
 *   • entirely beyond radar (centre dist − rad > radarRange ⇒ every midpoint
 *     fails the range test);
 *   • the bounding circle wholly off this tick's swept wedge — outside one
 *     of its two half-planes (an observer INSIDE the circle gets no such
 *     cull).
 * Exported for perception's wake scan — a cost gate beside the row, never a
 * rule: deleting every call site changes no frame, only its price.
 */
export function sweepMayCrossWake(me: ShipRecord, r: WakeRibbon): boolean {
  const b = wakeBounds(r);
  if (b === null) return false;
  const dx = b.cx - me.state.x;
  const dy = b.cy - me.state.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d - b.rad > me.stats.radarRange) return false;
  if (d <= b.rad) return true; // observer inside the bound — no bearing cull
  // The disc against the beam's wedge (`wedgeFor` — margin-grown, unit edge
  // directions, so each cross product is the centre's signed distance from
  // that edge's line): a disc lying wholly outside either half-plane holds no
  // point of the wedge. No trig.
  const w = wedgeFor(me);
  if (w.wide) return true;
  const reach = b.rad + WEDGE_DISC_SLACK_U;
  return w.ax * dy - w.ay * dx >= -reach && w.bx * dy - w.by * dx <= reach;
}

/** The memoized segment-mask pipeline (the paintMask precedent): a wake mask
 *  is a pure function of (segment geometry, PAINT TICK) — since the cycle-69
 *  review gate (P3) the flanks glint per paint through
 *  `paintSegmentCoverage`, so `t` is in the one-slot key exactly as it is in
 *  paintMask's. Consecutive observers whose beams cross the same segment in
 *  the SAME tick still reuse the mask (the seed is observer-free); a later
 *  revolution re-draws it, which is the scintillation working. */
interface WakeMaskMemo {
  salts: SignalContext['paintSaltOf'];
  ax: number;
  ay: number;
  bx: number;
  by: number;
  widthU: number;
  t: number;
  mask: HullCoverage;
}
let lastWakeMask: WakeMaskMemo | null = null;

function sameWakeKey(m: WakeMaskMemo, ctx: SignalContext, s: WakeSubject): boolean {
  if (m.salts !== ctx.paintSaltOf || m.t !== ctx.now || m.widthU !== s.widthU) return false;
  return m.ax === s.ax && m.ay === s.ay && m.bx === s.bx && m.by === s.by;
}

function wakeMask(ctx: SignalContext, s: WakeSubject): HullCoverage {
  const t = ctx.now;
  const m = lastWakeMask;
  if (m !== null && sameWakeKey(m, ctx, s)) return m.mask;
  // THE SALT (Story 11.2 review gate, F1): a ship's wake samples are its own
  // past positions, which a contact row discloses exactly — so the unsalted
  // glint seed was replayable and the ribbon's sharp width (the source's
  // beam, a class table) readable. Room-private, per paint, like the hull's.
  const salt = ctx.paintSaltOf('wake', [t, s.ax, s.ay, s.bx, s.by]);
  const mask = paintSegmentCoverage(s.ax, s.ay, s.bx, s.by, s.widthU, CONFIG.vision.radarCellU, t, salt);
  lastWakeMask = { salts: ctx.paintSaltOf, ax: s.ax, ay: s.ay, bx: s.bx, by: s.by, widthU: s.widthU, t, mask };
  return mask;
}

/**
 * `wk` — a wake ribbon segment the observer's beam crossed this tick (Story
 * 4.12): disturbed water as a weak surface return. NOT a declared exception
 * to the master perception invariant — the gate mirrors the three `blipGate`
 * clauses per SEGMENT in the same cost order (range → swept-this-tick →
 * shadow march), evaluated at the segment MIDPOINT; segments are ~one sample
 * cadence (12u) long, so the midpoint predicate is about as tight as the
 * hull's centre predicate already is (a ledgered cycle-68 imprecision,
 * inherited knowingly). What is new is only that the subject is water rather
 * than a ship.
 *
 * NO INNER BOUND (amendment 210, Eric 2026-10-21 — the server returns the
 * entire sweep): ship and torpedo water disclose at every distance up to
 * radar range, through the same shadow march as a hull. This is
 * leak-free by construction because the HULL now paints at every distance
 * too: water behind a low island inside sight discloses exactly when the
 * hull's own blip would (both ride the radar's shadow rule), and water
 * behind hard cover ≥ mast height is dark like the hull. HISTORY
 * (superseded): the per-source inner bound (sight for ship water, detect
 * for torpedo water — cycle-69 review gate P2), the in-bubble torpedo-water
 * binary-LOS clause, and the client's in-bubble wake synthesis (amendments
 * 88/154/202/206) are all retired; the client draws only what this row
 * sends.
 *
 * NO ownZoneCovers term (no radar row has one since amendment 210).
 * NO self-exclusion anywhere (Eric 2026-10-21: "I want ALL radar returns"):
 * the observer's own hull water and own torpedo water paint on the
 * observer's own scope like any other return; the client's proximity dim
 * is the only thing that quiets them.
 * Spectators get none (they have no radar — the blip rule).
 *
 * materialize() emits GEOMETRY plus the age bucket and NOTHING else
 * (amendment 194): no ship id, class, hue, owner, or hull↔wake linkage — the
 * segment coverage on the shared lattice (paintSegmentCoverage at
 * CONFIG.vision.radarCellU with the source-derived width) and the quantized
 * water-age bucket, which IS the recency channel (the client cannot infer
 * which end of a track is new — that inference would BE the identity linkage
 * the payload refuses to carry). The mask is GLINTED PER PAINT (cycle-69
 * review gate, P3): the sharp ribbon's lit-row count was the source's exact
 * beam — a class lookup table, the leak amendments 156-158 closed on hulls —
 * so the flanks scintillate on a (time, exact pose) seed while the spine
 * stays core; dilation stays OFF (wave 1's ruling: the hull's structural
 * smear would blob a one-cell ribbon).
 */
const wakeSignal: SignalSpec<WakeSubject, WakeBlipEvent> = {
  eventType: 'wk',
  visible(ctx, seg) {
    // Wake events are perception-generated, never world-emitted: a world-
    // dispatched 'wk' WIRE event (no `ax` on the wire shape) fails closed.
    if (!('ax' in seg)) return false;
    if (ctx.mode !== 'fogged') return false;
    // Conservative swept PREFILTER (mayBeSwept — a cost device that can only
    // over-accept, so it decides nothing): in wake geometry the ~4.5° wedge
    // is by far the most selective spatial clause, and this keeps the atan2
    // off the vast majority of a crossed ribbon's segments. The REAL gate
    // (wakeGate) then mirrors blipGate's clause order exactly.
    if (!mayBeSwept(ctx.me, seg.x - ctx.me.state.x, seg.y - ctx.me.state.y)) return false;
    return wakeGate(ctx, seg);
  },
  materialize(ctx, seg) {
    // KEY ORDER IS LOAD-BEARING (msgpack): k,t,a,gx,gy,w,h,bits — the
    // ReturnBlipEvent order with the age bucket after `t`.
    const c = wakeMask(ctx, seg);
    return { k: 'wk', t: ctx.now, a: seg.bucket, gx: c.gx, gy: c.gy, w: c.w, h: c.h, bits: c.bits };
  },
};

/**
 * THE BALLISTIC REVEAL GATE — "is this live projectile disclosable to this
 * observer THIS TICK", independent of memory. THE one predicate for the two
 * reveal rows, the torpU row AND perception.ballisticScan's per-visit clear
 * step (Story 8.13, epic-8 amendment 78): a second hand-rolled copy of this
 * boolean is exactly the desync class this file exists to prevent — the mark
 * would be cleared by one rule and re-set by another.
 *
 *   - no record (a record-less spectator): fail-closed, never open;
 *   - a spectator WITH a record: always open (unfogged);
 *   - the OWNER: always open — own projectiles are revealed once at launch
 *     and, since the gate never closes on them, never cleared, never re-sent;
 *   - everyone else: within the projectile's own eye reach by kind
 *     (`projectileSeen` — a shell in the air at `CONFIG.vision.shellSight`, a
 *     torpedo at `CONFIG.vision.torpedoSight`; Story 11.2, R4 / R18) OR inside a lit
 *     zone the observer OWNS (Story 1.7 truesight parity).
 *
 * Callers guard the subject shape (`'ownerId' in shell`) before asking; the
 * gate branches on the record's own `kind`.
 */
export function ballisticGateOpen(ctx: SignalContext, shell: ShellState): boolean {
  const me = ctx.me;
  if (!me) return false;
  if (ctx.mode === 'spectator') return true;
  return (
    shell.ownerId === me.id ||
    projectileSeen(me, shell, ctx, ctx.now) || // shellSight / torpedoSight by kind (Story 11.2, R4)
    ownZoneCovers(ctx, shell)
  );
}

/**
 * `shell` / `torp` — per-observer ballistic reveal, ONCE PER VISIT of the gate
 * (ShipRecord.seenBallistics — a per-visit mark since Story 8.13, epic-8
 * amendment 78: perception.ballisticScan clears it the first tick a still-live
 * projectile is outside the gate, so a projectile that leaves and re-enters is
 * revealed again, in this same shape, with `t` = the re-reveal time; while it
 * stays inside it is never re-sent — byte-identical to the old exactly-once
 * behaviour). The OWNER always gets it at launch. Everyone
 * else gets it when the projectile becomes visible (within sight + LOS),
 * with CURRENT pos/velocity ONLY — never a range-derivable field (no ttl /
 * distLeft). The client dead-reckons from there, so a shell fired outside your
 * bubble materializes at your sight boundary, never at its (hidden) launch
 * point; and a constant-free wire shape cannot be solved back to the muzzle
 * (see BallisticEvent's anti-cheat note). Spectators skip the sight gate but
 * keep the exactly-once reveal memory: a projectile launched BEFORE the
 * observer died (and never sighted) still materializes with current params,
 * and this-tick launches are not double-sent. A spectator with no ship record
 * has no reveal memory — fail-closed, no reveals.
 *
 * Two registry rows (two wire kinds), one shared implementation — with ONE
 * deliberate fork (Story 4.9, amendments 119/121): the GATE branches on kind.
 * A shell first reveals at the `shellSight` boundary (a shell is in the air);
 * a torpedo first reveals at the `torpedoSight` boundary (a wake just under
 * the surface) — `projectileSeen`, Story 11.2.
 * Everything else — the owner-always path, the owned-zone OR, the
 * exactly-once seenBallistics memory, the wire shape — is identical for both.
 */
function ballisticSignal(kind: 'shell' | 'torp'): SignalSpec<ShellState, BallisticEvent> {
  return {
    eventType: kind,
    visible(ctx, shell) {
      // Only a LIVE projectile record may reveal. A world-emitted 'shell'/'torp'
      // event reaching this row via tickEvents dispatch (no ownerId on the wire
      // shape) is dropped — reveals are re-issued per observer by the scan.
      if (!('ownerId' in shell) || shell.kind !== kind) return false;
      const me = ctx.me;
      if (!me || me.seenBallistics.has(shell.id)) return false;
      // The mark is PER VISIT (Story 8.13): perception.ballisticScan clears it
      // the first tick a still-live projectile fails THIS SAME gate, so a
      // re-entry reveals again. One predicate, shared with the clear step —
      // never a second copy of the boolean.
      return ballisticGateOpen(ctx, shell);
    },
    materialize(ctx, shell) {
      // PURE wire-shaper — no mutation. Marking the projectile seen (the
      // exactly-once semantics) is the SCAN's job: perception.ballisticScan
      // marks each revealed id immediately after pushing this shape. A mutating
      // materialize on a publicly importable registry would let Story 1.8's
      // counter-intel wiring accidentally consume reveals just by shaping one.
      // `t` is REVEAL time (ctx.now), never the projectile's bornAt.
      const ev: BallisticEvent = { k: shell.kind, id: shell.id, x: shell.x, y: shell.y, vx: shell.vx, vy: shell.vy, t: ctx.now };
      // THE ONE DECLARED FAMILY FIELD (Story 8.15, amendment 89(i)): a SHELL
      // reveal carries `w` — the gun family that fired it, from the fixed
      // three-word set — appended LAST so the key order is {k,id,x,y,vx,vy,t,w}.
      // Never on a `torp` (this row's `kind` is the predicate, and a torpedo's
      // family is null besides): torpedoes stay blind. It names no shooter,
      // no range and no tier, so the constant-free anti-cheat argument holds.
      if (kind === 'shell' && shell.family !== null) ev.w = shell.family;
      return ev;
    },
  };
}

/** deg → rad for the torpU emission threshold (CONFIG authors it in degrees). */
const TORP_UPDATE_THRESHOLD_RAD = (CONFIG.torpedo.homingUpdateAngleDeg * Math.PI) / 180;

/** Has this torpedo's velocity direction drifted ≥ the torpU threshold from
 *  what `me` last received for the track? False when the observer holds no
 *  baseline (never revealed — updates only ever follow a reveal). */
function homingTrackDrifted(me: ShipRecord, shell: ShellState): boolean {
  const last = me.torpDirs.get(shell.id);
  if (last === undefined || !me.seenBallistics.has(shell.id)) return false;
  return Math.abs(wrapAngle(Math.atan2(shell.vy, shell.vx) - last)) >= TORP_UPDATE_THRESHOLD_RAD;
}

/**
 * `torpU` — a STEERING (ACOUSTIC HOMING) torpedo's ballistic update (Story
 * 2.8): the enemy client dead-reckons a torpedo from its reveal velocity, so a
 * fish whose velocity DIRECTION has drifted ≥ CONFIG.torpedo.
 * homingUpdateAngleDeg from what THIS observer last received re-emits current
 * pos + velocity — same constant-free shape rule as the reveal ({k,id,x,y,vx,
 * vy,t}: no range-derivable field may EVER be added). Emitted ONLY to an
 * observer for whom the track is ALREADY revealed (seenBallistics — the
 * exactly-once convention relaxes to allow UPDATES keyed by the same id, for
 * this row alone) AND who can currently see it via the torpedo reveal
 * predicate (owner / torpedoSight+LOS — `projectileSeen`, matching the
 * `torp` reveal gate so corrections stop exactly where first reveal starts /
 * owned lit zone; spectators skip the gate, mirroring the reveal row). NOT
 * self-private: torpU is an OBSERVED-projectile event, gated like the
 * reveals. The per-observer direction baseline lives in ShipRecord.torpDirs
 * (set at reveal, advanced by perception's scan after each emission —
 * materialize stays a pure shaper).
 */
const torpedoUpdateSignal: SignalSpec<ShellState, TorpedoUpdateEvent> = {
  eventType: 'torpU',
  visible(ctx, shell) {
    // Only a LIVE homing torpedo record may update. A fabricated world-emitted
    // 'torpU' event reaching this row via tickEvents dispatch (no ownerId /
    // homing on the wire shape) is dropped — fail-closed.
    if (!('ownerId' in shell) || shell.kind !== 'torp' || shell.homing === undefined) return false;
    const me = ctx.me;
    if (!me || !homingTrackDrifted(me, shell)) return false;
    return ballisticGateOpen(ctx, shell); // a torp's gate: owner / DETECT+LOS / owned zone
  },
  materialize(ctx, shell) {
    // KEY ORDER IS LOAD-BEARING (k,id,x,y,vx,vy,t) — the BallisticEvent order.
    // `t` is UPDATE time (ctx.now).
    return { k: 'torpU', id: shell.id, x: shell.x, y: shell.y, vx: shell.vx, vy: shell.vy, t: ctx.now };
  },
};

// ---------------------------------------------------------------------------
// World-event forwarding channels (subject = the world-emitted GameEvent).
// ---------------------------------------------------------------------------

/**
 * `boom` — visible iff the boom location is within sight + LOS, inside a lit
 * zone the observer OWNS (Story 1.7 truesight parity — everything a firer's
 * zone reveals can also visibly explode), OR the boom struck the observer
 * (`hit === me`). A GUN SHELL'S OWNER ALWAYS GETS ITS OWN SHELL'S TERMINAL
 * BOOM (the owner arm, `BoomSubject.own` — Eric 2026-11-13, epic-11 amendment
 * 11; it supersedes this row's old "the owner's dead-reckoned shell
 * just expires by client lifetime", which left a shell stopped by high ground
 * flying on to full reach on its firer's screen). The arm is the POSITION of
 * a point the owner is sent anyway the same tick — the self-private fall of
 * shot (`sp`) or Hit Call (`hc`, Story 4.3, amendment 17: a shooter learns
 * that something of theirs connected; position only, never a victim id or
 * severity) — so it confirms nothing those two rows did not. A TORPEDO's
 * owner keeps the old rule (no out-of-sight impact boom; the run-out arm
 * below is its own). Bystanders and victims keep their boom rules exactly.
 * Even when the boom IS visible — to its owner too — its
 * `hit` (victim id) is stripped unless the victim's CENTER is itself sighted
 * or zone-covered (or the observer IS the victim): a hull can straddle the
 * sight edge with its center in fog, and emitting the id there would leak the
 * victim's identity. A hit-less boom just plays a generic impact/splash on
 * the client. Spectators get the raw event.
 *
 * TWO REACHES SINCE STORY 11.2 (R4 / R18): the boom's POSITION is seen at the
 * splash reach (`splashSeen` — `CONFIG.vision.splashSight`), while the victim
 * id keeps the CLASS reach (`pointSighted`) — so a boom on a hull in the
 * haze band (beyond the class-and-name sight) is a hit-less impact, exactly
 * as it was under the plain tier (Eric 2026-11-15: identity-bearing events
 * stay on the center at `sightRange`).
 */
/**
 * Server-INTERNAL boom subject (Story 11.2 review gate, F4): the wire
 * BoomEvent plus `run` — set, to the torpedo's OWNER id, only on the boom of
 * a torpedo that merely RAN OUT of run (World.resolveShell, `expired`).
 * `run` NEVER reaches the wire: materialize() rebuilds the bare {k,id,x,y}
 * shape for such a boom on BOTH paths (the BurstSubject `own` precedent).
 */
export interface BoomSubject extends BoomEvent {
  run?: string;
  /**
   * THE OWNER ARM (server-internal; NEVER on the wire). Set, to the shell's
   * OWNER id, on the terminal boom of EVERY gun shell (`kind === 'shell'` —
   * the main battery, the secondaries, a deck gun, a star / phosphor / flash /
   * fouling shell), however it ended: a landing (World.announceLanding), a
   * high-ground or coastline stop, a map-edge end (World.missBoom) or an
   * interception (World.resolveShell). The boom row shows such a boom to that
   * owner at any range, behind any island and in any fog (Eric 2026-11-13,
   * epic-11 amendment 11: "go with fix 1" — a firer's own shell
   * whose end he was not sent dead-reckoned on to full reach on his screen).
   * A torpedo's boom never carries it (the run-out rule above is its own).
   *
   * NOT A SEVENTH EXCEPTION — the declared count stays SIX. The arm hands the
   * owner nothing he does not already hold: the same tick sends him the very
   * same point as his self-private fall of shot (`sp`, every miss) or Hit
   * Call (`hc`, every resolved victim), the shell is his own and its track is
   * already on his screen (his ballistic gate never closes on it), and the
   * `hit` id is still stripped by the class-reach rule in `materialize`. It
   * generalizes the main-battery landing tag (`land`, epic-11 amendment 8),
   * which itself kept the retired burst's owner arm (BurstSubject `own`).
   */
  own?: string;
}

/** The boom subject rebuilt for the wire: the bare {k,id,x,y}, plus `hit`
 *  (in its wire position) when `keepHit` and the subject carries one. Never
 *  the subject verbatim — `run` / `own` are server-internal. */
function boomWire(e: BoomSubject, keepHit: boolean): BoomEvent {
  if (keepHit && e.hit !== undefined) return { k: 'boom', id: e.id, hit: e.hit, x: e.x, y: e.y };
  return { k: 'boom', id: e.id, x: e.x, y: e.y };
}

/**
 * A TORPEDO RUN-OUT is seen ending only where a torpedo is seen (Story 11.2
 * review gate, F4 — orchestrator ruling): the torpedo eye reach
 * (`CONFIG.vision.torpedoSight`, whiteout-scaled, rain-gated, island LOS), an
 * owned lit zone, or the OWNER — whose ballistic gate never closes on its
 * own torpedo (`ballisticGateOpen`), so the end of the track tells it
 * nothing it did not hold, and its client needs the boom to retire the
 * track. Without this the run-out rode the splash reach (350 hm) and
 * announced a torpedo nobody within 15 hm of it could have seen — and with
 * it a bearing line back to a hidden launcher. Impacts (hull, island, mine)
 * are explosions and keep the splash reach.
 */
function runOutSeen(ctx: FoggedSignalContext, e: BoomSubject): boolean {
  const me = ctx.me;
  if (e.run === me.id) return true;
  return pointSeenWithin(me, e, ctx, eyeReach(me, CONFIG.vision.torpedoSight, ctx.now)) || ownZoneCovers(ctx, e);
}

const boomSignal: SignalSpec<BoomSubject, BoomEvent> = {
  eventType: 'boom',
  visible(ctx, e) {
    if (ctx.mode === 'spectator') return true;
    if (e.run !== undefined) return runOutSeen(ctx, e);
    // THE OWNER ARM: a gun shell's own terminal boom, however it ended (`own`
    // — see BoomSubject; nothing here the owner's `sp` / `hc` did not carry).
    if (e.own === ctx.me.id) return true;
    // THE POSITION rides the splash reach (Story 11.2, R4 / R18); the victim
    // id below still gates at the CLASS reach (`pointSighted`).
    return e.hit === ctx.me.id || splashSeen(ctx.me, e, ctx, ctx.now) || ownZoneCovers(ctx, e);
  },
  materialize(ctx, e) {
    // ALWAYS rebuilt — never `e` verbatim, which would put a server-internal
    // `run` / `own` (an owner id) on the wire. A run-out boom is bare.
    if (e.run !== undefined) return boomWire(e, false);
    if (ctx.mode === 'spectator') return boomWire(e, true);
    const me = ctx.me;
    if (!e.hit || e.hit === me.id) return boomWire(e, true);
    const victim = ctx.ships.get(e.hit);
    const sighted = victim !== undefined && (pointSighted(me, victim.state, ctx, ctx.now) || ownZoneCovers(ctx, victim.state));
    return boomWire(e, sighted); // impact visible; victim id stripped unless sighted
  },
};

/**
 * Server-INTERNAL burst subject: the wire BurstEvent plus the firing shell's
 * ownerId, carried only inside World.tickEvents for the owner-visibility rule
 * below. `own` NEVER reaches the wire — materialize() always rebuilds the
 * bare {k,id,x,y} shape (plus `f` and `r` on a FLASH SHELLS burst), on BOTH the
 * fogged and spectator paths.
 */
export interface BurstSubject extends BurstEvent {
  own: string;
}

/**
 * `burst` — a gun shell detonating at its target point. Visible to the shell
 * OWNER (the burst centers on the point they clicked, so it reveals nothing
 * they didn't author — unlike boom, whose owner-suppression rule guards
 * against hit-confirmation leaks), to anyone with the burst point sighted
 * (sight + LOS, the boom pattern), or with the point inside a lit zone the
 * observer OWNS (Story 1.7). Damage never rides here — burst victims
 * get their own victim-private dmg events; burstRadius is CONFIG, never on
 * the wire.
 *
 * ABSENCE-INFERENCE CHANNEL (accepted by design): the owner ALWAYS sees their
 * own burst, so the ABSENCE of a burst after a shot leaks one bit — "something
 * intercepted the shell short of the target." This is deliberately tolerated
 * because it is subsumed by radar: islands stop shells, so an island-shadowed
 * hull can never be probed this way, and any LOS-clear hull inside gun range
 * (gun range = radar range) is painted by the radar sweep within one ~4s
 * revolution regardless. The owner learns nothing the sweep would not reveal.
 *
 * THE FLASH ARM (Eric 2026-10-29, gate fix F2 — a widening of THIS row for
 * one tagged subject, NOT a seventh exception): a burst carrying the FLASH
 * tag `f` is ALSO visible to an observer whose hull CENTRE is within the
 * burst's own stamped radius `r` (the launched shell's tiered radius, Story
 * 10.5 R7) of the burst point (inclusive — the same centre test
 * World.applyFlash marks hulls by, with the same radius). That observer is the flashed
 * victim, whose own sight is 0 that very tick; it already learns it was
 * flashed through its own `dazzledUntil`, so the burst point is the only new
 * bit — and it is within the flash radius of a hull it owns.
 */
function insideFlash(me: ShipRecord, e: BurstSubject): boolean {
  if (e.f !== true) return false;
  const dx = e.x - me.state.x;
  const dy = e.y - me.state.y;
  const r = e.r ?? 0;
  return dx * dx + dy * dy <= r * r;
}

const burstSignal: SignalSpec<BurstSubject, BurstEvent> = {
  eventType: 'burst',
  visible(ctx, e) {
    if (ctx.mode === 'spectator') return true;
    // The burst POINT rides the splash reach (Story 11.2, R4 / R18) — the
    // payload carries no identity at all.
    return e.own === ctx.me.id || splashSeen(ctx.me, e, ctx, ctx.now) || ownZoneCovers(ctx, e) || insideFlash(ctx.me, e);
  },
  materialize(_ctx, e) {
    // ALWAYS a fresh bare object — never `e` verbatim, which would leak the
    // server-internal `own` field (spectator path included). The FLASH tag `f`
    // (epic-10 amendment 5) is appended, only when the subject carries it,
    // followed LAST by its radius `r` (Story 10.5 — present iff `f`). Its ONE
    // recipient widening is `insideFlash` in `visible` above.
    const ev: BurstEvent = { k: 'burst', id: e.id, x: e.x, y: e.y };
    if (e.f === true) {
      ev.f = true;
      ev.r = e.r;
    }
    return ev;
  },
};

/**
 * The observer legitimately WITNESSED the wreck — today's historical sunk
 * gate, extracted verbatim: spectator, the observer's own hull, or the wreck
 * position sighted (sight + LOS) / inside a lit zone the observer OWNS
 * (Story 1.7 truesight parity, so a firer watches a zone-revealed hull
 * actually go down). Fail-closed on a missing wreck record. This predicate is
 * BOTH a visibility clause and the per-observer `seen` stamp (materialize
 * below), so today's gate keeps its exact meaning and simply becomes a flag
 * instead of a filter.
 *
 * `seen` IS AN IDENTITY FIELD, SO IT STAYS ON THE CLASS REACH (Story 11.2,
 * R3): it says "the hull named `id` went down where you were looking". At
 * the splash reach it would stamp a hull beyond the class-and-name sight.
 * A sinking in the haze band is watched as what it is: the fading contact
 * slows and leaves the list; the public register line arrives without
 * `seen` (unchanged by the plain tier's removal, Eric 2026-11-15).
 */
function sunkWitnessed(ctx: SignalContext, e: SunkEvent): boolean {
  if (ctx.mode === 'spectator' || e.id === ctx.me.id) return true;
  const wreck = ctx.ships.get(e.id);
  if (wreck === undefined) return false;
  return pointSighted(ctx.me, wreck.state, ctx, ctx.now) || ownZoneCovers(ctx, wreck.state);
}

/**
 * The sinking is CREDITED TO this observer — your kill, at any range and
 * through any fog (the amendment 17 principle, terminal case: "your target
 * went down" is the end of the same shooter-only conversation the Hit Call
 * opened). THE single site the future "or a teammate's kill" extension
 * changes — nothing else may re-derive kill credit.
 */
function sunkCreditedTo(ctx: SignalContext, e: SunkEvent): boolean {
  return e.by !== undefined && e.by === ctx.me?.id;
}

/**
 * `sunk` — THE PUBLIC REGISTER (global kill feed): the 4th DECLARED exception
 * to the master perception invariant (joining Story 4.3's `sp`/`hc`/`mz`),
 * with its own independently-reimplemented oracle in perception.test.ts.
 * Three clauses, three separate reasons:
 *   • WITNESSED (sunkWitnessed — today's rule, unchanged): spectator, own
 *     hull, or wreck position sighted / owned-zone-covered;
 *   • CREDITED TO YOU (sunkCreditedTo — the amendment 17 shooter-only
 *     principle): you learn that anything you sank went down;
 *   • THE VICTIM IS A COMBATANT (`isParticipant(wreck)`): every captain's
 *     sinking reaches every client. Since Story 6.3 it reads the PARTICIPANT
 *     seam — so a 6.4 AI captain's sinking is public, exactly as a human's is,
 *     with no edit here; since Story 10.8 every hull is a participant, so
 *     this clause admits every sinking.
 * ANTI-LEAK RATIONALE for the public clause: the PUBLIC payload is IDENTITY
 * ONLY ({k,id,by?} — no position, class, hue, damage, or weapon field). The
 * Story 5.6 / 7.6 class stamps `vcls` / `kcls` (the credited killer's victim
 * hull id; a PvE killer's hull id) retired with the fleet at Story 10.8 —
 * the roster already names every hull's class. And ArenaRoom.syncRoster() already makes the FACT of every sinking public —
 * alive/kills/deaths mirror to every client. What this row adds beyond the
 * schema is precision, and that is the honest scope of the ratification: the
 * event is a SAME-TICK channel (frame events send synchronously each tick;
 * schema patches ride Colyseus's patch-rate timer), and it PAIRS killer to
 * victim explicitly via `by` — two same-tick kills by different killers
 * aggregate in the counters as (+1, +1) and cannot be paired back from
 * deltas. So the public clause makes ATTRIBUTION explicit and same-tick;
 * it does not merely restate the schema.
 * materialize() stamps the per-observer `seen: true` exactly when
 * sunkWitnessed holds — the client gates everything SPATIAL (sink VFX,
 * contact teardown) on it, so location stays as protected as it is today.
 */
const sunkSignal: SignalSpec<SunkEvent, SunkEvent> = {
  eventType: 'sunk',
  visible(ctx, e) {
    if (sunkWitnessed(ctx, e) || sunkCreditedTo(ctx, e)) return true;
    const wreck = ctx.ships.get(e.id);
    return wreck !== undefined && isParticipant(wreck); // the public register: combatants only
  },
  materialize(ctx, e) {
    // ALWAYS a fresh object (the burstSignal discipline): KEY ORDER IS
    // LOAD-BEARING (msgpack): k,id,by?,seen?,bty? — and NEVER a key whose
    // value is undefined (msgpack encodes it; world-emitted storm deaths
    // carry `by: undefined`, which must leave the wire as an ABSENT key).
    const out: SunkEvent = { k: 'sunk', id: e.id };
    if (e.by !== undefined) out.by = e.by;
    if (sunkWitnessed(ctx, e)) out.seen = true; // per-observer; spectators always carry it
    // `bty` (Story 4.6, Eric rulings 2026-08-10): which PARTICIPANT held the
    // bounty throne at the pre-sink instant — 'v' the victim, 'k' the killer.
    // Appended LAST, only when present. This adds NO disclosure: every
    // sinking is public via this row's third clause, and both ids already
    // ride the line (`id`, `by`) beside the public ArenaState.bountyId.
    // Unlike `seen` it is observer-INDEPENDENT — passed through verbatim from
    // the world's pre-sink read, never re-derived per observer.
    if (e.bty === 'v' || e.bty === 'k') out.bty = e.bty;
    return out;
  },
};

/**
 * `spawn` — visible to the spawner itself, and to anyone who can see the spawn
 * point (sight + LOS, or inside a lit zone the observer OWNS — Story 1.7).
 * Spectators get the raw event.
 *
 * THE CLASS REACH, NOT THE SPLASH REACH (Story 11.2): the payload IS a roster
 * id (`SpawnEvent.id` is required on the wire type), so the whole row stays
 * on `pointSighted` (Eric 2026-11-15: the spawn row stays on the center at
 * `sightRange`); a hull that spawns in the haze band simply appears as a
 * fading contact.
 */
const spawnSignal: SignalSpec<SpawnEvent, SpawnEvent> = {
  eventType: 'spawn',
  visible(ctx, e) {
    if (ctx.mode === 'spectator') return true;
    return e.id === ctx.me.id || pointSighted(ctx.me, e, ctx, ctx.now) || ownZoneCovers(ctx, e);
  },
  materialize(_ctx, e) {
    return e;
  },
};

/**
 * SELF-PRIVATE kinds: forwarded ONLY to the ship the event names — dmg
 * (victim), pt (earner), bn (the boon a spend FITTED — Story 2.7), heal (a
 * HULL REPAIR press — Eric rulings 2026-08-04; the drone-drop `dp` row left
 * with Story 10.5). Enemy hp, builds, boons,
 * level banks, and repairs all stay hidden by this one gate (levels / boon ids
 * ride ONLY on OwnShip, never on contacts/blips/booms). (Enemy hp: superseded
 * FOR SIGHTED HULLS ONLY by Eric 2026-11-18, epic-12 amendment 2 — a hull
 * within the NAME-TAG reach carries the `hb` health STEP on its contact row
 * (absent beyond it — Eric 2026-11-19), never the hp or a damage amount; wounded smoke `sm` is unchanged.) (The 'upg' row died
 * with the legacy upgrade economy — Story 2.8's wholesale strip.)
 *
 * `spectatorPublic`: dmg alone passes through unfiltered to spectators (they
 * may watch a fight's hp — a dead player has no channel back into the match).
 * pt/bn/heal stay self-private even in UNFOGGED spectator frames: a
 * dead-in-active captain still gets its own level/fit toasts (spending while
 * dead is legal), but no other spectator may learn a living ship's fitted
 * boon, level bank, or that it just repaired. (The 'heal' row LEFT with the
 * REPAIR spend — Story 2.1, Eric ruling 2026-07-24 — and RETURNED with the
 * DAMAGE CONTROL strip, 2026-08-04, on strictly tighter terms: no hp amount,
 * no total, no victim id, nothing derivable about another ship.)
 * `dp` (Story 10.9 — the AIRDROP pickup tell) joins on the pt/bn/heal terms:
 * the collector alone learns what it just picked up; a spectator never does.
 */
function selfPrivateSignal<E extends DamageEvent | PointEvent | BoonFitEvent | HealEvent | DropPickupEvent>(
  kind: E['k'],
  spectatorPublic: boolean,
): SignalSpec<E, E> {
  return {
    eventType: kind,
    visible(ctx, e) {
      if (ctx.mode === 'spectator' && spectatorPublic) return true;
      return e.id === ctx.observerId;
    },
    materialize(_ctx, e) {
      return e;
    },
  };
}

/**
 * SHOOTER-PRIVATE kinds (Story 4.3) — the selfPrivateSignal idiom applied to
 * the gunnery events `sp`/`hc`, whose `id` names the SHOOTER rather than a
 * victim/earner. A separate factory (not a widening of selfPrivateSignal's
 * union) so the dmg/pt/bn gate keeps its exact historical type. Both rows are
 * spectator-public, exactly like `dmg` (a dead player may watch the gunnery
 * conversation; there is no channel back into the match).
 */
function shooterPrivateSignal<E extends SplashEvent | HitCallEvent>(kind: E['k']): SignalSpec<E, E> {
  return {
    eventType: kind,
    visible(ctx, e) {
      if (ctx.mode === 'spectator') return true; // spectator-public, the dmg precedent
      return e.id === ctx.observerId;
    },
    materialize(_ctx, e) {
      return e; // world-emitted key order (k,id,x,y) forwarded verbatim
    },
  };
}

/**
 * `sp` — FALL OF SHOT (Story 4.3, amendment 16): the shooter's own shell
 * terminated without resolving any victim; a splash at the true impact point,
 * for the shooter ALONE, at any range and through any fog. A DECLARED
 * exception to the master perception invariant: it references a point outside
 * the observer's sight ∪ paints, justified because the point is one the
 * shooter authored (their own click / their own shell's flight) — the burst
 * row's owner rationale, extended to misses. Self-private + spectator-public:
 * exactly the `dmg` row's shape. GUN-FAMILY ONLY at the emission site (wire
 * kind 'shell'): torpedoes and mines never produce one (World.emitSplash).
 */
const fallOfShotSignal = shooterPrivateSignal<SplashEvent>('sp');

/**
 * `hc` — HIT CALL (Story 4.3, amendments 17/18): something the shooter fired
 * or laid CONNECTED — position only, never a victim id or any severity
 * channel. A DECLARED exception to the master perception invariant AND a
 * knowing supersession of the boom row's owner anti-leak rule for the
 * owner-hit case ONLY (see the boom row's amended comment): leaking
 * "something of yours connected out there" to its owner is now the intended
 * feature (it was ratified to keep the decoy disambiguation oracle alive; the
 * decoy is deleted since Story 7-5 wave 2 and the row is unchanged).
 * Self-private + spectator-public: exactly the `dmg` row's shape. ALL
 * ORDNANCE at the emission sites: gun, broadside — one `hc` PER SHELL of a
 * barrage (R2.5) — star shells, torpedo, mines.
 */
const hitCallSignal = shooterPrivateSignal<HitCallEvent>('hc');

/**
 * `mz` — MUZZLE FLASH (Story 4.3, amendments 15/19/20): a gun-family weapon
 * fired at this point. A DECLARED exception to the master perception
 * invariant with its own NEW spatial rule: visible iff
 * dist(observer, flash) ≤ the muzzle-flash halo (`muzzleFlashReach` —
 * `CONFIG.vision.muzzleFlash`, its own fact since Story 11.2, R18; the
 * CONSTANT, deliberately NOT the observer's own sightOf: a flash is a light
 * source, not an illuminated object, so no sight reduction — the FLASH SHELLS
 * dazzle, while it existed (Story 8.17 – 9.4) — changes how far it carries,
 * and intel boons do not widen it) ∧
 * SIGHT clear (island LOS — the standing 2026-08-02 ruling: islands block
 * EVERY sensor at ALL ranges). Deliberately NO ownZoneCovers term — a star-shell
 * zone does not help you see a flash you are too far away from. materialize
 * returns the bare {k,x,y} for EVERY observer — shooter and spectators
 * included; there is no privileged view of this row and no identity of any
 * kind on it (amendment 19: the flash must create a question, not answer
 * one).
 */
const muzzleFlashSignal: SignalSpec<MuzzleEvent, MuzzleEvent> = {
  eventType: 'mz',
  visible(ctx, e) {
    if (ctx.mode === 'spectator') return true;
    const me = ctx.me;
    // The muzzle-flash halo (its own fact since Story 11.2),
    // rain-gated (Story 9.10, amendment 167: the flash is hidden by weather
    // like every eye reach — the halo is a sight reach, not a radar one).
    return eyeHolds(ctx, me, e, muzzleFlashReach());
  },
  materialize(_ctx, e) {
    // ALWAYS a fresh bare object (the burst-row discipline): the wire shape is
    // {k,x,y} for every observer — no id can ever ride along by accident.
    return { k: 'mz', x: e.x, y: e.y };
  },
};

/**
 * `sm` — WOUNDED SMOKE (Story 4.4, amendments 40-50): a hull below a damage
 * band is smoking at this point, this hard. The FIFTH declared exception to
 * the master perception invariant (after 4.3's sp/hc/mz and PV 23's public
 * sunk register), with its own independently-reimplemented oracle in
 * perception.test.ts. Visible iff dist(observer, puff) ≤
 * CONFIG.vision.muzzleFlash — the mz row's CONSTANT halo reused verbatim
 * (amendment 42: no fourth vision constant), deliberately NOT the observer's
 * own sightOf and NOT the boon-widened stats.sightRange: smoke
 * reach must be identical for every observer, or the plume would carry
 * per-observer build/state information — ∧ SIGHT clear (amendment 44:
 * islands block EVERY sensor at ALL ranges). Deliberately NO ownZoneCovers
 * term, exactly like mz: a star-shell zone does not help you see a plume you
 * are too far away from. materialize returns a fresh bare {k,x,y,tier} for
 * EVERY observer — the smoking ship's own captain (amendment 46: own smoke
 * rides this row with no special case) and spectators included; no ship id,
 * hue, class, hp, or fraction may ever ride it (amendment 45: no correlation
 * handle of any kind exists on this row, so per-source capping is impossible
 * by construction).
 */
const woundedSmokeSignal: SignalSpec<SmokeEvent, SmokeEvent> = {
  eventType: 'sm',
  visible(ctx, e) {
    if (ctx.mode === 'spectator') return true;
    const me = ctx.me;
    // The muzzle-flash halo, reused verbatim (its own fact since Story 11.2),
    // rain-gated (Story 9.10, amendment 167: smoke is hidden by weather like
    // the flash; zone circles, the foghorn and the storm never are).
    return eyeHolds(ctx, me, e, muzzleFlashReach());
  },
  materialize(_ctx, e) {
    // ALWAYS a fresh bare object (the mz/burst-row discipline): the wire shape
    // is {k,x,y,tier} for every observer — no id can ever ride along by
    // accident, and no observer gets a privileged view.
    return { k: 'sm', x: e.x, y: e.y, tier: e.tier };
  },
};

/** The world-emitted foghorn SUBJECT (Story 4.5): World.consumeHonk always
 *  stamps the honker's true position and id onto the internal event —
 *  server-private inputs the row consumes and NEVER forwards (see the row). */
type FoghornSubject = FoghornEvent & { x: number; y: number; id: string };

/** The twelve-band wire domain (Story 9.8, ruling 129 — FoghornEvent.v;
 *  eight bands since Story 4.9 before it). */
type FoghornBand = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

/** The band count: twelve equal bands of the LISTENER'S radar reach (Story
 *  9.8, ruling 129). The foghorn keeps the radar reach in Story 11.2 (R18:
 *  "foghorn = radar reach, today's rule"), so the bands simply got longer. */
const HORN_BANDS = 12;
/** The plateau floor: bands 1..4 share one gain (the client's lookup). The
 *  first third of the radar reach — it was also the sight radius on the
 *  ladder retired 2026-11-12 (Story 11.2); the horn never read sight. */
const HORN_PLATEAU = 4;
/** The island muffle's demotion, in bands (ruling 129: +3). */
const HORN_MUFFLE = 3;

/**
 * The fogged listener's VOLUME BAND for a honk, or null = inaudible (Story
 * 9.8, ruling 129 — twelve bands, the proportional re-read of Story 4.9's
 * eight / amendment 122) — THE one band resolver: visible() and materialize()
 * both call this, so the gate and the wire can never drift. The band is which
 * of twelve equal bands of the LISTENER'S own INTEL RANGE (`stats.radarRange`
 * — never sight-scaled) the honker sits in: `band = ceil(12 × d / intel
 * range)`, d == 0 resolving to band 1, boundaries inclusive (bands 1-4 are
 * full volume and band 12 ends at the radar rim, 50%; gain is a CLIENT-side
 * lookup, never on the wire). Beyond band 12: inaudible, no event at all.
 * (Until Story 11.2 band 4 also ended at the sight radius; sight is its own
 * fact now and the horn, which never read it, is unchanged.)
 *
 * Every band is anchored on intel range, which no sight reduction touches, so
 * "a dazzle cannot deafen" holds BY CONSTRUCTION (amendment 53's clamps are
 * retired, their purpose satisfied structurally).
 *
 * THE PLATEAU FLOOR — `Math.max(band, 4)` ON THE RAW BAND, BEFORE THE MUFFLE
 * (review fix, anti-cheat). Bands 1-4 are INDISTINGUISHABLE in every honest
 * surface (the same client gain and the same chevron weight), so sending
 * WHICH of them a honker sits in would hand a MODIFIED client extra range
 * resolution inside the full-volume plateau with NO honest consumer — precisely the
 * disclosure amendment 51 bounds (BEARING AND VOLUME TIER ONLY). The wire
 * carries the band floor-clamped to the COARSEST value that reproduces the
 * ratified gain curve exactly.
 *
 * ISLANDS MUFFLE, NEVER BLOCK (amendment 54, preserved in meaning; the test
 * is the sightClear predicate, so the horn is neither more nor less blind than
 * every other optical sensor): after the FLOORED band resolves, a failed
 * sightClear() demotes ONCE to `max(5, floored + 3)` (ruling 129 — the old +2
 * of eight bands re-read onto twelve), so a blocked honk at the plateau's edge
 * lands at band 7 and bands 10-12 lose the honk entirely. Exactly ONE losClear
 * call and ONE set of bounds. `max(5, …)` keeps "a rock ALWAYS costs the
 * honker reach" true at the floor itself.
 *
 * THE FLOOR RUNS FIRST *BECAUSE* THE MUFFLE WOULD OTHERWISE LEAK IT (review
 * fix): flooring the EMITTED value instead would resolve a blocked raw band
 * 1-3 differently from a blocked raw band 4, so an observer who knows an
 * island intervenes would recover exactly the plateau bit the floor exists to
 * suppress. Flooring first collapses the whole plateau to one blocked answer.
 *
 * FAIL CLOSED ON A DEGENERATE INTEL RANGE (review fix). A band exists only for
 * a POSITIVE FINITE radarRange and a finite d. `radarRange` is checked FIRST,
 * before the `d === 0` short-circuit (which takes band 1 without reading the
 * range); the band's own domain test then runs on the RAW band, before the
 * floor, as an explicit `Number.isInteger` + bounds test (`NaN > 12` is FALSE).
 * Unreachable from an honest server today; that is why it returns null rather
 * than throwing.
 */
function hornBandFor(me: ShipRecord, subject: FoghornSubject, islands: readonly Island[]): FoghornBand | null {
  const intel = me.stats.radarRange;
  if (!Number.isFinite(intel) || intel <= 0) return null; // before the d === 0 branch, which never reads it
  const d = Math.hypot(subject.x - me.state.x, subject.y - me.state.y);
  const band = d === 0 ? 1 : Math.ceil((HORN_BANDS * d) / intel);
  if (!Number.isInteger(band) || band < 1 || band > HORN_BANDS) return null;
  const floored = Math.max(band, HORN_PLATEAU); // the plateau floor, on the RAW band
  const emitted = sightClear(me, subject, islands)
    ? floored
    : Math.max(HORN_PLATEAU + 1, floored + HORN_MUFFLE); // one step, applied once (amendment 54, ruling 129)
  return emitted > HORN_BANDS ? null : (emitted as FoghornBand);
}

/**
 * `fh` — THE FOGHORN (Story 4.5, amendments 51-58): a captain chose to sound
 * their horn. The SIXTH declared exception to the master perception
 * invariant (after 4.3's sp/hc/mz, PV 23's public sunk register, and 4.4's
 * sm), with its own independently-reimplemented oracle in perception.test.ts.
 * Three observer shapes, each a FRESH object literal (the mz discipline —
 * materialize NEVER forwards or spreads the subject, so the server-private
 * x/y/id can never ride along by accident):
 *   honker    → {k,h,self:true} — their own horn back, no distance/LOS test,
 *               checked FIRST in both gates (before any spectator or me math);
 *   spectator → {k,h,x,y} — the omniscient path (the client aims the chevron
 *               from its own camera); short-circuits BEFORE any ctx.me read,
 *               since a record-less spectator has me === undefined;
 *   fogged    → {k,h,b,v} — bearing (wrapPositive [0, 2π)) + volume BAND
 *               (1..12, Story 9.8 ruling 129) from hornBandFor above. NO x, NO y, NO ship
 *               id, and no correlation handle of any kind (amendment 45's
 *               rule verbatim): a honk is a bearing the honker chose to give
 *               away, and nothing more.
 * `h` is the horn variant — the row's ONLY identity-adjacent field, a knowing
 * narrow break with mz/sm's neutral-signal rule (amendment 52: a distinctive
 * purchased horn being recognizable at the radar rim is the point of buying one).
 */
const foghornSignal: SignalSpec<FoghornSubject, FoghornEvent> = {
  eventType: 'fh',
  visible(ctx, e) {
    if (e.id === ctx.observerId) return true; // the honker always hears their own horn
    if (ctx.mode === 'spectator') return true; // before any ctx.me math (me may be undefined)
    return hornBandFor(ctx.me, e, ctx.islands) !== null;
  },
  materialize(ctx, e) {
    if (e.id === ctx.observerId) return { k: 'fh', h: e.h, self: true };
    if (ctx.mode === 'spectator') return { k: 'fh', h: e.h, x: e.x, y: e.y };
    // visible() passed, so the band is non-null — the ONE shared resolver
    // guarantees the gate and this payload agree.
    const v = hornBandFor(ctx.me, e, ctx.islands) as FoghornBand;
    return { k: 'fh', h: e.h, b: wrapPositive(bearing(ctx.me.state, e)), v };
  },
};

// ---------------------------------------------------------------------------
// The registry: every spatial signal channel, one row each.
// ---------------------------------------------------------------------------

/** Freeze the registry AND every row inside it. A shallow Object.freeze on the
 *  map alone would leave the rows mutable (a counter-intel slot could be
 *  monkey-patched onto a row at runtime); this freezes each row too. Generic
 *  over the map type so the precise per-key row types survive
 *  (SIGNAL_REGISTRY.contact stays SignalSpec<ShipRecord, Contact>). */
const deepFreezeRows = <T extends object>(rows: T): Readonly<T> => {
  for (const key of Object.keys(rows) as (keyof T)[]) Object.freeze(rows[key]);
  return Object.freeze(rows);
};

/**
 * String-keyed registry of every signal channel — the 19 GameEvent kinds plus
 * the `contact`/`mine`/`drop`/`litzone`/`burnzone`/`foulzone`/`cloud`
 * pseudo-types.
 * perception.ts dispatches world events by `e.k` (an emitted kind with no row
 * is a hard fail-closed drop) and drives the contact/blip/ballistic/mine/drop/
 * litzone/burnzone/foulzone scans through their rows. Deep-frozen: the map AND every row are frozen —
 * rows are added at authoring time only, each with its required invariant
 * test case.
 */
export const SIGNAL_REGISTRY = deepFreezeRows({
  contact: contactSignal,
  mine: mineSignal,
  // Story 10.9: the AIRDROP's sight channel — the mine gate minus the owner
  // clause (a crate has no owner), `{id,x,y,c}`; its radar paint rides the
  // `blip` row as a second subject type (`dropPaint`), never this row.
  drop: dropSignal,
  litzone: litZoneSignal,
  // Story 8.17: the PHOSPHOR burning zone's contact-like frame channel, on
  // the lit zone's gate byte-for-byte (amendment 135(f)). A circle only —
  // nothing is revealed through it.
  burnzone: burnZoneSignal,
  // Story 9.4: the FOULING SHELL foul zone's contact-like frame channel, on
  // the burn zone's gate byte-for-byte (amendment 63). A circle only —
  // nothing is revealed through it; the slow rides the victim's own `you`.
  foulzone: foulZoneSignal,
  // Story 9.3 (8.18's `smoke` seat): the MULTI-SPECTRAL COUNTERMEASURE
  // cloud's contact-like frame channel (owner always / spectators / its
  // spray disc SIGHTED — through the rain alone — or RADAR-DETECTED). This
  // row is only how the cloud itself reaches the client; its occlusion of
  // sight (Story 11.6) is inside the weather gate.
  cloud: cloudSignal,
  // RAIN HAS NO ROW (Story 9.10; Story 11.6) — the field is public weather
  // (welcome seed + the zone clock) and its hiding is the optical-depth gate
  // inside every sight site above (eyeHolds / hullHeld). Nothing per-observer
  // about rain rides a frame.
  blip: blipSignal,
  shell: ballisticSignal('shell'),
  torp: ballisticSignal('torp'),
  torpU: torpedoUpdateSignal, // Story 2.8: the homing-track update (scan-driven, like shell/torp)
  boom: boomSignal,
  burst: burstSignal,
  sunk: sunkSignal,
  spawn: spawnSignal,
  dmg: selfPrivateSignal<DamageEvent>('dmg', true),
  pt: selfPrivateSignal<PointEvent>('pt', false),
  bn: selfPrivateSignal<BoonFitEvent>('bn', false),
  // DAMAGE CONTROL (Eric rulings 2026-08-04): the repair press's own toast.
  // spectatorPublic FALSE — the pt/bn terms, deliberately NOT dmg's: a heal is
  // an economy act, and "that hull just repaired" must never reach anyone but
  // the hull that spent the level (the spec's no-observer-visible-cue rule).
  heal: selfPrivateSignal<HealEvent>('heal', false),
  // Story 10.9 (epic-10 amendment 18): the AIRDROP pickup tell — the
  // collector's own `{k,id,t,g}` receipt, on the pt/bn/heal terms. The world
  // emits it once per pickup; this row forwards it to the collector ALONE
  // (never a spectator — what a living hull just gained is its own business,
  // and nothing about the pickup reaches anyone else: no event, no paint).
  dp: selfPrivateSignal<DropPickupEvent>('dp', false),
  // Story 4.3 (amendments 15-20): the gunnery conversation — three declared
  // fog exceptions, each with its stated rationale on its row above.
  sp: fallOfShotSignal,
  hc: hitCallSignal,
  mz: muzzleFlashSignal,
  // Story 4.4 (amendments 40-50): wounded smoke — the fifth declared fog
  // exception, anonymous by construction (see the row above).
  sm: woundedSmokeSignal,
  // Story 4.5 (amendments 51-58): the foghorn — the sixth declared fog
  // exception and the first partial LOS carve-out (islands muffle one step —
  // max(5, floored band + 3) over the twelve bands, Story 9.8 ruling 129).
  fh: foghornSignal,
  // Story 4.12 (amendments 194-196/200): radar wakes — disturbed water gated
  // per SEGMENT on the blipGate clause order with no inner bound (amendment
  // 210), in the `return` grammar only (P1); NOT a
  // declared fog exception (see the row above). Identity-free by construction.
  wk: wakeSignal,
});

/**
 * COMPILE-TIME EXHAUSTIVENESS (zero runtime cost — types are fully erased):
 * adding a new GameEvent kind in shared/src/types.ts without a matching
 * registry row makes `MissingEventRows` a non-`never` type, which then fails the
 * `AssertNever` constraint and breaks `tsc`. The registry MAY hold extra keys
 * (the contact/mine pseudo-rows); it may never OMIT a GameEvent kind.
 */
type MissingEventRows = Exclude<GameEvent['k'], keyof typeof SIGNAL_REGISTRY>;
type AssertNever<T extends never> = T;
// Exported only so it counts as "used" — nothing imports it; its sole purpose
// is that `tsc` evaluates the AssertNever constraint on MissingEventRows here.
export type RegistryCoversEveryGameEventKind = AssertNever<MissingEventRows>;

/**
 * Row lookup for WORLD-EVENT dispatch (perception.forwardedEvents). Resolves
 * ONLY the 19 GameEvent-kind rows. It excludes the contact/mine/drop/litzone
 * pseudo-rows so a fabricated `k:'mine'` (or `k:'litzone'`) world
 * event can never materialize (restoring the old dispatcher's
 * `default: return null` guarantee), and uses an OWN-property lookup
 * (Object.hasOwn) so an inherited prototype key ('constructor', 'toString')
 * resolves to undefined, not a Function. Any unresolved kind fails closed:
 * the caller drops the event (nothing spatial leaves the server outside a
 * registry row).
 */
const PSEUDO_ROWS: ReadonlySet<string> = new Set(['contact', 'mine', 'drop', 'litzone', 'burnzone', 'foulzone', 'cloud']);

export function signalFor(kind: string): SignalSpec | undefined {
  // Pseudo-rows never dispatch from world events ('burnzone' joined in
  // Story 8.17, 'smoke' in
  // Story 8.18 and its successor 'cloud' in Story 9.3, 'foulzone' in
  // Story 9.4, and 'drop' in Story 10.9, all on the same rule — a fabricated
  // k:'drop' world event must never materialize a DropView; the drop's
  // sight channel is scan-driven over World.drops only).
  if (PSEUDO_ROWS.has(kind)) return undefined;
  if (!Object.hasOwn(SIGNAL_REGISTRY, kind)) return undefined; // own-property only
  return (SIGNAL_REGISTRY as Partial<Record<string, SignalSpec>>)[kind];
}
