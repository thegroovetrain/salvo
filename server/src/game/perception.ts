// Per-observer visibility — the fog-of-war core and the anti-cheat boundary.
// One pure pass per observer computes everything that observer may know this
// tick. observe() has exactly one caller — frames.ts (per-client frames) —
// and its bot form observeBot() exactly one too: world.ts's per-bot observe
// thunks (Story 6.4: combat bots see through the same fog as any client; the
// bot form asks the same rows, some of them on demand — see `CrateQuery`) —
// so nothing spatial can leave the server, to a socket or to an AI brain,
// without going through this file's rows. The invariant
// is unit-tested property-style
// in __tests__/perception.test.ts: no contact or event in any frame may
// reference anything outside sight ∪ (this-tick radar paints) — beyond the
// SIX DECLARED per-row exceptions (self-directed events, owner-authored
// points, Story 4.3's sp/hc/mz gunnery rows, Story 4.4's anonymous `sm`
// wounded smoke, and Story 4.5's bearing-only `fh` foghorn), each codified
// by its own independently-reimplemented oracle in that suite. "Sight"
// itself is RAIN-GATED (Story 9.10's fog toll, re-cut as the storm-eye rain
// by Story 11.6 — Eric 2026-11-14): a ray is seen while the optical depth of
// the rain along it (the world's `fogSightAdmits`, the shared field's
// density, walked) stays at most T, inside its unchanged range cap — no
// own-bank exemption — and a HULL is held while ANY point of its sight grid
// passes (`fogHullAdmits`). A hull inside the bubble that rain hides is no
// contact — but RADAR HAS NO INNER EDGE (amendment 210, Eric 2026-10-21): the
// server returns the entire sweep, so that hull still paints as a blip, and
// a sighted hull is a contact AND a blip. RAIN IS A GATE, NEVER A CHANNEL:
// the field is public weather both sides derive from the welcome seed, the
// zone clock and the revealed rings, so nothing per-observer about rain rides
// a frame.
//
// ONE HULL TIER (Eric 2026-11-15 — Story 11.2's anonymous plain hull and its
// `pc` channel are REMOVED): a hull is a full `Contact` out to the
// observer's HULL sight, crisp to its class-and-name sight and fading beyond
// it — a distance haze joins the rain and the smoke in the hull gate's one
// optical depth — and a CRATE is seen by that same hull rule (2026-11-20,
// epic-12 amendment 10). Explosions, shells, torpedoes and mines each
// ride their own named eye reach (signals.ts); every identity-bearing EVENT
// field (the boom's victim id, `sunk.seen`, the spawn row) stays on the
// class-and-name reach.
//
// THE RULES LIVE IN THE SIGNAL REGISTRY (signals.ts): every signal channel —
// the 19 GameEvent kinds plus the contact/mine/drop/litzone/burnzone/foulzone/cloud
// frame channels —
// is one declarative SignalSpec row (visible + materialize),
// and observe()/observeSpectator() below are the ONLY callers of row logic.
// Adding a signal means adding a row (plus its invariant test case), never
// editing a dispatcher here: the loops below contain no per-kind branching
// outside registry dispatch.
//
// ORDER IS SACRED (byte-identity on the wire): world-emitted events are
// dispatched in world-emission order (never bucketed or re-sorted by type),
// then per-observer ballistic reveals, then homing-track updates (torpU,
// Story 2.8), then radar blips. The blip SUBSEQUENCE
// alone is sorted by PUBLIC payload only — (x, y, t, id), fields the observer
// receives anyway. It was introduced (Story 1.8/FR10) because decoy
// counter-intel paints merged into the same subsequence and source order would
// have de-anonymized them; that decoy is DELETED (Story 7-5 wave 2) and the
// sort is DELIBERATELY KEPT — a payload-only order can never leak.
// Contacts, mines and lit zones keep their Map-insertion iteration order in
// their own frame channels.
//
// OBSERVER MODEL: an observer with a ship record observes from its position,
// alive or sunk — a fresh wreck keeps seeing its surroundings for the 3s
// respawn delay (waiting-phase deaths). A client with no ship at all sees
// nothing (fail-closed). SPECTATORS (dead-in-active or anyone once the match
// is finished — gated by frames.ts on the match phase, never here) get the
// separate observeSpectator() view: unfogged, since a dead player has no
// channel back into the match. observe() itself never relaxes fog.

import { eachWakeSegment, type BallisticEvent, type BlipEvent, type BurnZoneView, type Contact, type DropState, type DropView, type FoulZoneView, type GameEvent, type LitZoneView, type MineView, type ShellState, type CloudView, type TorpedoUpdateEvent, type WakeBlipEvent } from '@salvo/shared';
import type { ShipRecord, World } from './world.js';
import { SIGNAL_REGISTRY, ballisticGateOpen, dropPaint, signalFor, sweepMayCrossWake, type FoggedSignalContext, type SignalContext, type WakeSubject } from './signals.js';

/** Everything one observer may know this tick. */
export interface PerceptionView {
  contacts: Contact[];
  events: GameEvent[];
  mines: MineView[];
  litZones: LitZoneView[];
  /** Per-observer PHOSPHOR burning-zone visibility (Story 8.17 — contact-like,
   *  recomputed every tick through the `burnzone` row on the lit zone's gate,
   *  in burst order). A circle only; it reveals nothing. */
  burnZones: BurnZoneView[];
  /** Per-observer FOULING SHELL foul-zone visibility (Story 9.4 — contact-
   *  like, recomputed every tick through the `foulzone` row on the burn
   *  zone's gate, in burst order). A circle only; it reveals nothing and
   *  carries nothing about the slow. */
  foulZones: FoulZoneView[];
  /** Per-observer MULTI-SPECTRAL COUNTERMEASURE cloud visibility (Story 9.3
   *  — contact-like, recomputed every tick through the `cloud` row, in press
   *  order). The cloud's seed alone rides here (`{id,x,y,t0,lifeMs,r0,r1}`).
   *  A cloud delivered here is one the observer HOLDS from this frame on, and
   *  only a held cloud occludes that observer's eye lines (Story 11.6: smoke
   *  occludes sight like rain; `ShipRecord.heldClouds`). */
  clouds: CloudView[];
  /** Per-observer AIRDROP visibility (Story 10.9 — contact-like, recomputed
   *  every tick through the `drop` row: spectator always, else the crate's
   *  centre held by the HULL rule (epic-12 amendment 10) or inside an owned lit zone; in placement order). The
   *  SIGHTED list only, `{id,x,y,c}` — the crate's radar paint is an anonymous
   *  blip in `events`, never here. Bots read this list for the same crates a
   *  human sees (human parity, no wider port). */
  drops: DropView[];
  /** A BOT's view only (`observeBot`): the same sighted crates, asked ON
   *  DEMAND — see `CrateQuery`. Absent on every human and spectator view,
   *  whose `drops` is the whole list, built in the pass. */
  crates?: CrateQuery;
}

/**
 * THE SIGHTED CRATES, ASKED ON DEMAND (a bot's view only). A bot reads a
 * handful of the crates in its reach, so its pass does not walk the island
 * line and the rain to every one of them: it carries this query instead, and
 * each answer is the `drop` row's own — `visible` then `materialize`, the
 * very calls the eager scan makes — asked once per crate per pass, in
 * placement order. What a bot can learn is exactly what the eager list held.
 *
 * ONE PASS ONLY: every answer is taken against the world as it stood when the
 * pass was built. The pass CLOSES before anything can move the world — the
 * bot's own writes through its port (`closeBotPass`, game/botPort.ts), the
 * next `observe` of any kind, the next tick — and a query asked after that
 * THROWS; it never answers from a later world.
 */
export interface CrateQuery {
  /** Every sighted crate whose centre lies within `r` of (`x`, `y`) — rim
   *  inclusive, by squared distance — in placement order: the eager `drops`
   *  list, filtered. */
  near(x: number, y: number, r: number): DropView[];
  /** The sighted crate with this id, or null (not sighted, or no such crate). */
  byId(id: string): DropView | null;
  /** The whole sighted list — the eager `drops`, to the element. */
  all(): DropView[];
}

/** The narrow row context for the FOGGED path (observe() fail-closes before
 *  this when the observer has no ship, so rows always get a real `me`). */
function foggedContext(world: World, me: ShipRecord): SignalContext {
  return {
    mode: 'fogged',
    me,
    observerId: me.id,
    now: world.now,
    islands: world.map.islands,
    // Story 4.11: the blip gate's shadow-march substrate (the raster alone,
    // never the whole GameMap — the narrow-context principle).
    heightRaster: world.map.heightRaster,
    ships: world.ships,
    litZones: world.litZones,
    burnZones: world.burnZones, // Story 8.17: the burnzone channel's subjects (a circle, never a reveal source)
    foulZones: world.foulZones, // Story 9.4: the foulzone channel's subjects (a circle, never a reveal source)
    // Story 9.3: every live COUNTERMEASURE cloud — the cloud channel's
    // subjects and nothing else (what a cloud hides is inside the gates below).
    clouds: world.cloudRecords,
    // THE WEATHER GATES (Story 11.6) — the World's bounded optical-depth gate
    // (rain + the smoke this observer holds) on a ray (`fogSightAdmits`, read by
    // every eyeHolds site) and on a hull's sight grid (`fogHullAdmits`, the
    // `contact` row — with its distance haze), and the rain alone (`fogRainAdmits`, the cloud row's
    // sight arm). Thunks, so the field itself never rides the context.
    // THE SMOKE HALF IS THIS OBSERVER'S HELD CLOUDS ONLY (`me.heldClouds`,
    // Story 11.6 review): a cloud its client was never sent hides nothing
    // from it. `view` runs the cloud scan — the set's one writer — before
    // any row below asks.
    fogAdmits: (ax, ay, bx, by) => world.fogSightAdmits(ax, ay, bx, by, me.heldClouds),
    fogRainAdmits: (ax, ay, bx, by) => world.fogRainAdmits(ax, ay, bx, by),
    fogHullAdmits: (q) => world.fogHullAdmits(q, me.heldClouds),
    // 2026-11-20 (epic-12 amendment 10): the hull gate's one-point form — the `drop` row's (a crate is seen by the hull rule).
    fogHazedAdmits: (ax, ay, bx, by, sightU, hullSightU) => world.fogHazedAdmits(ax, ay, bx, by, sightU, hullSightU, me.heldClouds),
    // Story 11.2 follow-up: the island broadphase index (validated ONCE here,
    // for this whole pass) — the same answers as `islands`, without the work
    // that cannot change them.
    los: world.islandIndex,
    // Story 4.12: the wake scan's subject list (every live ribbon — active,
    // torpedo, and detached water), riding the context like the raster does.
    wakes: world.wakeRibbons,
    // The pseudonym resolver (radar realism cycle), threaded from the World.
    pseudonymOf: (id: string) => world.pseudonymFor(id),
    // Story 11.2 review gate (F1): the room-private salt of one radar paint.
    paintSaltOf: world.paintSaltFor, // the World's one stable function (the mask memos key on it)
  };
}

/** The narrow row context for the UNFOGGED spectator path (`me` may be
 *  undefined — a record-less spectator keeps no ballistic reveal memory). */
function spectatorContext(world: World, observerId: string): SignalContext {
  return {
    mode: 'spectator',
    me: world.ships.get(observerId),
    observerId,
    now: world.now,
    islands: world.map.islands,
    // Inert on this path (spectators get live contacts, never blips) — rides
    // every context uniformly so the context stays one shape.
    heightRaster: world.map.heightRaster,
    ships: world.ships,
    litZones: world.litZones,
    burnZones: world.burnZones, // Story 8.17: spectators see every burning zone
    foulZones: world.foulZones, // Story 9.4: spectators see every foul zone
    // Story 9.3: the cloud channel's subjects (spectators see every cloud).
    clouds: world.cloudRecords,
    // The rain gate thunks — INERT on this path (the spectator rows never
    // call a sight site); ride uniformly so the context stays one shape.
    fogAdmits: (ax, ay, bx, by) => world.fogSightAdmits(ax, ay, bx, by),
    fogRainAdmits: (ax, ay, bx, by) => world.fogRainAdmits(ax, ay, bx, by),
    fogHullAdmits: (q) => world.fogHullAdmits(q),
    fogHazedAdmits: (ax, ay, bx, by, sightU, hullSightU) => world.fogHazedAdmits(ax, ay, bx, by, sightU, hullSightU),
    // Inert on this path too (spectators have no radar, so no wake events) —
    // rides uniformly so the context stays one shape.
    wakes: world.wakeRibbons,
    // Inert on this path (spectators get live contacts, never blips) — rides
    // uniformly so the context stays one shape.
    pseudonymOf: (id: string) => world.pseudonymFor(id),
    // INERT on this path (spectators have no radar); rides uniformly.
    paintSaltOf: world.paintSaltFor, // the World's one stable function (the mask memos key on it)
  };
}

/**
 * The shared single pass over ships: one loop decides both tiers per
 * observer/target pair (the historical pairScan structure), but the tier
 * predicates and wire shapes live entirely in the contact/blip rows. The two
 * tiers are tested INDEPENDENTLY (amendment 210): a sighted hull the beam
 * crosses this tick is both a contact and a blip; a hull fog or an island
 * hides from the eye may still blip. (HISTORY: until amendment 210 the blip
 * row was offered only the ships that failed the contact row.)
 */
function shipScan(world: World, ctx: SignalContext): { contacts: Contact[]; blips: BlipEvent[] } {
  const contacts: Contact[] = [];
  const blips: BlipEvent[] = [];
  const contactRow = SIGNAL_REGISTRY.contact;
  const blipRow = SIGNAL_REGISTRY.blip;
  for (const ship of world.ships.values()) {
    if (contactRow.visible(ctx, ship)) contacts.push(contactRow.materialize(ctx, ship));
    if (blipRow.visible(ctx, ship)) blips.push(blipRow.materialize(ctx, ship));
  }
  return { contacts, blips };
}

/**
 * World-emitted events, dispatched ONE BY ONE in world-emission order to each
 * event's registry row (lookup by `e.k` — never iterate the registry over the
 * event list, which would re-bucket by type). An emitted kind with no row is a
 * hard fail-closed drop.
 */
function forwardedEvents(world: World, ctx: SignalContext, kinds: ReadonlySet<GameEvent['k']> | null): GameEvent[] {
  const out: GameEvent[] = [];
  for (const e of world.tickEvents) {
    if (kinds !== null && !kinds.has(e.k)) continue;
    const row = signalFor(e.k);
    if (!row || !row.visible(ctx, e)) continue;
    // Every event-kind row materializes a GameEvent; the cast recovers the
    // type erased by the string-keyed lookup.
    out.push(row.materialize(ctx, e) as GameEvent);
  }
  return out;
}

/** Per-observer ballistic reveals: every live projectile is offered to its own
 *  kind's row (shell/torp — registry dispatch by `shell.kind`), which owns the
 *  PER-VISIT seenBallistics memory and the reveal-time wire shape.
 *
 *  THE PER-VISIT MARK (Story 8.13, epic-8 amendment 78): a projectile that is
 *  already marked for this observer but FAILS the reveal gate this tick has
 *  LEFT the gate — its mark (and this observer's homing-direction baseline for
 *  it) is cleared here, so a later re-entry is revealed again through the row
 *  with current pos + velocity in the unchanged wire shape. The gate is the
 *  row's own predicate (signals.ballisticGateOpen — ONE boolean, never a
 *  copy), so what the row reveals and what this step clears can never
 *  disagree. A marked projectile still inside the gate stays silent, exactly
 *  as before; the owner's own projectiles are always inside it (owner-always),
 *  so they are marked once at launch and never cleared. Nothing new rides the
 *  wire and the six-exception invariant is untouched: this is a change to the
 *  gate's MEMORY, not a channel. */
function ballisticScan(world: World, ctx: SignalContext): BallisticEvent[] {
  const out: BallisticEvent[] = [];
  // A BOT IS NOT OFFERED SHELLS IN FLIGHT (Eric 2026-11-13, epic-11 amendment
  // 5: "if they never use it then skip it"). No bot code reads a `shell`
  // reveal — bots fold `torp` / `torpU` / `boom` only (ai/torpedoThreat.ts) —
  // and a bot's view is on no wire, so nothing a client receives changes. With
  // Story 11.2's reaches this scan was the largest share of a 16-hull tick.
  // Torpedoes are offered to bots exactly as before.
  const skipShells = ctx.me?.role === 'bot';
  for (const shell of world.shells.values()) {
    if (skipShells && shell.kind === 'shell') continue;
    const row = SIGNAL_REGISTRY[shell.kind];
    if (!row.visible(ctx, shell)) {
      forgetIfExited(ctx, shell);
      continue;
    }
    out.push(row.materialize(ctx, shell));
    // The reveal mark lives HERE, not in materialize (which is a pure
    // wire-shaper). visible() guarantees ctx.me exists (fogged: always;
    // spectator: it fails closed when !me), so mark immediately — same tick and
    // per-projectile order the old mutating materialize used.
    ctx.me?.seenBallistics.add(shell.id);
    // A HOMING torpedo's reveal also records its direction baseline (Story
    // 2.8): the torpU row re-emits to this observer only once the live
    // velocity direction drifts past the threshold from THIS value. A
    // RE-reveal re-sets it, so later drift is measured from the re-reveal
    // velocity the client just received.
    if (shell.homing !== undefined) ctx.me?.torpDirs.set(shell.id, Math.atan2(shell.vy, shell.vx));
  }
  return out;
}

/** The clear half of the per-visit mark: a projectile this observer has
 *  already been sent, now OUTSIDE the reveal gate, is forgotten — mark and
 *  homing baseline together (the pair forgetBallistic drops when the
 *  projectile dies). Asked only for a projectile the row did NOT reveal this
 *  tick, so the only marked-and-silent cases are "still inside" (keep) and
 *  "left" (forget). */
function forgetIfExited(ctx: SignalContext, shell: ShellState): void {
  const me = ctx.me;
  if (me === undefined || !me.seenBallistics.has(shell.id)) return;
  if (ballisticGateOpen(ctx, shell)) return;
  me.seenBallistics.delete(shell.id);
  me.torpDirs.delete(shell.id);
}

/** Per-observer HOMING-track updates (Story 2.8): every live steering torpedo
 *  is offered to the torpU row (already-revealed + currently inside the
 *  torpedo's eye reach, `CONFIG.vision.torpedoSight` since Story 11.2 — + direction drift ≥
 *  threshold; the row owns the rules); an emission advances
 *  this observer's direction baseline HERE (the seenBallistics mark precedent
 *  — materialize stays a pure wire-shaper). The 'exactly-once' ballistic
 *  convention is deliberately relaxed for THIS channel alone: updates re-key
 *  the same projectile id. */
function torpedoUpdateScan(world: World, ctx: SignalContext): TorpedoUpdateEvent[] {
  const out: TorpedoUpdateEvent[] = [];
  const row = SIGNAL_REGISTRY.torpU;
  for (const shell of world.shells.values()) {
    if (shell.homing === undefined) continue;
    if (!row.visible(ctx, shell)) continue;
    out.push(row.materialize(ctx, shell));
    ctx.me?.torpDirs.set(shell.id, Math.atan2(shell.vy, shell.vx));
  }
  return out;
}

/** Per-observer mine visibility — contact-like state (NOT events), recomputed
 *  every tick through the mine row, in Map-insertion (drop) order. */
function mineScan(world: World, ctx: SignalContext): MineView[] {
  const out: MineView[] = [];
  const row = SIGNAL_REGISTRY.mine;
  for (const mine of world.mines.values()) {
    if (row.visible(ctx, mine)) out.push(row.materialize(ctx, mine));
  }
  return out;
}

/** Per-observer AIRDROP visibility (Story 10.9) — contact-like state exactly
 *  like mines, recomputed every tick through the `drop` row (spectator always,
 *  else held by the hull rule — epic-12 amendment 10 — or inside an owned lit zone), in Map-insertion (placement)
 *  order. The crate's radar paint is NOT here — see dropBlipScan. */
function dropScan(world: World, ctx: SignalContext): DropView[] {
  const out: DropView[] = [];
  const row = SIGNAL_REGISTRY.drop;
  for (const drop of world.drops.values()) {
    if (row.visible(ctx, drop)) out.push(row.materialize(ctx, drop));
  }
  return out;
}

/** THE AIRDROPS' RADAR PAINTS (Story 10.9, R3): every crate the observer's
 *  OWN radar gates this tick (`dropPaint` — the `blip` row's four terms, keyed
 *  on the drop's id) becomes one anonymous disc-rect blip. FOGGED path only
 *  (the caller passes a fogged context; spectators have live `drops`, never
 *  blips). The result is merged into the ship blips BEFORE the payload-only
 *  sort, so the blip subsequence carries no hull-vs-crate source order. */
function dropBlipScan(world: World, ctx: FoggedSignalContext): BlipEvent[] {
  const out: BlipEvent[] = [];
  for (const drop of world.drops.values()) {
    const paint = dropPaint(ctx, drop);
    if (paint !== null) out.push(paint);
  }
  return out;
}

/** Per-observer lit-zone visibility (Story 1.7) — contact-like state exactly
 *  like mines, recomputed every tick through the litzone row, in Map-insertion
 *  (burst) order. Only the radar-gated circle rides here; the firer's
 *  truesight parity inside a zone flows through the contact/mine/ballistic
 *  rows (signals.ownZoneCovers). */
function litZoneScan(world: World, ctx: SignalContext): LitZoneView[] {
  const out: LitZoneView[] = [];
  const row = SIGNAL_REGISTRY.litzone;
  for (const zone of world.litZones.values()) {
    if (row.visible(ctx, zone)) out.push(row.materialize(ctx, zone));
  }
  return out;
}

/** Per-observer BURNING-ZONE visibility (Story 8.17) — contact-like state
 *  exactly like lit zones, recomputed every tick through the burnzone row (the
 *  lit zone's gate), in Map-insertion (burst) order. ONLY the circle rides
 *  here; nothing inside a burning zone is revealed by it — no reveal source
 *  reads `world.burnZones` (amendment 131). */
function burnZoneScan(world: World, ctx: SignalContext): BurnZoneView[] {
  const out: BurnZoneView[] = [];
  const row = SIGNAL_REGISTRY.burnzone;
  for (const zone of world.burnZones.values()) {
    if (row.visible(ctx, zone)) out.push(row.materialize(ctx, zone));
  }
  return out;
}

/** Per-observer FOUL-ZONE visibility (Story 9.4) — contact-like state
 *  exactly like burn zones, recomputed every tick through the foulzone row
 *  (the burn zone's gate), in Map-insertion (burst) order. ONLY the circle
 *  rides here; nothing inside a foul zone is revealed by it — no reveal
 *  source reads `world.foulZones` (amendment 63). */
function foulZoneScan(world: World, ctx: SignalContext): FoulZoneView[] {
  const out: FoulZoneView[] = [];
  const row = SIGNAL_REGISTRY.foulzone;
  for (const zone of world.foulZones.values()) {
    if (row.visible(ctx, zone)) out.push(row.materialize(ctx, zone));
  }
  return out;
}

/**
 * Per-observer COUNTERMEASURE cloud visibility (Story 9.3) — contact-like
 * state exactly like mines, recomputed every tick through the cloud row, in
 * Map-insertion (press) order. ONLY the seed rides here.
 *
 * THE ONE WRITER OF THE OBSERVER'S HELD CLOUDS (Story 11.6 review —
 * `ShipRecord.heldClouds`): on the fogged path every cloud this pass
 * delivers is marked held, and a cloud occludes this observer's eye lines
 * only while held (the client charges exactly the clouds it was sent, from
 * the frame that carries them until they die). `view` therefore runs this
 * scan FIRST, before any eye row: a cloud first delivered in this frame
 * already occludes in this frame — the client has it when it draws this
 * frame — and a cloud never delivered occludes nothing. The row's own gate
 * never reads smoke (`eyeHoldsThroughRain`), so the order is not circular.
 * A spectator pass holds nothing (it is unfogged).
 */
function cloudScan(world: World, ctx: SignalContext): CloudView[] {
  const out: CloudView[] = [];
  const row = SIGNAL_REGISTRY.cloud;
  const held = ctx.mode === 'fogged' ? ctx.me.heldClouds : undefined;
  for (const cloud of world.clouds.values()) {
    if (!row.visible(ctx, cloud)) continue;
    out.push(row.materialize(ctx, cloud));
    held?.add(cloud.id);
  }
  return out;
}

/** Reused wake-subject scratch for the wake scan (the SEG_SCRATCH pattern):
 *  filled per segment, consumed synchronously by the row's visible()/
 *  materialize() — the materialized wire object is always fresh. */
const WAKE_SUBJECT: WakeSubject = { x: 0, y: 0, ax: 0, ay: 0, bx: 0, by: 0, bucket: 0, widthU: 0 };

/**
 * Per-observer wake disclosure (Story 4.12): every live ribbon — a ship's
 * active track, a running torpedo's, or detached water still ageing out — is
 * walked segment by segment through the `wk` row, which gates each segment at
 * its midpoint on the blipGate clause order — range (no inner bound since
 * amendment 210), sweep, shadow march (see the row and
 * signals.wakeGate) — in the `return` grammar only (P1). THE THIRD SCAN beside
 * shipScan (which iterates ships ONLY, by construction) and ballisticScan —
 * wake is water, not a ship, so it gets its own subject list (ctx.wakes).
 * The ribbon-level broadphase (sweepMayCrossWake — bounding circle + bearing
 * span, conservative only) runs before the per-segment loop so cost scales
 * with what the beam crossed rather than with track length. Spectators get
 * none (no radar — the blip rule; the row also fails closed on mode).
 * NO SELF-EXCLUSION (Eric 2026-10-21, on the gate patch that skipped the
 * observer's own hull ribbon: "I want ALL radar returns"): the observer's own
 * water paints like any other return and the client's proximity dim mutes it.
 */
function wakeScan(ctx: SignalContext): WakeBlipEvent[] {
  const out: WakeBlipEvent[] = [];
  if (ctx.mode !== 'fogged') return out;
  const row = SIGNAL_REGISTRY.wk;
  for (const ribbon of ctx.wakes) {
    if (!sweepMayCrossWake(ctx.me, ribbon)) continue;
    eachWakeSegment(ribbon, ctx.now, (seg) => {
      const s = WAKE_SUBJECT;
      s.x = seg.mx;
      s.y = seg.my;
      s.ax = seg.ax;
      s.ay = seg.ay;
      s.bx = seg.bx;
      s.by = seg.by;
      s.bucket = seg.bucket;
      s.widthU = ribbon.widthU;
      if (row.visible(ctx, s)) out.push(row.materialize(ctx, s));
    });
  }
  return out;
}

/** The wake-subsequence order (Story 4.12 — the blipOrder discipline): a
 *  total order over PUBLIC payload only (gx, gy, t, a, w, h, mask words), so
 *  a frame's wake ordering carries ZERO source information. Scan order is
 *  ribbon-store order — emitting it raw would GROUP segments by source, and
 *  array-position clustering is exactly the hull↔wake linkage amendment 194
 *  forbids the wire to carry. */
function wakeOrder(a: WakeBlipEvent, b: WakeBlipEvent): number {
  if (a.gx !== b.gx) return a.gx - b.gx;
  if (a.gy !== b.gy) return a.gy - b.gy;
  if (a.t !== b.t) return a.t - b.t;
  if (a.a !== b.a) return a.a - b.a;
  if (a.w !== b.w) return a.w - b.w;
  if (a.h !== b.h) return a.h - b.h;
  if (a.bits.length !== b.bits.length) return a.bits.length - b.bits.length;
  for (let i = 0; i < a.bits.length; i++) {
    if (a.bits[i] !== b.bits[i]) return a.bits[i] - b.bits[i];
  }
  return 0;
}

/**
 * The blip-subsequence order (FR10 anti-tell): a total order over PUBLIC
 * payload fields only, so a frame's blip ordering is a pure function of what
 * the observer receives and carries ZERO source information. It was built
 * against the decoy's counter-intel paints (deleted in Story 7-5 wave 2) and
 * is kept for the same reason it worked: a payload-only order leaks nothing,
 * whatever mix of subjects merges into the subsequence.
 *
 * The cycle-63 `return` shape carries NO id (amendment 152), so its key is
 * the full public payload: (gx, gy, t, w, h, then the mask words
 * lexicographically) — total up to byte-identical payloads, and two
 * byte-identical payloads carry no order information to leak.
 */
function blipOrder(a: BlipEvent, b: BlipEvent): number {
  if (a.gx !== b.gx) return a.gx - b.gx;
  if (a.gy !== b.gy) return a.gy - b.gy;
  if (a.t !== b.t) return a.t - b.t;
  if (a.w !== b.w) return a.w - b.w;
  if (a.h !== b.h) return a.h - b.h;
  return maskBitsOrder(a.bits, b.bits);
}

/** The mask-words half of `blipOrder`'s key: length first, then each signed
 *  int32 word — total up to byte-identical masks. */
function maskBitsOrder(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) return a.length - b.length;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

// (`blipSrcOrder`, the key's `src` closing term, was deleted with the radar
// buoy's `src` tag in Story 8.16 — every blip is untagged.)


/** One registry-driven view build — both observer modes share it; the ctx mode
 *  is the ONLY thing that differs. Emission order per the header: forwarded
 *  world events → ballistic reveals → the blip subsequence, sorted by
 *  blipOrder (public payload only — never source order; spectator blips are
 *  none by rule: the blip row never fires unfogged). Only the blip
 *  subsequence is sorted; its position relative to every other event kind is
 *  unchanged. */
function viewCore(world: World, ctx: SignalContext, kinds: ReadonlySet<GameEvent['k']> | null = null): ViewCore {
  // THE CLOUD SCAN RUNS FIRST (Story 11.6 review): it marks the clouds this
  // observer holds, and every eye row below charges exactly those — see
  // `cloudScan`. The list still rides the view in its historical position.
  const clouds = cloudScan(world, ctx);
  const { contacts, blips } = shipScan(world, ctx);
  const events = forwardedEvents(world, ctx, kinds);
  events.push(...ballisticScan(world, ctx));
  // Homing-track updates (Story 2.8) sit AFTER the reveals (an update can
  // never precede its own track's reveal in a frame) and before the blip
  // subsequence — a knowing extension of the sacred emission order.
  events.push(...torpedoUpdateScan(world, ctx));
  // THE RADAR LOCK, half two (Story 6.1, amendment 8): with the sensor off,
  // NO blip of any kind leaves this function — ship paints and wake segments
  // alike. It gates both at the one
  // place they merge, rather than inside the rows, and it is deliberately
  // REDUNDANT with the frozen sweep in World.advanceSweeps: an empty paint
  // window already yields no blips today, but "nothing reaches the client" is
  // an anti-cheat guarantee and belongs in the anti-cheat boundary, stated
  // rather than derived. Everything else — contacts, mines, lit zones,
  // every forwarded event — is UNTOUCHED: truesight is not radar.
  if (world.radarEnabled) {
    // (The DECOY BUOY's paint and the RADAR BUOY's sweeps — the two non-ship
    // blip sources — left with the buoys, Story 10.5.) The AIRDROPS (Story
    // 10.9) are the one non-ship subject today: their anonymous disc paints
    // join the ship paints HERE, before the payload-only sort, so the merged
    // subsequence carries no source order. Fogged only — the blip row never
    // fires unfogged, and neither does this.
    if (ctx.mode === 'fogged') blips.push(...dropBlipScan(world, ctx));
    events.push(...blips.sort(blipOrder));
    // Wake segments (Story 4.12) CLOSE the frame as a new trailing subsequence
    // — every historical kind keeps its exact position — sorted by wakeOrder
    // (public payload only, never ribbon-store order; see the comparator).
    events.push(...wakeScan(ctx).sort(wakeOrder));
  }
  return { contacts, events, mines: mineScan(world, ctx), litZones: litZoneScan(world, ctx), clouds };
}

/** The channels every pass builds at once, in the historical scan order. */
type ViewCore = Pick<PerceptionView, 'contacts' | 'events' | 'mines' | 'litZones' | 'clouds'>;

/** The EAGER view — every human and spectator frame: each channel scanned in
 *  the pass, in the historical order (… lit zones, burn zones, foul zones,
 *  crates). */
function view(world: World, ctx: SignalContext): PerceptionView {
  const core = viewCore(world, ctx);
  return {
    contacts: core.contacts,
    events: core.events,
    mines: core.mines,
    litZones: core.litZones,
    burnZones: burnZoneScan(world, ctx),
    foulZones: foulZoneScan(world, ctx),
    clouds: core.clouds,
    drops: dropScan(world, ctx),
  };
}

/** One bot pass's lifetime (see `CrateQuery`): open from its build until the
 *  world may move. */
interface BotPass {
  open: boolean;
  /** `world.now` at the build — a pass never outlives its tick. */
  readonly at: number;
}

/** The open bot pass of each world, if any (at most one: `observeBot` closes
 *  the previous before it builds). Keyed on the World object itself. */
const OPEN_PASS = new WeakMap<object, BotPass>();

/**
 * CLOSE the world's open bot pass, if one is open: from here every lazy read
 * of that pass's view throws. Called before anything that can move the world
 * out from under a pass — every `observe*` here (the next bot's pass, a
 * client's frame), and a bot's own writes through its port
 * (game/botPort.ts `submitInput` / `spendPoint`, the only writes ai/ has).
 * `world` is typed loosely because the port holds World structurally.
 */
export function closeBotPass(world: object): void {
  const pass = OPEN_PASS.get(world);
  if (pass === undefined) return;
  pass.open = false;
  OPEN_PASS.delete(world);
}

/** Throw unless `pass` may still answer (see `CrateQuery`, ONE PASS ONLY). */
function assertPassOpen(world: World, pass: BotPass): void {
  if (pass.open && world.now === pass.at) return;
  throw new Error('perception: a bot view was read after its observe pass closed (a lazy read must be asked in the tick step that observed, before the bot writes)');
}

/**
 * The on-demand crate query of one bot pass (see `CrateQuery`). The memo
 * holds the row's answer per crate — the materialized row, or null — so a
 * crate is asked at most once per pass and every reader gets the same row.
 * (A class, like `BotView` below: a pass is built per bot per tick, and
 * prototype methods cost it no closures.)
 */
class PassCrates implements CrateQuery {
  private memo: Map<DropState, DropView | null> | null = null;

  constructor(
    private readonly world: World,
    private readonly ctx: SignalContext,
    private readonly pass: BotPass,
  ) {}

  /** The `drop` row's answer for one crate, asked once per pass. */
  private sighted(drop: DropState): DropView | null {
    const memo = (this.memo ??= new Map());
    let seen = memo.get(drop);
    if (seen === undefined) {
      const row = SIGNAL_REGISTRY.drop;
      seen = row.visible(this.ctx, drop) ? row.materialize(this.ctx, drop) : null;
      memo.set(drop, seen);
    }
    return seen;
  }

  near(x: number, y: number, r: number): DropView[] {
    assertPassOpen(this.world, this.pass);
    const out: DropView[] = [];
    const r2 = r * r;
    for (const drop of this.world.drops.values()) {
      const dx = drop.x - x;
      const dy = drop.y - y;
      if (dx * dx + dy * dy > r2) continue;
      const seen = this.sighted(drop);
      if (seen !== null) out.push(seen);
    }
    return out;
  }

  byId(id: string): DropView | null {
    assertPassOpen(this.world, this.pass);
    const drop = this.world.drops.get(id);
    return drop === undefined ? null : this.sighted(drop);
  }

  all(): DropView[] {
    assertPassOpen(this.world, this.pass);
    const out: DropView[] = [];
    for (const drop of this.world.drops.values()) {
      const seen = this.sighted(drop);
      if (seen !== null) out.push(seen);
    }
    return out;
  }
}

/**
 * A BOT's view: the eager channels exactly as `view` builds them (the cloud
 * scan first — it is the one writer of the held clouds the sight gate
 * charges, and it runs here unchanged), and the three lists no bot code reads
 * every tick asked ON DEMAND through the same rows — `drops` (and its
 * filtered form, `crates`), `burnZones`, `foulZones`. Each is computed at
 * most once, against this pass's world, and throws once the pass is closed.
 */
/**
 * THE WORLD EVENTS A BOT IS OFFERED: the kinds bot code folds, and no other
 * (`ballisticScan`'s rule for shells — Eric 2026-11-13: "if they never use it
 * then skip it"). `boom` ends a seen torpedo (ai/torpedoThreat.ts), `hc` marks
 * a hit and `sunk` a wreck (ai/utility.ts `foldEvent`); torpedoes and paints
 * come from their own scans. A bot that learns to read another kind adds it
 * here — its row gates it as ever.
 */
export const BOT_EVENT_KINDS: ReadonlySet<GameEvent['k']> = new Set<GameEvent['k']>(['boom', 'hc', 'sunk']);

class BotView implements PerceptionView {
  readonly contacts: Contact[];
  readonly events: GameEvent[];
  readonly mines: MineView[];
  readonly litZones: LitZoneView[];
  readonly clouds: CloudView[];
  readonly crates: PassCrates;
  private dropList: DropView[] | null = null;
  private burnList: BurnZoneView[] | null = null;
  private foulList: FoulZoneView[] | null = null;

  constructor(
    private readonly world: World,
    private readonly ctx: SignalContext,
    private readonly pass: BotPass,
  ) {
    const core = viewCore(world, ctx, BOT_EVENT_KINDS);
    this.contacts = core.contacts;
    this.events = core.events;
    this.mines = core.mines;
    this.litZones = core.litZones;
    this.clouds = core.clouds;
    this.crates = new PassCrates(world, ctx, pass);
  }

  get burnZones(): BurnZoneView[] {
    if (this.burnList === null) {
      assertPassOpen(this.world, this.pass);
      this.burnList = burnZoneScan(this.world, this.ctx);
    }
    return this.burnList;
  }

  get foulZones(): FoulZoneView[] {
    if (this.foulList === null) {
      assertPassOpen(this.world, this.pass);
      this.foulList = foulZoneScan(this.world, this.ctx);
    }
    return this.foulList;
  }

  get drops(): DropView[] {
    return (this.dropList ??= this.crates.all());
  }
}

/**
 * Build the full per-observer view for this tick. With `observeBot` below,
 * the ONLY producer of FOGGED contacts/events; its one caller is frames.ts
 * (per-client frame construction). A viewer with no ship sees nothing —
 * fail-closed.
 */
export function observe(world: World, observerId: string): PerceptionView {
  closeBotPass(world);
  const me = world.ships.get(observerId);
  if (!me) return { contacts: [], events: [], mines: [], litZones: [], burnZones: [], foulZones: [], clouds: [], drops: [] };
  return view(world, foggedContext(world, me));
}

/**
 * `observe` FOR A BOT's bound thunk (world.ts `botEntries` — its one caller,
 * Story 6.4: one call per live bot per tick):
 * the same fogged pass through the same rows, with the lists a bot reads
 * rarely or never asked on demand (`BotView`, `CrateQuery`). Everything it
 * can yield is what `observe` yields for the same observer at the same
 * moment; nothing here is on any wire.
 */
export function observeBot(world: World, observerId: string): PerceptionView {
  closeBotPass(world);
  const me = world.ships.get(observerId);
  if (!me) return { contacts: [], events: [], mines: [], litZones: [], burnZones: [], foulZones: [], clouds: [], drops: [] };
  const pass: BotPass = { open: true, at: world.now };
  OPEN_PASS.set(world, pass);
  return new BotView(world, foggedContext(world, me), pass);
}

/**
 * The UNFOGGED spectator view: every alive ship as a live contact, every mine
 * (own = observer owns it), every lit zone, and this tick's world events with
 * only the rows' spectator rules applied (pt/bn stay self-private; shell/torp
 * world events defer to the exactly-once ballistic reveal; blips are pointless
 * with live contacts and never emitted).
 *
 * ANTI-CHEAT GATE: only frames.ts may call this, and only for a dead-in-active
 * or finished-phase observer. The invariant test asserts an alive active
 * observer can never receive this view.
 */
export function observeSpectator(world: World, observerId: string): PerceptionView {
  closeBotPass(world);
  return view(world, spectatorContext(world, observerId));
}
