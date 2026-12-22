// @salvo/shared — single barrel for the real-time prototype.
// Wire types, kinematics, geometry, and deterministic mapgen used by both
// the Colyseus server and the Pixi client (client-side prediction).

/** Bumped on any breaking change to the client/server wire protocol.
 *  130 — 2026-12-22 THE LOADING STAGE (Eric, spec-map-maker.md). Two arena
 *  messages: `MSG.loading` (server->client LoadingMsg: the map seed, sent
 *  before the welcome so the browser builds the map while the server waits for
 *  its own) and `MSG.loaded` (client->server, no payload: this captain's game
 *  is built). The countdown waits for `loaded`, so an older client would hold
 *  every match it boards. No CONFIG change. Perception exception count stays
 *  SIX.
 *  129 — 2026-12-22 TWELVE PLAYERS (Eric, epic-14 amendment 6). PLAYER_CAP
 *  16 -> 12 (`CONFIG.map.playerCap`, `CONFIG.lobby.berths`), which the client
 *  reads. No message shape changes; the ocean is the same. Perception exception
 *  count stays SIX.
 *  128 — 2026-12-21 ONE FIXED MAP SIZE (Eric, epic-14 amendment 5). WelcomeMsg
 *  loses `playerCap`, and generateMap takes the seed alone: the ocean radius is
 *  `CONFIG.map.baseRadius` and nothing scales it by a player count
 *  (`CONFIG.map.capRef` and mapRadius() deleted). Same oceans as 127, cell for
 *  cell. Perception exception count stays SIX.
 *  127 — 2026-12-19 BINARY GAME MESSAGES (Eric, epic-14 amendment 3). The
 *  frame (`MSG.frame`) and the input (`MSG.input`) travel as raw bytes made by
 *  the hand-written codec in `wire/` (FrameEncoder / FrameDecoder,
 *  encodeInput / decodeInput), not as MessagePack objects: a frame says only
 *  what changed for that client since its last one, a keyframe opens every
 *  connection, reconnect and skipped tick, and every value still arrives
 *  exact. FrameMsg and InputMsg — what the game code sees — are unchanged.
 *  WelcomeMsg loses its unread `config` copy. The codec's field tables
 *  (`wire/schema.ts`: line order, event kind order) are wire contract: any
 *  edit there bumps this. No CONFIG change. Perception exception count stays
 *  SIX.
 *  126 — 2026-12-14 HOST-MANAGED LOBBY BOTS (Eric, epic-13 amendment TBD).
 *  The lobby's Bot-fill switch is gone: `POST /lobby/botfill` is replaced by
 *  `/lobby/bot/fill`, `/lobby/bot/add`, `/lobby/bot/tier` and `/lobby/remove`
 *  (bots and players); LobbyStateEvent drops `botFill` and gains `bots`
 *  (LobbyBot: id, slot, tier); LOBBY_REFUSAL gains `removed`; LOBBY_EVENT gains `removed`; lobby
 *  create/join bodies carry an optional random `browser` id (the removal ban). The link's
 *  HostMatchRequest gains optional `botTiers`. No arena wire change.
 *  125 — 2026-12-13 BOT DIFFICULTY (Eric, epic-13 amendment 59). `POST
 *  /queue/join`'s body gains an optional `difficulty: 'easy' | 'normal' |
 *  'hard'` (QueueJoinRequest, BOT_DIFFICULTIES), read for Vs AI only; the
 *  link's HostMatchRequest gains optional `botDifficulty`. No arena wire or
 *  client-read CONFIG change. Perception exception count stays SIX.
 *  124 — 2026-12-11 THE LOBBY ROSTER SHOWS EACH SHIP (Eric, epic-13 amendment
 *  47). The lobby stream's `state` roster (LobbyMember) gains `cls`, each
 *  member's ship class from their stored join options; `POST /lobby/join` with
 *  the caller's own `ticket` for that open lobby re-joins in place (the seat's
 *  join options replaced, a new roster pushed). No arena wire or CONFIG
 *  change. Perception exception count stays SIX.
 *  123 — 2026-12-11 ONE JOIN, THE KIND WITH THE REQUEST (Eric, epic-13 amendment 45). `POST
 *  /play/solo` is gone: Vs AI and Casual both knock on `POST /queue/join`,
 *  whose body gains `kind: 'casual' | 'vsai'` (QueueJoinRequest, QUEUE_KIND);
 *  a missing or unknown kind is a 400 `bad-request`. Each kind keeps its own
 *  limit and everything after the join. No arena wire or CONFIG change.
 *  Perception exception count stays SIX.
 *  122 — 2026-12-11 WARSPITE RELOAD 130 (epic-13 amendment 43). The CONFIG
 *  hull index the client folds for prediction changes: Warspite RELOAD
 *  100 → 130, ENGINES 80 → 95 (steerage 5.5 → 6.5, amendment 44). No
 *  wire-type change. Perception exception count stays SIX.
 *  121 — 2026-12-10 THE SEAT NAMES ITS BUILD (Story 13.5, R2). The queue and
 *  lobby streams' `seat` event becomes `{ seat, build, pv }` (QueueSeatEvent):
 *  `build` is the chosen game server's announced commit ('' when unknown) and
 *  `pv` its announced PROTOCOL_VERSION (0 when unknown); the site loads the
 *  game build whose protocol equals `pv` (`/game/<commit>/mount.js`) — by
 *  protocol, not commit. No arena wire or CONFIG
 *  change. Perception exception count stays SIX.
 *  120 — 2026-12-10 THE API ROW'S NAME (epic-13 amendment 36 (b)). The Meta
 *  API's public `GET /liveness` gains optional `apiName` (HC_SERVER_NAME, else
 *  RENDER_SERVICE_NAME) for the server tooltip's first row; and (amendment 37)
 *  the payload is PUSHED on `GET /liveness/stream` (LIVENESS_EVENT), never
 *  polled. No arena wire or CONFIG change. Perception exception count stays SIX.
 *  119 —2026-12-09 PER-SERVER LIVENESS (Story 13.4, AC 6). The Meta API's
 *  public `GET /liveness` gains `servers` (LivenessServer: name · status ·
 *  address — no ops figure) for the site's server tooltip. No arena wire or
 *  CONFIG change. Perception exception count stays SIX.
 *  118 — 2026-12-08 THREE SERVICES (Story 13.3, AC 20; epic-13 amendment 12).
 *  The queue and the private lobby leave the Colyseus wire: they are the Meta
 *  API's HTTP routes now (metaApi.ts). Gone from MSG: `queueStatus` ('q'),
 *  `seat`, `lobbyReady` ('lr'), `lobbySeed` ('ls'), `lobbyBotFill` ('lb'),
 *  `lobbyStart` ('lg'); gone from the contract: LobbyReadyMsg, LobbySeedMsg,
 *  LobbyBotFillMsg, LobbyResolveResponse and the lobby room's schema
 *  (LobbyState). QueueStatusMsg and LobbyPhase live on as HTTP shapes
 *  (metaApi.ts). The arena's own wire is unchanged; its public door is shut
 *  (a captain enters only on a seat the Meta API asked for, or by resuming),
 *  and the `pv` gate a real captain passes is the Meta API's.
 *  Perception exception count stays SIX.
 *  117 — 2026-11-27 HULL REPAIR COOLDOWN 75 → 60 s (Eric; cycle 257,
 *  0.20.15, epic-13 amendment 6). No wire shape changes. CONFIG the client
 *  reads: `hullRepair.cooldownMs` 75000 → 60000 (the ability's cooldown
 *  readouts and the card's haste law). Perception exception count stays SIX.
 *  116 — 2026-11-25 TORPEDO TUBES BY KIND (Eric; cycle 256, 0.20.14,
 *  epic-13 amendment 5). Boon catalog content: the `secondLauncherTube` line
 *  is DELETED (26 → 25 lines). No wire shape changes. CONFIG the client
 *  reads: each torpedo block gains `tubesPerLauncher` (light 3 / heavy 2 /
 *  supercav 1, the derived `stats.tubesPerLauncher` — sim/mountStats.ts) and
 *  `torpedo.damage` 200 → 150, `lightTorpedo.damage` 150 → 100,
 *  `supercavTorpedo.damage` 200 → 300; `phosphorShells.damage` 20 → 0 (all
 *  burn, 2026-11-26); `captiveMines.triggerRadius` 180 →
 *  250; `MAX_TUBES_PER_LAUNCHER` 2 → 3. Perception exception count stays SIX.
 *  115 — 2026-11-24 TORPEDO AND PHOSPHOR DAMAGE CUT (Eric; epic-12
 *  amendment 21): no wire shape changes. CONFIG the client reads (the card
 *  and weapon-box damage readouts): `torpedo.damage` 300 → 200,
 *  `lightTorpedo.damage` 250 → 150, `supercavTorpedo.damage` 300 → 200,
 *  `phosphorShells.damage` 50 → 20 and `phosphorShells.dps` 20 → 10.
 *  Perception exception count stays SIX.
 *  114 — 2026-11-23 MINES ROLL OFF THE STERN (Eric: "they'd just roll off
 *  the rack into the water"). No wire shape changes; a mine click's aim is
 *  ignored and every mine line drops at the new shared `mineDropPoint`
 *  (sim/aim.ts — dead astern, just clear of the transom), never denied
 *  out-of-arc. CONFIG the client reads: `mine.offset`, `mine.placeHalfArcDeg`
 *  and `mine.placeRange` are DELETED (the rear sector and the leash are
 *  gone); `bots` gains `mineReachU` / `mineAsternHalfArcDeg` (the bot mine
 *  tactics' old values, kept). Perception exception count stays SIX.
 *  113 — 2026-11-20 crates seen by the hull rule (epic-12 amendment 10,
 *  numbers re-checked at PR): Eric — "the xp crates and wrecks are not mines
 *  and they should be able to be visually seen by the same rules other ships
 *  are", "Exactly like a hull". No wire shape changes (`DropView` is still
 *  `{id,x,y,c}`), but the `drop` row now delivers a crate out to the
 *  observer's hull sight, and the client must draw it above the fog with the
 *  hull's fade (a 112 client would bury it under the fog). `FrameMsg.drops`
 *  is SENT ON CHANGE: absent = unchanged since the last list this client was
 *  sent (it used to mean "none"), present = the full list, `[]` when the last
 *  crate left; the first frame of a session or a resume carries it. CONFIG
 *  the client reads: `vision.crateKindSight` is RETIRED. Perception
 *  exception count stays SIX.
 *  112 — AIRDROPS AND SUPPLY DROPS (2026-11-19, Eric; epic-12 amendment 5;
 *  Story 12.4 (number re-checked at PR time)): `DropView.c` narrows to
 *  `'xp' | 'wreck'` (every airdrop is an XP crate; a wreck's `dp.g` carries
 *  its merged per-stat grants, an XP crate's none). CONFIG the client reads:
 *  `drops` loses `bonusMin` / `bonusMax` / `wreckRolls` / `indices` and gains
 *  `xpLevels`; `xp` gains `statRoll` (the level roll, new shared
 *  sim/levelRoll.ts); `offer.exhausted` is deleted (an empty draw banks
 *  nothing; `drawBonusIndex` is gone; the bonus fold is one point per `ib`
 *  count). The RADIO BEACONS ARE DELETED: `CONFIG.beacons` becomes
 *  `CONFIG.supplyDrops` (placement + timing dials, `crates`, `scatterU`),
 *  sim/beacons.ts becomes sim/supplyDrops.ts (`supplyCountFor`,
 *  `supplyCycleAt`, `supplyCycleStartMs`, `supplyLandMs`, `supplyDropLanded`,
 *  `SUPPLY_WIRE_SLOTS`), the schema's beacon fields are renamed to the
 *  supply chart and `SinkT` is dropped, and `TargetKind` loses `'beacon'`.
 *  Perception exception count stays SIX.
 *  111 — THE HULL HEALTH STEP (2026-11-18, Eric; epic-12 amendment 2(e) + (g);
 *  Story 12.3): `Contact.hb` (1..CONFIG.hullBar.blocks, `hullBlocks()` in the
 *  new shared sim/hullBlocks.ts) appended LAST and optional on the sighted
 *  contact row, after `lu`. A step, never the hp or a fraction; it rides that
 *  row's own visibility gate (never a radar paint, never an event), so it is
 *  not a seventh perception exception. Sent ONLY within the observer's
 *  name-tag reach, absent beyond it (Eric 2026-11-19, same unreleased bump). Supersedes epic-4 amendment 41 for
 *  sighted hulls only; wounded smoke (`sm`) is unchanged. New CONFIG.hullBar
 *  block (rides the welcome config snapshot).
 *  110 — ACOUSTIC HOMING STANDARD (2026-11-16, Eric; epic-11 amendment 20;
 *  cycle 242, 0.19.36): boon-catalog content — the light / heavy / captive
 *  homing tier steps are gone (they home from Tier I at the CONFIG reference
 *  rate, scaled in flight by the target's engine noise, server only); heavy
 *  reload 40 s, light damage 250, Iowa ARMOR 95.
 *  109 — WEAPON POWER (2026-11-16, Eric; epic-11 amendment 17; cycle 239,
 *  0.19.33): boon-catalog content — every weapon damage ladder is gone (a
 *  weapon's damage stays its Tier I base; each tier above I adds
 *  `CONFIG.armor.weaponPowerPerTier` = 10 POWER to that weapon's own hits at
 *  the server gate); supercav base damage 400 → 300; naval / fouling trigger
 *  factor 2/3 → 0.4 and captive trip ring 120 → 180. A mine shot to 0 hp is
 *  destroyed, never detonated (server only).
 *  108 — RAIN FIRST: THE STORM EYE AND PARTIAL SIGHT (2026-11-14, Eric;
 *  Story 11.6; epic-11 amendment 13; cycle 234, 0.19.28): wire shape — the
 *  schema loses `fogCut` (the coverage-target cut is gone; the rain is a pure
 *  shared function of the welcome's `fogSeed`, the zone clock and the live
 *  ring); the set of contacts a client is sent changed (a hull is sent while
 *  any point of its outline grid sees through rain + smoke; rain and smoke
 *  gate every eye row by optical depth). FrameMsg LOSES the `pc` channel and
 *  the `PlainContact` type (Eric 2026-11-15: the anonymous plain-hull tier of
 *  104 is removed — a hull is a full `Contact` out to the hull sight, fading
 *  with distance haze between the class-and-name sight and the hull sight),
 *  and the rain is there from the start line (no onset; the ring-0 state
 *  before the zone starts).
 *  107 — OWN SHELLS ALWAYS END ON SCREEN; SECONDARIES HIT WHERE THEY LAND
 *  (2026-11-13, Eric; epic-11 amendment 11; cycle 233,
 *  0.19.27): no wire shape change — the SET of events a client is sent
 *  changed, and the client relies on it: the firer is now sent the terminal
 *  `boom` of every gun shell he fired, however it ended (his track is retired
 *  by it), and a secondaries round ends in a landing `boom` (`hit` = the hull
 *  whose silhouette holds the landing point) instead of an interception boom
 *  on the first hull along its path.
 *  106 — GUN CADENCE RETUNE (2026-11-13, Eric; epic-11 amendment
 *  9; cycle 232, 0.19.26): wire shape — `OwnShip.sec` loses
 *  `locked` (full heat never locks any more; it carries `heat` only). The
 *  CONFIG the client reads changed: `mainBattery.reloadMs` 10000 -> 15000;
 *  `secondaries.rateMs` RETIRED for `coldRatePerS` / `hotRatePerS`,
 *  `overheatMs` 4000 -> 10000, `coolMs` 6000 -> 10000.
 *  105 — HULL-SCALE DISPERSION (2026-11-13, Eric; epic-11 amendment 8; cycle
 *  231, 0.19.25): no wire shape change — the CONFIG the client reads changed:
 *  `dispersion.alongFrac` 0.01 -> 0.02 and `acrossFrac` 1/3 -> 0.2 (the aim
 *  oval is drawn from them, so a stale client would draw the wrong pattern).
 *  104 — Story 11.2 THE HECTOMETER RULER AND REAL REACH (2026-11-12, Eric's
 *  rulings R1–R20; 104 is confirmed: cycle 227, 0.19.21): FrameMsg gains the optional `pc` channel (PlainContact
 *  {h,x,y,heading,speed} — a hull seen by eye beyond the class-and-name reach
 *  and inside the plain-hull reach, under an anonymous per-observer handle;
 *  no class, no roster id, no turret / launcher angles; omitted when empty).
 *  The CONFIG the client reads changed: the twelfths ladder retires — every
 *  reach is a named hectometer fact (`vision.sight` 200 hm, new
 *  `vision.hullSight` / `splashSight` / `shellSight` / `torpedoSight` /
 *  `mineSight` / `crateKindSight` (retired at 113), `vision.radar` 400 hm, the weapon reaches);
 *  `vision.detect` / `detectFactor` / `muzzleFlashFactor` / `dropout` and
 *  `torpedo.homingMaxRangeU` are RETIRED; every torpedo kind gains `runU` /
 *  `runUAtV` and the equipment row `runU`; hull `battery.reachFrac` replaces
 *  the RANGE index. RANGE LEAVES THE INDEX (`INDEX_IDS` five; the `range`
 *  catalog line, stat path and `EffectiveStats.range` are gone — catalog
 *  content changed), so the maxed-hull roll and the airdrop crate kinds
 *  roll five. Perception exception count stays SIX.
 *  103 — Story 11.1 REAL DISPERSION (2026-11-12, Eric's rulings R1–R17): the
 *  CONFIG the client reads changed — `gunAttenuation` RETIRED (damage is flat
 *  with range), `mainBattery.traverseDegPerS` / `onTargetDeg` RETIRED (no
 *  traverse: a turret or launcher fires only inside its arc, at the aim
 *  point), `dispersion` new (the preview's ellipse). The wire SHAPE is
 *  unchanged: `OwnShip.turrets[].a` / `launchers[].a` and `Contact.tu` /
 *  `lu` now carry the DERIVED angle (at the aim inside the arc, rest
 *  otherwise); a burst's center is the shell's dispersed landing point. No
 *  landing point, seed or origin ever reaches a client before a shell lands.
 *  Every shell of one main-battery salvo flies PARALLEL to the salvo bearing
 *  (station → aim center), leaving abreast off the muzzle line, each to its
 *  own landing — so the reveals of one salvo carry ONE velocity direction and
 *  their tracks never intersect: an observer gets the back-bearing line set
 *  (as one shell always gave), NOT the aim point or the shooter's range by
 *  triangulation. What it can still read: the salvo's lateral spread, which
 *  scales with the (station → center) range at `dispersion.acrossFrac ×
 *  alongFrac` — a noisy statistical range hint over 2–3 samples, of the order
 *  of 1 u per 300 u of range. The per-shell seed is an HMAC under a per-room
 *  random key (server World `mintShell`), independent of every other stream.
 *  CONFIG `mainBattery.barrelSpacingU` is RETIRED (no client reads it).
 *  102 — Story 10.13 THE SOUND PASS (2026-11-11, Eric's ruling: four
 *  selectable horns — Foghorn, Whistle, Bell, Sad Trombone): the
 *  horn CATALOG's content widens, `HORN_IDS` = ['standard', 'whistle', 'bell',
 *  'trombone'] ('standard' stays the Foghorn's id and the default; the airhorn
 *  was dropped — Eric may add his own later). The wire SHAPE is unchanged — the `horn`
 *  join option and FoghornEvent.h carry a wider id space, and an older client
 *  would fold a new id to the default voice, so the gate is bumped to keep
 *  every client hearing the horn its owner chose.
 *  101 — Story 10.9 THE AIRDROPS (cycle 219, 0.19.13, epic-10 amendment 18,
 *  Eric's rulings R1–R4 of 2026-11-08): FrameMsg gains the optional,
 *  sight-gated contact-like channel `drops` (DropView {id,x,y,c}, `c` the
 *  crate's KIND only — an IndexId or `'wreck'`; the amount is rolled at
 *  pickup, Eric 2026-11-08; omitted when empty, the litZones rule) and
 *  GameEvent gains the self-private `dp` kind (DropPickupEvent {k,id,t,g},
 *  `g` the `[IndexId, n]` rolls granted at pickup, delivered only to the
 *  collector); CONFIG the client reads gains `drops`; new shared
 *  sim/drops.ts (count law, `rollKind` / `rollPickup`, `dropTouches`,
 *  `isDropKind`, `isDropRoll`) and radarRaster `paintDiscCoverage` (a drop's radar paint
 *  is a plain anonymous `blip` — no new blip shape on the wire). Perception
 *  exception count stays SIX.
 *  100 — Story 10.8 THE RADIO BEACONS (Eric 2026-11-06, epic-10 amendment
 *  14, rulings R1–R13): the SCHEMA shape changed — ArenaState gains the flat
 *  public beacon fields (`beaconCycle`, `beaconCount`, `bcn0..7X` / `Y` /
 *  `SinkT`; no new Schema class, no ArraySchema), from which the client
 *  derives every beacon's phase, rate and body through the shared
 *  `sim/beacons.ts` model (`beaconStateAt`, `zoneGroupMs`) and the CONFIG the
 *  client now reads (`CONFIG.beacons`); `TargetKind` gains `'beacon'`. The PvE
 *  DRONE FLEET IS RETIRED: on the wire `Contact.aggro`, `SunkEvent.vcls` and
 *  `SunkEvent.kcls` are gone and `HullId` narrows to `ShipClassId` (no drone
 *  hull id can ride `Contact.cls`); CONFIG the client read is deleted
 *  (`drones`, `fleet`, `xp.droneTierLevels`, the drone hull-id exports,
 *  `fleetHullIds` / `fleetLevels`); `loadoutFor` / `slotsWithCards` lose the
 *  `fleet` parameter. Catalog CONTENT unchanged. No beacon id ever enters a
 *  frame; perception exception count stays SIX.
 *  99 — Story 10.7 OFFER COMPOSITION (Eric 2026-11-06, epic-10 amendment 13,
 *  rulings R1–R4): OwnShip gains the REQUIRED `rd` (the captain's one
 *  countdown REDRAW is used — server truth, self-private, replacing the
 *  client's inference so the pip survives a reconnect); the offer draw law
 *  changed — `drawOffer` deals the four-slot TYPE plan [ship, equipment,
 *  wildcard, wildcard] (a wildcard a 50 / 50 flip), the kind-share stage
 *  (epic-8 amendment 92) and the level-zero weapon guarantee (amendment 93)
 *  are retired, and a hull with nothing dealable banks no level (`pts` 0):
 *  each level it earns becomes a +1 BONUS POINT on a random index (R5), which
 *  OwnShip carries as the REQUIRED `ib` (self-private, the non-zero counts per
 *  index) and the client folds through `effectiveStats()` for prediction.
 *  `BoonOffer` stays line ids; no slot type rides the wire. Perception
 *  exception count stays SIX. R6 (2026-11-06): the INTEL sweep cap is gone —
 *  `CONFIG.vision.sweepRpmMax` is deleted and the sweep is the plain linear
 *  INTEL law for cards and bonus points alike (a derived-stat change both
 *  sides fold); R7: a sinking / sunk hull's exhausted levels are dropped.
 *  98 —Story 10.6 THE CATALOG UNDER THE INDEX (Eric 2026-11-05, epic-10
 *  amendment 12): torpedoes leave deck LAUNCHERS and mines leave RACKS —
 *  OwnShip gains optional `launchers` (per launcher: angle + per-tube reload,
 *  present while the torpedo slot is filled) and `racks` (per rack: mines +
 *  its one clock, present while the mine slot is filled), both self-private
 *  and appended LAST; the torpedo and mine entries of `OwnShip.ammo` become
 *  SUMMARIES of them (`launcherSummary` / `rackSummary`); Contact gains
 *  optional `lu` (a sighted hull's launcher angles in whole degrees off rest —
 *  appended AFTER `tu`, angles only, under the contact row's own gate);
 *  `CloudView` gains `lifeMs` / `r0` / `r1` (the cloud's stamped life and
 *  size); the three fixed torpedo launch sectors are RETIRED (`ArcShape` gains
 *  `launcher`; CONFIG `torpedo` / `lightTorpedo` / `supercavTorpedo` lose
 *  `offset` / `halfArc`; `torpedoSpawn` is gone for `torpedoLaunchPoint`);
 *  CONFIG the client reads changed (`launcher` new, `shipClasses.*.launchers`
 *  stations, `index.rudder` and every hull's `rudder` deleted, the R8 / R9
 *  ability bases); EffectiveStats loses `rudder` and gains the four mount
 *  counts and the per-ship `repair` / `smoke` blocks; catalog CONTENT changed
 *  (eight SHIP ladders, ten WEAPON lines on the per-weapon RELOAD bonus, four
 *  one-off WEAPON cards; no tier steps a capacity). Perception exception
 *  count stays SIX.
 *  97 — Story 10.5 THE KIT RETIRE AND THE THREE EQUIPMENT SLOTS (Eric
 *  2026-11-05, epic-10 amendment 11): the consumable kit is GONE — join option
 *  `kit`, `OwnShip.kit`, `ConsumableKit` / `ConsumableId`, the `stock` effect
 *  and the `consumable` line and draw kinds; SLOT_COUNT 9 → 5 (`InputMsg.slot`
 *  0..4, `OwnShip.ammo` length 5) with slots 2 / 3 / 4 the torpedo / mine /
 *  special-shell FAMILY slots (one kind per slot); `InputMsg.actSlot` is
 *  REPLACED by `InputMsg.act` (the ability's wire code: 0 Shift, 1 HULL
 *  REPAIR, 2 SMOKE); OwnShip gains `repairReadyAt` / `smokeReadyAt` (the two
 *  fixed cooldowns — self-private, omitted while ready) and loses `shield`,
 *  `buoyShield`, `speedBuoyAt`; `DecoyView`, `FrameMsg.decoys`,
 *  `BlipEvent.src` and `DropEvent` (`dp`) are deleted with the buoys and the
 *  drone drops; `BurstEvent.r` (a flash burst's tiered radius, present iff
 *  `f`, appended LAST, under the burst's unchanged gate); `DeniedView.act`
 *  (the denied ability's code, appended LAST); catalog CONTENT changed (28 →
 *  21 lines: −hullRepair −shieldBlock −countermeasure −radarBuoy −healingBuoy
 *  −shieldBuoy −speedBuoy; `supercavTorpedo` / `dazzleShells` /
 *  `foulingShell` are EQUIPMENT ids and lines with five tiers); CONFIG the
 *  client reads moved (`shieldBlock` / `buoy` / `droneDrops` deleted, `regen`
 *  back, the R1 / R2 cooldowns, the R4 reloads, the R7 radius steps);
 *  `TargetKind` loses `decoy`. Perception exception count stays SIX.
 *  96 — Story 10.4 THE FOUR BATTLESHIPS (Eric 2026-11-04, epic-10 amendments
 *  7 and 9): the class id space is `yamato` / `bismarck` / `warspite` / `iowa`
 *  (`torpedoBoat` / `battleship` / `mineLayer` are gone — `OwnShip.cls`,
 *  `Contact.cls`, the join option); slot 0 mounts the new `mainBattery`
 *  equipment id (`EquipmentId` + its stat row; `OwnShip.ammo[0]` is the
 *  battery SUMMARY — turrets ready + soonest reload); InputMsg.sec (right
 *  mouse held, REQUIRED boolean); OwnShip.gun is REPLACED by OwnShip.shift
 *  (the seat's Shift pick) and OwnShip gains `turrets` (per-turret angle +
 *  reload) and `sec` (secondaries heat + lock), all self-private; Contact.tu
 *  (a sighted battleship's turret angles in whole degrees off rest — optional,
 *  appended LAST, angles only); the join option `gun` is retired for `shift`;
 *  CONFIG the client reads changed (`shipClasses` — four hulls with
 *  `battery`, no `shift` field; `mainBattery` and `secondaries` new);
 *  EffectiveStats gains `secondaryRangeU`; the Regatta hue exports are gone
 *  (the roster color field is the server's to drop). Perception exception
 *  count stays SIX.
 *  95 — Story 10.3 THE INDEX MODEL (Eric 2026-11-04, epic-10 amendment 8):
 *  the client reads the stat block, and it changed shape — EffectiveStats
 *  gains the authored indices `reload` / `engines` / `rudder` / `intel` /
 *  `range` (with `armor` / `power` seeded at 100), loses `regen`, and derives
 *  `kinematics.maxSpeed` / `turnRate` / `sweepRpm` / `cooldownScale` from
 *  them; `HullEnvelope` gains `index` and loses `maxSpeed` / `turnRate`;
 *  every hull is 1000 hp (`CONFIG.shipClasses.*.hp`, read by the client);
 *  catalog CONTENT changed (the six ship ladders write their own indices, the
 *  HULL POINTS / PASSIVE HEALING lines are gone — 30 → 28 — and
 *  `armorPiercing` / `speed` / `turning` / `radarSweep` are `power` /
 *  `engines` / `rudder` / `intel`; the weapon damage rungs re-ruled); CONFIG
 *  the client reads moved (`index` new, `regen` deleted, every damage dial,
 *  `ram`, `zone.stormDps`, `hullRepair`, `shieldBlock.hp`, the drones).
 *  Nothing new rides the wire; `OwnShip.hp` stays 0–1000 raw. Perception
 *  exception count stays SIX.
 *  94 — FLASH SHELLS re-cut (Eric 2026-10-29, THE WHITEOUT LAW): a flashed
 *  hull's truesight is 0 through `rampMs + holdMs`, then grows linearly to the
 *  full sightRange across `clearMs`; `OwnShip.dazzledUntil` = hit + 10 s
 *  (`FLASH_WINDOW_MS`, the sum); `effectiveSight(stats, dazzledUntil, now)`
 *  replaces the boolean; `CONFIG.flashShells` shape changes (durationMs +
 *  sightFraction → rampMs / holdMs / clearMs — the client reads it);
 *  BurstEvent.f (flash burst tag — present only on a FLASH SHELLS round's
 *  burst, under the burst's unchanged visibility gate, appended LAST).
 *  93 — Story 10.9 THE FLASH SHELL AND THE FOUR BUOYS (Eric 2026-10-27/28,
 *  epic-10 amendments 2 and 4): catalog −decoyBuoy +dazzleShells +radarBuoy
 *  +healingBuoy +shieldBuoy +speedBuoy (26 → 30 lines, catalog content is
 *  wire contract — `LINE_IDS` order is the fold); OwnShip.dazzledUntil /
 *  buoyShield / speedBuoyAt (self-private, omitted when inactive);
 *  DecoyView.kind for every observer + own-only sweep/until; BlipEvent.src
 *  (buoy-origin paints — self-private, the owner's own RADAR BUOY id).
 *  Perception exception count stays SIX.
 *  92 — Story 10.1 FOUR CONFIGURABLE CONSUMABLE SLOTS (Eric 2026-10-25/27,
 *  epic-10 amendments 1(c) and 3): the consumable KIT rides the seat (join
 *  option `kit`, validated by `isConsumableKit`, fail-open to `DEFAULT_KIT`)
 *  and comes back self-privately as `OwnShip.kit`; SLOT_COUNT 11 → 9
 *  (`InputMsg.slot` / `actSlot` 0..8, `OwnShip.ammo` length 9), the four kit
 *  slots 5..8 on keys 1–4 bound per ship by the kit (`CONSUMABLE_KEY_ORDER`
 *  deleted); the draw deals no consumable outside the kit; the
 *  `countermeasure` line's player-facing name is SMOKE SCREEN again (id
 *  untouched). Perception exception count stays SIX.
 *  91 — THE ENTIRE SWEEP (Eric 2026-10-21, epic-9 amendment 210): the server
 *  paints radar returns at every distance inside radar range (no sight-radius
 *  inner edge on blips, decoy paints or wakes; amendment 163 superseded) and
 *  the client no longer synthesizes echoes for sighted hulls — an old client
 *  on this server would double-paint the sight circle, so the gate moves.
 *  90 — Speedboat hp 250 → 300 (Eric 2026-10-19, epic-9 amendment 209):
 *  CONFIG.shipClasses.torpedoBoat.hp, which the client reads — the own
 *  hull's maxHp through effectiveStats (HP bar, upgrade previews), the
 *  predictor's ramming mass (setOwnMass) and the class-select HULL pips;
 *  nothing new on the wire.
 *  89 — Story 9.12: catalog content + CONFIG gun/machineGun/flak/
 *  gunAttenuation (retired 2026-11-12, Story 11.1)/torpedo/lightTorpedo/
 *  supercavTorpedo/mine/captiveMines read
 *  by the client; nothing new on the wire.
 *  88 — Story 9.10 fog tune 3 (Eric 2026-10-16 on staging, epic-9 amendment
 *  179): the shared field the client draws from changes shape — density is
 *  0 beyond the ocean's rim — so an OLD client would draw fog past the rim
 *  where the new server has none (nothing new rides the wire; the own-bank
 *  sight rule is server-side and needs no bump by itself).
 *  87 — Story 9.10 fog tune 2 (Eric 2026-10-16 on staging, epic-9 amendment
 *  178): CONFIG.fog, which the client reads — spinPeriodMs becomes spinRimU
 *  (a rim speed, 1 u/s), windU 1, and coverage counts solid fog
 *  (density ≥ ½) so the 20–25 % dial is dense fog.
 *  86 — Story 9.10 fog tune (Eric 2026-10-16 on staging, epic-9 amendment
 *  177): CONFIG.fog, which the client reads, gains spinPeriodMs/spinShear
 *  (the field spins about the ocean center with shear, direction a
 *  per-match coin flip) and changes coverage 20–25 %, drift 3.5 u/s,
 *  cutRatePerS 0.04; the field builder takes the ocean radius.
 *  85 — Story 9.10 Fog Banks: WelcomeMsg gains fogSeed and the client reads
 *  CONFIG.fog; the schema gains fogCut (ArenaState); no per-observer fog
 *  channel (the field is derived on both sides).
 *  84 — Story 9.9 Armor Piercing: K 100, ARMOR +20/card, HUNKER +100 (was
 *  DAMAGE CUT, id renamed), new ARMOR PIERCING ladder (catalog content),
 *  OwnShip.hunkerUntil wire field renamed (epic-9 amendments 144–147).
 *  83 — Story 9.8 staging (Eric 2026-10-14, epic-9 amendment 141): the
 *  MULTI-SPECTRAL CM cloud is 150 → 300 u (was 200 → 500) — `CONFIG.countermeasure`
 *  is read by the client to derive the cloud from the wire {id,x,y,t0}, so a
 *  mixed pair would draw different clouds. Nothing new rides the wire.
 *  Perception exception count stays SIX.
 *  82 — Story 9.8 THE TWELFTHS LADDER (Eric 2026-10-13/14, epic-9 amendments
 *  102–109, 121–137): sensor ladder twelfths of 1500 u (sight 500,
 *  flash/smoke 750, far anchor 1000, radar 1500), weapon ranges per-weapon
 *  tiered dials on the ruler (the client reads them through the fold),
 *  server-side radar dropout 1000–1500 (a missed paint never leaves the
 *  server); the same bump covers the 16-captain / 10,000 u ocean (map 5000,
 *  rings 10000 → 7000 → 4000 → 2000 → 0 — a same-seed ocean differs again),
 *  cannon 12/12/15/15/18 and flak 20/28/36/44/52 with the flak rim falloff,
 *  fleet waves 16/8/4 and `FoghornEvent.v` widened to 1..12. Nothing new
 *  rides the wire. Perception exception count stays SIX.
 *  81 — Story 9.7 ARMOR (Eric 2026-10-13, epic-9 amendments 86–88): catalog
 *  content (new `armor` ladder, seated right after `hullPoints`),
 *  `CONFIG.armor` + `CONFIG.hunker.armorBonus` read by the client through
 *  the fold (`effectiveStats().armor` / `.damageMultiplier`, the barrel's
 *  `damageMultiplierFor`); the cut's flat ×0.5 deleted, window 8 s → 10 s;
 *  nothing new rides the wire. Perception exception count stays SIX.
 *  80 — Story 9.6 (Eric 2026-10-11/13, epic-9 amendments 27–29, 90–97):
 *  catalog content — `armor` → `hullPoints` (+50 ×5, heals on grant),
 *  SPEED/TURNING cap 5, new universal ladder `passiveHealing` (+0.6 %/s
 *  missing hull and −1 s wait per card); `CONFIG.regen.missingPctPerS`
 *  0.01 → 0.02 read by the client through `effectiveStats().regen`. Nothing
 *  new on the wire. Perception exception count stays SIX.
 *  79 — Story 9.5 (Eric 2026-10-12, epic-9 amendments 73–82): the client
 *  reads CONFIG.ram and runs the shared hull-contact resolver
 *  (`resolveHullContacts`, sim/contact.ts) in prediction, so same-seed sims
 *  differ at the hull-contact seam. No new wire field or event; perception
 *  exception count stays SIX.
 *  78 — Story 9.4 (Eric 2026-10-11, epic-9 amendments 61–68): FLASH SHELLS →
 *  FOULING SHELL; `OwnShip.dazzledUntil` → `fouledUntil`; new
 *  `FrameMsg.foulZones` channel (`FoulZoneView` {id,x,y,r,until,by}, the burn
 *  zone's shape and gate); catalog content (`dazzleShells` → `foulingShell`,
 *  `CONFIG.flashShells` → `CONFIG.foulingShell`, read by the client).
 *  Perception exception count stays SIX.
 *  77 — Story 9.3 session 2: smoke is a client overlay; CONFIG.countermeasure
 *  shrinks to lifeMs/r0/r1 (the client reads it); nothing hidden server-side
 *  any more.
 *  76 — Story 9.3 (Eric 2026-10-11, epic-9 amendments 40–47): smokeScreen →
 *  countermeasure (cloud; catalog content, CONFIG.countermeasure
 *  replaces CONFIG.smokeScreen), OwnShip.inSmoke deleted, FrameMsg.smoke →
 *  clouds (CloudView {id,x,y,t0}; then a seeded pixel cloud — removed at 77).
 *  Perception exception count stays SIX.
 *  75 — cycle 172 (Story 9.2, Eric 2026-10-11, epic-9 amendments 21/31):
 *  every consumable has a fixed key — SLOT_COUNT 9 → 11 (`InputMsg.slot` /
 *  `actSlot` 0..10, `OwnShip.ammo` length 11), each consumable kind bound to
 *  one slot (5..10 in CONSUMABLE_KEY_ORDER, no packing; `beltFull` gone);
 *  CHAFF retired (catalog content, `CONFIG.chaff`, `OwnShip.chaff` and
 *  `OwnShip.chaffGhosts` gone). Perception exception count stays SIX.
 *  74 — cycle 171 (Story 9.1, Eric 2026-10-08): the mine / torpedo DETECT
 *  rung 3/8 → 4/8 (CONFIG.vision.detect = sight, detectFactor 0.75 → 1 —
 *  read by the client's torpedo cull and wake reach). Mine glyphs re-cut
 *  (client-only). Perception exception count stays SIX.
 *  73 — cycle 170 (Story 9.1 session 2, Eric after playing the 11,000 u
 *  ocean): CONFIG.map.baseRadius 5500 → 4000 (diameter 8,000), the ring
 *  ladder [2500, 1500, 1000] (8000 → 5000 → 3000 → 2000 → 0) and
 *  CONFIG.zone.stormDps becomes the damage RAMP [1, 2, 3, 4, 5] by close
 *  (the client derives the map and the storm locally; a same-seed ocean
 *  differs again). Perception exception count stays SIX.
 *  72 — cycle 169 (Story 9.1, the tuning pass): THE OCEAN — CONFIG.map
 *  .baseRadius 2800 → 5500 (the same seed now builds a different ocean, the
 *  PV 36 precedent), TERRAIN_PARAMS cover 2.5 % → 10 %, and CONFIG.zone
 *  carries the ring ladder literally (`ringRadii` [3500, 2000, 1000];
 *  `ringSteps` / `terminalSightFactor` retired from the shipped config) —
 *  the client derives the storm rhythm and the map locally from all three.
 *  Perception exception count stays SIX.
 *  71 — cycle 167: private lobbies: CONFIG.lobby read by the client, arena
 *  mode 'private'; new lobby-room channels lr/ls/lb/lg and shared
 *  sim/seedText.ts (host seed text → uint32). Perception exception count
 *  stays SIX.
 *  70 — cycle 166: catalog content — the three deck-gun ladders re-authored
 *  to Eric's 2026-10-02 tables (amendment 232): CANNON damage 16/16/18/18/21
 *  (base 15→16; +2 at III, +3 at V) with a barrel on the rungs to II and IV
 *  (1/2/2/3/3); MACHINE GUN +4 shells and −50 ms per rung, +1 damage at II
 *  and IV only; FLAK damage +8 per rung (12/20/28/36/44) with a turret at II
 *  and IV (1/2/2/3/3). CONFIG.machineGun maxAmmo 16→12, rateMs 350→300,
 *  reloadMs 10000→12000, damage 4→5; CONFIG.flak.reloadMs 4000→3500;
 *  CONFIG.gun.damage 15→16; CONFIG.instantReload.reloadMs 45000→60000 — the
 *  refit card and tooltips print these from CONFIG.
 *  Perception exception count stays SIX.
 *  69 — cycle 163: new self-private `dp` GameEvent (DropEvent {k,id,boon} —
 *  a consumable stocked by a drone kill, Eric 2026-10-01), riding the
 *  killer's frame only like `pt`/`bn`; server-only CONFIG.droneDrops (the
 *  client does not read it). Perception exception count stays SIX.
 *  68 — cycle 162: MineView.c rides for every observer (Eric 2026-10-01);
 *  OwnShip.chaffGhosts (self-private owner fake paints); chaff.radius
 *  120→180, smokeScreen r0/r1 ×1.5 — the client draws both from CONFIG.
 *  Perception exception count stays SIX.
 *  67 — cycle 161: STAR SHELLS burst damage 10→20 / PHOSPHOR SHELLS burst
 *  20→10 by tier (swapped, Eric 2026-10-01, amendment 208); FLAK reload
 *  6 → 4 s at tier I (amendment 210); the refit card and tooltips print
 *  these values from CONFIG.
 *  66 — CONFIG.mine.hitRadiusU read by the client; mine hit masks (machine
 *  gun gains `mine`, broadside/phosphor lose it) — Eric 2026-10-01,
 *  amendment 200.
 *  65 — catalog content: DECK GUN TURRET and DECK GUN BARREL deleted; the
 *  second turret and second barrel are CANNON tier III / V rungs, the flak
 *  turrets are FLAK tier III / V rungs (Eric 2026-09-30).
 *  64 — catalog content: the machine-gun ladder authors rateMs (−40/−40/
 *  −40/−30 ms, 0.35 → 0.20 s); the stats row drops idleReloadMs — cycle 158.
 *  CONFIG.machineGun.rateMs 500 → 350 and reloadMs 15000 → 10000 (Eric
 *  2026-09-30); the swap starts the tick the stream stops (server-only).
 *  Self-private OwnShip.chaff?: {x, y, until} (the owner's live chaff
 *  cloud, amendment 191 — rides `you` only).
 *  Perception exception count stays SIX.
 *  63 — smoke puff radii 40/60 → 82.5/165 u (the client derives the disc
 *  from the shared curve) — cycle 156. CONFIG.smokeScreen.r0/r1 become 1/8
 *  and 2/8 of intel range (Eric 2026-09-30); CONFIG.regen.outOfCombatMs
 *  30000 → 15000 rides along (server-only). Perception exception count stays
 *  SIX.
 *  62 — Story 8.19 Wake Drafting: OwnShip.draft?: number (self-private,
 *  omitted when 0 — the wake-draft lift the server folded into this hull's
 *  forward cap this tick, the exact double, so the predictor's
 *  `draftedKinematics` fold matches); CONFIG.wake.draft {lift,
 *  halfWidthBeams} (Eric rulings 2026-09-30, epic-8 amendments 151–155).
 *  Perception exception count stays SIX.
 *  61 — Story 8.18 Smoke Screen: FrameMsg.smoke channel (SmokeView
 *  {id,x,y,t0} — no owner, no own-flag); smokeScreen stub flipped (a new
 *  dealable consumable); CONFIG.smokeScreen read by the client (incl.
 *  `inSmokeSightFraction`, amendment 149); `OwnShip.inSmoke?: true` (self-
 *  private, omitted when false — the hull's centre is inside a live puff, so
 *  the client's `effectiveSight(stats, dazzled, inSmoke)` mirror matches the
 *  server's); perception exception count stays SIX.
 *  60 — Story 8.17 Catalog v3: Star Shells, Broadside, Phosphor, Flash (Eric
 *  rulings 2026-09-29, epic-8 amendments 129–135) — LitZoneView loses
 *  phos/daz; FrameMsg.burnZones (BurnZoneView); phosphorShells becomes an
 *  EquipmentId, dazzleShells a ConsumableId (FLASH SHELLS); CONFIG gains
 *  phosphorShells + flashShells, starShells gains damage (and loses its three
 *  doctrine fields); catalog: star/broadside/phosphor ladders, add-ons gone
 *  (26 lines, 117 cards). Perception exception count stays SIX.
 *  59 — Story 8.16 Catalog v3: Shield, Chaff, Decoy (Eric rulings 2026-09-29,
 *  epic-8 amendments 116–124) — `OwnShip.shield?` (self-private),
 *  `FrameMsg.decoys?` (`DecoyView`: `by` for every observer, `hp` own-only),
 *  `FrameMsg.buoys` + `BuoyView` + the `src` blip tag DELETED (radar buoy
 *  gone, with its `EquipmentId` and stat row), `CONFIG.shieldBlock/chaff/
 *  decoyBuoy`; shieldBlock/chaff/decoyBuoy stubs flipped (catalog content).
 *  Perception exception count stays SIX.
 *  58 — Story 8.15 (Eric rulings 2026-09-28, epic-8 amendments 97–110):
 *  `InputMsg.held` (required boolean, malformed drops the message), the shell
 *  reveal's optional `w` family field ('cannon'|'mg'|'flak' — the ONE declared
 *  disclosure widening, amendment 89(i); torpedo reveals unchanged),
 *  `OwnShip.hunkerUntil?` (self-private), catalog content
 *  (missile/monitor/heatSeeking deleted; machineGun/flak become the mountable
 *  guns' ladders; LINE_IDS 29 → 26), the Shift ids. Perception exception
 *  count stays SIX; the reveal shape gains exactly one optional key.
 *  57 — Story 8.14: decks and the match pool retired; the seat carries `gun`
 *  (join option, default deckGun); `OwnShip.gun`; the deck door/4402 refusal
 *  and `deckId`/`deckOverride`/`poolOverride` join keys are gone;
 *  `CONFIG.deck`/`CONFIG.pool` deleted (the client reads `CONFIG.offer`).
 *  THE COMMON POOL (Eric rulings 2026-09-21/22, epic-8 amendments 89–95): no
 *  card is class-locked and none is brought — every dealable catalog line is
 *  drawable by every captain, bounded by `cap`, the three weapon slots and the
 *  mounted gun, through the two-stage draw in sim/draw.ts. Catalog CONTENT is
 *  unchanged, but WHAT A CAPTAIN CAN BE DEALT is not, and the join contract
 *  moves in three ways a stale client cannot survive: it would send a `deckId`
 *  nothing reads, it would not send `gun`, and it would replay its own loadout
 *  without one. `CONFIG.offer` gains the `weighting` block (factor 0.75 /
 *  floor 0.25) inside the welcome CONFIG snapshot. No new event kind, no
 *  change to any spatial shape, and THE PERCEPTION EXCEPTION COUNT STAYS AT
 *  SIX — the take ledger, the per-ship weights and every other captain's `gun`
 *  stay server-side.
 *  56 (Story 8.13): CATALOG V3 — TORPEDOES AND MINES (Eric rulings
 *  2026-09-19, epic-8 amendments 74–84). ONE bump covering two independent
 *  breaks.
 *  (1) CATALOG CONTENT CHANGED, and catalog content IS wire contract (the
 *  convention from 13). Five equipment lines gained their tiers II–V (LIGHT
 *  TORPEDO, HEAVY TORPEDO, NAVAL MINES, CAPTIVE MINES, FOULING MINES), and —
 *  the part a stale client cannot survive — FOUR LINES CHANGED KIND OR
 *  EXISTENCE: `supercavTorpedo` moved from the equipment id space to the
 *  CONSUMABLE one (a prime-and-click belt fish with no reload and no tiers,
 *  amendment 74), `foulingMines` moved the other way from add-on to EQUIPMENT
 *  line (amendment 81), `acousticHoming` is DELETED outright because homing
 *  became a numeric tier stat on the torpedo rows (amendment 80), and a new
 *  stub consumable `depthCharge` takes its place in `LINE_IDS` (amendment 83).
 *  The count stays 29 lines; the physical card total moves 114 -> 122. Both
 *  default decks re-cut with it (TB closes on one SUPERCAV TORPEDO, ML on one
 *  DEPTH CHARGE), `DEFAULT_OWNED` changes membership, and `EquipmentId` /
 *  `ConsumableId` / `EQUIPMENT_STAT_FIELDS` / `DOCTRINE_MODES` all change
 *  shape. A stale client would fold a different catalog, fit weapons into the
 *  wrong id space and mis-derive every torpedo and mine number it predicts.
 *  (2) `MineView` GAINS AN OPTIONAL `c` (the mine's `MineKind`), emitted ONLY
 *  when `own` is true and stripped for every other observer (amendment 76):
 *  one hull may now lay all three kinds and the owner's rings differ by kind,
 *  while observers still cannot tell them apart. [SUPERSEDED at 68 (Eric
 *  2026-10-01, "Everyone sees the kind"): `c` now rides every observer's
 *  mine row.]
 *  (3) `OwnShip` GAINS AN OPTIONAL `slowFactor` (epic-8 amendment 86), emitted
 *  beside `slowedUntil` on the FOULED VICTIM'S OWN FRAME and omitted when the
 *  hull is not slowed or the factor is the inert 1. The fouling slow is per
 *  tier now (0.75 at I → 0.55 at V, amendment 81) and the victim's own ship
 *  carried only the WINDOW, so client prediction could assume nothing but the
 *  tier-I 0.75 and snapped on reconcile against a deeper rack. SELF-PRIVATE by
 *  construction, exactly like `slowedUntil` — it rides `you` and nothing else.
 *  No new event kind exists, the reveal shape `{k,id,x,y,vx,vy,t}` gains no
 *  field, and THE PERCEPTION EXCEPTION COUNT STAYS AT SIX.
 *  55 — UNCHANGED by Story 8.12 (CATALOG V3 — LADDERS AND THE DECK GUN, Eric
 *  rulings 2026-09-18, epic-8 amendments 70–73). The story authors NOTHING:
 *  the five universal ladders and the three deck-gun lines were written at
 *  catalog-v3's numbers by Story 8.1, and not one number, cap, stub flag, wire
 *  SHAPE, event kind or CONFIG block moves here. What changes is two CLIENT
 *  readings. (1) The HUD bar's gun square and its slot-tooltip header now show
 *  the DECK GUN's rung, folded on the client from `cards` — which has ridden
 *  the wire since PV 43 — through the same `effectiveStats` both sides run, so
 *  the number is `equipment.gun.tier` and no new field carries it. (2) The card
 *  face's tier step gains a CAP CLAMP, so an at-cap ladder prints the bare rung
 *  instead of a sixth one; every below-cap label is byte-identical. Catalog
 *  CONTENT is untouched, so the "catalog content is wire contract" convention
 *  (13) is not engaged, and the perception exception count stays at SIX.
 *  Hence: no bump.
 *  55 — UNCHANGED by Story 8.11 (THE MATCH CONSUMABLE POOL, Eric ruling
 *  2026-09-18, epic-8 amendment 67). The story adds `sim/pool.ts`
 *  (`rollMatchPool` / `sanitizePool` / `consumableLines`) and a new
 *  `CONFIG.pool` ({ size: 10 }), and the server appends one hidden 10-card
 *  consumable pool to every captain's and bot's deck (40 authored + 10 = 50).
 *  NOTHING OF IT RIDES: the pool is never on a frame, in the welcome, in the
 *  schema or in a log line (the room logs `match.pool { count }` and nothing
 *  else), no wire SHAPE is added or removed, no event kind exists and the
 *  perception exception count stays at SIX. `CONFIG.pool.size` does ride
 *  inside the welcome's CONFIG snapshot like every other block, but THE CLIENT
 *  READS NO POOL FIELD — it predicts nothing from it — so there is no stale
 *  client that could mis-sim against it. Catalog CONTENT is unchanged (no stub
 *  flag flips), so the "catalog content is wire contract" convention (13) is
 *  not engaged either. Hence: no bump.
 *  55 (Story 8.10): THE OPENING (Eric rulings 2026-09-18, epic-8 amendments
 *  59–63). Two breaks, both in the spend economy's opening move.
 *  (1) `MULLIGAN_CHOICE` (-2) JOINS `SpendMsg.choice`: the negative sentinel
 *  channel that PV 53 closed ("an offer slot index and nothing else") is
 *  deliberately re-opened for exactly this one value — the countdown REDRAW,
 *  honoured once per ship while the match is in countdown and a silent no-op
 *  otherwise (-1 stays malformed). With it, a captain is granted a LEVEL-ZERO
 *  offer at countdown start: a stale client reads `lvl 0 / pts 1 / offer[4]`
 *  as an ordinary level, has no REDRAW to press and cannot send the sentinel,
 *  so it plays the opening the server is not running.
 *  (2) THE INTERIM SPAWN SEED IS DELETED: no hull sails with class weapons
 *  any more (gun + Shift only), and the first weapon is a CARD taken from
 *  that level-zero offer. Catalog CONTENT is wire contract (the convention
 *  from 13), and this is a DESYNC class, not a cosmetic one: a stale client
 *  replays its own loadout from the ship's card list plus a seed table the
 *  server no longer fits, so it would fit weapons that are not aboard —
 *  wrong slots, wrong pools, wrong prediction. Every default deck also goes
 *  26 → 27 drawable cards, because nothing is carried out of it at spawn.
 *  No wire SHAPE is added or removed, no new event kind exists, the
 *  perception exception count stays at SIX, and no CONFIG value changes.
 *  54 (Story 8.9): THE SHIFT BOOST, UNIVERSAL (Eric rulings 2026-09-18, epic-8
 *  amendments 54–57). The legacy `speedBoost` equipment id is GONE and the v3
 *  `boost` id (slot 1 on every captain hull) IS the boost — the `EquipmentId`
 *  set and the total equipment stat record both change shape. With it:
 *  `CONFIG.speedBoost` (+10 u/s flat, 6 s, 18 s) is deleted and a new
 *  `CONFIG.boost` ({ factor 0.25, durationMs 10000, maxAmmo 1, reloadMs 25000 })
 *  is added. The client reads its own BUNDLED `CONFIG.boost` — not the welcome
 *  config snapshot, which nothing on the client consumes — in its prediction,
 *  its helm globe and its wake ring provisioning, all deriving the boosted cap
 *  as `maxSpeed × 1.25`; so a PV-53 client would predict a +10 u/s / 6 s window
 *  against a server running +25% / 10 s and desync on every boost, and the
 *  bump is the join gate that refuses that mismatch. The bonus is PROPORTIONAL
 *  to the post-fold max speed (the SPEED ladder is inside it), so `EffectiveBoost`
 *  loses its flat `speedBonus` field. No wire SHAPE changes:
 *  `OwnShip.boostUntil` is byte-identical and the `ammo` array stays nine long;
 *  the perception exception count stays at SIX.
 *  53 (Story 8.8): THE HEAL SENTINEL LEAVES `SpendMsg`; HULL REPAIR BECOMES A
 *  LIVE CATALOG LINE. `SpendMsg.choice` is an offer slot index and nothing
 *  else — the reserved -1 DAMAGE CONTROL sentinel (the exported constant is
 *  deleted outright) is gone, so a -1 from a stale client is simply malformed
 *  and dropped. With it: `hullRepair` loses its `stub` flag and so becomes
 *  DEALT (catalog content IS wire contract, the convention from 13 — every
 *  default deck goes 23 → 26 drawable cards), and the CONFIG snapshot's old
 *  damage-control block splits into `CONFIG.hullRepair` (the paid heal's
 *  instantHp/regenHp/regenMs, unchanged) plus a new
 *  `CONFIG.regen` (missingPctPerS/outOfCombatMs — the out-of-combat regen that
 *  replaces the free per-level auto-heal, epic-8 amendments 46-48). No wire
 *  SHAPE is added or removed: `OwnShip.repairHp` stays required (now the paid
 *  pool alone) and `heal` stays the self-private {k,id} event with no amount,
 *  so the perception exception count stays at SIX. A stale client would read a
 *  heal it cannot stock, key a rail the server no longer honours and mis-derive
 *  both heal channels — this join gate is the only guard.
 *  52 (Story 8.5): OwnShip.ammo widened from 4 to 9 slot-aligned entries
 *  (nine fixed-role slots). The loadout is now ONE flat nine-slot array —
 *  gun, boost, three weapons, four consumables — identical for every captain
 *  hull, so the per-hull fit and the single extra slot are gone and
 *  `InputMsg.slot`/`actSlot` widen with SLOT_COUNT to 0..8. No wire field is
 *  added, removed or renamed: a stale client would read a nine-entry `ammo`
 *  through a four-slot hotbar, and this join gate is the only guard.
 *  51: 2026-09-15 Story 8.1 — CATALOG V3 AND THE CARD MODEL. The 28-line v2
 *  boon catalog is replaced wholesale by the 29-line / 114-card catalog v3
 *  (new shared sim/catalog.ts + sim/effects.ts), and CATALOG CONTENT IS WIRE
 *  CONTRACT, so the content change alone is a break. With it: `OwnShip.boons`
 *  becomes `OwnShip.cards` (same self-private anti-cheat posture, LINE ids
 *  only); every card id on the wire is now one of the 29 `LINE_IDS`, and the
 *  shipped equipment ids `torpedo`/`mine` become `heavyTorpedo`/`navalMines`;
 *  `BoonEffect` gains `stock` and loses `slotReplace`; `EffectiveStats`
 *  re-shapes its seven named equipment blocks into one TOTAL `equipment`
 *  record keyed by the widened `EquipmentId`, each row carrying a `tier`;
 *  `CONFIG.deck` becomes `{ size, maxEquipmentLines }` (the soft-pity dials
 *  die with rarity) and a new `CONFIG.catalog.reloadStepPerTier` rides the
 *  welcome config snapshot. Both sides resolve card ids FAIL-CLOSED, so a
 *  stale client would silently mis-simulate every build it was dealt — this
 *  join gate is the only guard.
 *  50: COLYSEUS 0.18 (Story 8.0, 2026-09-14) — the framework floor moves
 *  `@colyseus/core` 0.17.44 → 0.18.13, `@colyseus/schema` 4.0.27 → 5.0.32 and
 *  `@colyseus/sdk` 0.17.43 → 0.18.2. TWO transport-level breaks, neither of
 *  them a change to any message SHAPE this file declares: the schema 5 encoder
 *  re-lays out the roster state patches, and the 0.18 JOIN_ROOM handshake
 *  changes the join payload layout. A 0.17 client fails the handshake BEFORE
 *  `protocolVersionError` can answer it, so server and client must deploy
 *  together; the bump is still made because the encoder break is a genuine
 *  wire break and the join gate must refuse a 49. No `InputMsg`, `FrameMsg`,
 *  `GameEvent`, schema field, or CONFIG value moved.
 *  49: THE BROADSIDE'S ZERO-OVERLAP ARC LADDER (Eric rulings 2026-08-24 +
 *  2026-08-27) — `CONFIG.broadside.turretMountSpreadDeg` becomes a PER-RUNG
 *  ARRAY ([28, 25, 22.5, 15, 6]) where it was the scalar 28, and `traverseDeg`
 *  retunes [33.5, 39.5, 45.5, 51.5, 57.5] → [6, 7, 7.5, 9, 14]. The BROADSIDE
 *  SPREAD card now climbs BOTH ladders off the same `spreadRung`, so
 *  `EffectiveStats.broadside` gains a derived `mountSpreadRad` beside
 *  `traverseRad` (neither stat-addressable). At the base 4-gun battery the
 *  per-turret arcs no longer overlap at all until the third card and the whole
 *  battery converges on an abeam click only at the cap — Eric's *"an inaccurate
 *  shotgun that gradually gets better"*, moving the weapon's budget out of alpha
 *  and into reliability. NO wire SHAPE change: this is a join gate, not a
 *  serializer break. Both sides compile the ladder and both run
 *  `sim/aim.ts turretAimPoints` (which gains a `mountSpreadRad` parameter), so a
 *  stale client would preview and predict a barrage the server does not fire —
 *  the same break class as PV 45, which introduced this model. The legal
 *  twin-sector geometry (arcOffsetDeg 90 / arcHalfArcDeg 60) is UNTOUCHED and no
 *  damage/reload/turret/range scalar moved.
 *  48: A DRONE KILLER CAN BE NAMED (Eric ruling 2026-08-21) — `SunkEvent` gains
 *  an optional `kcls` (HullId), appended LAST after `vcls`, so the load-bearing
 *  msgpack key order becomes k,id,by?,seen?,bty?,vcls?,kcls?. It carries THE
 *  KILLER'S HULL CLASS AND ONLY WHEN THE KILLER IS A PvE FLEET HULL
 *  (`role === 'fleet'`), never for a captain killer — a captain's class is not
 *  disclosed by this row and widening it is not authorised. Observer-
 *  independent, identity/class only (no position, bearing, range or hp), so it
 *  adds NO perception exception: the master invariant stays at exactly SIX
 *  (`sp`, `hc`, `mz`, `sunk`, `sm`, `fh`). Purely additive to the payload, but
 *  a wire SHAPE change on a row every client decodes, so it is a join gate.
 *  47: BALANCE CYCLE 1 (Eric rulings 2026-08-20/21) — nine combat tunables move
 *  together: hull hp DOUBLES (TB 125→250, BS 175→350, ML 150→300), the PAID
 *  HEAL's instant/regen amounts double with it (25→50 each, because those
 *  amounts are FLAT by ruling and would otherwise be silently repriced — that
 *  block is `CONFIG.hullRepair` since 53), the
 *  BROADSIDE goes 3×20 on a 30s cooldown → 4×15 on 18s (base alpha unchanged at
 *  60, maxed 100→90, fired 1.67× as often), and `torpedo.damage` 70→50.
 *  NO wire SHAPE changes — this is a join gate, not a serializer break: every
 *  one of these is compiled into BOTH sides (the client re-derives them through
 *  effectiveStats for prediction and the HUD), so a stale client would predict
 *  its own hull with the wrong hp, draw the wrong ammo/cooldown and disagree
 *  with the server about time-to-kill. That is exactly the desync the gate
 *  exists to refuse. The client's toughness PIP LADDER doubles alongside
 *  (client/src/config.ts, 100/25 → 200/50) so the 2/3/4 readout is preserved
 *  rather than clamping all three hulls to 5.
 *  46: RANGE I–IV IS DELETED (Eric ruling 2026-08-20) — the `intelRange` card
 *  line leaves BOON_CATALOG outright, 29 lines → 28. It was the ONLY card
 *  writing `radarRange`, so the eighths ladder is now frozen at its base for
 *  every observer (detect 247.5, sight 330, muzzle/smoke 412.5, farRadar 577.5,
 *  radar 660); base range does NOT compensate, so zero-boon play is
 *  byte-identical. Catalog content has been wire contract since PV 13 and the
 *  client resolves boon ids FAIL-CLOSED, so a stale client would drop the id
 *  silently and disagree with the authoritative sim about radar, truesight and
 *  every rangeU. The `intel` category SURVIVES carrying `intelSweep` ×5 (subdeck
 *  9 cards → 5, every hull's deck 41 → 37); `radarRange` stays on
 *  BOON_STAT_PATHS with no card behind it.
 *  45: PER-TURRET FIRING ARCS (Eric ruling 2026-08-20) — the BROADSIDE
 *  BARRAGE's designed angular fan is DELETED and replaced by per-turret aim:
 *  each turret owns a mount bearing (straddled across
 *  ±CONFIG.broadside.turretMountSpreadDeg about the beam) and a traverse
 *  half-angle (the authored CONFIG.broadside.traverseDeg ladder, indexed by
 *  the SPREAD rung), fires EXACTLY at the click when its own arc bears and at
 *  its arc limit at the click's range when it cannot (shared sim/aim.ts
 *  turretAimPoints — one derivation, both sides). CONFIG.broadside loses
 *  `fanHalfAngleDeg` and gains the two fields above (rides the welcome config
 *  snapshot); `EffectiveStats.broadside.fanHalfAngleRad` becomes
 *  `traverseRad`. Same wire SHAPES, but a stale client's aim preview would
 *  draw a fan the server no longer fires, breaking "the previewed circle IS
 *  where the shell bursts" — the same class of break as a catalog content
 *  change.
 *  44: THE BUOY'S OWN SCOPE (Story 7-5 fix cycle, Eric playtest 2026-08-19/20 —
 *  *"It gets its own returns. I just get to see them as the owner."*). The R2.8
 *  relay-into-the-owner's-blips model is REPLACED: a radar buoy is a
 *  first-class second radar whose returns belong to ITS scope. Two wire moves,
 *  one bump. (a) `ReturnBlipEvent` gains OPTIONAL `src` — the id of the
 *  receiving observer's OWN buoy whose antenna made the return, present ONLY in
 *  the owner's frames (enemy frames never carry it; R2.9 holds). It says WHICH
 *  OF YOUR SENSORS returned it, NEVER whether the subject is real: an enemy
 *  jamming buoy's fakes that pass your buoy's own gate arrive tagged with your
 *  buoy's `src` exactly as a real hull does, so fake-vs-real stays
 *  wire-indistinguishable inside every scope. The client prices a tagged
 *  return from the BUOY's position and the untagged rest from its own, which
 *  is the whole point of the field. (b) `BuoyView` gains `sweep` — the buoy's
 *  live antenna angle, so the owner's client can draw the buoy's own rotating
 *  wedge (physically observable on a sighted buoy; carries no owner identity).
 *  43: UPGRADE CARDS v2, WAVE 2 (Story 7-5) — TWO EQUIPMENTS REPLACED OUTRIGHT,
 *  and the catalog reaches its FINAL shape. Four independent wire breaks.
 *  (a) TWO EquipmentId VALUES CHANGE: `cannon` → `broadside` and `decoyBuoy` →
 *  `radarBuoy`. Equipment ids ride every loadout the client mirrors and drive
 *  the hotbar, the arc renderer and the prime/fire channel, so a stale client
 *  holds a slot id the server no longer knows. The Battleship's fit becomes
 *  [gun, broadside, starShells, empty] and the Mine Layer's
 *  [gun, mine, radarBuoy, empty]. The radar buoy is also a WEAPON now — it is
 *  click-placed in the mine's rear sector rather than dropped astern — so it
 *  moved from the actSeq ability channel to the fireSeq weapon channel, and the
 *  `stern-drop` ARC SHAPE is deleted with its last user (a new `twin-sector`
 *  shape arrives for the broadside's two beam arcs).
 *  (b) BOON_CATALOG REACHES ITS FINAL 23 LINES + 6 ACQUISITIONS (28 → 29 defs;
 *  catalog content has been wire contract since PV 13). OUT: `cannonDamage`,
 *  `cannonArcing`, `cannonAp`, `decoyDuration`, `mineSelfPropelled`. IN:
 *  `broadsideSpread` ×4, `broadsideTurrets` ×2, `buoyDuration` ×4, `buoyGun`,
 *  `buoyJamming`, `mineCaptive`. RENAMED: `acquireCannon` → `acquireBroadside`,
 *  `acquireDecoy` → `acquireRadarBuoy`. The `cannon` and `decoyBuoy` CATEGORIES
 *  are replaced by `broadside`/`radarBuoy`, so every equipment subdeck is now
 *  exactly 6 cards and every hull's deck exactly 41. A stale client resolves a
 *  deleted id fail-closed and silently drops the whole boon — protected from
 *  CRASHING, never from being WRONG.
 *  (c) THE EXCLUSIVITY MECHANISM IS DELETED (R2.6). `BoonDef.exclusiveWith`
 *  leaves the type, with its symmetry validation, the doctrine swap-out and
 *  `returnCards`. The cannon pair was its last user (wave 1 R4) and it died
 *  with the weapon, so no card can exclude another any more — the deck has no
 *  inflow at all. `EffectiveStats.cannon.mode` and the `CannonMode` enum go the
 *  same way, which leaves EVERY doctrine in the game an independent boolean
 *  verb and the fold with no special cases.
 *  (d) EffectiveStats MOVES, and it is the desync firewall both sides call:
 *  `cannon` → `broadside` (damage/burstRadius/reloadMs/maxAmmo/turrets, plus a
 *  DERIVED `rangeU` at the 5/8 muzzle-flash rung — the FIRST weapon in the game
 *  that does not reach the full radar horizon — and a DERIVED `fanHalfAngleRad`
 *  off the authored SPREAD ladder); `decoyBuoy` → `radarBuoy` (its OWN flat
 *  radarRange/sweepRpm/hp/gunDamage/gunReloadMs plus the `gun`/`jamming` verbs);
 *  and `mine.selfPropelled` becomes `mine.captive`, whose transform SWAPS the
 *  trip and blast rings and triples the trip (144u/32u at base). Also riding
 *  this bump, both wire-shaped: `DecoyView` becomes `BuoyView` and
 *  `FrameMsg.decoys` becomes `FrameMsg.buoys` (the decoy ROLE is deleted —
 *  nothing fakes a ship contact any more, so what paints is the buoy itself on
 *  its own profile), and `ShellOutcome` loses its `'pierced'` member with the
 *  AP sweep.
 *  42: UPGRADE CARDS v2, WAVE 1 (Story 7-5, Eric's `7-5-decks.md` rewrite) —
 *  THREE independent wire breaks in one bump.
 *  (a) BOON_CATALOG IS REWRITTEN. Catalog content has been wire contract since
 *  PV 13, and this is the largest content move since Story 2.8 seeded it: SEVEN
 *  lines are DELETED outright (`gunDamage`, `torpedoDamage`, `torpedoCommand`,
 *  `mineDamage`, `mineMax`, `starRadius`, `boostMax`), TWO are NEW
 *  (`boostDuration`, `boostSpeed` — the old `boostMax` split in half), and most
 *  survivors moved: copy counts fell to ×4 on HULL/SPEED/RANGE/MINES/STAR
 *  SHELLS, and three ladders changed FORM from multiplicative to ADDITIVE
 *  (`shipSpeed` +2.5 u/s, `intelRange` +50 u, `starDuration` +1250 ms).
 *  `shipSpeed` also stops touching `reverseSpeed`. A stale client would resolve
 *  a deleted id fail-closed and silently drop the whole boon — the fail-closed
 *  path protects it from CRASHING, never from being WRONG — so its HUD and its
 *  prediction would both disagree with the authoritative sim about speed,
 *  range, hp and every reload. 33 lines → 28.
 *  (b) DOCTRINE BECAME INDEPENDENT VERB FLAGS. `EffectiveStats` loses
 *  `torpedo.mode`, `mine.mode` and `starShells.mode` (and the `TorpedoMode` /
 *  `MineMode` / `StarShellsMode` types with them, COMMAND DETONATION deleted
 *  along the way) for one boolean per verb: `torpedo.homing`,
 *  `mine.propFouling` / `mine.selfPropelled`, `starShells.phosphor` /
 *  `starShells.dazzle`. A single-valued enum structurally cannot hold two verbs
 *  at once, and Eric's rewrite stacks them — PHOSPHOR and DAZZLE are no longer
 *  either/or, nor are PROP-FOULING and SELF-PROPELLED — so under the old field
 *  the second card granted would have silently erased the first. `cannon.mode`
 *  is DELIBERATELY UNCHANGED: PLUNGING FIRE and ARMOR-PIERCING genuinely
 *  contradict (AP hardcodes burstRadius 0), so the exclusive pair, the
 *  `exclusive` rarity tier and the whole `exclusiveWith` mechanism all survive
 *  wave 1 with the cannon as their last user. This is not itself a payload
 *  shape, but `effectiveStats()` IS the desync firewall both sides call, so a
 *  version skew here is exactly the drift the join gate exists to stop.
 *  (c) LitZoneView LOSES `mode` FOR TWO OPTIONAL FLAGS `phos?: true` /
 *  `daz?: true` — a real payload change, and the (b) consequence made visible
 *  on the wire: one lit zone may now be BOTH, which one enum field cannot say.
 *  Omitted when false (the `aggro`/`slowedUntil` optional-flag style), so an
 *  ordinary zone costs the bytes it always did. A stale client reads `mode`,
 *  finds nothing, and renders every burning or blinding zone as plain.
 *  41: THE ONE RADAR (cycle 105, Eric ruling 2026-08-19: "the radar on prod
 *  is the ONLY radar") — the `silhouette` grammar and the `roster` identity
 *  are DELETED, not defaulted away. Production has run `return`/`pseudonym`
 *  since the radar realism cycle shipped (render.yaml set the two radar env
 *  flags), while the code still carried the retired Story 4.2
 *  pose-on-the-wire grammar as its DEFAULT; Eric believed it was already
 *  gone. Wire break: WelcomeMsg LOSES its two required radar-mode fields
 *  (the room-wide grammar + id-namespace announcement — there is no mode
 *  left to announce), SilhouetteBlipEvent leaves the contract, and BlipEvent
 *  collapses from the tagless two-member union to ReturnBlipEvent alone. A
 *  stale client would wait on welcome fields that never arrive and fall back
 *  to narrowing blips as the silhouette shape, mis-reading every paint. The
 *  behavior a production room emits is byte-identical (the RETURN golden
 *  frames pin it); what died is the road not taken. The per-match pseudonym
 *  track-id stream survives on the server (World.pseudonymFor — the `return`
 *  payload carries no id at all, so identity never leaves the server).
 *  37: THE REQUEUE SIGNAL RIDES THE ARENA (Story 6.3, epic-6 amendments
 *  15/17/18). New server->client channel MSG.requeue ('rq') carrying
 *  RequeueMsg { reason: 'cohortLost' }: a queue-formed room that falls below
 *  CONFIG.match.minHumans during the countdown can never refill (the cohort is
 *  sealed at forming), so it collapses — and the survivor must be able to tell
 *  that apart from a normal match-end disconnect, which returns home and waits
 *  for input. Story 6.1 held this constant at 36 because MSG.queueStatus/seat
 *  ride the QUEUE room only (amendment 6); this one rides the ARENA, so that
 *  reasoning does not cover it and the version moves. Cheap and safe by
 *  construction: protocolVersionError rejects a mismatched `pv` at the queue's
 *  door (amendment 5), so a stale client is turned away with a clear message
 *  rather than half-joining a contract it cannot read. Also riding this bump,
 *  neither of them wire-shaped: ShipRecord grows an explicit ship ROLE seam
 *  (captain | fleet) in place of the overloaded isDrone boolean, and
 *  ResultsMsg.winnerId === '' is documented as the genuine DRAW it has been
 *  since Story 5.2 rather than a can't-happen fallback.
 *  36: ROVING PvE FLEETS + THE BIGGER OCEAN (Story 5.6, Eric rulings
 *  2026-08-14, amendments 33-44). TWO independent wire breaks in one bump.
 *  (a) THE MAP MOVED: CONFIG.map.baseRadius 2400 → 2800, so THE SAME SEED NOW
 *  BUILDS A DIFFERENT OCEAN — the cycle-59 precedent exactly. Both sides
 *  rebuild islands, the height raster and the pyramid from the seed, and the
 *  client sanity-checks welcome.mapRadius, so a stale client would fail the
 *  check or (worse) sail a different coastline than the server simulates.
 *  TERRAIN_PARAMS.regionWavelength now tracks baseRadius for the same reason.
 *  (b) CONTACT GAINS AN OPTIONAL SELF-PRIVATE TRAILING `aggro`: true only on
 *  the contact rows of PvE fleet ships that have acquired THE RECEIVING
 *  OBSERVER, omitted entirely otherwise (the sinkingUntil/slowedUntil
 *  precedent). It is stripped for every other observer and for spectators, so
 *  it discloses nothing spatially new — the observer already sees the hull —
 *  and the master perception invariant keeps exactly SIX declared exceptions.
 *  A stale client would simply never draw the aggro bracket.
 *  Also riding this bump, none of it wire-shaped on its own: PvE fleet hulls
 *  fit [gun, empty, empty, empty] instead of the universal
 *  [gun, torpedo, mine, empty]; drone envelopes retune (hp 60/75/90, maxSpeed
 *  40/35/30) and gain an optional envelope-level `gun` override; the
 *  match-start drone fill is deleted, so drones no longer hold roster rows and
 *  the client detects them from Contact.cls alone.
 *  NOTE: this landed as PV 35 on its branch and was RENUMBERED to 36 on merge —
 *  cycle 82's final collapse took 35 first. The two bumps are independent and
 *  compose: the collapse adds a fourth ring group to a board this story grew.
 *  35: SUDDEN DEATH — THE FINAL COLLAPSE (Eric ruling 2026-08-14) — the storm
 *  timeline gains a FOURTH ring group whose ring is the terminal ring's own
 *  center at radius 0: marked at 14:00, closing 15:00-16:00, all storm from
 *  16:00. NO schema field, NO new event and NO perception change — the collapse
 *  ring is CONCENTRIC with the terminal ring, so it rides the wire as the
 *  existing `zoneNextR === 0` unrevealed sentinel and both sides synthesize it
 *  from geometry the client already holds. The bump is required because the
 *  group COUNT and total length change (zoneClosedAtMs 720_000 -> 960_000):
 *  the client derives the whole rhythm from its OWN BUNDLED CONFIG.zone plus
 *  zoneStartT, so a stale bundle reads the collapse group's clear beat as
 *  "closed", draws an open 660u safe circle over a map that is entirely storm,
 *  and runs its chrome-bar countdown against the wrong clock. It MISRENDERS
 *  rather than failing, which is exactly what the join gate exists to prevent.
 *  NOTE for whoever reads this next: the reason is NOT "CONFIG gained a field
 *  and CONFIG rides WelcomeMsg". It does ride it (ArenaRoom sends `config:
 *  CONFIG`), but no client code reads `welcome.config` — it is dead payload,
 *  and it carries the static shipped constant rather than the room's effective
 *  zoneCfg, so it could not convey a dev override anyway. A CONFIG field
 *  addition is not by itself a wire break in this codebase.
 *  34: THE SINKING WINDOW (Story 5.2, Eric rulings 2026-08-12, amendments
 *  10-17) — OwnShip gains an optional SELF-PRIVATE trailing `sinkingUntil`
 *  (absolute server-clock ms the hull founders; omitted entirely when not
 *  sinking — the slowedUntil precedent). It rides `you` and nothing else, so
 *  the master perception invariant keeps exactly SIX declared exceptions and
 *  no enemy-facing sinking channel exists. The key is required because the
 *  wire's `alive` boolean goes FALSE at sink-entry (amendment 11 flips the
 *  roster and bookkeeping immediately) while amendment 10 keeps every weapon,
 *  ability and the foghorn live for the flat 5 s window: the client needs a
 *  THIRD state (alive / sinking / dead) and `alive` alone cannot carry it — a
 *  stale client would read a sinking captain as plain dead, tear down the
 *  hotbar/firing arc/aim preview and snap to spectate five seconds early. New
 *  CONFIG.ship.sinkingWindowMs (5000, flat for all classes — amendment 13)
 *  rides the welcome config snapshot; new shared sim/sinking.ts (the linear
 *  decel cap both sim sides fold identically + the founder-deadline math)
 *  rides the barrel.
 *  33: THE BOUNTY (Story 4.6, Eric ruling 2026-08-10) — the held throne over
 *  captain-only kills. ArenaState gains `bountyId` (a string appended after
 *  winnerId: the holder's session id, '' while vacant — IDENTITY ONLY, never
 *  a position, class, hp, hue, or kill count; the ruling deleted the Bounty
 *  Bloom, so no radar/perception surface moves) and SunkEvent gains an
 *  optional trailing `bty?: true` (the victim held the bounty at the instant
 *  of sinking — adds no disclosure: a drone can never hold it, so it only
 *  ever rides an already-public combatant sinking). New `CONFIG.bounty`
 *  (killLevels / minCaptainKills) rides the welcome config snapshot. A stale
 *  client would miss the schema field and drop `bty` on the floor, silently
 *  mis-rendering the bounty registers, so the bump is a compatibility gate.
 *  32: RADAR WAKES (Story 4.12, Eric rulings 2026-08-08, amendments 194-196)
 *  — new `wk` GameEvent (WakeBlipEvent {k,t,a,gx,gy,w,h,bits}): a wake ribbon
 *  SEGMENT the observer's sweep crossed this tick, rasterized onto the same
 *  radar lattice as the `return`-grammar hull mask (new shared sim/wake.ts +
 *  the paintSegmentCoverage pipeline in sim/radarRaster.ts — sharp geometry
 *  plus per-paint flank glint, cycle-69 review gate — ride the barrel), carrying
 *  geometry plus a quantized water-age bucket `a` and NO identity of any kind
 *  (no ship id, class, hue, owner, or hull↔wake linkage — amendment 194).
 *  CONFIG.vision gains wakeLifeMs/wakeSampleU/wakeTorpLifeFactor (ride the
 *  welcome config snapshot). The torpedo ENTITY still never paints and its
 *  3/8 detect gate is untouched; its WAKE now does (amendment 196). A stale
 *  client would drop `wk` events on the floor and draw a scope disagreeing
 *  with the server's disclosure, so the bump is a hard compatibility gate.
 *  31: THE SERVER RASTERIZES THE HULL (cycle 63, Eric ruling 2026-08-07,
 *  amendments 151-155) — the `return`-grammar blip payload is REPLACED:
 *  {k,id,x,y,t,ext} becomes {k,t,gx,gy,w,h,bits}, a world-anchored coverage
 *  footprint (absolute cell rect + packed row-major mask) rasterized
 *  server-side from the true hull polygon on the shared radar grid
 *  (`CONFIG.vision.radarCellU`, new — promoted from the client-only heatmap
 *  cell size because it now decides what the wire says; new shared
 *  sim/radarRaster.ts rides the barrel). This REDUCES disclosure: no `id`
 *  (no correlation handle across sweeps), no `ext`, no exact position — the
 *  server does geometry only and the client computes all intensity, with the
 *  core→edge term coming from depth inside the mask (restoring amendment
 *  77's per-pixel structure). `blipGate` and the `silhouette` grammar are
 *  untouched; the decoy counterIntel rasterizes through the same shared
 *  function from its frozen drop-time pose, so wire-indistinguishability
 *  holds by construction. A stale client would read `e.ext`/`e.x` off the
 *  new shape as undefined and paint nothing (or NaN), so the bump is a hard
 *  compatibility gate, not a courtesy.
 *  30: THE EIGHTHS LADDER (Story 4.9, Eric rulings 2026-08-06, amendments
 *  113/118/119/121/122/123) — CONFIG.vision becomes the one ruler: every
 *  sensor boundary is a named eighth of intel range, derived from SIGHT
 *  exactly as `radar = SIGHT * 2` always was. New `detect` (3/8, SIGHT * 0.75)
 *  + `detectFactor` (0.75, the observer-scaled runtime multiplier) and new
 *  `farRadar` (7/8, SIGHT * 1.75, deliberately UNCONSUMED — Story 4.10's
 *  calibration target); `muzzleFlash` MOVES 6/8 → 5/8 (SIGHT * 1.5 → SIGHT *
 *  1.25, 495u → 412.5u), which drags wounded-smoke reach with it because
 *  amendment 42 reuses that one constant. `sight` and `radar` are untouched,
 *  and no damage, reload, hp, xp or catalog value moves. All of CONFIG.vision
 *  rides the welcome config snapshot.
 *  The bump is required on two independent grounds, both of which would make a
 *  stale client MISRENDER rather than fail: (1) FoghornEvent.v widens from a
 *  3-value volume TIER to an 8-value volume BAND (which eighth of the
 *  LISTENER's intel range the honker sits in — gain stays a client-side lookup
 *  and never travels), and (2) the client's torpedo dead-reckoning cull
 *  becomes detect-derived, so an un-bumped tab would keep drawing an
 *  un-corrected torpedo ghost past the range the server stopped updating it.
 *  29: THE HEIGHT FIELD (cycle 59, Eric ruling 2026-08-06) — the capsule
 *  island generator is REPLACED by a genuine fBm height field: layered
 *  integer-hashed gradient noise with domain warping, thresholded at a
 *  rank-selected sea level for the coastline, with higher isolines of the
 *  SAME field as render-only elevation contours. `Island` loses `skeleton`
 *  and gains `pole` (pole of inaccessibility) + `contours`; `core` is now
 *  measured about the pole (a hook's centroid falls in its own bay). GameMap
 *  gains the retained quantized height raster + max-height pyramid (the
 *  future radar-shadow substrate — Eric ruling 2026-08-06). Land coverage
 *  retunes 3-5% -> 2-3%. Map geometry still never travels on the wire — only
 *  `mapSeed` does — but the same seed now builds a COMPLETELY different
 *  ocean, so an un-bumped old client would rebuild a different map and desync
 *  catastrophically. The star-shape invariant is RETIRED: lagoons are
 *  eliminated by a generation-time closure pass, and collision push-out aims
 *  at the nearest boundary point instead of a skeleton normal.
 *  28: FRACTAL ISLANDS (cycle 52, Eric ruling 2026-08-05) — islands become
 *  true polygon coastlines: generateMap's circle-packing generator is
 *  REPLACED by the fractal capsule-offset generator (new `Island` type:
 *  bounding circle x/y/r + CCW boundary poly + 1-3 pt skeleton + core
 *  radius). Map geometry still never travels on the wire — only `mapSeed`
 *  does — but the same seed now yields a COMPLETELY different ocean, so an
 *  un-bumped old client would rebuild a different map and desync
 *  catastrophically. New sim/island.ts query seam (broadphase-first island
 *  geometry for every consumer) rides the barrel.
 *  CONSEQUENCE FOR EVERY LOS-GATED SENSOR (radar paint, truesight, muzzle
 *  flash, wounded smoke, and the foghorn's one-tier muffle): LOS is now
 *  polygon-EXACT where it was bounding-circle conservative, so islands block
 *  strictly LESS than they did. Every sensor reaches marginally further past
 *  a coastline; nothing reaches less far. This is the 2026-08-02 "islands
 *  block every sensor" law applied to the true coastline instead of a
 *  circumscribed circle.
 *  27: THE RADAR REALISM CYCLE (Eric rulings 2026-08-05, amendments 62-75) —
 *  one bump covering "a blip may carry either shape" (amendment 72). Landed in
 *  PARALLEL with Story 4.5 (the foghorn, 26 below): both cycles branched from
 *  PV 25 and both claimed 26; 4.5 merged first, so this cycle renumbered to 27
 *  and its amendments from 51-64 to 62-75.
 *  BlipEvent becomes a two-member union with NO per-event discriminator:
 *  SilhouetteBlipEvent (the shipped 4.2 shape, byte-stable {k,id,x,y,t}
 *  prefix then cls/heading/speed, unchanged) | ReturnBlipEvent
 *  ({k,id,x,y,t,ext} — ext the hull silhouette's extent projected
 *  perpendicular to the observer→target bearing, pure aspect geometry in
 *  world units, no range term; amendment 66's anti-cheat bound: never boons,
 *  hp, damage state, or any range-derivable flight quantity). The server
 *  picks ONE grammar per room and announces it in the welcome — WelcomeMsg
 *  gains required radar-mode fields (grammar 'silhouette'|'return', identity
 *  'roster'|'pseudonym' — both deleted again by PV 41's ONE-RADAR ruling),
 *  both defaulting to today's behavior so production
 *  is byte-identical until a server flag flips (amendment 63). CONFIG is
 *  untouched (CONFIG.vision gains no new constant).
 *  26: THE FOGHORN (Story 4.5, Eric rulings 2026-08-05, amendments 51-58) —
 *  two wire-shape changes in one bump: (1) new `fh` GameEvent (FoghornEvent
 *  {k,h,self?,b?,v?,x?,y?}), the SIXTH declared exception to the master
 *  perception invariant and the FIRST row whose payload varies BY OBSERVER in
 *  substance — a fogged listener gets BEARING + VOLUME TIER + horn id and
 *  NEVER a position, ship id, or correlation handle (amendment 51), the
 *  honker gets {k,h,self}, and only the omniscient spectator path gets x/y;
 *  and (2) InputMsg gains required `hornSeq` (cumulative honk counter,
 *  max()-consumed, the fireSeq/actSeq grammar). Tiers derive from the
 *  LISTENER's effective ranges, so no vision constant was added (amendments
 *  42/53); islands MUFFLE by one tier instead of blocking (amendment 54). New
 *  shared HORN_IDS/HornId/DEFAULT_HORN_ID/sanitizeHornId catalog (one horn,
 *  'standard', at the time — widened at PV 102, see above) and
 *  a new CONFIG.foghorn block (cooldownMs) riding the welcome config
 *  snapshot; join options gain an optional `horn`. No roster/PlayerMeta
 *  schema field, no kill-feed line, no XP or damage — it is an emote.
 *  25: WOUNDED SMOKE (Story 4.4, Eric rulings 2026-08-05) — new `sm`
 *  GameEvent ({k,x,y,tier}: a hull is hurt HERE, this hurt), the FIFTH
 *  declared exception to the master perception invariant and the first
 *  enemy-hp-derived information ever put on the wire. The payload carries NO
 *  identity of any kind for ANY observer (amendment 45) and `tier` is a
 *  two-value ENUM, never a fraction or hp value (amendment 41). New
 *  CONFIG.damageBands block (amberBelow/criticalBelow — the own-vitals HP
 *  rail's shipped thresholds promoted unchanged, now the ONE source for both
 *  the rail and the smoke tiers) and CONFIG.smoke block (puffIntervalMs);
 *  both ride the welcome config snapshot. Reach adds NO vision constant — it
 *  reuses CONFIG.vision.muzzleFlash verbatim (amendment 42).
 *  24: DAMAGE CONTROL (Eric rulings 2026-08-04) — the heal spend returns as
 *  an ALWAYS-AVAILABLE spend, NOT a card: nothing enters BOON_CATALOG and
 *  deck composition is byte-identical (CONFIG.offer.size stays 4).
 *  `SpendMsg.choice` gains a reserved NEGATIVE heal sentinel (-1; card picks
 *  stay 0..front-offer-length-1, everything else rejected); OwnShip gains
 *  required self-private `repairHp` (remaining regen pool, hp — rides `you`
 *  and nothing else, the boostUntil precedent); new self-private `heal`
 *  GameEvent ({k,id} — the instant application at spend time, the pt/bn gate);
 *  a new CONFIG block for the paid heal (instantHp/regenHp/regenMs — renamed
 *  `CONFIG.hullRepair` in 53) rides the welcome config snapshot.
 *  23: the public register (global kill feed) — SunkEvent gains an optional
 *  per-observer `seen?: true` flag, stamped by the sunk row's materialize()
 *  when the observer legitimately witnessed the wreck (sight+LOS / owned lit
 *  zone / own hull / spectator). The sunk row's gate widens to three clauses
 *  (witnessed, OR the victim is a human captain — identity-only public
 *  delivery, OR you are the credited killer), making `sunk` the 4th declared
 *  exception to the master perception invariant. Key order k,id,by?,seen?;
 *  absent keys are omitted entirely (never an undefined value).
 *  22: the gunnery conversation (Story 4.3, amendments 15-20) — three new
 *  GameEvent kinds, each its own declared fog exception in the signal
 *  registry: `sp` (SplashEvent {k,id,x,y} — fall of shot, self-private to
 *  the shooter, gun family only), `hc` (HitCallEvent {k,id,x,y} —
 *  shooter-only hit confirmation across ALL ordnance, position but never
 *  severity or victim), and `mz` (MuzzleEvent {k,x,y} — a NEUTRAL gun-family
 *  muzzle flash carrying no identity for anyone, visible within the derived
 *  CONFIG.vision.muzzleFlash halo (SIGHT * 1.5) with island LOS). CONFIG.
 *  vision gains muzzleFlash (rides the welcome config snapshot).
 *  21: global cooldown reduction (Eric rulings 2026-08-04) — BOON_CATALOG
 *  content changed, and catalog content IS wire contract: the seven
 *  per-equipment reload lines (gunReload/cannonReload/torpedoReload/
 *  mineReload/boostReload/starReload/decoyReload) are DELETED and one
 *  universal `shipCooldown` line (category 'ship', common ×5) replaces them,
 *  driving the new base-1.0 `cooldownScale` EffectiveStats scalar additively
 *  (−0.1/card) into EVERY equipment reloadMs. 42 lines → 36. CONFIG.gun.
 *  reloadMs 3000→5000 and CONFIG.cannon.reloadMs 15000→50000 also ride the
 *  welcome config snapshot. No FrameMsg/schema shape changes.
 *  20: class-legible blips (Story 4.2, FR14) — BlipEvent gains `cls` (HullId),
 *  `heading`, and `speed` (the raw signed scalar), APPENDED after `t` so the
 *  historical {k,id,x,y,t} prefix stays byte-stable. A genuine paint carries
 *  the ship's live pose; a decoy buoy's counterIntel paint carries its frozen
 *  drop-time cls/heading with speed exactly 0 (a radar reflector reports true
 *  stationary values) — same shaper, field-for-field identical.
 *  19: join window before the countdown — MatchPhase gains 'gathering'
 *  (waiting → gathering at minHumans: the room stays UNLOCKED for
 *  CONFIG.match.joinWindow ms, then the unchanged locked countdown arms).
 *  ArenaState.countdownEndT is REDEFINED as the current-phase deadline
 *  (gathering window end during 'gathering', countdown end during
 *  'countdown', 0 otherwise) — no new schema field. CONFIG.match gains
 *  joinWindow (rides the welcome config snapshot).
 *  18: phased zone timeline + map bump (Story 3.1) — three wire deltas in one
 *  bump: (1) CONFIG.zone is RESHAPED in the welcome config snapshot
 *  (grace/shrinkDuration/endRadiusFraction die; beatMs/ringSteps/offsetCap/
 *  terminalSightFactor ship; stormDps survives) and CONFIG.map/match retune
 *  (baseRadius 900→2400, capRef 6→20, fillTo 6→20); (2) the ArenaState zone
 *  plane changes: the animated `zoneRadius` float is REPLACED by revealed-only
 *  ring geometry — `zoneCurCx/zoneCurCy/zoneCurR` (ring g as of the last ring
 *  boundary, always present once started) and `zoneNextCx/zoneNextCy/zoneNextR`
 *  (ring g+1, ZEROED except from that group's reveal beat through its close —
 *  clients NEVER receive unrevealed ring geometry; centers are server-private,
 *  amendment 10); the client derives the live 60fps ring by interpolating
 *  current→next from zoneStartT + CONFIG via the shared zoneLiveState();
 *  (3) the `zoneState` value set changes: 'grace'/'shrinking' die,
 *  'clear'|'supply'|'reveal'|'closing' ship ('idle'/'closed' survive).
 *  No FrameMsg changes.
 *  17: doctrine-distinct lit zones (Story 2.9, amendment 50) — LitZoneView
 *  gains a trailing `mode` ('standard'|'incendiary'|'dazzle'): the firer's
 *  star-shell doctrine stamped on the zone record at zone-spawn time,
 *  delivered to EVERY legitimate observer of the circle (counterplay over
 *  concealment — the zone's nature is observable behavior of the fired
 *  shell, not a build leak). The server always emits it; the field is
 *  optional on the type only so a mode-blind reader defaults to 'standard'.
 *  16: Boon Catalog v1 + THE DECK MODEL (Story 2.8) — one bump for the story's
 *  every wire delta: (1) BOON_CATALOG is REPLACED wholesale (dummy set → the
 *  42-line v1 catalog across 9 categories; per the content-is-contract
 *  convention the replacement alone is a break); (2) the legacy upgrade
 *  system leaves the wire — `OwnShip.upg` deleted, the `upg` GameEvent
 *  deleted, UPGRADE_IDS/UPGRADE_CATEGORIES/CONFIG.upgrades gone from the
 *  welcome config snapshot (the sweep ceiling re-homes to
 *  CONFIG.vision.sweepRpmMax); (3) OwnShip gains optional victim-private
 *  `slowedUntil` and `dazzledUntil` (prop-fouling slow / dazzle windows,
 *  riding `you` only — the boostUntil precedent); (4) new `torpU` GameEvent
 *  (TorpedoUpdateEvent {k,id,x,y,vx,vy,t} — a homing torpedo's constant-free
 *  ballistic update; seenBallistics exactly-once relaxes to allow updates);
 *  (5) catalog-driven behavior changes ride the config snapshot: star shells
 *  are damageless (CONFIG.starShells.damage deleted; incendiary/dazzle
 *  doctrine fields added), the mine is a click-aimed rear-arc weapon
 *  (EQUIPMENT_IS_WEAPON.mine true; CONFIG.mine gains placeRange,
 *  placeHalfArcDeg, the foul and creep doctrine fields), CONFIG.torpedo gains
 *  the homing fields + commandBurstRadius, and
 *  new CONFIG.deck (rare-weight dials) ships. Offers are deck-drawn
 *  (rollBoonOffer died; sim/deck.ts is the engine). [2026-10-23, Story 9.16:
 *  sim/deck.ts and CONFIG.deck were retired at Story 8.14 (PV 57); the card
 *  engine is sim/catalog.ts + sim/effects.ts (model) and sim/offers.ts +
 *  sim/draw.ts (the draw).]
 *  15: offers — roll, bank, spend (Story 2.7) — the offer flow goes fully
 *  boon-typed. `OwnShip.offer` RE-TYPES from UPGRADE_IDS indices (number[]) to
 *  BOON IDS (string[]) and grows from 3 entries to `CONFIG.offer.size` (4,
 *  a new welcome-config block); `SpendMsg.choice` is therefore 0..3, bounded
 *  server-side by the front offer's actual length. New self-private
 *  `bn` GameEvent ({k,id,boon} — a boon FITTED by a spend), riding `you`'s
 *  observer only, exactly like `upg`/`pt`. BOON_CATALOG ships its interim
 *  DUMMY content (10 stat-only boons across 5 categories, amendment 35) — and
 *  per the convention below, catalog content alone is a wire break. The legacy
 *  `upg` event and OwnShip.upg stay on the wire but are production-unreachable
 *  (nothing rolls or spends an upgrade any more); they die in 2.8.
 *  14: XP tick & kill bonuses (Story 2.6) — OwnShip gains required
 *  self-private `lvl` (integer levels completed) and `xp` (0..1 progress
 *  toward the next level), riding `you` and nothing else (the upg/pts/boons
 *  precedent). New `CONFIG.xp` block (levelMs / killLevels / droneTierLevels)
 *  rides the welcome config snapshot. Level-ups are now the ONLY thing that
 *  banks a point — the `pt` event and the offer shape are unchanged, so a
 *  stale client would silently mis-render progression rather than fail.
 *  13: boon effect engine dormant plumbing (Story 2.5) — OwnShip gains
 *  required `boons` (applied boon ids, self-private: rides `you` and nothing
 *  else, the upg/boostUntil precedent). Always [] until Story 2.7's spend
 *  flow grants any (BOON_CATALOG ships empty); new shared sim/boons.ts +
 *  sim/hooks.ts (the wire field's client-side consumers).
 *  CONVENTION (from 13 onward): BOON_CATALOG and HOOK_REGISTRY content IS wire
 *  contract — adding, removing, or changing ANY entry in either REQUIRES a
 *  PROTOCOL_VERSION bump. Both sides resolve boon ids/hook ids fail-closed
 *  (unknown = silently dropped), so a stale client would silently ignore a
 *  boon or hook the server is simulating; this join gate is the only guard.
 *  12: the new input scheme (Story 2.1) — the interregnum REPAIR/heal spend is
 *  deleted end-to-end (Eric ruling 2026-07-24 "1-4 cards, no repair"): the
 *  negative heal sentinel and the self-private 'heal' GameEvent leave the wire
 *  contract (SpendMsg.choice is 0..2 only); CONFIG.upgradePoints (healHp) is removed
 *  from the welcome config snapshot.
 *  11: Regatta Hoist personal colors (Story 1.12) — the roster schema gains
 *  PlayerMeta.color (uint8 hue index 0–19, 255 = drone/no-hue sentinel);
 *  join options gain optional colorPref (0–19); MineView + DecoyView each gain a
 *  trailing `by` (owner ship id) so ordnance markers render in the firer's
 *  personal hue for every observer (a deliberate intel grant, Eric 2026-07-23).
 *  10: firing arcs for the class era (Story 1.10) — FrameMsg gains optional
 *  self-private `denied` (DeniedView {slot,reason,seq}: the server's denial
 *  signal, reasons 'out-of-arc'|'no-ammo'|'cooling'|'blocked'); CONFIG's
 *  gun/cannon/starShells blocks gain the ratified `arc: 'full'` declaration
 *  (rides the welcome config snapshot); new shared sim/arcs.ts (arcFor).
 *  9: mine-layer loadout (Story 1.8) — the mineLayer fit becomes
 *  [gun, mine, decoyBuoy, empty]; mine flips to the ability (actSeq) channel;
 *  FrameMsg gains optional decoys (DecoyView {id,x,y,until,own}); CONFIG.mine gains
 *  blastRadius + a trigger/maxLive retune; CONFIG gains a decoyBuoy block (all
 *  ride the welcome config snapshot).
 *  8: battleship loadout (Story 1.7) — FrameMsg gains optional litZones
 *  (LitZoneView {id,x,y,r,until,by}: star-shell lit zones, owner-always /
 *  radar-gated circle); CONFIG gains cannon + starShells blocks (rides the
 *  welcome config snapshot); the battleship fit becomes
 *  [gun, cannon, starShells, empty].
 *  7: torpedo-boat loadout (Story 1.6) — InputMsg gains required actSeq/actSlot
 *  (instant ability activation); OwnShip gains required owner-only boostUntil
 *  (active speed-boost window end, server-clock ms).
 *  6: firing under latency (D1) — InputMsg gains required fireT (client
 *  server-clock fire timestamp, 0 = no claim); new 'p' ping channel
 *  (PingMsg/PongMsg) for server-side RTT measurement.
 *  5: universal standard gun — InputMsg.weapon (WeaponId) replaced by
 *  InputMsg.slot (loadout slot index); OwnShip.weapon removed; OwnShip.ammo
 *  became slot-aligned (WeaponAmmo | null)[]; new 'burst' GameEvent;
 *  WeaponId/WEAPON retired from the wire contract.
 *  4: three-hull-envelopes re-scope — the `cls` values on the wire changed
 *  (torpedoBoat/battleship/mineLayer classes; Contact.cls widened to HullId
 *  with droneSmall/droneMedium/droneLarge).
 *  3: Colyseus 0.17 / @colyseus/schema 4.x serializer wire break. NOTE: this
 *  constant IS a runtime join gate (since 1.4): a mismatched-or-missing client
 *  `pv` is refused with a clean version error (protocolVersionError, below)
 *  before any seat is reserved — at the Meta API's door since Story 13.3. */
export const PROTOCOL_VERSION = 130;

/**
 * THE PROTOCOL_VERSION JOIN GATE (story 0.2). Null when the bundle's `pv`
 * matches, else the sentence the menu status line renders. A MISSING pv is
 * refused too. Pure, and here beside the constant because two programs run it:
 * the Meta API at its door, and the game server on its own (Story 13.3).
 */
export function protocolVersionError(pv: unknown): string | null {
  return pv === PROTOCOL_VERSION
    ? null
    : `version mismatch — please refresh the page (server expects v${PROTOCOL_VERSION})`;
}

// Tunables
export * from './constants.js';

// Wire contract
export * from './types.js';

// Math
export * from './math/vec.js';
export * from './math/angle.js';
export * from './math/geom.js';
export * from './math/rng.js';

// Simulation
export * from './sim/ship.js';
export * from './sim/hull.js';
export * from './sim/lifecycle.js';
export * from './sim/sinking.js';
export * from './sim/stats.js';
export * from './sim/indexStats.js';
export * from './sim/abilityStats.js';
export * from './sim/mountStats.js';
export * from './sim/turrets.js';
export * from './sim/launchers.js';
export * from './sim/racks.js';
export * from './sim/secondaries.js';
export * from './sim/hullOutlines.js';
export * from './sim/effects.js';
export * from './sim/catalog.js';
export * from './sim/boons.js';
export * from './sim/hooks.js';
export * from './sim/loadout.js';
export * from './sim/arcs.js';
export * from './sim/boost.js';
export * from './sim/abilities.js';
export * from './sim/regen.js';
export * from './sim/slow.js';
export * from './sim/draft.js';
export * from './sim/sight.js';
export * from './sim/offers.js';
export * from './sim/draw.js';
export * from './sim/collision.js';
export * from './sim/contact.js';
export * from './sim/silhouette.js';
export * from './sim/radarRaster.js';
export * from './sim/island.js';
export * from './sim/islandIndex.js';
export * from './sim/aim.js';
export * from './sim/spread.js';
export * from './sim/shell.js';
export * from './sim/attenuation.js';
export * from './sim/dispersion.js';
export * from './sim/hm.js';
export * from './sim/hullBlocks.js';
export * from './sim/map.js';
export * from './sim/nav.js';
export * from './sim/noise.js';
export * from './sim/seedText.js';
export * from './sim/heightField.js';
export * from './sim/radarShadow.js';
export * from './sim/terrainBlock.js';
// `./sim/dropout.js` (the radar paint dropout) — REMOVED 2026-11-12, Story
// 11.2, epic-11 amendment 4 (R8).
export * from './sim/wake.js';
export * from './sim/cloud.js';
export * from './sim/fog.js';
export * from './sim/fogDepth.js';
export * from './sim/smokeDepth.js';
export * from './sim/zone.js';
export * from './sim/supplyDrops.js';
export * from './sim/levelRoll.js';
export * from './sim/drops.js';

// The link between the Meta API and the game servers, the map maker's stock and
// its asks, and the Meta API's HTTP shapes (Story 13.3)
export * from './link.js';
export * from './mapStock.js';
export * from './metaApi.js';
export * from './lobbyRules.js';

// Binary wire: the game frame and the input as bytes
export { FrameDecoder, FrameEncoder, type WireTally } from './wire/frame.js';
export { decodeInput, encodeInput } from './wire/input.js';
