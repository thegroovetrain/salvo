// ASSEMBLING THE LIVE MATCH (moved out of main.ts by Story 13.5; the boot is
// game/mount.ts and the ways out are game/wayOut.ts): `buildGame` builds every
// view and store on the stage, and `bindGameRoom` attaches the room's messages.

import { CONFIG, effectiveStats, type GameMap, NO_CARDS, type ShipClassId } from '@salvo/shared';
import { CLIENT_CONFIG } from '../config.js';
import { createGameState } from '../state.js';
import type { Stage } from '../render/stage.js';
import { buildMap } from '../render/map.js';
import { Camera } from '../render/camera.js';
import { setHullFlashGate } from '../render/ships.js';
import { ContactViews, NO_SOFTENING } from '../render/contacts.js';
import { NameplateLayer } from '../render/nameplates.js';
import { Projectiles } from '../render/projectiles.js';
import { FiringUX } from '../render/firing.js';
import { AimPreview, ownBurstRadius } from '../render/aimPreview.js';
import { WorldFlashGate } from '../render/effects.js';
import { Mines } from '../render/mines.js';
import { Drops } from '../render/drops.js';
import { HullBrackets } from '../render/brackets.js';
import { SplashPegs } from '../render/pegs.js';
import { SupplyDrops } from '../render/supplyDrops.js';
import { LitZones } from '../render/litZones.js';
import { BurnZones } from '../render/burnZones.js';
import { FoulZones } from '../render/foulZones.js';
import { Smoke } from '../render/smoke.js';
import { Countermeasure } from '../render/countermeasure.js';
import { FogFieldView } from '../render/fogField.js';
import { Fire } from '../render/fire.js';
import { Foghorn } from '../render/foghorn.js';
import { Fog } from '../render/fog.js';
import { FlashBursts } from '../render/flashBurst.js';
import { FlashWhiteout } from '../ui/flashWhiteout.js';
import { Radar } from '../render/radar.js';
import { RadarDisplay } from '../render/radarDisplay.js';
import { Zone } from '../render/zone.js';
import { createFlashBudget, type FlashBudget } from '../render/flashBudget.js';
import { Hud } from '../render/hud.js';
import { HudBar } from '../render/console/hudBar.js';
import { HudFlyout } from '../ui/hudFlyout.js';
import { ShakeDriver } from '../render/shake.js';
import { DenialDedup, DeniedPulse } from '../render/deniedFire.js';
import { GrindCue } from '../audio/grindCue.js';
import { deniedToneFloor } from '../audio/deniedCue.js';
import { OfferGroup } from '../ui/offerGroup.js';
import { InputSampler } from '../sim/inputSampler.js';
import { TOGGLE_IDLE } from '../sim/toggleSelect.js';
import { OwnFireLatch } from '../sim/ownFire.js';
import { OwnBattery } from '../sim/ownBattery.js';
import { OwnLaunchers } from '../sim/ownLaunchers.js';
import { latchOnOwnFrame, OPEN_LATCHES } from '../sim/abilityLatch.js';
import type { Connection } from '../net/connection.js';
import { sendInput } from '../net/inputSend.js';
import { ServerClock } from '../net/clock.js';
import { ContactStore, SnapshotBuffer } from '../net/snapshots.js';
import { bindRoom, type RoomUnbind } from '../net/roomBindings.js';
import { ContactBodies } from '../sim/contactBodies.js';
import { hideBanner, showBanner } from '../util/banner.js';
import type { SettingsWindow } from '../settings/window/index.js';
import { freshScore, respawnArmedIn, scoreAfterReconnect } from '../score.js';
import { Audio } from '../audio/context.js';
import { EngineMix } from '../audio/engineMix.js';
import { INITIAL_CUE_STATE } from '../audio/tones.js';
import { hpStingFloor } from '../audio/hpSting.js';
import { handleRoomLeave, makeGameRequeue, makeGameReturnToPort, requeueAfterCollapse } from './wayOut.js';
import type { PortalAdapter } from '../portal/portalAdapter.js';
import { consoleCovers, handleConsolePress } from './consoleHud.js';
import { freshConsoleCache, type Game } from './gameTypes.js';
import {
  abilityFeedbackState,
  combatLocked,
  keyboardHooks,
  makePredictor,
  offerGroupHooks,
  setupViewport,
} from './inputHooks.js';
import { bindAudioVisibility, contactFx, haltShipAudio, resumeShipAudio } from './matchAudio.js';
import { feedColor, rosterNameOrNull } from './matchChrome.js';
import { handleSunkObserved, resetOwnOrders, showMatchResults } from './matchResults.js';
import { markSpendAcked } from './offerSpend.js';
import { handleServerDenial, ownFireWeapon } from './ownFireControl.js';
import { atStartLine, publicState, slotIdsFor } from './ownState.js';
import { applyOwnStats, ownMineRingParams } from './ownStats.js';
import { armSmokeReach } from './renderAlive.js';
import { enterSpectateVisuals } from './spectateView.js';

/**
 * Arm the WORLD side of the flash budget (Story 4.8, amendment 241).
 *
 * Tier arbitration stops at HUD chrome, but the BUDGET covers everything
 * including the water — its ratified floor says "element OR SCREEN REGION", and
 * the worst stacking in this game is on the water: 20 hulls flashing, 19
 * shooters' muzzle flashes, and a salvo's Hit Calls and splashes can all land
 * inside one region at once.
 *
 * The gate carries the CAMERA as well as the budget because a region is a
 * SCREEN cell — a world position must be projected before it can be bucketed,
 * or a camera pan would never re-bucket a flash the way the floor intends.
 * Both consumers default to "no gate wired" = pre-4.8 behaviour, so this ARMS
 * them rather than configuring them.
 */
function armWorldFlashBudget(g: Game, camera: Camera, budget: FlashBudget): void {
  const gate = new WorldFlashGate(budget, camera);
  g.effects.setFlashGate(gate);
  setHullFlashGate(gate);
}

export function buildGame(
  stage: Stage,
  conn: Connection,
  map: GameMap,
  audio: Audio,
  cls: ShipClassId,
  portal: PortalAdapter,
  settingsOverlay: SettingsWindow,
): Game {
  const { welcome } = conn;
  // Late-bound: the input callbacks need game state that is assembled just below.
  let gRef: Game | null = null;
  // setupViewport args: the chokepoint hooks, the lazy server-clock thunk for the mouse's
  // pointerdown fire-time stamp (D1, resolved at click time), the combat lockout
  // (the start line + the focused overlays), and the console press gate + its twin.
  const { camera, keyboard, mouse, ownView, effects } = setupViewport(stage, cls, keyboardHooks(() => gRef, audio), () => (gRef?.clock ? gRef.clock.serverNow() : 0), () => combatLocked(gRef), (p) => handleConsolePress(gRef, p), (p) => consoleCovers(gRef, p));
  const stats = effectiveStats(CONFIG.shipClasses[cls]);
  // The `plate` CHART LAYER, not a root — over terrain and hulls, under the
  // reticle; screen-space via applyCamera's inverse (render/stage.ts).
  const nameplates = new NameplateLayer(stage.layers.plate);

  // THE ONE FLASH BUDGET (Story 4.8, amendment 240) — hoisted out of the literal
  // because surfaces built IN it take the budget as a constructor dependency.
  // Exactly one per client: two would each count to three and the ratified
  // per-element/per-region aggregate would silently become six.
  const flashBudget = createFlashBudget();

  // HOISTED (Story 9.3): the contact plates read the countermeasure's cover,
  // and the radar reads the same cover as a RETURN SOURCE (session 4, Eric
  // 2026-10-12: "composite it onto the radar layer so it can be painted") —
  // so both are built, and wired, before the literal.
  const radar = new Radar(stage.layers.blip, stage.layers.sweep);
  const countermeasure = new Countermeasure(stage.layers.cloud);
  radar.setCloudSource(countermeasure);
  // ...and the dim mask reads the rolling fog's eye-reach fan (amendment 210:
  // on a fogged bearing the near-range dim slides inward to where the eye ends).
  // The Radar owns the cadence and asks only with an own pose, so the spectate
  // path (radar.render(null, ...)) never casts.
  const fogField = new FogFieldView(stage.layers.fog);
  radar.setEyeReachSource(fogField);
  // ...and its rain clutter reads the same frame (Story 11.6): each march step
  // paints the swept sector's clutter under the real returns (render/radarClutter.ts).
  radar.setClutterSource(fogField);
  // A far cloud's radar-delivery hold ages by FRAME time (net/clock.ts frameNow),
  // so a lagging server never blinks a return it is still delivering.
  const clock = new ServerClock();
  radar.setStaleClock(() => clock.frameNow());
  // The zoom-out limit is the WHOLE MAP (Eric 2026-10-14, amendment 142) —
  // the same radius the reveal frames; it never changes within a match.
  camera.setMapRadius(map.radius);

  // Story 10.13 review P1: a new Game starts from a clean bus (a previous
  // session's latched sink insert must not silence this one).
  audio.setSinkFade(null, { immediate: true });
  const grindCue = new GrindCue((gain) => audio.playCue('ramGrind', { gain }), CLIENT_CONFIG.audio.grindCuePeriodMs);
  const g: Game = {
    stage,
    state: createGameState(welcome.sessionId),
    clock,
    ownBuffer: new SnapshotBuffer(),
    contacts: new ContactStore(),
    predictor: makePredictor(map, cls),
    contactBodies: new ContactBodies(),
    supplyRows: [],
    supplyDrops: new SupplyDrops(stage.layers.supplyChart),
    contactFx: contactFx(stage, grindCue),
    grindCue,
    lastBleedMs: -Infinity,
    camera,
    keyboard,
    mouse,
    sampler: new InputSampler((type, msg) => sendInput(conn.room, type, msg)),
    ownView,
    contactViews: new ContactViews(stage.layers.ship, nameplates, (x, y) => countermeasure.coverAt(x, y)),
    nameplates,
    // NO TRAIL CALLBACK ANY MORE (cycle-69 review gate, P10): a fish's water is
    // the one shared wake ribbon, pulled by `wakeHulls` from
    // `projectiles.torpWakeHulls()` and laid by `effects.update()` on the same
    // model, cadence and life the scope draws.
    projectiles: new Projectiles(map.radius, stage.layers.projectile),
    firing: new FiringUX(stage.layers.ownShip, stage.layers.aim),
    // Same fog-immune chart layer as the reticle: a burst point can sit far
    // beyond the sight bubble, and the preview must not be eaten by fog.
    aimPreview: new AimPreview(stage.layers.aim),
    effects,
    // NO CREEP WAKE CALLBACK (Story 7-5 wave 2): the SELF-PROPELLED doctrine
    // that laid one is gone, and a captive mine is MOORED — nothing can move.
    mines: new Mines(stage.layers.mineChart, stage.layers.mineWorld, () => audio.playCue('mineDrop')),
    drops: new Drops(stage.layers.dropChart),
    brackets: new HullBrackets(stage.layers.chartMark),
    pegs: new SplashPegs(stage.layers.chartMark),
    litZones: new LitZones(stage.layers.litZone),
    burnZones: new BurnZones(stage.layers.litZone),
    foulZones: new FoulZones(stage.layers.litZone),
    smoke: new Smoke(stage.layers.smoke),
    fire: new Fire(stage.layers.smoke), // pins itself to the layer's bottom: under every puff
    countermeasure,
    fogField,
    foghorn: new Foghorn(stage.layers.foghorn, flashBudget),
    nextHonkAt: 0,
    fog: new Fog(stage.fogSprite),
    flashBursts: new FlashBursts(stage.layers.burstFx), // fog-immune, under the HUD
    whiteout: new FlashWhiteout(document.body),
    radar,
    radarDisplay: new RadarDisplay(stage.layers.sweep),
    zone: new Zone(stage.layers.zone, stage.layers.vignette),
    hud: new Hud(stage.layers.hud),
    hudBar: new HudBar(stage.layers.hud),
    flyout: new HudFlyout(),
    consolesShown: false,
    offerGroup: new OfferGroup(offerGroupHooks(() => gRef), flashBudget),
    hoverLine: null,
    consoleCache: freshConsoleCache(),
    settingsOverlay,
    score: freshScore(),
    scorePhase: 'waiting',
    bountyPrev: '',
    uiScale: 1,
    spendInFlight: null,
    fogZoomTimer: null,
    // The charted map layer is built HERE (not in joinAndPlay) so it can be
    // seeded with the real camera zoom: its strokes are screen-locked, and a
    // first frame drawn at a guessed zoom would flash the wrong line weight.
    room: conn.room, mapRadius: map.radius, islands: map.islands, mapChart: buildMap(map, stage.layers, camera.zoom),
    cameraSnapped: false, lastOwn: { x: 0, y: 0 },
    spectate: { visualsSet: false, sinkSettled: false, follow: { id: null } },
    returning: false, reconnecting: false, returnToPort: makeGameReturnToPort(() => gRef),
    requeue: makeGameRequeue(() => gRef), disposers: [],
    shake: new ShakeDriver(),
    flashBudget,
    deniedPulse: new DeniedPulse(), deniedFlash: false, deniedDegraded: false,
    denialDedup: new DenialDedup(), serverDeniedClick: false, abilityLatch: OPEN_LATCHES,
    deniedToneFloor: deniedToneFloor(),
    ...abilityFeedbackState(),
    audio, portal,
    engineMix: new EngineMix(audio),
    matchEnded: false, resultsFinal: false, resultsShownAt: Infinity, lastResultsView: null, pendingElimination: false, pendingFounder: false, resumeDeathCheck: false, resumeCueSeed: false, analyticsEndSent: false, audioCueState: INITIAL_CUE_STATE, wasInStorm: false,
    hullSoftness: NO_SOFTENING, rainEye: null, smokeDiscs: [], smokeDiscPool: [],
    wasHpFrac: null, hpStingFloor: hpStingFloor(),
    prevClickCount: 0, lastTickClick: 0, lastTickRelease: 0, toggle: TOGGLE_IDLE, ownFire: new OwnFireLatch(),
    ownClass: cls, ownPlated: false, // unresolved until the roster syncs the own name (1.13)
    ownBattery: new OwnBattery(cls),
    ownLaunchers: new OwnLaunchers(cls),
    // The kit is DEFAULT_KIT only until the first own-ship frame replaces it
    // with the seat's own (Story 10.1 — the wire, never localStorage).
    ownStats: stats, ownSlots: slotIdsFor(stats, NO_CARDS, cls),
  };
  gRef = g;
  armSmokeReach(g);
  armWorldFlashBudget(g, camera, flashBudget);
  // Coast returns (amendment 69) read the HEIGHT RASTER the client already
  // rebuilt from the map seed — pure presentation, never on the wire. It is the
  // beam march's only terrain input (cycle 62): its land/water truth is the
  // shipped coastline's own mask, and its elevation is what makes a steep
  // headland paint red where a low sandy island of the same size paints blue.
  g.radar.setHeightRaster(map.heightRaster);
  g.radar.setMapRadius(map.radius); // the beam stops at the board's edge (Story 11.2)
  // NO WAKE SEAM INTO THE RADAR (epic-9 amendment 210): the server discloses
  // every wake segment its beam crosses, sight bubble included, so the scope
  // paints wire `wk` rows only and never reads the emitter's ribbons.
  //
  // The haze halo sees past no island (Story 9.3 session 6, Eric
  // 2026-10-12: "if I can't see it because of an island … don't render it").
  g.countermeasure.setIslands(g.islands);
  g.fogField.setIslands(g.islands); // ...and so does the fog haze (Story 9.10)
  g.fogField.setSeed(welcome.fogSeed, welcome.mapRadius); // the shared rain field, derived from the welcome's seed over the SERVER's radius (the wire value, not the regenerated map's — equal by construction, authoritative here); its eye rides the live ring (setZone, per frame)
  g.clock.addSample(welcome.t);
  g.fog.rebake(stage.app.screen.width, stage.app.screen.height, camera.zoom);
  // THE ROOM'S OWN BINDINGS ARE A DISPOSER (Story 6.3 review gate). Story 6.3's
  // requeue chain races `room.leave()` against a 1000ms timeout, so a hung
  // leave leaves the OLD room live and connected while the Pixi app is torn
  // down and the home rebuilt. Without this, a late results/sunk/frame/leave
  // would still reach handlers closed over the destroyed game and paint match
  // chrome over the fresh port. Registered here, at the moment it is created.
  g.disposers.push(bindGameRoom(g, conn));
  // Story 10.13 review P1: the ship audio lives on the SHARED Audio, so every
  // teardown that runs the disposers (endSession — the reload-free requeue)
  // must stop it, and the tab-hidden halt rides beside it.
  g.disposers.push(() => haltShipAudio(g));
  g.disposers.push(bindAudioVisibility(g));
  // The whiteout lives OUTSIDE the Pixi app (document.body, the top DOM rung),
  // so the reload-less exit must take it off by name; the discs are Pixi.
  g.disposers.push(() => {
    g.whiteout.destroy();
    g.flashBursts.clear();
    // The HUD bar's flyout is DOM on document.body too (Story 12.3 review).
    g.flyout.destroy();
  });
  // Story 11.8 review: the chart marks' pooled / spare Graphics and the pegs'
  // shared contexts, which an app destroy (children) would not reach.
  g.disposers.push(() => {
    g.brackets.destroy();
    g.pegs.destroy();
  });
  return g;
}

/** Wire the room's messages into the game (frames, results, disconnects), and
 *  hand back the disposer that unwires them (see bindRoom's docstring). */
function bindGameRoom(g: Game, conn: Connection): RoomUnbind {
  return bindRoom(conn, {
    ...g,
    // A spawn (or a reconnect's re-seat) is always FOLLOW on the new hull:
    // snapTo alone keeps PANNED (Story 11.8 review).
    onOwnSpawn: (x, y) => g.camera.respawnAt({ x, y }),
    // Story 4.5: the SPECTATOR foghorn path's vantage point. A spectator's honk
    // arrives as a position (the free camera has no server-known one to take a
    // bearing from), so the bearing is derived from wherever the camera is at
    // the instant it lands — read live, never captured.
    cameraCenter: () => g.camera.center,
    onOwnStats: (cls, cards, shift, bonus) => applyOwnStats(g, cls, cards, shift, bonus),
    // Story 1.10: self-private server denials route through the
    // exactly-one-feedback dedup (predicted-first suppresses the echo).
    onDenied: (d) => handleServerDenial(g, d),
    // resetThrottle fires on own spawn AND own sunk — the hard state boundaries.
    resetThrottle: () => resetOwnOrders(g),
    resetPrime: () => g.keyboard.revertToGun(),
    // Story 5.2 review fix: the client's mirror of World.respawnEnabled, read
    // off the PUBLIC match phase (the roster schema every client already
    // holds), so an own sinking only sets a respawn deadline the server
    // actually armed. Read live — the phase moves under us.
    respawnArmed: () => respawnArmedIn(publicState(g).matchPhase ?? 'waiting'),
    // Review fix: the server clears nextHonkAt on respawn/redeploy (world.ts);
    // mirror it here so a captain who honks, dies, and respawns inside the old
    // cooldown window can honk again immediately rather than having the client
    // silently eat an otherwise-accepted press (a denied honk is now silent by
    // design — see handleFoghornPress — so a stale gate would give no feedback
    // at all).
    resetHonkCooldown: () => {
      g.nextHonkAt = 0;
    },
    // The FEED's name lookup is the nullable resolver, NOT rosterName: a
    // departed vessel must render the feed's neutral UNKNOWN_VESSEL label
    // (roomBindings.handleSunk), never the raw-session-id fallback — the same
    // rule the score card already applies (handleSunkObserved below).
    names: (id) => rosterNameOrNull(g, id),
    // The kill-feed name color (Story 10.4: the relation color).
    colors: (id) => feedColor(g, id),
    // Story 10.4: the own turrets + secondaries heat, corrected per own frame.
    ownBattery: g.ownBattery,
    ownLaunchers: g.ownLaunchers, // Story 10.6: the own launchers, corrected per own frame
    // Story 10.5 review gate: the C / V press latch reads every own frame.
    onOwnFrame: (you) => {
      g.abilityLatch = latchOnOwnFrame(g.abilityLatch, you, g.clock.serverNow());
    },
    // Every observed sinking feeds the personal-score accumulator; our own
    // sinking in a live match opens the elimination modal (amendments 22/23).
    onSunkObserved: (victimId, killerId) => handleSunkObserved(g, victimId, killerId),
    // The `bn` fitted event is the spend latch's ack (Story 2.7 review): mark
    // the latch in flight so it releases as a SUCCESS even when a same-frame
    // passive bank + an identical re-roll hide every other landing signal.
    onSpendAck: () => markSpendAcked(g),
    // Story 8.10 (amendment 61): the countdown grant's `pt` is silent — no
    // toast, no tone — because the window opens itself on it. Read per event
    // off the polled plane through the same `atStartLine` every other lock uses.
    heldAtStartLine: () => atStartLine(g),
    // Story 2.9's per-slot / rank-wide FIT flash retired with the hotbar
    // (Story 10.10): the consoles draw no FIT flash. A fit still never lands
    // silent (FR22) — the `◆ … FITTED` receipt toasts it and the console's
    // readouts change in place.
    onBoonFitted: () => {},
    // Story 2.9: the click-time own-fire latch (see ownFireWeapon) — the only
    // honest way to tell an own CANNON shell from an own GUN shell, since the
    // ballistic wire shape says neither.
    ownFireWeapon: () => ownFireWeapon(g),
    ownStreamWeapon: () => g.ownFire.claimStream(g.clock.serverNow()), // Story 8.15: every own MG shell
    ownSinkAlarm: () => g.engineMix.klaxonSinkStart(), // Story 10.13 review P10
    // The own-burst ring's EFFECTIVE radius (undefined = keep the CONFIG base,
    // which is what every burst we cannot honestly claim as ours renders at).
    ownBurstRadius: (own) => ownBurstRadius(g.ownStats, own),
    flashBursts: g.flashBursts, // a known FLASH SHELLS round bursts as the disc
    // The owner-private mine rings: our live effective radii + our clock. The
    // acquisition ring exists only while we actually hold the doctrine.
    ownMineRings: (t) => ownMineRingParams(g, t),
    onSpectate: () => enterSpectateVisuals(g),
    onResults: (msg) => {
      // Latched: a story-0.2 resume re-delivers the cached results broadcast,
      // and matchEnd() must fire at most once per match.
      if (!g.matchEnded) {
        g.matchEnded = true;
        g.portal.matchEnd();
      }
      // Latch BEFORE presenting: from here the game-end table is the final
      // debrief, and a `sunk` event still in flight behind this broadcast must
      // not replace it (see handleSunkObserved).
      g.resultsFinal = true;
      // Results arrival hygiene lives in presentResults(): any open refit modal
      // or settings overlay is dropped (no stacking) and the results-key arming
      // grace restarts (see CLIENT_CONFIG.results.keyGraceMs).
      showMatchResults(g, msg);
    },
    // Story 6.3: the cohort collapsed during the countdown. The chain is
    // LATCHED, which is the whole double-join guard: this signal is always
    // followed by the room disconnecting us, so `onRoomLeave` fires a beat
    // later and finds `g.returning` already set. Exactly one join starts.
    onRequeue: () => requeueAfterCollapse(g),
    onRoomLeave: () => handleRoomLeave(g),
    // Minimal reconnect UX (story 0.2): a persistent RECONNECTING banner while
    // the SDK retries the same room, cleared the moment it resumes. Richer UX
    // (countdown, abandon flow) is Epic 6.7. If retries run out, onRoomLeave
    // fires next and swaps in the DISCONNECTED banner.
    onDrop: () => {
      g.reconnecting = true;
      showBanner('RECONNECTING…');
      haltShipAudio(g); // Story 10.13 review P5: frames stop — release, and re-seed on resume
    },
    onReconnect: () => {
      g.reconnecting = false;
      hideBanner();
      resumeShipAudio(g); // the first resumed frame only seeds every edge
      // The outage may have swallowed sunk events, so the observed-kill roll can
      // no longer be trusted: start it clean rather than report a wrong list.
      // The elimination LATCH and its placement survive, though — they were
      // derived before the drop, and dropping them un-eliminated a finished
      // player (letting a duplicate `sunk` re-open the modal).
      g.score = scoreAfterReconnect(g.score);
      g.keyboard.clearActivations(); // drop presses queued during the outage (FINDING A)
      g.denialDedup.clear(); // paired with the queue drop — no reused (slot, seq)
      g.abilityLatch = OPEN_LATCHES; // a dropped press's answer may never come
    },
  });
}
