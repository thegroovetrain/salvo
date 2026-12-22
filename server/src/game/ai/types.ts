// COMBAT-BOT AI — the type seam (Story 6.4, wave 1; hardened at the review
// gate).
//
// Everything the ai/ module and its wave-2 siblings (profiles.ts, utility.ts,
// tactics.ts, spending.ts) build against lives here. Two contracts matter:
//
// 1. THE PERCEPTION BOUNDARY. A bot's world knowledge comes EXCLUSIVELY from
//    the fogged perception view World hands the driver as a bound per-bot
//    observe thunk (BotTickEntry.observe — called exactly once per live bot
//    per tick), plus a SELF-READ of its own hull (BotSelf below: its own
//    hp/ammo/reload/cards/offer — the bot's OwnShip equivalent). Never a
//    world collection, and never a lookup by id: ai/ is handed exactly its
//    own record and its own view, so it is STRUCTURALLY incapable of
//    addressing any other ship. The lint boundary in eslint.config.js bans
//    `world.js` outright (type imports included) and makes `perception.js`
//    type-only for this whole directory, so the structure is enforced, not
//    advisory — the UNFOGGED spectator view exported beside observe() cannot
//    even be imported here without failing the lint AND the import-surface
//    pin test in bots.test.ts (which refuses the very token anywhere in ai/).
//
// 2. THE NARROW WORLD PORT (`BotWorldPort` below). The driver's only handle
//    on the world for clock/map/ring reads and intent writes. Since Story 9.13
//    World builds it as an explicit adapter (game/botPort.ts `makeBotPort` —
//    every field a delegating getter) rather than passing itself, because the
//    zone readouts the port gained there are derived, not World fields. The
//    port deliberately exposes NO ship store of any kind, so nothing in ai/
//    can reach world internals without a visible, reviewable widening of this
//    interface.

import type {
  GameMap,
  HullId,
  Rng,
  ZoneRing,
  CONFIG,
  BoonOffer,
  BotDifficulty,
  EffectiveStats,
  LoadoutSlot,
  SecondariesHeat,
  ShipLifecycle,
  ShipState,
  TurretState,
  LauncherState,
  Vec2,
  ZonePhase,
} from '@salvo/shared';
import type { PerceptionView } from '../perception.js';
import type { NavCache } from '../navCache.js';

/**
 * The six priority profiles (Eric ruling E1, 2026-08-16; unlocked from hulls
 * by Eric ruling 2026-09-30) — derived from the flat CONFIG.bots.profiles list
 * so the CONFIG tuning panel and this union can never drift: adding a profile
 * id there without a behavior row fails to type-check in profiles.ts's
 * Record<BotProfileId, ...>.
 */
export type BotProfileId = (typeof CONFIG.bots.profiles)[number];

/**
 * TEST-ONLY random-spend profiles (Story 7-6 wave 4) — one per hull, for the
 * blind-vacuum balance rig. A SEPARATE id space BY CONSTRUCTION, and that
 * separation is a SAFETY property, not a style choice: the in-game enrollment
 * path (botDriver.enroll with no override — what ArenaRoom.buildBotFleet
 * reaches through world.addBot) rolls a profile from CONFIG.bots.profiles,
 * and these ids are deliberately NOT in that table, so a real Solo vs AI
 * opponent can never carry one. They are reachable ONLY through the explicit
 * profile override the batch-sim harness threads through addBot.
 */
export type TestProfileId = 'randomYamato' | 'randomBismarck' | 'randomWarspite' | 'randomIowa';

/** Any profile a bot mind may carry: an in-game row or a test-only row. */
export type AnyProfileId = BotProfileId | TestProfileId;

/**
 * The controller-level ENGAGE GATE (Story 7-6 wave 4): 'always' is the shipped
 * behaviour; under 'endgame' a bot holds the ring rhythm — sails, escapes the
 * storm, spends its levels — and NEVER targets or fires until the world says
 * the endgame ring has been reached (BotWorldPort.zoneEndgameReached), then
 * fights as a normal bot. This replaces the retired omniscient `endgame`
 * batch-sim pilot as the Story 3.4 evidence instrument. Because the gate reads
 * the zone TIMELINE fact (false while the timeline is idle — before the match
 * arms), a gated bot never degenerates into a plain always-engage bot in the
 * ready room.
 */
export type BotEngageGate = 'always' | 'endgame';

/**
 * THE SELF-READ, AS A STRUCTURAL VIEW: everything the brain may know about its
 * OWN hull, and nothing else. World's ShipRecord satisfies this structurally
 * (world.ts hands the record itself in each tick's BotTickEntry), but ai/
 * speaks only this type — every field here is one a human client is sent
 * about its own ship (pose, hp, effective stats, loadout pools, economy) plus
 * the simulation's own grounding bit (which the owner's client can equally
 * derive from its collision feedback). Defined here from shared types alone
 * so ai/ needs no world.js import, type or value.
 */
export interface BotSelf {
  /** This hull's own id (Story 9.13) — the self-read that tells the bot which
   *  lit zones in its view are its own (`LitZoneView.by`); ShipRecord has it. */
  readonly id: string;
  readonly state: ShipState;
  /** This hull's class — its own silhouette length sizes the bumper the
   *  helm keeps from its target (Story 9.5 review gate); a self-read. */
  readonly hullId: HullId;
  readonly hp: number;
  /**
   * This hull's LIFE STATE. A human client is told the same thing about its
   * own ship (`OwnShip.alive`, projected from isAfloat, plus the self-private
   * `sinkingUntil` deadline), so the self-read stays inside its charter.
   *
   * Read by the HULL REPAIR belt tactic (Story 8.8): no hp ever comes back to
   * a hull in the sinking window (amendment 10), and a tactic whose only test
   * is `hp / maxHp` is at its MOST eager exactly there. The driver already
   * drops non-afloat bots before they decide, so this is the row's own guard —
   * the twin of the server's own gate — and not a substitute for it.
   */
  readonly lifecycle: ShipLifecycle;
  /**
   * The paid HULL REPAIR pool still draining into this hull — hp ALREADY
   * BOUGHT, delivered over `CONFIG.hullRepair.regenMs`. The owner's client is
   * sent exactly this (`OwnShip.repairHp`) and draws it as the pending band.
   *
   * A heal tactic that reads `hp` alone reads a hull mid-payment and fires
   * again for hp that is already on its way, emptying a stack inside one
   * pool's lifetime.
   */
  readonly repairHp: number;
  readonly stats: EffectiveStats;
  readonly loadout: readonly LoadoutSlot[];
  /** ms — when this hull's HULL REPAIR / SMOKE are ready again (Story 10.5;
   *  0 = ready) — exactly the `OwnShip.repairReadyAt` / `smokeReadyAt` a human
   *  client is sent. The two ability rows read them through the shared
   *  refusal law (ai/abilities.ts). */
  readonly repairReadyAt: number;
  readonly smokeReadyAt: number;
  /** The sim's own "this hull is pressing into LAND" bit (map-edge press is
   *  deliberately NOT contact — cycle 59). The un-beach trip reads this,
   *  never a speed guess. */
  readonly landContact: boolean;
  readonly bankedLevels: number;
  readonly offer: BoonOffer | null;
  /** Fitted card LINE ids, in fit order (Story 8.1 — repeats are stacks). */
  readonly cards: readonly string[];
  /**
   * This hull's OWN radar beam angle (rad, wrapped to [0, 2π)) — exactly the
   * `OwnShip.sweep` a human client is sent every frame, and nothing more. The
   * previous angle is NOT read off the record: the bot remembers its own
   * last-tick angle on the mind (`BotMind.lastSweep`), the way a client
   * compares consecutive frames — parity by construction (cycle 165 review).
   * Read by ai/plot.ts's sweep-miss drop.
   */
  readonly sweepAngle: number;
  /**
   * This hull's OWN MAIN-BATTERY TURRETS (Story 10.4) — exactly the
   * `OwnShip.turrets` a human client is sent (angle + remaining reload per
   * turret). The main-battery tactic reads it to click only when a ready
   * turret bears on the aim it is holding (ai/battery.ts). Optional so hand-built
   * fixtures that predate it stay valid; absent / empty = no battery.
   */
  readonly turrets?: readonly TurretState[];
  /**
   * This hull's OWN TORPEDO LAUNCHERS (Story 10.6) — exactly the
   * `OwnShip.launchers` a human client is sent (angle + per-tube reload).
   * The torpedo tactic reads it to click only when a tube would fire
   * (ai/torpedoMount.ts). Optional like `turrets`; absent / empty =
   * no torpedo held.
   */
  readonly launchers?: readonly LauncherState[];
  /**
   * This hull's OWN SECONDARIES HEAT (Story 10.4) — exactly the `OwnShip.sec`
   * a human client is sent (`{heat}`). The secondaries trigger reads
   * it for its burst discipline (ai/battery.ts). Optional, like `turrets`;
   * absent = no secondaries.
   */
  readonly sec?: SecondariesHeat;
  /**
   * ms — this hull's OWN FLASH SHELLS mark (epic-10 amendment 5) — exactly
   * the `OwnShip.dazzledUntil` a human client is sent (0 / absent = never
   * flashed). The bot's sight gates resolve their radius through the shared
   * `effectiveSight(stats, dazzledUntil, now)` (gate fix F8), the clear
   * circle the server's own perception of this hull uses. Optional so
   * hand-built fixtures stay valid; ShipRecord has it.
   */
  readonly dazzledUntil?: number;
}

/**
 * ONE BOT'S TICK ENTRY — built by world.ts every tick and handed to
 * BotController.tick(). The observe thunk is BOUND to this bot's id by
 * world.ts, so ai/ can capture a fogged view without ever holding a World or
 * choosing an observer: the injection is what makes the perception boundary
 * structural rather than disciplinary.
 */
export interface BotTickEntry {
  readonly id: string;
  /** isAfloat(lifecycle), computed by world.ts — a non-afloat bot goes
   *  silent and releases its per-life state. */
  readonly afloat: boolean;
  /** The bot's own record (see BotSelf). */
  readonly self: BotSelf;
  /**
   * ms — when THIS bot's own most recent MULTI-SPECTRAL COUNTERMEASURE cloud
   * expires (0 = none this life; Story 9.3 — 8.18's `smokeUntil` seat). A
   * self-read of the bot's own press (`ShipRecord.cloudUntil`, copied by
   * world.ts): the countermeasure tactic never re-presses while one of its
   * own clouds is up. No cloud position, no other owner's stamp.
   */
  readonly cloudUntil: number;
  /** This bot's fogged perception view for THIS tick — perception.observe()
   *  bound to this bot's id by world.ts. Called exactly once per live bot per
   *  tick by the driver (observe() mutates per-observer reveal memory, so the
   *  call count is a pinned invariant, not a nicety). */
  observe(): PerceptionView;
  /**
   * The RAIN density at a point right now, in [0, 1] (`World.fogDensityAt`,
   * bound by world.ts — the shared storm-eye field at the server's current
   * epoch frame; Story 9.10, re-cut by Story 11.6). PUBLIC WEATHER a human
   * client evaluates from the welcome seed and the zone clock too — where
   * rain is, never what it hides. Read by the cover search (ai/cover.ts) alone. HISTORY:
   * amendment 169 also had the sweep-miss rule read it as a fog limit;
   * amendment 210 retired that use.
   */
  fogAt(x: number, y: number): number;
}

/** The zone clock as a bot reads it (Story 9.13, amendment 190): the live
 *  phase and the ms until the NEXT boundary that matters — the close START
 *  during clear/supply/reveal, the close END while closing — exactly the
 *  `closesInMs` a client derives from the shared `zoneLiveState`. Null while
 *  idle (no timeline yet) and once closed (no close is coming). */
export interface BotZonePhase {
  readonly phase: ZonePhase;
  readonly closesInMs: number | null;
}

/** One charted SUPPLY DROP as a bot reads it (Story 12.4, epic-12 amendment
 *  5(h)): its spot and the server ms its crates land — exactly what a human's
 *  map mark shows (the schema's public supply slots; `landT` derived as
 *  `supplyLandMs(cycleStartT)`). Also the shape of a bot's supply goal (a copy
 *  of the row it picked, ai/supplyDrops.ts). */
export interface BotSupplyDrop {
  readonly x: number;
  readonly y: number;
  readonly landT: number;
}

/** A supply drop the router could not reach (Story 12.4 review fix,
 *  ai/supplyDrops.ts supplyBarsOf): never picked or kept until `until`
 *  (server ms — `CONFIG.bots.nav.routeRetryMs` after the failure, the
 *  router's own retry clock) or until it leaves the chart. */
export interface BotSupplyBar extends BotSupplyDrop {
  readonly until: number;
}

/** A crate a bot SAW inside its supply goal's circle (Eric 2026-11-19,
 *  "Remember if it's not expensive"; ai/supplyDrops.ts noteSupplyCrates):
 *  its id and position, copied from the bot's own `PerceptionView.drops`. */
export interface BotRememberedCrate {
  id: string;
  x: number;
  y: number;
}

/**
 * THE NARROW WORLD PORT — everything the bot driver needs from World beyond
 * its per-tick entries, and nothing else. World builds it with
 * game/botPort.ts `makeBotPort` (an object of delegating getters); the
 * driver only ever stores it as this type.
 *
 * WIDENING RULE. The cycle-110 line "the port may not widen past this one
 * boolean" (zoneEndgameReached) is SUPERSEDED by epic-9 amendment 190 (Eric
 * 2026-10-17, human parity) for EXACTLY the three zone readouts below —
 * `zoneNextRing`, `zonePhase`, `zoneSafeDisc` — each something a human client
 * is sent or derives from what it is sent (the schema's `zoneNext*`, the
 * shared zone timeline over `zoneStartT`, and CONFIG.zone's ring ladder).
 * Every OTHER widening of this interface still needs its own Eric ruling.
 * The SUPPLY-DROP chart (`supplyDrops`, Story 12.4) has one: it is the
 * radio-beacon chart's widening (Story 10.8, epic-10 amendment 6(g)) renamed
 * by epic-12 amendment 5(h), Eric 2026-11-19 "Head for charted drops" — every
 * spot's cycle and position are public on the schema.
 *
 * Deliberately absent: ANY ship store (a bot's own record arrives in its
 * BotTickEntry; everything else reaches it only through the fogged view),
 * `shells`, `mines`, `litZones`, events, other observers, and any supply
 * fact a chart does not show (the server's private seed, the crates before
 * they are sighted).
 */
export interface BotWorldPort {
  /**
   * THE PUBLIC SUPPLY-DROP CHART (Story 12.4 — the widening ruled above):
   * every charted spot as `BotSupplyDrop` (position, landing ms), built by
   * game/botPort.ts from `World.supplyChart` — the very facts the schema
   * mirrors to every client. Empty when nothing is charted. The returned
   * array is REUSED between calls: read it, never keep it. OPTIONAL so a
   * hand-built test port omits it (absent = no drops, as `nav` absent = the
   * per-map cache).
   */
  supplyDrops?(): readonly BotSupplyDrop[];
  /** ms since world creation — the one server clock. */
  readonly now: number;
  /** The generated map: islands (avoidance/LOS context) + radius (boundary). */
  readonly map: GameMap;
  /** The LIVE storm ring — ring escape overrides all other steering (wave 2). */
  readonly zoneLiveRing: ZoneRing;
  /** Has the terminal ENDGAME ring been reached (Story 3.4 / sudden death)?
   *  PARITY, not a widening: the client already receives ring state through
   *  ArenaState every tick, so this boolean discloses nothing a human client
   *  is not sent (epic-6 amendment 32's parity bar; authorized by the
   *  cycle-110 spec; its "may not widen past this one boolean" line is
   *  superseded by amendment 190 for the three zone readouts below only).
   *  Consumed only by the 'endgame' engage gate (BotEngageGate). */
  readonly zoneEndgameReached: boolean;
  /** The REVEALED next ring (amendment 190) — exactly what the schema's
   *  `zoneNext*` gives every human: non-null from the live group's reveal
   *  beat through the end of its close, null otherwise (before the reveal,
   *  while idle, once closed). Unrevealed geometry never reaches ai/. */
  zoneNextRing(): ZoneRing | null;
  /** The zone clock (amendment 190) — see BotZonePhase. */
  zonePhase(): BotZonePhase;
  /** THE ALWAYS-SAFE DISC (amendment 200(3)): centred on the LIVE ring with
   *  r = max(0, 2·r_next − r_live), where r_next is the next rung of the
   *  public ring LADDER (CONFIG.zone, not the revealed centre). Every next
   *  ring the timeline can roll contains this disc — pure geometry over
   *  public numbers. Once closed (no next rung) it is the live ring itself. */
  zoneSafeDisc(): ZoneRing;
  /** THE MAP'S NAV CACHE (Story 9.13, amendment 192): the 32 u grid and the
   *  ring flow fields built from the public map (game/navCache.ts). Optional
   *  so a hand-built port omits it — the helm then reads `navCacheFor(map)`,
   *  the same one-per-map cache. */
  readonly nav?: NavCache | null;
  /** THE BOARDING FREEZE (Story 6.1): false = the helm is dead. The brain
   *  no-ops — no observe, neutral input, fireSeq never advances. */
  readonly helmEnabled: boolean;
  /** THE ONE INTENT PATH: a complete InputMsg through the same validated
   *  store a human uses (full sanitizeInput, `fireT: 0`, no privileged
   *  setter). Returns false when the message was dropped. */
  submitInput(id: string, raw: unknown): boolean;
  /** THE ONE ECONOMY PATH: consume a banked level through the public spend
   *  entry point (a card index — never a negative since Story 8.8). At most
   *  one call per bot per tick; false is non-fatal. Driven by ai/spending.ts's
   *  doctrine-weighted pick policy. */
  spendPoint(id: string, rawChoice: unknown): boolean;
}

/** Posture is the one-word answer to "what am I doing this tick"; wave-3
 *  tactics turns it into throttle, rudder and trigger. Chosen on the DECISION
 *  cadence and cached on the mind between deliberations. */
export type BotPosture =
  | 'engage'
  | 'pursue'
  | 'disengage'
  | 'reposition'
  | 'ringRun'
  | 'ram'
  // Story 9.13 (amendment 193): KITE holds at own reach and opens from a
  // shorter gun; HIDE breaks off toward cover (fog / island shadow); HOLD
  // stations in cover at zero throttle waiting for a plot (siege / trapper).
  | 'kite'
  | 'hide'
  | 'hold';

/** The odds gate's answer on a contact beyond own reach (ai/posture.ts):
 *  close (`pursue`), shadow (`kite`) or decline (hide / disengage). */
export type GateVerdict = 'pursue' | 'kite' | 'decline';

/** A routed path the nav layer built toward `goal` (Story 9.13, amendment
 *  192(b)): the string-pulled waypoints still ahead and the server ms it was
 *  built (the re-plan gate reads it). */
export interface BotRoute {
  goal: Vec2;
  waypoints: Vec2[];
  builtAt: number;
  /** Where the bot stood when the route was built: a FAILED (empty) route is
   *  retried once the bot has moved CONFIG.bots.nav.routeReplanGoalMoveU from
   *  here (fix wave P3). Absent = retried on the clock alone. */
  builtFrom?: Vec2;
}

/**
 * A remembered contact — the decayed form of a live Contact or a radar blip
 * once it leaves the current view (CONFIG.bots.contactMemoryMs governs
 * expiry). Identity-optional by construction: a radar blip carries no
 * id/class/heading/speed (the identity-free coverage footprint), so every
 * field beyond position is nullable and the brain must not crash on it.
 *
 * Populated by ai/utility.ts from each observe() view; target scoring and
 * wave-3 tactics read these, never the view's raw arrays directly.
 *
 * THE LAST FOUR FIELDS WERE PROMOTED IN WAVE 3 (wave 2 asked for it in its
 * report). ai/utility.ts carried them on a `BotTrack extends RememberedContact`
 * and normalized every read through an `asTrack()` fallback, because a plain
 * wave-1 entry written by another wave would have been missing them. They are
 * part of one track record, not a second one: promoting them here makes
 * `BotTrack` a pure alias, deletes the fallback, and removes the only way the
 * two shapes could ever disagree.
 */
export interface RememberedContact {
  /** Roster/track id, or null (an identity-free radar blip). */
  id: string | null;
  /** Last-known position (u). */
  x: number;
  y: number;
  /** Last-known heading/speed, or null when the source carried none. */
  heading: number | null;
  speed: number | null;
  /** Server ms this contact was last seen/painted. */
  seenAt: number;
  /** True iff a live truesight `Contact` for this track was in the MOST
   *  RECENTLY FOLDED view — i.e. "I can see it right now", not "the last thing
   *  that refreshed it was truesight". `foldView` drops the flag on every
   *  track before folding and `foldContact` re-raises it, so it survives
   *  exactly one tick without a sighting. It shipped as a write-only flag
   *  nothing ever cleared, which made a plot last seen seven seconds ago read
   *  as visible to the cannon gate, to `freshness()` and to `flareTarget()`. */
  live: boolean;
  /**
   * True once a `sunk` event named this track (Story 9.5 review gate): the
   * hull is a WRECK. A sinking hull still rides the perception view's
   * `contacts` for its whole sinking window with no sinking bit of its own,
   * so without this the fold would re-raise it as a live sighting one tick
   * after forgetting it — and a broken bot could pick a wreck to ram. A sunk
   * track is never `live`, scores 0 as a target, and ages out of memory
   * like any other plot.
   */
  sunk: boolean;
  /** Hull class if the source disclosed one, else null (radar blips are
   *  identity-free by ruling). Drives the rear-quarter mine-layer exception
   *  in wave-3 tactics. */
  cls: HullId | null;
  /** Server ms this track was FIRST acquired — the reaction gate's input.
   *  Survives every refresh; a forgotten-then-reacquired track starts over,
   *  which is correct (you did lose the plot). */
  firstSeenAt: number;
  /** Self-private Hit Calls that landed on this track — the ONLY damage
   *  estimate a bot can legitimately have (no hp, no severity, ever). */
  hits: number;
  /**
   * THE ESTIMATED COURSE (cycle 165), u/s — the velocity the bot INFERRED for
   * a plot whose source disclosed no pose (a radar paint carries none), or
   * null when it has no estimate. `heading`/`speed` above stay the DISCLOSED
   * pose and win whenever present (ai/plot.ts `trackVelocity`); a live
   * sighting writes its disclosed pose here too, so the estimate a plot
   * carries into the fog is the last thing the bot actually saw.
   */
  vx: number | null;
  vy: number | null;
  /** Server ms the estimate was made; -1 = none. */
  vAt: number;
  /** Where the estimate came from: a live sighting, two radar paints of the
   *  same plot (the measurement), or the age gradient of the wake ribbon
   *  painted near it (the first-paint guess a paint pair later overrides). */
  vSrc: 'sight' | 'paint' | 'wake' | null;
  /**
   * THE RADAR PAINT BASELINE — where and when this plot was last PAINTED
   * (paintAt -1 = never). Kept apart from x/y/seenAt on purpose: a Hit Call
   * also refreshes the plot, and a paint-to-paint velocity measured against a
   * burst point would be a velocity of the bot's own aim error. Only a radar
   * paint ever writes these.
   */
  paintX: number;
  paintY: number;
  paintAt: number;
  /**
   * THE SWEEP-MISS MARK (cycle 165 grace) — server ms the bot's own beam
   * crossed this plot's PREDICTED spot without a paint; -1 = not marked. The
   * plot is dropped only if it is still unrefreshed two ticks later
   * (ai/plot.ts `settleSweptMisses`); any refresh — paint, sighting, Hit Call —
   * clears the mark.
   */
  missSweptAt: number;
  // (The DECOY CUES `paintCells` / `stillSweeps` / `hasWake` — Story 9.13,
  // epic-9 amendment 197 — left with their last reader, the decoy buoys, at
  // Story 10.5; the bookkeeping itself was removed at Story 10.12.)
}

/** One painted WAKE segment remembered for the course fit (ai/plot.ts): the
 *  centroid of its lit cells, its water-age bucket (`WakeBlipEvent.a`) and
 *  the server ms it was painted. Identity-free, exactly like the wire row. */
export interface WakeCell {
  x: number;
  y: number;
  bucket: number;
  t: number;
}

/**
 * Per-bot mind state, keyed by ship id in the BotController, created at
 * enroll() and released with the ship. Lives in ai/, NEVER on ShipRecord
 * (question-gate G7 — World stays clean).
 */
export interface BotMind {
  /** This bot's private decision stream (decorrelated per bot off the
   *  controller seed) — profile rolls, wave-2 scatter draws, waypoints. */
  rng: Rng;
  /** The RANDOM-SPEND stream (Story 7-6 wave 4) — a sibling of `rng`, minted
   *  at enroll on its own multiplier, consumed ONLY by a `spend: 'random'`
   *  test profile's uniform offer pick. NEVER `rng` itself: that stream's one
   *  consumer is aim scatter, and borrowing it would silently change gunnery
   *  and make a random-spend bot non-comparable to a weighted one. Weighted
   *  profiles never draw from it, so it is inert for every in-game row. */
  spendRng: Rng;
  /** Monotonic input seq (InputStore requires strictly increasing). */
  seq: number;
  /** Monotonic click counter — advanced exactly when a shot is taken. */
  fireSeq: number;
  /** Monotonic ability-activation counter. */
  actSeq: number;
  /** The priority profile assigned at enroll off the seeded RNG (or the
   *  test-only row forced by the harness's explicit override). */
  profile: AnyProfileId;
  /** RANDOM-SPEND OVERRIDE (balance campaign, 2026-08-24) — stamped at enroll
   *  from BotController.spend, so a rolled IN-GAME profile keeps its whole
   *  temperament (band, targeting, heal thresholds, appetite) while its CARD
   *  pick alone goes uniform-random through the existing `spend: 'random'`
   *  fork in chooseSpend. The heal rule fires before that fork by
   *  construction, so this cannot change WHEN a bot heals — only which card
   *  it takes. OPTIONAL, absent = false: absent on every production path and
   *  in every hand-built test mind — only the controller's enroll ever sets
   *  it, and only when the harness set BotController.spend first. */
  spendRandom?: boolean;
  /** Deliberation-stagger slot in [0, cadenceTicks) — botPhase(id,
   *  cadenceTicks). Staggers DECISION work, never perception. */
  phase: number;
  /** The latest perception view, or null before the first observe (and
   *  after lifecycle release). THE bot's whole world model — refreshed every
   *  live tick since the review-gate cadence fix. */
  view: PerceptionView | null;
  /** Server ms `view` was captured at; -1 = never observed. */
  viewAt: number;
  /** Contact memory across grammar gaps (ai/utility.ts is the only writer). */
  contacts: Map<string, RememberedContact>;
  /** THE WAKE BUFFER (cycle 165): every wake segment this hull's beam painted
   *  within the last base sweep revolution, folded from the view's `wk` rows
   *  (ai/plot.ts `foldWakeCells` is the only writer). The course fit for a
   *  first radar paint reads it. Created at enroll, cleared with the life. */
  wakeCells: WakeCell[];
  /** THE BEAM'S LAST ANGLE (cycle 165 review): this hull's own `sweepAngle`
   *  as of the previous folded tick, -1 = none. The sweep-miss window is
   *  [lastSweep, sweepAngle) — what a human client derives from two
   *  consecutive `OwnShip.sweep` frames. Set at the end of every fold
   *  (tactics.ts ingest), never on a frozen-helm tick, cleared with the life. */
  lastSweep: number;
  /** THE DELIBERATED TARGET: the `contacts` key of the track chosen on the
   *  last decision tick, or null. Re-resolved against the live track store
   *  every tick (so steering/firing follow the track's freshest plot between
   *  deliberations); a pruned/sunk key resolves to no target until the next
   *  decision tick. */
  targetKey: string | null;
  /** THE DELIBERATED POSTURE, cached between decision ticks. Safety-critical
   *  steering never waits on it: ring escape and the un-beach manoeuvre are
   *  re-evaluated every tick inside tactics regardless of this value. */
  posture: BotPosture;
  /** ms of SUSTAINED LAND CONTACT accumulated toward arming the un-beach
   *  manoeuvre (CONFIG.bots.stuckMs). Reset by any tick out of contact. */
  stuckMs: number;
  /** Server ms the full-astern burst may run to AT MOST — its CEILING
   *  (CONFIG.bots.unbeachAsternMaxMs), 0 when not backing off. The burst
   *  normally ends earlier, on the clearance condition in ai/tactics.ts. */
  unbeachUntil: number;
  /** The rest of the un-beach manoeuvre's live state (see UnbeachState).
   *  ABSENT/null = sailing normally, which is exactly the state an enrolled
   *  mind starts in — the field is optional so enrollment stays the plain
   *  literal it is in botDriver.ts and this state can never be half-built. */
  unbeach?: UnbeachState | null;
  /** THE SEEN-TORPEDO TABLE (Story 8.15, amendment 115): every torpedo this
   *  hull's fogged view has revealed, keyed by projectile id, dead-reckoned
   *  from its last `torp`/`torpU` and dropped on its `boom` or when its course
   *  must be run (ai/torpedoThreat.ts is the only writer). The HUNKER (was DAMAGE CUT until Story 9.9)
   *  tactic's inbound-fish trigger reads it. OPTIONAL, created lazily;
   *  released with the life (BotController.releasePerLifeState). */
  torps?: Map<string, SeenTorpedo> | null;
  /** ms — this bot's own most recent COUNTERMEASURE cloud's expiry as of this
   *  tick (Story 9.3), copied from BotTickEntry.cloudUntil by the driver
   *  before every decide. The countermeasure tactic never presses while one
   *  of its own clouds is up (`now < cloudUntil`, Eric ruling R12).
   *  OPTIONAL: absent (or 0) reads as "nothing running". */
  cloudUntil?: number;
  /** The fog density thunk of this tick's entry (Story 9.10, amendment 169 —
   *  `BotTickEntry.fogAt`, copied by the driver before every decide) so the
   *  cover search can find solid fog (ai/cover.ts). OPTIONAL: absent reads as
   *  "no fog anywhere". */
  fogAt?: (x: number, y: number) => number;
  // -------------------------------------------------------------------------
  // STORY 9.13 SEATS (amendments 192–202). Created at enroll by botDriver.ts
  // and released with the life; OPTIONAL so the hand-built test minds that
  // predate them stay valid — absent reads exactly as the enroll default.
  // -------------------------------------------------------------------------
  /** Server ms the current break-off began (the disengage hysteresis,
   *  amendment 196); null = not disengaged. */
  disengagedSince?: number | null;
  /** Server ms the bot last saw or painted any hostile (the broken-contact
   *  half of amendment 196); -1 = never. */
  lastContactAt?: number;
  /** Server ms a ram struck its target (the ram exit, amendment 201); null =
   *  no strike pending an exit. */
  ramStruckAt?: number | null;
  /** The `contacts` key of the last rammed target — never re-armed on it
   *  until the pair has separated (amendment 201); null = none. */
  ramTargetKey?: string | null;
  /** The live routed path (amendment 192(b)); null = steering straight. */
  route?: BotRoute | null;
  /** The cover point a HIDE / HOLD posture steers to (amendment 199). */
  coverPoint?: Vec2 | null;
  /** The routed idle-patrol waypoint (amendment 202): undefined = not picked
   *  yet, null = picked and there is none (a disc wholly ashore). */
  patrolWaypoint?: Vec2 | null;
  /** THE SUPPLY DROP BEING SOUGHT (Story 12.4, ai/supplyDrops.ts): a copy
   *  of the public chart row this bot sails for (and waits on until its
   *  crates land), re-checked every deliberation; null = none (patrol as
   *  usual). */
  supplyGoal?: BotSupplyDrop | null;
  /** The supply drops the router reported unreachable, barred for a while
   *  (see BotSupplyBar); empty = none. */
  supplyBars?: readonly BotSupplyBar[];
  /** The crates SEEN inside the supply goal's circle and not yet known gone
   *  (ai/supplyDrops.ts noteSupplyCrates): at most
   *  `CONFIG.supplyDrops.crates` entries, reused in place, emptied whenever
   *  the goal changes or is released. */
  supplyCrates?: BotRememberedCrate[];
  /** u — the closest the bot has come to `patrolWaypoint`, and the server ms
   *  it last gained a hull length on it: the no-progress re-pick after
   *  CONFIG.bots.nav.waypointTimeoutMs (amendment 202). */
  patrolBestU?: number;
  patrolProgressAt?: number;
  /** HITS PER VOLLEY (amendment 195; fix wave P7): track key -> the server
   *  ms of the last Hit Call CREDITED on it. Every other `hc` row on that
   *  track inside the volley window (utility.ts SAME_VOLLEY_MS) is the same
   *  volley — the cannon's two barrels count once — whatever `fireSeq` reads
   *  by then; the held machine-gun stream, its rounds further apart than the
   *  window, still counts each round. Released with the life. */
  hitVolleyAt?: Map<string, number>;
  /** THE GATE HOLD (fix wave P11, orchestrator reading under amendment
   *  194): the odds gate's last verdict on a contact beyond own reach, the
   *  `contacts` key it was for and the server ms it is held until
   *  (CONFIG.bots.gateHoldMs). Cleared by every deliberation that does not
   *  reach the gate (a higher clause, the target in own reach). */
  gateVerdict?: GateVerdict | null;
  /** Server ms the entry damping (fix wave P20) holds the helm at cruise
   *  until — set on a deliberation, 0 = not damped. */
  entryDampUntil?: number;
  /** The departure rule's answer and the server ms it was priced at
   *  (fix wave P16: once per tick, however many situation reads). */
  departing?: boolean;
  departingAt?: number;
  gateKey?: string | null;
  gateHeldUntil?: number | null;
  /** The id of the tactic row that fired last (harness readout, Story 9.13;
   *  stamped by the tactics wave); null = none yet. */
  lastTactic?: string | null;
  /**
   * THE HELD MAIN-BATTERY SCATTER (Story 10.4, ai/battery.ts): the
   * competence scatter offset (u, world axes) the bot's main-battery aim
   * carries, drawn ONCE off `rng` and HELD until the bot clicks — so the aim
   * it writes every tick is steady enough for the turrets (which chase it at
   * a finite traverse rate) to arrive on it. Re-drawn after every click.
   * Since Story 11.9 a UNIT offset (per u of range), rescaled to the current
   * range at every use. Optional; absent / null = draw on next use.
   */
  batteryScatter?: Vec2 | null;
  /**
   * The `targetKey` `batteryScatter` was drawn for (Story 10.4 gate S4): a
   * different target redraws, so one target's range-scaled offset is never
   * applied to another. Optional; absent = no held draw.
   */
  batteryScatterKey?: string | null;
  // THE TORPEDO HOLD seat (`torpedoHold`, Story 10.6) — RETIRED 2026-11-12
  // with the traverse (Story 11.1, ai/torpedoMount.ts).
  /**
   * SECONDARIES BURST DISCIPLINE (Story 10.4, ai/battery.ts): true while the
   * bot has released the secondaries at the high-heat line and is waiting for
   * them to cool below the low line before pressing again. Optional; absent =
   * false.
   */
  secResting?: boolean;
  /**
   * THE NEXT-TICK POSE (Story 10.12, ai/tactics.ts decide -> ai/battery.ts):
   * the pose this hull will have when the server steps its turrets THIS tick
   * — the server steps the hull (STEP_ORDER `stepShips`) before `stepTurrets`
   * and `fireControl`, so the turret step and the pick both read the
   * post-move pose. Predicted with the shared `stepShip` from the hull's own
   * state, its rated kinematics and the helm this same decision submits
   * (collisions, a live boost and a slow are not modelled). `at` = the
   * decision's `now`; a stale or absent seat reads as the current pose.
   */
  nextPose?: { x: number; y: number; heading: number; speed: number; at: number } | null;
  /**
   * THE MINE SWEEP (Story 10.12, ai/battery.ts): the sighted hostile mine
   * the secondaries are sweeping THIS tick (`at` = the decision's `now`) —
   * the aim is the mine's, so the main battery does not click on it. A stale
   * or absent seat = not sweeping.
   */
  sweep?: { x: number; y: number; at: number } | null;
  // -------------------------------------------------------------------------
  // THE ATTENTION SEATS (bot difficulty tiers, epic-13 amendment 59 —
  // ai/attention.ts is their only writer; reset per life).
  // -------------------------------------------------------------------------
  /** The bot's tier, stamped at enroll. Absent (or 'hard') = perfect
   *  attention: the bot as it was. */
  difficulty?: BotDifficulty;
  /** A tiered bot's FOCUS (the `contacts` key `targetKey` carries) and the
   *  server ms it became the focus (its aim settles from then). */
  focusKey?: string | null;
  focusSince?: number;
  /** The selector's latest pick that is not (yet) the focus, and the server
   *  ms the pick first differed from the focus — the pick becomes the focus
   *  once that has lasted the tier's `focusSwitchMs`. */
  pendingKey?: string | null;
  pendingSince?: number;
  /** A late-noticing tier's hostile mines, by id → when each was first and
   *  last seen (forgotten `contactMemoryMs` after its last sight). */
  mineSeenAt?: Map<string, MineSighting>;
}

/** One remembered torpedo (ai/torpedoThreat.ts): its last revealed kinematics
 *  (`t` the reveal/update server ms) and whether it is this hull's OWN fish. */
export interface SeenTorpedo {
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  own: boolean;
  /** Server ms the bot first saw this fish (bot difficulty tiers: a
   *  late-noticing tier counts it only after `threatNoticeMs`). Optional so
   *  a hand-built record may omit it. */
  seenAt?: number;
}

/**
 * THE UN-BEACH MANOEUVRE'S LIVE STATE — one object rather than four loose
 * BotMind fields, because it is one two-stage machine: a full-astern BURST
 * with a captured rudder, then an EXIT-HEADING GRACE HOLD that commits to
 * whatever heading the burst finished on. `BotMind.unbeachUntil` is stage
 * one's clock (it is the field that predates the split); everything stage one
 * captured, plus the whole of stage two, lives here.
 */
export interface UnbeachState {
  /** The rudder held for the WHOLE burst, captured ONCE as it arms (the
   *  PROBED order's, ai/unbeachProbe.ts — fix wave P19) so it cannot flap
   *  tick to tick. */
  rudder: number;
  /** The throttle held for the burst — the PROBED order's (fix wave P19:
   *  ahead or astern, whichever frees the hull). */
  throttle: number;
  /** rad — the probed order's end heading: the hold's exit line after a
   *  successful AHEAD burst (an astern burst's hold keeps backing). */
  exitHeading: number;
  /** The orders that already FAILED on this grounding (consecutive failed
   *  bursts, fix wave P19): the next probe skips them. Absent = none. */
  failedOrders?: { throttle: number; rudder: number }[];
  /** Where the hull stood when the burst armed — the datum the "has it made
   *  real sternway yet" test measures against (CONFIG.bots.unbeachClearU). */
  fromX: number;
  fromY: number;
  /** Server ms the exit-heading hold runs until, and the heading it commits
   *  to. Both 0 while the burst is still running: the hold is armed by the
   *  burst's last tick, which is the first moment an exit heading exists. */
  holdUntil: number;
  holdHeading: number;
}

/**
 * What the brain returns to the driver each tick — pure INTENT, folded into
 * a validated InputMsg (and at most one spendPoint call) by the driver, which
 * owns all emission. The wire fields the decision deliberately cannot touch:
 * `fireT` is always 0 (a server-driven shooter never back-dates), `hornSeq`
 * is always 0 (bots never honk — question-gate B5), and every seq is the
 * driver's bookkeeping, not the brain's.
 */
export interface BotDecision {
  /** -1..1 engine order. */
  throttle: number;
  /** -1..1 rudder. */
  rudder: number;
  /** rad — world-space firing bearing (only consumed when firing/aiming). */
  aim: number;
  /** u — aim-point distance along the bearing (gun burst point). */
  aimDist: number;
  /** Loadout slot to fire this tick, or null to hold fire. A non-null value
   *  advances the mind's fireSeq exactly once. */
  fireSlot: number | null;
  /** The ability to press — its wire code (`InputMsg.act`, Story 10.5: 0
   *  Shift, 1 HULL REPAIR, 2 SMOKE) — or null. A non-null value advances the
   *  mind's actSeq exactly once. */
  act: number | null;
  /** THE HELD LEVEL (Story 8.15, amendment 103) — `InputMsg.held`, the
   *  machine gun's trigger. A LEVEL, never an edge: true on every tick the
   *  stream should run, and it NEVER advances fireSeq (a click edge on a
   *  mounted machine gun is inert server-side anyway). The stream only counts
   *  while the input's `slot` is 0 (the World's streamControl), so the driver
   *  leaves `fireSlot` null — and therefore `slot` 0 — on a held tick. */
  held: boolean;
  /** THE SECONDARIES LEVEL (Story 10.4) — `InputMsg.sec`, right mouse held.
   *  A LEVEL like `held`, never an edge; it fires along the same `aim` /
   *  `aimDist`. Optional so a decision built without it reads false. */
  sec?: boolean;
  /** Spend a banked level: an offer index, or null for no spend. Never
   *  negative (Story 8.8 retired the -1 heal sentinel). Only ever non-null on
   *  a deliberation tick (the decision cadence). */
  spendChoice: number | null;
}

/**
 * THE BRAIN SEAM — ai/tactics.ts implements this (composing ai/utility.ts
 * target/posture scoring, ai/profiles.ts priority tables and ai/spending.ts
 * boon policy). The driver calls decide() exactly once per live bot per tick,
 * AFTER the tick's observe, with:
 *   - `self`: the bot's own record (the sanctioned self-read — see BotSelf),
 *   - `mind`: its per-bot state (including the fresh view),
 *   - `port`: the narrow world port (clock, map, live ring),
 *   - `deliberate`: true on this bot's decision-cadence tick — the ONLY tick
 *     the brain may reselect its target, re-choose its posture or spend.
 *     Steering, avoidance, the un-beach machine and the trigger run every
 *     tick regardless (a bot that only steered every 5th tick would drive
 *     like a drunk). Defaults true so a single-decision test IS a
 *     deliberation.
 */
export interface BotBrain {
  decide(self: BotSelf, mind: BotMind, port: BotWorldPort, deliberate?: boolean): BotDecision;
  /**
   * The HELD decision (Story 7-6 wave 4) — the 'endgame' engage gate's
   * pre-release tick: perception still folds (parity — a human waiting out
   * the storm still watches their scope), the helm still sails the full ring
   * rhythm including escape and un-beaching, levels are still spent on the
   * decision cadence, but the bot NEVER targets, fires, or presses an
   * ability. The driver calls this instead of decide() while the gate is
   * closed; the weapons-hold is what makes a gated bot a pacing instrument
   * rather than a combatant.
   */
  decideHeld(self: BotSelf, mind: BotMind, port: BotWorldPort, deliberate?: boolean): BotDecision;
}

/** When a bot first and last saw one hostile mine (ai/attention.ts
 *  noteMines — kept only by a tier that notices threats late). */
export interface MineSighting {
  first: number;
  last: number;
}
