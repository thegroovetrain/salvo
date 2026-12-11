// Client bootstrap. Builds the Pixi stage immediately, shows the pre-join
// MENU (DOM) over the canvas, and connects only on PLAY. In-game: rebuilds the
// server's map from welcome (seed + playerCap), sends one input per 50ms sim
// tick (keys drive, mouse aims + one shot per click), renders own ship (predicted) +
// contacts (interp at -100ms) + dead-reckoned shells + combat feel effects,
// and drives the match-lifecycle UX: waiting/countdown lines, death →
// spectate (follow-killer camera, WASD pan, wheel zoom-out), results overlay,
// return to port (fresh joinOrCreate via reload).

import type { Ticker } from 'pixi.js';
import type { Room } from '@colyseus/sdk';
import {
  CONFIG,
  DEFAULT_SHIFT,
  EQUIPMENT_IS_WEAPON,
  MSG,
  SLOT_BOOST,
  turretMounts,
  abilityCode,
  MULLIGAN_CHOICE,
  NO_CARDS,
  boostedKinematics,
  draftedKinematics,
  CATALOG,
  cardBehaviors,
  effectiveHullSight,
  effectiveSight,
  effectiveStats,
  equipmentReloadMs,
  hullEnvelope,
  hullSilhouette,
  isMineEquipment,
  abilityFromCode,
  equipmentMaxAmmo,
  isOutside,
  slotsWithCards,
  type Island,
  type InputMsg,
  type ContactBody,
  type DeniedView,
  type AbilityId,
  type CooldownAbilityId,
  type EffectiveStats,
  type EquipmentId,
  type ShiftId,
  type IndexBonus,
  type GameMap,
  type OwnShip,
  type ResultsMsg,
  type ShipClassId,
  type WeaponAmmo,
} from '@salvo/shared';
import { CLIENT_CONFIG } from './config.js';
import { createGameState, type GameState } from './state.js';
import { applyCamera, createStage, type Stage } from './render/stage.js';
import { buildMap, type MapChart } from './render/map.js';
import { Camera, canUserZoom, stepZoom, type Point } from './render/camera.js';
import { ShipView, setHullFlashGate } from './render/ships.js';
import { relationOf, relationStroke, relationStyle, type Relation } from './render/relationColor.js';
import { ContactViews, NO_SOFTENING, type HullSoftness, type PlateFrame } from './render/contacts.js';
import { ownSettle, spectateSettle } from './render/sinkSettle.js';
import { NameplateLayer, latchPlate, type PlateLook } from './render/nameplates.js';
import { ownPlateBlocks } from './render/hullBars.js';
import { Projectiles, ownReachFromStats, type OwnFire } from './render/projectiles.js';
import { FiringUX, type BroadsideArcs, type MainBatteryView } from './render/firing.js';
import { AimPreview, computeAimPreview, ownBurstRadius, previewTint, type PreviewShip } from './render/aimPreview.js';
import { batteryClampMark, clickInArc, isTorpedoItem, mainBatteryAim, weaponReachU } from './render/weaponArc.js';
import { Effects, WorldFlashGate } from './render/effects.js';
import type { WakeHull } from './render/wake.js';
import { Mines, type OwnMineRings } from './render/mines.js';
import { Drops } from './render/drops.js';
import { HullBrackets, bracketHalfPx } from './render/brackets.js';
import { SplashPegs } from './render/pegs.js';
import { renderChartMarks } from './render/chartMarks.js';
import { SupplyDrops } from './render/supplyDrops.js';
import { LitZones, litZoneFade, ownActiveZones, type OwnZone } from './render/litZones.js';
import { BurnZones } from './render/burnZones.js';
import { FoulZones } from './render/foulZones.js';
import { Smoke } from './render/smoke.js';
import { Countermeasure } from './render/countermeasure.js';
import { FogFieldView } from './render/fogField.js';
import { smokeDiscsInto, type RainEye, type SmokeDiscSlot } from './render/rainSight.js';
import { hazeHaloU } from './render/hazeHalo.js';
import { Fire } from './render/fire.js';
import { Foghorn } from './render/foghorn.js';
import { Fog, fogZoomStale, hullSightSoftness, type FogHole } from './render/fog.js';
import { FlashBursts } from './render/flashBurst.js';
import { FlashWhiteout, whiteoutModel, type WhiteoutScreen } from './ui/flashWhiteout.js';
import { Radar } from './render/radar.js';
import { RadarDisplay } from './render/radarDisplay.js';
import { Zone } from './render/zone.js';
import { amberPulseWinner, freezeAtDimKeyframe, tier1Active, tier2Active } from './render/attention.js';
import { consoleAbilityKey, consoleRowKey, createFlashBudget, FLASH_ELEMENTS, type FlashBudget } from './render/flashBudget.js';
import { Hud, conning, reloadFraction, victimWindows, type OwnStatus } from './render/hud.js';
import {
  ABILITY_KINDS,
  WEAPON_ROW_KINDS,
  barHoverAt,
  consoleHit,
  consoleLayout,
  openWaterOffset,
  rowSlot,
  type BarHover,
  type ConsoleHit,
  type ConsoleLayout,
  type WeaponRowKind,
} from './render/console/layout.js';
import type { CardStatRow } from './ui/boonCopy.js';
import {
  abilityModels,
  consoleReadouts,
  detentIndexOf,
  helmKinematics,
  hoverPreview,
  hullAmberChannel,
  hullFraction,
  hullHoldsLit,
  NO_SHIFT_WINDOW,
  rowTableReadouts,
  shipFold,
  shiftWindowFor,
  weaponRowModels,
  type AbilityModel,
  type PreviewMarks,
  type Readout,
  type ReadoutShip,
  type RowTable,
  type ShiftWindow,
  type WeaponRowModel,
} from './render/console/readouts.js';
import { HudBar, type HudBarView } from './render/console/hudBar.js';
import {
  abilityFlyout,
  cardFlyout,
  cardOpensBox,
  previewTarget,
  rowCardFlyout,
  shipCardFlyouts,
  weaponFlyout,
  type FlyoutModel,
  type FoldPair,
  type PreviewTarget,
} from './render/console/flyout.js';
import { HudFlyout, type FlyoutItem } from './ui/hudFlyout.js';
import {
  followSpectateTarget,
  pickSpectateTarget,
  shouldEngageFreePan,
  spectatePan,
  wheelZoom,
  type SpectateFollow,
} from './render/spectate.js';
import { ShakeDriver } from './render/shake.js';
import { isClickDenied, DeniedPulse, DenialDedup, abilitySource, denialSource } from './render/deniedFire.js';
import { HOTBAR_SQUARE_COUNT, abilityAtSquare, abilitySquare, squareOfAbility } from './render/hotbarSquares.js';
import type { ToneFloor } from './render/gunneryFeed.js';
import { GrindCue } from './audio/grindCue.js';
import { deniedFeedbackHasNoTwin, deniedToneFloor } from './audio/deniedCue.js';
import {
  KeyboardInput,
  cooldownAbilityDenied,
  slotHoldsAbility,
  type Axes,
  type KeyboardHooks,
} from './input/keyboard.js';
import {
  canLatchSpend,
  frontOfferSignature,
  offerView,
  pickableChoice,
  redrawState,
  spendOutcome,
  type OfferView,
  type SpendLatch,
} from './ui/offerCore.js';
import { OfferGroup } from './ui/offerGroup.js';
import { MouseInput, worldAim, worldAimDist, type ScreenPoint } from './input/mouse.js';
import { abilityPressDenied, hornPressVerdict, shouldConsumePrime } from './sim/inputSampler.js';
import { recordShot, toggleBackstop, TOGGLE_IDLE, type ToggleState } from './sim/toggleSelect.js';
import { conningFlag, founderDue, isSinkingNow } from './sim/sinkingWindow.js';
import { zoneViewFrom, type ZoneView } from './sim/zoneView.js';
import { mineDropSpot } from './sim/mineDrop.js';
import { OwnFireLatch } from './sim/ownFire.js';
import { OwnBattery } from './sim/ownBattery.js';
import { OwnLaunchers } from './sim/ownLaunchers.js';
import { predictTorpedoClick, stepOwnLaunchers, torpedoClickPrediction } from './sim/ownLaunchersTick.js';
import { OPEN_LATCHES, latchHolds, latchOnOwnFrame, latchPress, latchRelease, type AbilityLatches } from './sim/abilityLatch.js';
import { batteryClickPrediction, batteryWouldFire, predictBatteryClick, stepOwnBattery, type OwnBatteryGate } from './sim/ownBatteryTick.js';
import { startLoop, type LoopCallbacks, type LoopPhase } from './app/loop.js';
import { makeReturnToPort } from './app/returnToPort.js';
import { collapseLanding, makeRequeue } from './app/requeue.js';
import { createPrivateLobby, openJoinPrivateLobby, type PrivateLobbyDeps } from './app/privateLobby.js';
import { acquireSessionLock, claimSessionForDeploy, releaseSessionLock } from './app/sessionLock.js';
import {
  connect,
  connectErrorStatus,
  isQueueCancelled,
  mapFromWelcome,
  probeServer,
  resumeConnection,
  resumeFailedStatus,
  type Connection,
} from './net/connection.js';
import { clearResumeToken, loadPrivateMatch, loadResumeToken, savePrivateMatch } from './net/resumeToken.js';
import { ServerClock } from './net/clock.js';
import { ContactStore, SnapshotBuffer } from './net/snapshots.js';
import { bindRoom, type RoomUnbind } from './net/roomBindings.js';
import { Predictor, type RenderPose } from './sim/prediction.js';
import { ContactBodies } from './sim/contactBodies.js';
import { supplyChartFrom, type SupplyChartRow, type SupplyPlane } from './sim/supplyChart.js';
import { ContactFx } from './render/contactFx.js';
import { bleedSpeed } from './sim/contactBleed.js';
import { InputSampler, type Aiming } from './sim/inputSampler.js';
import { showBanner, hideBanner } from './util/banner.js';
import {
  loadSavedClass,
  loadSavedShift,
  loadSavedMode,
  loadSavedName,
  saveMode,
  showHome,
  type DeployMode,
  type HomeHandle,
} from './ui/home.js';
import { servedHome } from './ui/homeStatic.js';
import { adoptDevKey } from './net/devKey.js';
import { startLivenessStream, type LivenessStream } from './net/liveness.js';
import { AmbientScene } from './render/ambient.js';
import { injectTheme } from './ui/theme.js';
import { epochLatchReset, heldAtStartLine, matchUx, secondsUntil, spectateBannerText, type MatchUx } from './ui/phase.js';
import { barVisible, ringReadout, type BountyHolder, type ChromeBarView } from './ui/chromeBar.js';
import { bountyClaimLine, bountyToastLine, bountyTransition } from './ui/bounty.js';
import { pushKillLine } from './ui/killFeed.js';
import { pushUpgradeToast } from './ui/upgradeToast.js';
import {
  closeResultsAsSpectate,
  hideResults,
  resultsVisible,
  showResults,
  updateResultsScore,
  winnerBanner,
  type ResultsOwn,
  type ResultsView,
} from './ui/results.js';
import { SettingsOverlay, canAbandon, escapeAction, wheelScrollsSurface, type OpenSurfaces } from './ui/settings.js';
import { aimColorTint, hudScale, motionIntensity, settings } from './settings/store.js';
import { setUiScaleVar } from './ui/theme.js';
import {
  afloatCount,
  canOpenElimination,
  freshScore,
  isLiveRival,
  matchTimeMs,
  personalScore,
  personalScoreFromResults,
  missedEliminationAction,
  recordElimination,
  recordSunk,
  refinePlacement,
  respawnArmedIn,
  scoreAfterReconnect,
  type PersonalScore,
  type ScoreState,
} from './score.js';
import { Audio } from './audio/context.js';
import { EngineMix, sinkingProgress, speedFraction, type EngineFrame, type RemoteHull } from './audio/engineMix.js';
import {
  audioCues,
  telegraphTone,
  INITIAL_CUE_STATE,
  type AudioCueState,
} from './audio/tones.js';
import { ownHpFrac, hpStingCueAt, hpStingFloor } from './audio/hpSting.js';
import { createNullAdapter } from './portal/nullAdapter.js';
// The AdSense interstitial (Story 7.4). Only modules under `ads/` may name the
// vendor — the same containment `portal/` and `analytics/` carry — and this
// import reaches nothing but the seam's own factory and the "is it configured?"
// question that decides which adapter is built.
import { createAdsAdapter } from './ads/adsAdapter.js';
import { isAdsConfigured } from './ads/adsense.js';
import { destroyResultsAd, hideResultsAd, showResultsAd } from './ads/resultsAd.js';
// The analytics SEAM, never the vendor. Only modules under `analytics/` may
// name `gtag`/`dataLayer` — the same containment rule `portal/` has carried
// since Story 0.4, and for the same reason: a blocked domain or a thrown
// initialiser must never be able to reach the render loop.
import { analytics } from './analytics/index.js';

/**
 * Did THIS page load report a `match_start`? (Story 7.2, review gate.)
 *
 * The funnel has to reconcile, and two paths broke it. A refresh-resume rejoins
 * a match already in flight WITHOUT calling `startGame`, so it never reports a
 * start — and would then have reported the `match_end` for a match this page
 * never saw begin. And ABANDON MATCH leaves without ever opening the results
 * modal, so the end went unreported entirely while `requeue` still fired.
 *
 * Module scope is the right lifetime: every exit from a match ends in a real
 * `location.reload()` except the cohort-collapse auto-requeue, which genuinely
 * does start a new match in the same page.
 */
let funnelStartSent = false;
import { safeAdapter } from './portal/safeAdapter.js';
import type { PortalAdapter } from './portal/portalAdapter.js';

/** How long the DISCONNECTED banner shows before surfacing the menu again. */
const DISCONNECT_MENU_DELAY_MS = 3000;

/** Everything the loop closures share, assembled once at join. */
interface Game {
  stage: Stage;
  state: GameState;
  clock: ServerClock;
  ownBuffer: SnapshotBuffer;
  contacts: ContactStore;
  predictor: Predictor;
  /** The predictor's contact bodies (Story 9.5), rebuilt every render frame
   *  from the poses the contact renderer draws (sim/contactBodies.ts). */
  contactBodies: ContactBodies;
  /** THE SUPPLY DROPS (Story 12.4): this frame's charted drops, derived once
   *  per render frame from the public schema (sim/supplyChart.ts) — drawn by
   *  `supplyDrops` and read by the landing cue. The array is reused frame to
   *  frame. */
  supplyRows: SupplyChartRow[];
  supplyDrops: SupplyDrops;
  /** HULL CONTACT sparks + the grind scrape (render/contactFx.ts, Story 9.5) —
   *  render-only, read off the predictor's last live tick. */
  contactFx: ContactFx;
  /** Render-clock ms of the last frame the own hull bled (sim/contactBleed.ts)
   *  — holds `state.contactBleeding` for `contactFx.bleedGraceMs` after it. */
  lastBleedMs: number;
  camera: Camera;
  keyboard: KeyboardInput;
  mouse: MouseInput;
  sampler: InputSampler;
  ownView: ShipView;
  contactViews: ContactViews;
  /** Screen-space truesight nameplates (render/nameplates.ts) — own hull + every
   *  contact. Contacts drive theirs through contactViews; the own plate is driven
   *  in renderOwn (keyed by sessionId). */
  nameplates: NameplateLayer;
  projectiles: Projectiles;
  firing: FiringUX;
  /** ORDNANCE AIM PREVIEW (render/aimPreview.ts): the main battery's true-size
   *  dispersion oval (Story 11.1), blast circles at the true burst point,
   *  travel lines for every other projectile weapon, the homing
   *  acquisition band, and the mine's placement rings. Owner-private, drawn
   *  from own stats + the local map — nothing new crosses the wire. */
  aimPreview: AimPreview;
  effects: Effects;
  mines: Mines;
  /** CRATES (render/drops.ts, Story 10.9) — synced from FrameMsg.drops on the
   *  above-fog `dropChart` layer; seen and faded like a hull (epic-12 amendment 10). */
  drops: Drops;
  /** Story 11.8: corner brackets on small hulls + own splash pegs (render/chartMarks.ts). */
  brackets: HullBrackets;
  pegs: SplashPegs;
  /** Star-shell lit-zone glow overlay (render/litZones.ts) — synced from
   *  FrameMsg.litZones, faded per render frame by serverNow. */
  litZones: LitZones;
  /** PHOSPHOR SHELLS burning zones (render/burnZones.ts, Story 8.17) — synced
   *  from FrameMsg.burnZones in the lit zones' layer; faded + flames flickered
   *  per render frame. A hazard only: never a fog hole, never a cull-keep. */
  burnZones: BurnZones;
  /** FOULING SHELL foul zones (render/foulZones.ts, Story 9.4) — synced from
   *  FrameMsg.foulZones in the lit zones' layer; faded per render frame,
   *  nothing breathes. A hazard only: never a fog hole, never a cull-keep. */
  foulZones: FoulZones;
  /** FLASH SHELLS burst discs (render/flashBurst.ts, epic-10 amendment 5(d)) —
   *  spawned by roomBindings for a burst of a known flash round, aged per
   *  render frame on the frame clock. */
  flashBursts: FlashBursts;
  /** THE WHITEOUT (ui/flashWhiteout.ts, epic-10 amendment 5(c)) — one DOM
   *  element above every rung, driven per frame by `updateDazzle`. */
  whiteout: FlashWhiteout;
  fog: Fog;
  radar: Radar;
  /** THE RADAR DISPLAY (Story 11.2, R19): own-ship range rings in hm, the
   *  compass scale, the heading line and the sweep's crisp line — driven per
   *  frame off the radar's anchor and beam (`renderRadarDisplay`). */
  radarDisplay: RadarDisplay;
  /** WOUNDED SMOKE plumes (render/smoke.ts, Story 4.4) — accumulated from
   *  the anonymous `sm` pulses on the fog-immune chart, since a hurt hull is
   *  disclosed out to 412.5u and the plume must read past the sight bubble. */
  smoke: Smoke;
  /** ON FIRE (render/fire.ts, cycle 162) — flame tongues fanned out of the same
   *  `sm` pulses as `smoke`, tier 2 only (hull under 25 %), at the bottom of the
   *  same fog-immune `smoke` layer so the puffs draw over them. */
  fire: Fire;
  /** MULTI-SPECTRAL COUNTERMEASURE clouds (render/countermeasure.ts, Story
   *  9.3) — synced from the HELD FrameMsg.clouds set onto the `cloud` chart
   *  layer (above contact hulls, below radar paints and the own hull — Eric
   *  2026-10-12); one spraypaint bitmap per cloud, advanced per render frame. */
  countermeasure: Countermeasure;
  /** THE FOG FIELD (render/fogField.ts, Story 9.10; the storm-eye rain since
   *  Story 11.6) — drawn on the `fog` chart layer (under every hull) from the
   *  welcome's `fogSeed`, the schema's `zoneStartT` and the live zone ring;
   *  masked by the flash-rung halo + island LOS. */
  fogField: FogFieldView;
  /** FOGHORN bearing chevrons (render/foghorn.ts, Story 4.5) — the honk's
   *  visual twin, screen-space and above every HUD readout. */
  foghorn: Foghorn;
  /**
   * Server-clock estimate (ms) the local foghorn cooldown next opens at; 0 =
   * ready. Armed at SEND time by handleFoghornPress — see there for why the
   * client mirrors a server-authoritative gate at all.
   */
  nextHonkAt: number;
  zone: Zone;
  hud: Hud;
  /**
   * THE HUD BAR (Story 12.3 Part B, epic-12 amendment 3) — ONE vertical bar on
   * the player's HUD SIDE: WEAPONS, ABILITIES, SHIP, then the HULL · THROTTLE
   * · LEVEL gauges. It replaced Story 10.10's ship and weapons consoles. Shown
   * only while conning a hull. Its weapon / ability stats open in `flyout`.
   */
  hudBar: HudBar;
  flyout: HudFlyout;
  /** Is the bar on screen this frame (it routes presses only then)? */
  consolesShown: boolean;
  /** THE OFFER GROUP (ui/offerGroup.ts) — the always-live corner cards that
   *  replaced the Tab refit band. No lockout: it suspends nothing (R3). */
  offerGroup: OfferGroup;
  /** The offer card under the pointer (its line id), or null — written by the
   *  offer group's hover, read by both consoles' preview (R18). */
  hoverLine: string | null;
  /** The consoles' memoised inputs: the layout (per viewport / countdown /
   *  row growth), the readouts (per own-stats fold) and the hover marks. */
  consoleCache: ConsoleCache;
  /** The ESC-toggled settings overlay (ui/settings.ts, Story 2.3). A FOCUSED
   *  overlay: while it is open every sim key and canvas click is suppressed —
   *  and the simulation still never pauses. */
  settingsOverlay: SettingsOverlay;
  /** The own personal-score accumulator (score.ts) — reset at every hard
   *  boundary (match start, return to port, reconnect). */
  score: ScoreState;
  /** The match phase the accumulator's epoch was last synced to (see
   *  updateMatchEpoch — the ready room's sinkings are not match score, and the
   *  → ACTIVE edge is also where the start line releases). */
  scorePhase: string;
  /** The bounty holder id this client has already ANNOUNCED (Story 4.6) — the
   *  fire-once-on-change latch behind the claim register and the self toast,
   *  held here for the same reason `scorePhase` is: the schema is POLLED, so
   *  the edge has to be detected against a previous value we keep ourselves.
   *  '' = vacant (also the pre-join value, so a mid-match join announces the
   *  sitting holder once — which is the register doing its job). */
  bountyPrev: string;
  /** The UI-scale FACTOR currently applied to the Pixi HUD root + the DOM var. */
  uiScale: number;
  /**
   * FINDING A latch: set the instant a spend is sent, cleared once it visibly
   * lands (the bank shrinks or the offer queue shifts) or a fallback timeout
   * elapses (the server silently rejected it — so don't lock the player out
   * forever). Guards against two rapid spends (digit 1 then digit 2, or two
   * card clicks) within one server-tick+RTT both firing against the SAME
   * (now-stale) front offer — see trySpend()/updateSpendLatch() and the
   * spendLatchReleased() predicate they share.
   */
  spendInFlight: SpendLatch | null;
  /** Trailing-edge debounce handle for the fog re-bake after a user-zoom
   *  change (X/Z/wheel) — the zoom sibling of bindResize's local timer. */
  fogZoomTimer: ReturnType<typeof setTimeout> | null;
  /** Colyseus room — polled each frame for the public zone/match plane. */
  room: Room;
  /** Full map radius (u) — the zone's derived-radius baseline. */
  mapRadius: number;
  /** The island circles, rebuilt locally from the welcome map seed. Retained on
   *  the game because the aim preview clips its travel lines against them (the
   *  renderer's map layer had been the only holder). */
  islands: readonly Island[];
  /** The charted map layer (boundary, rings, hypsometric terrain). Still built
   *  once at join; retained only so the render loop can feed it the camera zoom
   *  — its contour strokes are screen-locked (cycle 59). */
  mapChart: MapChart;
  cameraSnapped: boolean;
  lastOwn: { x: number; y: number };
  /** Spectate-mode render state (death → spectate, active phase). */
  spectate: { visualsSet: boolean; sinkSettled: boolean; follow: SpectateFollow };
  /** A trip back to the menu is already scheduled/underway (a reload, or Story
   *  6.3's in-place teardown). Either way this session is over: it is what stops
   *  the socket close behind an exit from starting a second one. */
  returning: boolean;
  /** THE return-to-port chain (app/returnToPort.ts), latched + always settling
   *  to a reload. Shared by the results button and results-phase Enter/ESC. */
  returnToPort: () => void;
  /**
   * THE AUTO-REQUEUE CHAIN (app/requeue.ts, Story 6.3) — latched, and always
   * settling to the home screen plus a fresh queue join with NO PLAY press.
   * Driven by the arena's `rq` signal and by nothing else: an ordinary
   * match-end disconnect still goes home and waits for input.
   */
  requeue: () => void;
  /**
   * Everything this session attached OUTSIDE the Pixi app and must detach when
   * it ends: the loop's ticker callback, the visibility/blur listeners and the
   * wheel-zoom listener. Story 6.3's auto-requeue tears the session down in
   * place (no page reload, so nothing is swept away for free), and a stale
   * listener here would drive a dead room — `sendNeutralInput` alone would
   * `send` into a socket we have already left.
   */
  disposers: Array<() => void>;
  /**
   * True while the SDK is auto-reconnecting the same room (between onDrop and
   * onReconnect / onRoomLeave). The persistent RECONNECTING banner owns the
   * single banner slot during this window, so transient toasts (M mute, P
   * netcode) suppress their banner rather than displace it and auto-hide to
   * nothing for the rest of a potentially 60s outage. State still toggles.
   */
  reconnecting: boolean;
  /** Decaying screen-shake driver (render/shake.ts), triggered on own damage. */
  shake: ShakeDriver;
  /**
   * THE AGGREGATE FLASH BUDGET (Story 4.8, amendment 240) — one instance per
   * client, the counter behind the ratified *"no element or screen region
   * flashes more than 3x/s regardless of how many compliant events stack"*
   * floor. Every one-shot flash site claims against it; a `'degrade'` verdict
   * means draw the flat `motion: 'off'` mark, NEVER skip.
   *
   * It sits ON TOP of the existing per-source floors (the 300ms PULSE_RATE_MS
   * every DeniedPulse already enforces), never in place of them: the per-source
   * floor stops one channel strobing, the budget stops several compliant
   * channels stacking into a strobe between them.
   */
  flashBudget: FlashBudget;
  /** Rate-limited denied-fire pulse (render/deniedFire.ts). */
  deniedPulse: DeniedPulse;
  /** This frame's denied-fire pulse state — read by hud.update() for the chip flash. */
  deniedFlash: boolean;
  /** This frame's denied-fire pulse is DEGRADED (its onset was over budget). The
   *  on-water arc/marker draws its flat denied red either way — that mark is the
   *  denial's only visual channel and is never motion-gated, so it IS its own
   *  degraded form. */
  deniedDegraded: boolean;
  /** THE `denied` CUE'S TONE FLOOR (the twin walk, amendment 60) — ONE shared
   *  floor across every `denied` call site (weapon click, predicted ability
   *  press, FIFO-full press, server-denial echo), keyed on the SAME
   *  PULSE_RATE_MS the visual pulses above already rate-limit on
   *  (audio/deniedCue.ts). Without it the tone plays unbounded while its chip
   *  twin caps at one flash per 300ms. */
  deniedToneFloor: ToneFloor;
  /** Exactly-one-feedback dedup for denied presses, keyed (slot, seq) —
   *  Story 1.10: predicted denials mark their key; a matching server denial
   *  is suppressed; an unmatched one fires the feedback late-but-explicit. */
  denialDedup: DenialDedup;
  /** The C / V press latch (sim/abilityLatch.ts, Story 10.5 review gate): an
   *  accepted press of a cooldown ability refuses further presses of it until
   *  the server's word (the stamp on an own frame, or a denial) arrives. */
  abilityLatch: AbilityLatches;
  /** One-shot latch: an UNMATCHED server denial landed on a WEAPON slot since
   *  the last render frame — consumed by renderFiring into the full denied
   *  pulse (arc/reticle red), the same visual a predicted denied click drives. */
  serverDeniedClick: boolean;
  /** One-shot latch PER LOADOUT SLOT: a denial landed on that slot since the
   *  last render frame — an ability press predicted DENIED (cooling/dead,
   *  Story 1.6) or, as of Story 1.10, an UNMATCHED server denial on ANY slot
   *  (weapon chips flash per-slot too) — consumed into the matching
   *  abilityPulse (never silence). Per-slot since Story 1.8: the ML fits TWO
   *  special slots, so a denied press must not flash the other slot's chip.
   *  Indexed by loadout slot (length SLOT_COUNT). */
  abilityDeniedPress: boolean[];
  /** Rate-limited denied pulse PER LOADOUT SLOT — the SAME deniedFire grammar
   *  (80ms flash / 300ms floor), one driver per slot so two ability slots (and
   *  the weapon click) don't share a rate window. Chips-only: an ability press
   *  never drives the weapon-arc/reticle denied visuals (nothing is aimed). */
  abilityPulse: DeniedPulse[];
  /** This frame's denied-flash PER LOADOUT SLOT — read by hud.update() for each
   *  chip's border (index = loadout slot). Covers ANY slot as of Story 1.10:
   *  predicted ability-press denials AND unmatched server denials on weapon or
   *  ability slots alike (the name predates the weapon-slot extension). */
  abilityFlash: boolean[];
  /** Per-slot: this frame's denied flash is DEGRADED (its onset was over the
   *  aggregate budget for THAT slot's element key — three slots denying at once
   *  is three separate elements, not one over-budget one). */
  abilityDegraded: boolean[];
  /**
   * THE OWN-FIRE LATCH (Story 2.9, sim/ownFire.ts): the weapon behind the click
   * we just made. The `shell`/`torp` wire shape is deliberately constant-free —
   * it cannot say which barrel a shell left, and must not, or an onlooker could
   * read a build off a shot — so the OWN client pairs its own click intent with
   * the reveal that lands on its own bow (roomBindings' ownFireWeapon dep). The
   * claim is one-shot: one click is one round, and one reveal may wear it.
   */
  ownFire: OwnFireLatch;
  /** Tone player (audio/context.ts). */
  audio: Audio;
  /** Story 10.13: the engines, the sink fade and the per-frame edge cues
   *  (audio/engineMix.ts), driven once per render frame by updateShipAudio. */
  engineMix: EngineMix;
  /** Story 10.13: the hull-contact scrape's sound (audio/grindCue.ts). */
  grindCue: GrindCue;
  /**
   * Host ad-SDK seam (portal/portalAdapter.ts), always safeAdapter-wrapped so
   * every call here is safe to fire and forget. The implementation is ADSENSE
   * (`ads/adsAdapter.ts`) on a configured build and the null adapter otherwise —
   * there is no portal host and there will not be one (Eric, Epic 7). The game
   * never imports an ad SDK directly; see `buildPortal`.
   */
  portal: PortalAdapter;
  /** Latch: portal.matchEnd() fired — results re-delivery must not re-fire it. */
  matchEnded: boolean;
  /**
   * True once the GAME-END results have been presented. From that moment the
   * debrief is final: a late own-`sunk` (the winner's own killing blow race)
   * must not replace the placement table with a live elimination modal, and the
   * modal's numbers stop being re-derived from the roster.
   */
  resultsFinal: boolean;
  /** performance.now() when the results overlay was shown (Infinity until it
   *  is). Results-phase ESC/Enter arm only after CLIENT_CONFIG.results.keyGraceMs
   *  has elapsed, so a key aimed at the refit modal can't instantly return. */
  resultsShownAt: number;
  /**
   * The last view handed to `presentResults`, kept so ESC can REOPEN the score
   * screen from spectate (Eric ruling 2026-08-19; see `escapeAction`).
   *
   * It exists for the GAME-END view only. An elimination reopen is rebuilt from
   * live state instead, because `updateOpenResults` keeps refining the
   * placement whether or not the modal is on screen — replaying a snapshot
   * would put a stale placement back on screen after the roster had already
   * corrected it. The game-end table has the opposite property: its numbers come
   * from the results MESSAGE and are already final, so the snapshot IS the
   * truth and re-deriving it is what would be wrong.
   */
  lastResultsView: ResultsView | null;
  /**
   * THE DEFERRED ELIMINATION (Story 5.2, amendment 16): our own sinking has
   * been observed and LATCHED (placement recorded, banner shown) but the
   * ELIMINATED modal is being held back until the hull actually founders.
   *
   * It has to be held, not merely delayed: the modal is FOCUSED — presentResults
   * calls keyboard.clearKeys() and overlayFocused() then suppresses every
   * non-overlay key — so a live helm, a live hotbar and a live trigger are all
   * impossible while it is up. The server still emits `sunk` at sink-entry
   * (unmoved, amendment 11), so the client cannot simply wait for a later event;
   * it latches here and fires at founder (tickSinkingWindow).
   *
   * THE DEBRIEF ONLY. Whether a window is running at all is `pendingFounder`
   * below — the two were one flag until the review gate found that fusing them
   * made the banner and the founder-time hygiene unreachable outside a live
   * match (see handleSunkObserved).
   */
  pendingElimination: boolean;
  /**
   * A SINKING WINDOW OF OURS IS RUNNING and its founder-time hygiene (the
   * engine-order reset, the prime revert) has not fired yet — set the instant
   * the going-down banner goes up, in ANY match phase, and cleared at founder.
   *
   * Phase-agnostic on purpose: a window ends a life wherever it happens, and
   * the life-boundary hygiene is owed either way. Only the DEBRIEF is a live-
   * match question.
   */
  pendingFounder: boolean;
  /**
   * THIS SESSION CAME BACK FROM A PAGE REFRESH and has not yet checked whether
   * its hull sank while it was away (Story 6.7, ruling R7).
   *
   * A one-shot, set only on the fresh-page resume path and cleared by the first
   * check that can answer — see `checkMissedElimination`. False for every
   * ordinary join, and false for an IN-PAGE resume, which never lost the `sunk`
   * in the first place.
   */
  resumeDeathCheck: boolean;
  /**
   * THE RESUME CUE SEED (Story 7.2, Eric ruling R13) — suppress exactly ONE
   * match-start edge, on the fresh-page resume path only.
   *
   * `INITIAL_CUE_STATE.lastPhase` is `'connecting'`, which means *we have not
   * observed the match plane yet* — but `audioCues` reads it as an ordinary
   * previous phase, so `phase === 'active' && prev !== 'active'` is TRUE on the
   * first resumed frame and the live edge fires for a match that started ten
   * minutes ago. That has always mis-fired the horn AND `portal.matchStart()`;
   * Story 7.2 hangs a funnel event on the same edge, so it had to be fixed
   * rather than measured through.
   *
   * WHY A FLAG AND NOT A RULE. The tempting fix is to make `audioCues` refuse
   * an edge out of `'connecting'`. That is wrong: a fresh join whose FIRST
   * observed frame is already `'active'` is a legitimate match start, and
   * whether solo boarding can produce one is a timing question this story has
   * no business betting on. The resume path is the one place we KNOW the match
   * predates us, so the suppression lives there — beside `resumeDeathCheck`,
   * which exists for the same reason and is cleared the same way.
   *
   * One shot: the first cue update consumes it, seeding `lastPhase` from the
   * observed frame without firing. False for every ordinary join.
   */
  resumeCueSeed: boolean;
  /** FUNNEL match_end latch (Story 7.2) — see `presentResults`. */
  analyticsEndSent: boolean;
  /** Countdown-tick / match-start edge-detector state (audio/tones.ts). */
  audioCueState: AudioCueState;
  /** Own-ship storm-membership last frame — feeds the continuous storm bed (Story 10.13). */
  wasInStorm: boolean;
  /**
   * THIS FRAME'S HULL SIGHT-BOUNDARY FEATHER (this cycle) — the spatial alpha
   * multiplier every contact hull wears, built by `hullSoftnessFor`.
   *
   * It is a per-frame field rather than an argument because the two renderers
   * that know the observer (`renderAlive` / `renderSpectate`) run BEFORE the one
   * call site that draws contacts, which sits outside both. Exactly one of the
   * two runs per frame and both always set it, so it can never go stale; it boots
   * at `NO_SOFTENING` for the frames before either has run.
   */
  hullSoftness: HullSoftness;
  /**
   * THIS FRAME'S RAIN EYE (Story 11.6, render/rainSight.ts) — the observer the
   * contact hulls' A+D look marches the rain from: the own hull's pose through
   * this frame's rain AND the held smoke clouds (Eric 2026-11-14: smoke
   * occludes like rain, the owner blinded too), or null (no pose, neither rain
   * nor smoke, or spectating). A per-frame field for the same reason as
   * `hullSoftness`; both renderers set it.
   */
  rainEye: RainEye | null;
  /** The smoke discs `rainEye` carries, refilled in place each frame from the
   *  held clouds (render/rainSight.ts `smokeDiscsInto`), and their slot pool. */
  smokeDiscs: SmokeDiscSlot[];
  smokeDiscPool: SmokeDiscSlot[];
  /**
   * Own hull fraction last frame, for THE BAND STINGS' downward-crossing edge
   * (Story 4.7, audio/tones.ts `hpBandEdge`) — the `wasInStorm` idiom, one field
   * up.
   *
   * NULL IS NOT ZERO, and the distinction is the whole reason this is nullable:
   * there is no own hull while spectating or across the respawn gap, and a
   * missing hull reading as 0 would fire the critical sting at the moment you
   * die and again on every frame you spent watching. `null` also re-arms the
   * edge for free — the first frame back is silent by construction, because a
   * crossing needs two live frames to exist.
   */
  wasHpFrac: number | null;
  /**
   * ...and THE STINGS' 300ms same-source floor (review gate, audio/hpSting.ts).
   * The edge alone is not a bound: a repair pays into `hp` every
   * server tick while incoming fire subtracts, so a hull held around 50% crosses
   * the band downward over and over. Deliberately NOT reset on spectate — the
   * floor is a property of the MIX, not of a life, and the world cues' floors
   * are not reset either.
   */
  hpStingFloor: ToneFloor;
  /** mouse.clickCount last frame — the denied-click edge (render/deniedFire.ts). */
  prevClickCount: number;
  /** mouse.clickCount at the last SIM TICK — the new-click edge that consumes a
   *  primed skillshot (distinct from prevClickCount, which the render loop owns). */
  lastTickClick: number;
  /** mouse.releasedClickSeq at the last SIM TICK — the RELEASE edge that pays
   *  the prime's owed auto-revert (Story 8.5, UX-DR42: the revert is the
   *  release, never the press). Its own edge beside lastTickClick, because a
   *  hold can span any number of ticks and the two edges are genuinely
   *  independent; it carries the released CLICK'S seq rather than a count, so a
   *  release can only pay for the click it actually closed. */
  lastTickRelease: number;
  /** WEAPON SELECT (2026-11-23): the predicted-stock record behind the PRIME |
   *  TOGGLE revert rule — every fireable shot not yet acked, and the slot a
   *  toggled shot left selected (sim/toggleSelect.ts owns all of it). */
  toggle: ToggleState;
  /** Own ship class — the localStorage guess, corrected by the first server frame. */
  ownClass: ShipClassId;
  /** Story 1.13: true once the OWN nameplate's text/color have resolved + been
   *  set (latched) — the plate persists thereafter and is only positioned/
   *  alpha'd per frame. */
  ownPlated: boolean;
  /**
   * Cached effectiveStats(ownClass, own fitted boons) — THE client-side stat
   * source (HUD denominators, predictor kinematics, radar/camera/fog ranges,
   * firing-arc gun range). Starts at the guessed class with zero boons;
   * applyOwnStats() swaps it whenever you.cls, you.cards or you.ib changes.
   */
  ownStats: EffectiveStats;
  /** THE OWN BATTERY (Story 10.4): the predicted turrets + secondaries heat,
   *  stepped per sim tick and corrected per own frame (sim/ownBattery.ts). */
  ownBattery: OwnBattery;
  /** THE OWN TORPEDO LAUNCHERS (Story 10.6): the predicted launcher angles and
   *  tube clocks, stepped per sim tick and corrected per own frame
   *  (sim/ownLaunchers.ts). Empty while no torpedo is held. */
  ownLaunchers: OwnLaunchers;
  /**
   * Slot-aligned equipment ids of the OWN loadout — slotsWithBoons(you.cls,
   * ownStats, resolved boons): the hull's base loadoutFor fit with every
   * applied boon's slot effects replayed over it (Story 2.5), client-side and
   * read-only (Story 1.6). Drives the slot-2 activate-vs-prime
   * split (slotHoldsAbility), the HUD chip row, and the pre-frame ammo
   * fallback. Recomputed with ownStats on the ownStatsChanged seam.
   */
  ownSlots: readonly (EquipmentId | null)[];
}

/** The consoles' memoised inputs (see `Game.consoleCache`). */
interface ConsoleCache {
  /** The fold the readouts were taken off (identity — `applyOwnStats` swaps it). */
  stats: EffectiveStats | null;
  slots: readonly (EquipmentId | null)[] | null;
  /** The Shift window the readouts were taken under (a frozen constant —
   *  compared by identity, so a window opening/closing redraws). */
  window: ShiftWindow;
  readouts: readonly Readout[];
  layout: ConsoleLayout | null;
  layoutKey: string;
  previewLine: string | null;
  previewStats: EffectiveStats | null;
  previewWindow: ShiftWindow;
  preview: PreviewMarks | null;
  /** The tile the hover marks point at (`previewTarget`), with them. */
  target: PreviewTarget | null;
  /** A hovered SHIP-stat card's before / after folds (its ability boxes
   *  compare them); null for any other card. */
  folds: FoldPair | null;
  /** A hovered WEAPON card's row table without / with it (`rowTableReadouts`),
   *  re-read with the marks; null for any other card. */
  rowTables: { before: RowTable; after: RowTable } | null;
  /** That card's box, memoised on (tables, face rows). */
  rowCard: { tables: ConsoleCache['rowTables']; name: string; rows: readonly CardStatRow[] | null; model: FlyoutModel | null };
  /** A hovered ship-stat card's boxes, placed — memoised on (marks,
   *  readouts, layout) so a held hover allocates nothing per frame. */
  shipItems: readonly FlyoutItem[];
  shipItemsKey: { preview: PreviewMarks | null; readouts: readonly Readout[] | null; layout: ConsoleLayout | null };
  /** The bar's denied flags, reused frame to frame. */
  denied: { rows: boolean[]; abilities: boolean[] };
}

function freshConsoleCache(): ConsoleCache {
  return {
    stats: null,
    slots: null,
    window: NO_SHIFT_WINDOW,
    readouts: [],
    layout: null,
    layoutKey: '',
    previewLine: null,
    previewStats: null,
    previewWindow: NO_SHIFT_WINDOW,
    preview: null,
    target: null,
    folds: null,
    rowTables: null,
    rowCard: { tables: null, name: '', rows: null, model: null },
    shipItems: [],
    shipItemsKey: { preview: null, readouts: null, layout: null },
    denied: { rows: WEAPON_ROW_KINDS.map(() => false), abilities: ABILITY_KINDS.map(() => false) },
  };
}

/** Toggle predict <-> interp (A/B comparison per the plan). Key: P. */
function toggleMode(g: Game): void {
  g.state.mode = g.state.mode === 'predict' ? 'interp' : 'predict';
  if (g.state.mode === 'predict') g.predictor.forceSnap(); // re-init from next frame
  console.log('[net] own-ship render mode ->', g.state.mode);
  // Suppress the transient toast while reconnecting so it can't displace the
  // persistent RECONNECTING banner (the mode still toggles).
  if (!g.reconnecting) showBanner(`NETCODE: ${g.state.mode.toUpperCase()}`, { autoHideMs: 1500 });
}

/** Own-ship pose for this render frame, per the active mode. */
/**
 * THE RADAR DISPLAY's frame (Story 11.2, R19): anchored on the radar's own
 * anchor — the own render pose — and hidden whenever the radar's beam is
 * (no pose, the start line, a spectator: `Radar.beamAngle` is null).
 */
function renderRadarDisplay(g: Game, pose: RenderPose | null): void {
  const screen = g.stage.app.screen;
  g.radarDisplay.update({
    own: pose,
    beam: g.radar.beamAngle,
    ownScreen: pose ? g.camera.worldToScreen(pose) : g.camera.screenCenter,
    zoom: g.camera.zoom,
    viewW: screen.width,
    viewH: screen.height,
    radarU: g.radar.radarRangeU,
  });
}

function ownPose(g: Game, alpha: number, frameDt: number): RenderPose | null {
  if (g.state.mode === 'predict') {
    if (!g.predictor.isInitialized) return null;
    g.predictor.decayError(frameDt);
    return g.predictor.renderPose(alpha);
  }
  return g.ownBuffer.sampleAt(g.clock.serverNow() - CLIENT_CONFIG.net.ownDelayMs);
}

/**
 * Slot-aligned equipment ids of the own loadout — the client-side, read-only
 * view of the shared derivation (Story 1.6, grown boons in 2.5, re-cut in 8.5):
 * the NINE-slot base fit (the main battery in slot 0, the seat's Shift in slot 1, seven
 * empties) with every fitted card's slot effects replayed over it
 * (`slotsWithCards` — the SAME per-effect function the server applies
 * incrementally, so slot ids agree by construction). Zero cards ≙ plain
 * `loadoutFor`.
 *
 * SLOT 0 IS THE MAIN BATTERY on every captain (Story 10.4 — the seat's gun
 * pick is gone). SLOT 1 IS REPLAYED FROM THE SEAT'S SHIFT (Story 10.4 — the
 * captain's pick, no longer the hull's): the same `shift` the server fits
 * slot 1 from (`OwnShip.shift`).
 *
 * (The kit squares and their seat kit left with the kit — Story 10.5.)
 *
 * NO HULL ID. Story 8.5 deleted the per-hull fit: what a captain carries is a
 * fact about their PICKS, never about their hardware, so the replay is the only
 * thing that can answer "what is in slot 3". The `fleet` flag is not passed
 * either — the client is only ever a captain.
 */
function slotIdsFor(
  stats: EffectiveStats,
  cards: readonly string[],
  _cls: ShipClassId,
  shift: ShiftId = DEFAULT_SHIFT,
): (EquipmentId | null)[] {
  return slotsWithCards(stats, cards, CATALOG, shift).map((s) => s.equipmentId);
}

/**
 * Slot-aligned own ammo (OwnShip.ammo): length SLOT_COUNT, null for an empty
 * slot. Full pools until the first frame arrives (effective sizes ≙ CONFIG at
 * zero upgrades — g.ownStats starts as the un-upgraded guessed class), built
 * from the own loadout's slot ids (empty slots stay null).
 */
function ownAmmo(
  you: OwnShip | null,
  stats: EffectiveStats,
  slots: readonly (EquipmentId | null)[],
): (WeaponAmmo | null)[] {
  return (
    you?.ammo ?? slots.map((id) => (id === null ? null : { n: equipmentMaxAmmo(stats, id), reloadMsLeft: 0 }))
  );
}

/** Ms until respawn (0 when alive / eta unknown). */
function respawnMs(eta: number | null, now: number): number {
  return eta != null ? Math.max(0, eta - now) : 0;
}

/**
 * ms — the own boost window's current end estimate: the predictor's
 * (optimistic-aware) value in predict mode, the raw server echo in interp/
 * debug mode or before prediction initializes. 0 = inactive.
 */
function boostUntilNow(g: Game): number {
  if (g.state.mode === 'predict' && g.predictor.isInitialized) return g.predictor.boostUntilEstimate;
  return g.state.net.you?.boostUntil ?? 0;
}

/** Derive HUD/combat status from the latest server own-ship + respawn ETA. */
function ownStatus(g: Game): OwnStatus {
  const you = g.state.net.you;
  const stats = g.ownStats;
  return {
    hp: you?.hp ?? stats.maxHp,
    // HULL REPAIR's still-draining paid pool — the ONE thing `repairHp` carries
    // since Story 8.8 (the free per-level heal's pool is deleted; the
    // out-of-combat regen pays straight into `hp` and has no pool at all).
    // Self-private and server-authoritative — it rides `you` and is read
    // VERBATIM, never predicted: the pool pays out on the server's wall clock
    // and `hp` already self-syncs every frame, so the HUD's only job is to show
    // what is coming.
    repairHp: you?.repairHp ?? 0,
    ammo: ownAmmo(you, stats, g.ownSlots),
    cls: you?.cls ?? g.ownClass,
    stats,
    // Client-primed slot (immediate), not a server echo — the server keeps no
    // priming state. Keeps the HUD chip highlight in lockstep with the arcs/
    // denied-flash, which read g.keyboard.primedSlot directly. Ammo VALUES still
    // come from the server-authoritative ammo[] above.
    primedSlot: g.keyboard.primedSlot,
    alive: you?.alive ?? true,
    // THE THIRD STATE (Story 5.2, amendment 16). Note what is deliberately NOT
    // shared with the line above: `alive` defaults a missing `you` to TRUE (the
    // pre-first-frame gap must not read as death), and the sinking window must
    // never inherit that — isSinkingNow returns false without a `you`, so an
    // absent own ship can never fabricate a window that keeps a torn-down
    // hull's controls live. `alive` and `sinking` are disjoint by construction.
    // The spectating flag is the predicate's third clause (review fix): `you`
    // is never CLEARED, so a stale one whose deadline has not expired would
    // otherwise read as a live window on a hull we no longer have.
    sinking: isSinkingNow(you, g.clock.serverNow(), g.state.spectating),
    respawnInMs: respawnMs(g.state.respawnEta, g.clock.serverNow()),
    loadout: g.ownSlots,
    boostActive: g.clock.serverNow() < boostUntilNow(g),
    ...victimWindows(you, g.clock.serverNow()),
  };
}

/**
 * FINDING A: the single entry point for BOTH spend paths (Tab+digit picks and
 * the offer group's card clicks — both via handleOfferPick). Ignores a
 * second spend while one is already in flight — otherwise two rapid spends
 * within one server-tick+RTT (digit 1 then digit 2, or two card clicks) both
 * read the SAME client-side front offer, and the second lands after the
 * server's FIFO shift and applies an upgrade the client never displayed.
 * Snapshots the banked count AND the front offer at send time (separately —
 * see SpendLatch); cleared by updateSpendLatch() once the spend visibly lands
 * (or is ACKED by the server's `bn` event) or the fallback timeout elapses.
 *
 * Both gates live in the pure `canLatchSpend` — a second spend in flight, and a
 * pick that lands with NO own ship in the mirror (the frame that dropped `you`
 * has arrived but the group's hide is one rAF away): the latter would latch a
 * pts:0 / empty-signature snapshot that no later frame can ever satisfy, so it
 * is guaranteed to time out and fire a spurious denied pulse. Nothing is
 * spendable in that state, so the pick is dropped without even sending.
 */
function trySpend(g: Game, choice: number): void {
  const you = g.state.net.you;
  if (!canLatchSpend(g.spendInFlight, you)) return;
  sendLatchedSpend(g, choice);
}

/** Send one spend and latch it. `choice` rides the latch so a FAILED outcome
 *  can pulse exactly the control the player pressed (amendment 36's denied
 *  register — a card, or since Story 8.10 the REDRAW button). `acked` flips
 *  true if the server's self-private `bn` fitted event arrives first. */
function sendLatchedSpend(g: Game, choice: number): void {
  const you = g.state.net.you;
  g.room.send(MSG.spend, { choice });
  g.spendInFlight = { pts: you?.pts ?? 0, offerSig: frontOfferSignature(you), at: performance.now(), choice, acked: false };
}

/**
 * THE ONE FREE REDRAW (Story 8.10, amendment 60): throw the level-zero offer
 * back and draw another, once, while the match is in countdown.
 *
 * Gated on the VIEW's own `unspent` — which already carries the phase, the
 * offer's existence and the server's used flag (`you.rd`) — and then on the spend latch
 * a card pick uses, because the server processes both through `spendPoint` and
 * two in flight at once would race each other's offer. The sentinel travels as
 * `SpendMsg.choice`, the one negative the wire carries again (PV 55).
 */
function tryMulligan(g: Game): void {
  if (currentOfferView(g)?.redraw !== 'unspent') return;
  if (!canLatchSpend(g.spendInFlight, g.state.net.you)) return;
  sendLatchedSpend(g, MULLIGAN_CHOICE);
}

/**
 * The server's own receipt for the spend in flight: the self-private `bn` (boon
 * fitted) event arrived on this frame (net/roomBindings → onSpendAck). It is the
 * ONLY direct evidence the spend landed — `pts`/front-offer inference can be
 * masked by a passive bank arriving in the same frame as a coincidentally
 * identical re-roll, which used to classify a SUCCESSFUL spend as 'failed' and
 * fire the denied pulse against the ◆ FITTED toast that had just appeared.
 * Ignored when no latch is in flight (a `bn` from a spend already classified).
 */
function markSpendAcked(g: Game): void {
  if (g.spendInFlight) g.spendInFlight.acked = true;
}

/**
 * Clear the spend latch once spendOutcome() says it is no longer 'pending' —
 * the server ACKED it (markSpendAcked) or the bank shrank / the offer queue
 * shifted, or — for a REDRAW — the own row's `rd` reads used (Story 10.7 review
 * gate: the receipt even for an identical hand) ('success'), or the own ship is
 * gone / the fallback timeout elapsed
 * ('failed'). A pts INCREASE with an unchanged
 * front offer HOLDS the latch: Story 2.6's passive banking makes that routine
 * mid-flight, and the old "changed in ANY way" check released on it — re-opening
 * the very double-spend-against-a-shifted-FIFO hazard the latch exists to
 * prevent. Called once per render frame, on the same clock (`performance.now()`)
 * the render loop already uses for the denied-fire pulse — no new timer.
 *
 * Story 2.7 (amendment 36): the window no longer closes on a pick, so the two
 * released outcomes are now VISIBLY different — 'success' lets the next queued
 * offer render in place (or auto-close at 0 levels through update(null)), while
 * 'failed' fires the denied edge pulse on the picked card with the level still
 * banked. The release RULE is untouched; only the classification is new.
 *
 * Returns the card index to PULSE (a failed spend) or null. The pulse itself is
 * deliberately NOT fired here: releasing the latch flips `locked` false, which
 * makes the very next offerGroup.update() rebuild the cards — and a pulse
 * painted before that rebuild would be thrown away with the old buttons. The
 * caller pulses AFTER the update (see syncOfferGroup).
 */
function updateSpendLatch(g: Game): number | null {
  const inFlight = g.spendInFlight;
  if (!inFlight) return null;
  const outcome = spendOutcome(inFlight, g.state.net.you, performance.now());
  if (outcome === 'pending') return null;
  g.spendInFlight = null;
  return outcome === 'failed' ? inFlight.choice : null;
}

/**
 * Per-frame OFFER GROUP sync (Story 10.10, called from the render loop). Order
 * is load-bearing:
 *   1. clear the spend latch once it lands or times out — so a just-cleared
 *      latch un-dims the cards immediately, on this frame;
 *   2. render the group from this frame's view (null hides it: nothing banked,
 *      no offer, spectating, sinking) at the spine's offer rect;
 *   3. only THEN pulse a REJECTED pick — the un-dim in (2) rebuilds the cards,
 *      and a pulse painted before it would be discarded with the old buttons —
 *      and only into a group that is on screen.
 * There is no window and no lockout (R3): nothing opens, nothing is suspended.
 */
function syncOfferGroup(g: Game): void {
  const deniedCard = updateSpendLatch(g);
  g.offerGroup.update(currentOfferView(g), consoleLayoutNow(g).offer, g.uiScale);
  if (deniedCard !== null && g.offerGroup.visible) g.offerGroup.pulseDenied(deniedCard);
}

/**
 * The spend view for THIS frame (null = nothing to show → the group hides).
 * The fourth flag is the third state (Story 5.2, amendment 10): the offer goes
 * INERT for the whole sinking window — "once sinking, you're done" — while the
 * weapons, the abilities and the horn stay live. This is the ONE seam that
 * closes it, and it is enough: every Tab+digit and card pick (handleOfferPick)
 * and the per-frame sync (syncOfferGroup) read the offer's state through here.
 */
function currentOfferView(g: Game): OfferView | null {
  const view = baseOfferView(g);
  if (view === null) return view;
  // The one seam where the MATCH PLANE reaches the refit view (Story 8.10,
  // amendment 60): `offerView()` stays phase-agnostic, so the countdown-only
  // rule is applied here; the pip reads the server's `you.rd` (Story 10.7, R4).
  return { ...view, redraw: redrawState(publicState(g).matchPhase ?? 'waiting', g.state.net.you) };
}

/** The phase-free half of `currentOfferView` — everything that is a fact about
 *  `you` alone. */
function baseOfferView(g: Game): OfferView | null {
  return offerView(
    g.state.net.you,
    g.state.spectating,
    g.spendInFlight !== null,
    isSinkingNow(g.state.net.you, g.clock.serverNow(), g.state.spectating),
    // The REPLAYED slot ids (Story 8.7, ruling 10): what `pickRefusal` reads
    // to decide whether an offered card can be taken at all. The same shared
    // predicate the server runs in `spendCard`, over ids derived the same way,
    // so a greyed card and a server refusal cannot disagree.
    g.ownSlots,
  );
}

/**
 * A PICK — Tab + digit 1–4 or a click on an offer card (Story 10.10, R3): pick
 * card `choice` and spend. There is NO window to check: the group is always
 * live while a level is banked, and a pick never suspends anything. The group
 * rides the queue (amendment 36 — the last spend empties the bank, which makes
 * currentOfferView() null and hides it). EVERY CHOICE IS AN OFFER INDEX (Story
 * 8.8), bounded by the offer it was dealt — a SHORT offer shows fewer cards, so
 * a digit past its count does nothing. A GREYED CARD SENDS NOTHING (Story 8.7,
 * ruling 10): the client refuses it first, with no MSG.spend, no latch and no
 * denied pulse. `pickableChoice` is the whole gate, and a locked view (a spend
 * in flight) is inert.
 */
function handleOfferPick(g: Game, choice: number): void {
  if (!pickableChoice(currentOfferView(g), choice)) return;
  trySpend(g, choice);
}

/**
 * True once the results overlay has been up for the arming grace
 * (CLIENT_CONFIG.results.keyGraceMs). Before that, an ESC/Enter the player
 * aimed at the refit modal would land on the just-shown results screen and
 * instantly tear the match down. False while resultsShownAt is Infinity (no
 * results yet), so the keys can never fire early.
 */
function resultsKeysArmed(g: Game): boolean {
  return performance.now() - g.resultsShownAt >= CLIENT_CONFIG.results.keyGraceMs;
}

/** The surfaces the uniform ESC law arbitrates between, topmost-first (Story
 *  10.10 retired the refit surface, R3). */
function openSurfaces(g: Game): OpenSurfaces {
  return { results: resultsVisible(), settings: g.settingsOverlay.visible };
}

/**
 * ESC — THE uniform topmost-close law (amendment 23; the decision itself is the
 * pure `escapeAction`). It closes the topmost open surface — results modal
 * (identically to pressing SPECTATE), then the settings overlay — and only
 * when NOTHING is open does it toggle settings on. ESC never
 * returns to port and settings never stacks over another surface.
 *
 * The results arming grace still binds: inside it an ESC the player aimed at
 * something else must not dismiss the just-shown results screen, so the close
 * is simply skipped (the modal stays up and the next ESC lands honestly).
 */
function handleEscape(g: Game): void {
  const action = escapeAction(openSurfaces(g), g.state.spectating);
  if (action === 'closeResults') {
    if (resultsKeysArmed(g)) closeResultsAsSpectate();
    return;
  }
  if (action === 'closeSettings') g.settingsOverlay.close();
  else if (action === 'reopenResults') reopenResults(g);
  else openSettingsOverlay(g);
}

/**
 * Open the settings overlay from inside a match. Opening it is a FOCUSED-overlay
 * edge, so every held helm key is dropped the way entering spectate drops them:
 * the chokepoint's suppression is keydown-only while `axes()` reads the LATCHED
 * key set, so a rudder key held as the overlay opened would keep steering the
 * (never-paused) ship until a keyup that the suppression swallows. The telegraph
 * order is deliberately untouched — it is a set-and-forget order, not a held key.
 */
function openSettingsOverlay(g: Game): void {
  g.settingsOverlay.open();
  g.keyboard.clearKeys();
}

/**
 * ENTER — confirm the topmost surface. On the GAME-END results screen that is
 * RETURN TO PORT (UX-DR27, kept by amendment 22); on an elimination modal
 * mid-match there is nothing to confirm (leaving is the explicit button). On the
 * settings overlay it fires an ARMED danger action — amendment 19 rules the
 * confirm as "second click OR Enter", and the danger buttons never keep focus,
 * so the key has to arrive through this hook. Inert otherwise, and inside the
 * results arming grace.
 */
function handleConfirm(g: Game): void {
  if (resultsVisible()) {
    if (g.state.matchOver && resultsKeysArmed(g)) returnToPort(g);
    return;
  }
  if (g.settingsOverlay.visible) g.settingsOverlay.confirmArmed();
}


/** The public plane fields this client polls off the room schema. The
 *  supply-drop chart fields (Story 12.4: `supplyCycle`, `supplyCount`,
 *  `supN…`) come in through `SupplyPlane` (sim/supplyChart.ts). */
interface PublicState extends SupplyPlane {
  zoneState?: string;
  zoneStartT?: number;
  zoneCurCx?: number;
  zoneCurCy?: number;
  zoneCurR?: number;
  zoneNextCx?: number;
  zoneNextCy?: number;
  zoneNextR?: number;
  matchPhase?: string;
  countdownEndT?: number;
  winnerId?: string;
  /** THE BOUNTY (Story 4.6) — the holder's roster id, '' when the throne is
   *  vacant. IDENTITY ONLY: the server publishes this one scalar and the client
   *  never re-derives the throne rule from it (the two-derivations desync class
   *  effectiveStats() exists to prevent). It discloses nothing new — the roster
   *  has always mirrored every captain's kill count to every client. */
  bountyId?: string;
  players?: {
    size: number;
    get(id: string): { name?: string; color?: number; kills?: number; alive?: boolean } | undefined;
    /** MapSchema iteration (roster scans: live-contestant count for placement).
     *  */
    forEach(fn: (meta: { id?: string; alive?: boolean; color?: number }) => void): void;
  };
}

function publicState(g: Game): PublicState {
  return (g.room.state ?? {}) as PublicState;
}

/** Read the public zone plane off the polled room schema (fail-safe to idle) —
 *  the pure derivation (shared zoneLiveState + the stale-boundary guard) lives
 *  in sim/zoneView.ts so it stays unit-testable without Pixi. */
function zoneView(g: Game, now: number): ZoneView {
  return zoneViewFrom(publicState(g), g.mapRadius, now);
}

/** Read the public match plane and map it to HUD strings. */
function matchUxFromRoom(g: Game, now: number): MatchUx {
  const s = publicState(g);
  return matchUx(s.matchPhase ?? 'waiting', s.players?.size ?? 1, s.countdownEndT ?? 0, now);
}

/**
 * THE HELD START LINE, this frame (Story 6.1, amendment 8) — read off the
 * polled schema through the pure `heldAtStartLine`. One derivation, consumed by
 * every surface the hold touches: the helm (helmAxes + the telegraph bell), the
 * combat lockout (clicks and slot keys), the firing UX, the hotbar's dim, and
 * the scope.
 *
 * FAIL-SAFE INTO THE HOLD. `matchPhase` defaults to `'waiting'` here exactly as
 * it does at every other read of the plane, so the frames before the schema
 * first syncs present as HELD rather than as a live helm — the direction that
 * cannot contradict the server, since the server is what actually unlocks.
 */
function atStartLine(g: Game | null): boolean {
  return g !== null && heldAtStartLine(publicState(g).matchPhase ?? 'waiting');
}

/**
 * THE HELM'S AXES, this frame — dead while held at the start line (amendment 8:
 * *"movement... locked"*), the live telegraph order + rudder otherwise.
 *
 * ONE source for BOTH consumers, deliberately: the sampler (which feeds the
 * wire AND the predictor's local tick) and the HUD's telegraph cluster. Zeroing
 * only the wire would leave the predictor sailing a ship the server is holding
 * still — reconcile-and-replay would then snap it back every frame — and
 * zeroing only the sim would leave the ladder reporting an order the engine
 * room never receives.
 *
 * The keyboard's own telegraph detent is NOT reached into here (it has no such
 * seam, and inventing one would put a second lock on a second clock). Presses
 * made against a dead helm simply accumulate unheard and are dropped whole by
 * `resetOwnOrders` on the release edge — see updateMatchEpoch.
 */
function helmAxes(g: Game): Axes {
  return atStartLine(g) ? HELD_AXES : g.keyboard.axes();
}

/** The dead-helm axes (frozen singleton — nothing mutates an Axes). */
const HELD_AXES: Axes = { throttle: 0, rudder: 0 };

/**
 * Phase-edge housekeeping, run once per frame off the polled plane.
 *
 * SCORE: the personal-score accumulator resets on the → ACTIVE edge. The
 * dev/sandbox ready room lets hulls sink and respawn freely; none of that is
 * match score, and a ready-room death is a respawn, never an elimination.
 *
 * ORDERS: the same edge is where the start line RELEASES (amendment 8), so the
 * hard-boundary reset runs there too — a captain who mashed W against the dead
 * helm during boarding must not have those presses cash in as an engine order
 * the instant the gun goes, having never seen them acknowledged on the ladder.
 * Idempotent with the server's own spawn event, which calls the same function.
 *
 * (The refit window's one auto-open latch rode this edge until Story 10.10
 * retired the window — the offer group is simply on screen at the countdown.)
 */
function updateMatchEpoch(g: Game): void {
  const phase = publicState(g).matchPhase ?? 'waiting';
  const prev = g.scorePhase;
  if (phase === prev) return;
  g.scorePhase = phase;
  if (!epochLatchReset(prev, phase)) return;
  g.score = freshScore();
  resetOwnOrders(g);
}

/** Roster name lookup (Story 1.13): the synced callsign or null — NEVER a
 *  raw-session-id fallback. Every consumer supplies its own null policy: the
 *  nameplates show no plate, the score card drops the name from the roll, and
 *  the kill feed substitutes its neutral UNKNOWN_VESSEL label — a session id
 *  is transport plumbing and must never print anywhere a player reads. */
function rosterNameOrNull(g: Game, id: string): string | null {
  return publicState(g).players?.get(id)?.name ?? null;
}

/**
 * A ship id's RELATION to this client (Story 10.4, Eric's ruling R6 —
 * render/relationColor.ts): own for our session id, enemy for everyone else.
 * The source of truth for every hull, wake, nameplate, kill-feed and contact-FX
 * color.
 */
function relationFor(g: Game, id: string): Relation {
  return relationOf(id, g.state.net.sessionId);
}

/** Kill-feed name color for a vessel id: the captain's RELATION stroke (Story
 *  10.4), null for a roster miss (the feed leaves the name in text-secondary). */
function feedColor(g: Game, id: string): number | null {
  if (publicState(g).players?.get(id) === undefined) return null; // roster miss
  return relationStroke(relationFor(g, id));
}

/**
 * THE BOUNTY REGISTER's payload (Story 4.6) — the holder's callsign + raw
 * relation color, or null.
 *
 * NULL ON A ROSTER MISS, deliberately: the whole segment (separator included)
 * is then omitted rather than printing `☠︎ UNKNOWN VESSEL` as a permanent
 * fixture of the bar. The kill feed's neutral label exists for a ONE-SHOT line
 * about a vessel that already left; a persistent register naming nobody is
 * just noise. The name resolves the frame the roster syncs.
 */
function bountyHolder(g: Game): BountyHolder | null {
  const id = publicState(g).bountyId ?? '';
  if (!id) return null; // vacant throne
  const name = rosterNameOrNull(g, id);
  const hue = feedColor(g, id);
  return name !== null && hue !== null ? { name, hue } : null;
}

/**
 * THE CLAIM REGISTER'S roster-miss stand-in — a CAPTAIN's, deliberately its own
 * constant rather than the kill feed's `UNKNOWN_VESSEL` (Story 7.6).
 *
 * The two labels answer two different questions and only happened to share a
 * string. The kill feed's is for a hull we cannot identify, and since Story 7.6
 * that can only ever be a PvE fleet hull — a captain is always nameable
 * (`syncRoster` mirrors every roster row to every client, and Story 6.7 keeps a
 * departing captain's row alive past their seat precisely so a departure does
 * not read as `UNKNOWN VESSEL`), and a never-seen fleet killer now arrives
 * named on the wire. THE KILL LEADER IS ALWAYS A CAPTAIN — the throne runs on
 * `captainKills` — so pointing this consumer at a drone-flavoured label would
 * print a register about a vessel class that can never hold the throne.
 *
 * Near-unreachable today (see the roster argument above) and kept because
 * `bountyTransition` reads an id off the schema and the name off the same
 * schema, with no ordering guarantee between the two patches.
 *
 * `PILOT`, NOT `CAPTAIN`, for a mechanical reason as well as a copy one: the
 * name segment runs through the shared 14-code-point display cap
 * (`util/text.ts` NAME_MAX), and `UNKNOWN CAPTAIN` is fifteen — it would render
 * mid-ellipsized as `UNKNOWN…APTAIN`. `pilot` is the register the codebase
 * already uses for a human captain (the pilot's text-safe hue), and it fits.
 */
const UNKNOWN_CAPTAIN = 'UNKNOWN PILOT';

/**
 * THE BOUNTY's two edge-driven surfaces (Story 4.6), fired ONCE per change of
 * holder: the public claim register in the kill feed, and — only when the
 * throne lands on the local player — the toast and its cue.
 *
 * The rule itself is the SERVER's (ui/bounty.ts only detects the edge): this
 * reads one authoritative scalar off the polled schema and never recomputes who
 * should hold it. A throne that VACATES changes but does not claim — the
 * sinking that emptied it already printed its own bounty-kill line, and a
 * second register saying nothing would be a duplicate.
 */
function updateBounty(g: Game): void {
  const t = bountyTransition(g.bountyPrev, publicState(g).bountyId ?? '', g.state.net.sessionId);
  if (!t.changed) return;
  g.bountyPrev = t.holder;
  if (t.claimed) {
    const name = rosterNameOrNull(g, t.holder) ?? UNKNOWN_CAPTAIN; // never a raw session id
    pushKillLine(bountyClaimLine({ name, id: t.holder }), (id) => feedColor(g, id));
  }
  if (t.self) {
    pushUpgradeToast(bountyToastLine());
    g.audio.playCue('bounty');
  }
}

/**
 * Own truesight nameplate (Story 1.13): resolve + latch the own callsign plate
 * once the roster syncs the own name + hue (the SAME roster source as the hull
 * color — own callsign comes from the roster, never localStorage), then float it
 * above the own hull at screen space, full alpha. The
 * caller (renderOwn) runs this after camera.update so the projection matches the
 * hull; the plate hides whenever the hull hides (spectate / forceSnap gap).
 */
/**
 * THE OWN WRECK'S POSE while spectating, or null when there is no wreck to draw
 * (never sank, or no `you` was ever received). `net.you` is deliberately never
 * cleared on death — "the wreck's last pose survives the entire spectate
 * period" — so the hull's final resting position is simply the last one the
 * server sent. Mirrors `enterSpectateVisuals`'s `=== false` test so the two can
 * never disagree about whether a wreck exists.
 */
function ownWreckPose(g: Game): RenderPose | null {
  const you = g.state.net.you;
  if (!you || you.alive !== false) return null;
  return { x: you.x, y: you.y, heading: you.heading, speed: you.speed };
}

function updateOwnPlate(g: Game, pose: RenderPose): void {
  const id = g.state.net.sessionId;
  if (!g.ownPlated) {
    const r = latchPlate(false, rosterNameOrNull(g, id), relationStroke('own'));
    if (r.plate) g.nameplates.set(id, r.plate.text, r.plate.color);
    g.ownPlated = r.latched;
  }
  const sc = g.camera.worldToScreen(pose);
  // Story 12.3: name + hull bar stack on the own bracket's top edge; the own
  // bar's blocks come from `OwnShip.hp` through the shared `hullBlocks` — no
  // bar once the own hull is down (sinking, sunk, spectating its wreck).
  const you = g.state.net.you;
  OWN_PLATE_LOOK.zoom = g.camera.zoom;
  OWN_PLATE_LOOK.halfPx = bracketHalfPx(g.ownView.drawnLengthU() * g.camera.zoom);
  OWN_PLATE_LOOK.blocks = ownPlateBlocks(you, g.ownStats.maxHp);
  g.nameplates.place(id, sc.x, sc.y - OWN_PLATE_LOOK.halfPx, 1, OWN_PLATE_LOOK);
}

/** The own plate's look scratch (Story 12.3), rewritten per frame. */
const OWN_PLATE_LOOK: PlateLook = { halfPx: 0, zoom: 1, blocks: null };

/** The engine telegraph's click (Story 10.13): one recipe, pitched up for
 *  ringing ahead and down for astern; the legacy tone keeps its own pair. */
function telegraphCue(dir: number): { pitch: number; fallback: ReturnType<typeof telegraphTone> } {
  const { telegraphAheadPitch, telegraphAsternPitch } = CLIENT_CONFIG.audio;
  return { pitch: dir > 0 ? telegraphAheadPitch : telegraphAsternPitch, fallback: telegraphTone(dir) };
}

/** The hull-contact scrape (Story 10.13): ContactFx asks every 120 ms while
 *  grinding and says when the scrape ends; audio/grindCue.ts starts a ~1.5 s
 *  shot every `grindCuePeriodMs` (overlapping into one continuous scrape whose
 *  level follows the bleed) and stops the live shots at the end. */
function contactFx(stage: Stage, cue: GrindCue): ContactFx {
  return new ContactFx(stage.layers.burstFx, (gain) => cue.play(gain), () => cue.end());
}

/**
 * STOP AND HOLD THE SHIP AUDIO (Story 10.13 review P1 / P4 / P5): the engines,
 * the storm bed, the klaxon, the grind and the sink insert — on a session
 * teardown, a lost room, a hidden tab or a dropped connection. `resumeShipAudio`
 * undoes it (edge detectors re-seeded); a teardown never resumes.
 */
function haltShipAudio(g: Game): void {
  g.engineMix.halt();
  g.grindCue.end();
  g.audio.setSinkFade(null, { immediate: true });
}

function resumeShipAudio(g: Game): void {
  if (document.hidden || g.returning) return; // the hidden-tab / teardown halt still holds
  g.engineMix.resume();
}

/** Halt the ship audio while the tab is hidden (the rAF loop does not run, so
 *  nothing would ever release it) and resume on return. Returns a disposer. */
function bindAudioVisibility(g: Game): () => void {
  const onChange = (): void => {
    if (document.hidden) haltShipAudio(g);
    else if (!g.reconnecting) resumeShipAudio(g);
  };
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

/** Story 10.13: this frame's ship audio (audio/engineMix.ts decides). */
function updateShipAudio(g: Game, now: number): void {
  g.engineMix.update(shipAudioFrame(g, now));
}

/**
 * The ENGINE FRAME, from state the client already holds and draws: the own
 * engine while a hull is conned (alive or sinking, start line and countdown
 * included — `helmAxes` is the dead helm there), the hulls in the contact
 * store (the true-sight gate), the drawn ballistics and the supply chart.
 * The listener is the own hull while we have one, else the camera centre —
 * roomBindings' `listenerPos` rule.
 */
function shipAudioFrame(g: Game, now: number): EngineFrame {
  const { spectating, matchOver, net } = g.state;
  const you = net.you;
  const conned = !spectating && !matchOver && conningFlag(you, now, spectating) === true ? you : null;
  const plane = publicState(g); // ONE snapshot for the supply cycle and the rows (review P14)
  return {
    own: conned ? ownEngine(g, conned.speed, now) : null,
    boostConfirmed: boostConfirmed(conned, now),
    sinking01: ownSinking01(g, now),
    sinkCleared: spectating || matchOver || you?.alive === true,
    // Review P9: the bus is held closed only by a death in the LIVE match.
    sinkLatchable: plane.matchPhase === 'active',
    ...listenerOf(g, conned),
    hulls: remoteHulls(g, now),
    drawn: g.projectiles.drawnBallistics(now),
    supplyCycle: plane.supplyCycle,
    supplyLanded: supplyLandedNow(g.supplyRows, now),
    inStorm: g.wasInStorm,
    matchOver,
  };
}

/** The SERVER-confirmed boost window (review P11) — the surge's edge; the
 *  continuous engine keeps the predicted one. */
function boostConfirmed(conned: OwnShip | null, now: number): boolean {
  return conned !== null && now < (conned.boostUntil ?? 0);
}

/** Where the player listens from: the conned hull, else the camera centre. */
function listenerOf(g: Game, conned: OwnShip | null): Pick<EngineFrame, 'listener' | 'listenerKind'> {
  return conned ? { listener: { x: conned.x, y: conned.y }, listenerKind: 'own' } : { listener: g.camera.center, listenerKind: 'camera' };
}

/** Has this frame's supply set landed (its rows crossed `landT`) — or null
 *  with no chart data at all (P14). One set: every row shares the landing. */
function supplyLandedNow(rows: readonly SupplyChartRow[], now: number): boolean | null {
  return rows.length === 0 ? null : now >= rows[0].landT;
}

/** 0..1 through the own sinking window, or null when not sinking. */
function ownSinking01(g: Game, now: number): number | null {
  const you = g.state.net.you;
  if (!you || !isSinkingNow(you, now, g.state.spectating)) return null;
  return sinkingProgress(you.sinkingUntil ?? now, now, CONFIG.ship.sinkingWindowMs);
}

function ownEngine(g: Game, speed: number, now: number): EngineFrame['own'] {
  return {
    cls: g.ownClass,
    throttle: helmAxes(g).throttle,
    speed01: speedFraction(speed, g.ownStats.kinematics.maxSpeed),
    boost: now < boostUntilNow(g),
  };
}

/** The contact store's hulls at the contact renderer's sample time. */
function remoteHulls(g: Game, now: number): RemoteHull[] {
  const out: RemoteHull[] = [];
  const at = now - CLIENT_CONFIG.net.interpDelayMs;
  for (const id of g.contacts.ids()) {
    const p = g.contacts.get(id)?.sampleAt(at);
    const cls = g.contacts.classOf(id);
    if (p && cls !== undefined) out.push({ id, cls, x: p.x, y: p.y, speed: p.speed });
  }
  return out;
}

/** Countdown-tick (last 5s) + match-start audio cues, edge-detected off the
 *  public match plane (audio/tones.ts's pure audioCues()). */
function updateMatchAudioCues(g: Game, now: number): void {
  const s = publicState(g);
  const phase = s.matchPhase ?? 'waiting';
  const sec = secondsUntil(s.countdownEndT ?? 0, now);
  // R13: a resumed page has not observed the match plane before this frame, so
  // any start edge here is an artifact of the seed, not a match starting. The
  // tick is deliberately left alone (see audioCues).
  //
  // THE ONE-SHOT IS SPENT ON THE FIRST *KNOWN* PHASE, NOT THE FIRST FRAME, and
  // the difference is the whole correctness of this guard. `publicState` is
  // `g.room.state ?? {}`, so `matchPhase` reads `undefined` until the schema
  // first syncs and every read on the plane falls back to `'waiting'`
  // (`atStartLine` documents the same fail-safe). Clearing the flag on frame one
  // therefore burnt it on a fallback that could never have fired, and the real
  // `waiting -> active` edge a few frames later fired the horn and
  // `portal.matchStart()` anyway — defeating R13 in the ORDINARY case, which is
  // exactly the case it exists for. Found by the review gate's edge-case pass.
  //
  // Waiting for a known phase also keeps the honest half working: a resume into
  // a match that has NOT started yet spends the flag on a real `'waiting'`, so
  // the start that genuinely follows is heard.
  const known = publicState(g).matchPhase !== undefined;
  const result = audioCues(g.audioCueState, phase, sec, g.resumeCueSeed);
  g.audioCueState = result.state;
  if (known) g.resumeCueSeed = false;
  if (result.tick) g.audio.playCue('countdownTick');
  if (result.matchStart) {
    g.audio.playCue('matchStart');
    g.portal.matchStart(); // same once-per-match live edge as the audio cue
    // The server clears its cloud store at the practice → match boundary
    // (world.ts resetForMatchStart); the client HOLDS every cloud it has seen
    // until it dies (Story 9.3, epic-9 amendment 51), so the held set and the
    // renderer are cleared on the same edge — a practice cloud never ghosts
    // into the match.
    g.state.net.heldClouds.clear();
    g.state.net.clouds = [];
    g.countermeasure.clear();
    g.fogField.clear(); // the zone is idle again at match start: no rain until it starts
  }
}

/**
 * THE BR CHROME BAR's per-frame payload (Story 3.3) — `n AFLOAT · n KILLS ·
 * T+mm:ss · <ring readout>`. Assembled here from data the client already holds
 * and composed in ui/chromeBar.ts; this function stays a wiring point.
 *
 * The visibility gate is the ZONE TIMELINE, not the match phase: the zone
 * anchors at the exact moment the match goes active, `zoneStartT` is public
 * schema, and one gate therefore covers live, finished, spectate and reconnect
 * (and the pre-live ready room — waiting/gathering/countdown — where the timeline
 * is idle and the match-phase lines own top-center) without touching any of the
 * match plumbing.
 *
 * `matchMs` is DERIVED every frame from the server clock against the anchor, so
 * a reconnect mid-match shows the right T+ on its first frame — there is no
 * local accumulator that could have missed the outage.
 */
function chromeBarView(g: Game, zv: ZoneView, now: number, tier1: boolean): ChromeBarView {
  const players = publicState(g).players;
  return {
    // The gate also requires a REAL anchor (barVisible): `zoneStartT` is 0 until
    // the server anchors the timeline, and a non-idle state presented against
    // that sentinel would print `now − 0` as the match clock.
    visible: barVisible(zv.state, zv.startT),
    // The public-register cycle (superseding amendment 19): AFLOAT counts
    // CAPTAINS — and since Story 5.6 that is simply the roster, because fleet
    // hulls hold no rows in it (amendment 39). The LOCAL PLAYER is still
    // counted, unlike the rival count placement uses (score.ts isAfloatHull has
    // the full doctrine note).
    afloat: players ? afloatCount(players) : 0,
    kills: ownKills(g),
    matchMs: Math.max(0, now - zv.startT),
    // `closesInMs` is handed over verbatim — its dual meaning (to close START
    // pre-close, to close END while closing) is the composer's contract.
    ring: ringReadout(zv.state, zv.closesInMs),
    // IDENTITY ONLY (Story 4.6): a callsign and a hue. This text register is
    // the bounty's only appearance on screen outside the feed and the toast —
    // nothing on the water, the scope included, is told the throne exists.
    bounty: bountyHolder(g),
    tier1,
  };
}

// --- personal score + the results modal (amendments 22/23) ---------------------

/**
 * Live CONTESTANT count excluding the local player — the placement input
 * (k rivals still floating ⇒ you place k+1). Read off the public roster, which
 * IS the contestant list since Story 5.6: fleet hulls hold no rows in it
 * (amendment 39), so the drone exclusion that used to be a hue test is now
 * structural and `isLiveRival` no longer takes a sentinel to test against.
 */
function othersAlive(g: Game): number {
  const players = publicState(g).players;
  if (!players) return 0;
  let n = 0;
  players.forEach((meta: { id?: string; alive?: boolean }) => {
    if (isLiveRival(meta, g.state.net.sessionId)) n += 1;
  });
  return n;
}

/**
 * THE FIELD SIZE — the `OF 14` of `9TH OF 14` (Story 5.3, amendment 29). Every
 * CAPTAIN on the roster, alive or sunk — which since Story 5.6 is every ROW on
 * the roster, because fleet hulls hold none (amendment 39). The hue test this
 * used to run is retired with the sentinel it read: keeping it would now drop a
 * real captain whose colour byte had not patched in yet, since 255 no longer
 * means "drone" and only ever meant "hue not assigned" besides.
 *
 * Deliberately the LIVE roster rather than a match-start tally: a captain who
 * quits is removed outright (`Match.onPlayerLeave` → `removeShip`), so a field
 * that shrinks mid-match is what the roster actually knows. The game-end modal
 * does not use this — it derives the field from the results table's own rows,
 * which include departed captains and are the authoritative record.
 */
function captainCount(g: Game): number | null {
  const players = publicState(g).players;
  if (!players) return null;
  let n = 0;
  players.forEach(() => {
    n += 1;
  });
  return n > 0 ? n : null;
}

/** Has the ROSTER caught up with our own sinking? While it hasn't, the alive
 *  count it reports is a patch-lagged snapshot and the placement derived from
 *  it is provisional (see score.ts refinePlacement). */
function ownRosterSettled(g: Game): boolean {
  return publicState(g).players?.get(g.state.net.sessionId)?.alive === false;
}

/** The own roster kill tally (server-authoritative, public — CAPTAINS ONLY since
 *  Story 5.6, because amendment 38 stopped a PvE sinking incrementing it at the
 *  source; the client filters nothing here and never did). */
function ownKills(g: Game): number {
  return publicState(g).players?.get(g.state.net.sessionId)?.kills ?? 0;
}

/** Did the local player win? (Public match plane, once finished.) */
function isWinner(g: Game): boolean {
  return publicState(g).winnerId === g.state.net.sessionId;
}

/**
 * MATCH TIME (T+) for the results card — `serverNow − zoneStartT`, the exact
 * derivation the BR chrome bar has used since Story 3.3, so the MATCH LOG's
 * stamps and the bar's clock can never disagree. Null until the timeline is
 * anchored (`zoneStartT` is 0 in the ready room), which is what lets the modal
 * drop the TIME AFLOAT tile rather than print a zero (Story 5.3, amendment 28).
 */
function ownMatchTime(g: Game): number | null {
  return matchTimeMs(g.clock.serverNow(), publicState(g).zoneStartT ?? 0);
}

/** Assemble the modal's personal-score block from the accumulator + roster. */
function ownScore(g: Game): PersonalScore {
  return personalScore(g.score, g.state.net.you?.cards, ownKills(g), isWinner(g), ownMatchTime(g));
}

/**
 * The modal's OWN-IDENTITY block (Story 5.3): callsign · class in the own
 * relation color, plus the build it is reviewing. Every field is already in
 * hand — the roster for the name, and `net.you` for class/cards/ammo, which is NEVER
 * cleared on death (roomBindings: "the wreck's last pose survives the entire
 * spectate period"), so this costs no wire and no PROTOCOL_VERSION bump.
 * Null when either half is unresolved: the modal then simply omits the line.
 */
function ownResultsIdentity(g: Game): ResultsOwn | null {
  const you = g.state.net.you;
  const name = rosterNameOrNull(g, g.state.net.sessionId);
  if (!you || name === null) return null;
  return {
    name,
    cls: you.cls,
    hue: relationStroke('own'),
    cards: you.cards ?? [],
    // THE LOADOUT BLOCK (Story 8.21) reads the SAME replayed loadout and fold
    // the hotbar paints from: `applyOwnStats` rewrites `g.ownSlots` and
    // `g.ownStats` in the frame handler that advances `net.you`, so they are
    // coherent with it at death and at game end alike — no second fold.
    slots: g.ownSlots,
    stats: g.ownStats,
  };
}

/**
 * EVERY observed sinking (own included) folds into the score accumulator: a kill
 * credited to us adds the victim to the sunk-contestant roll AND to the MATCH
 * LOG (PvE fleet hulls excluded from BOTH since Story 5.6, amendment 38 — the
 * feed line, the kill flash, the settle and the XP all still fire; it is the
 * persistent RECORD that empties), and OUR OWN sinking during a LIVE match
 * latches the elimination placement and opens the results modal immediately —
 * the ratified replacement for the old silent auto-spectate.
 */
function handleSunkObserved(
  g: Game,
  victimId: string,
  killerId: string | null,
): void {
  g.score = recordSunk(
    g.score,
    // rosterNameOrNull, never rosterName: a victim who has already LEFT the
    // roster has no callsign, and the id fallback would print a session id into
    // "SHIPS YOU SANK". A nameless kill still counts in the roster tally.
    {
      victimId,
      victimName: rosterNameOrNull(g, victimId),
      killerId,
      // The MATCH LOG's stamp and killer name (Story 5.3, amendment 28). Both
      // are resolved HERE, at fold time, because both are perishable: the T+
      // clock only means anything at the moment the sinking is observed, and a
      // killer who leaves the roster later would no longer resolve to a name.
      // The same resolver the kill feed uses, so both surfaces agree.
      tMs: ownMatchTime(g),
      killerName: killerId === null ? null : rosterNameOrNull(g, killerId),
    },
    g.state.net.sessionId,
  );
  if (victimId !== g.state.net.sessionId) return;
  // THE WINDOW IS THE HULL'S BEAT, NOT THE MODAL'S (review fix). This used to
  // sit BELOW the canOpenElimination gate, which made the going-down banner and
  // the founder-time keyboard hygiene reachable only in the ACTIVE phase — so a
  // hull sinking in the ready room got a full five-second window with no banner
  // and never reverted its primed weapon for the next life, the exact opposite
  // of the shipped intent. Production-unreachable (`damageEnabled` is active-
  // only and `respawnEnabled` is ready-room-only, so no hull reaches 0 hp
  // outside a live match) and fixed anyway, because the two latches answer two
  // different questions and only one of them is about a debrief.
  const sinking = openSinkingWindow(g);
  // The three ways an own-sinking is NOT an elimination-modal moment: a
  // ready-room respawn, an own-`sunk` racing in behind the game-end results
  // broadcast, and a duplicate of a sinking already latched. See
  // score.ts canOpenElimination for the full reasoning on each.
  if (!canOpenElimination(publicState(g).matchPhase ?? 'waiting', g.resultsFinal, g.score.eliminated)) return;
  // The PLACEMENT is latched HERE, at sink-entry, even when the modal is held
  // back: the outcome is decided the instant the hull hits 0 (amendment 14), so
  // the number must be read off the roster at that instant, not five seconds
  // later once rivals have died behind us. updateOpenResults' pure refine keeps
  // converging it on server truth through the window (see refinePlacement).
  g.score = recordElimination(g.score, othersAlive(g));
  if (sinking) {
    g.pendingElimination = true; // the modal waits for founder — see below
    return;
  }
  showEliminationResults(g);
}

/**
 * THE GOING-DOWN BEAT (Story 5.2, amendments 11/16). Our own `sunk` has landed;
 * is this a sinking window rather than an immediate death — and if so, open it.
 *
 * The banner is Eric's own words, verbatim: *"killee gets a 'GOING DOWN WITH
 * THE SHIP!' notification and gets 5 seconds of sinking"*. It rides the
 * existing single banner slot on the standing discipline (`if (!g.reconnecting)`
 * — the persistent RECONNECTING banner owns that slot for up to 60s and a
 * transient must never displace it), and auto-hides on the SHARED window
 * constant, so the notification's life is the beat's life by construction
 * rather than by a second feel number.
 *
 * `pendingFounder` — the window latch — is set HERE and is PHASE-AGNOSTIC: it
 * says "a hull of ours is going down", which is true wherever it happens. The
 * modal's own latch (`pendingElimination`) stays gated by canOpenElimination in
 * the caller, so the debrief rules are untouched.
 */
function openSinkingWindow(g: Game): boolean {
  if (!isSinkingNow(g.state.net.you, g.clock.serverNow(), g.state.spectating)) return false;
  // Latched, exactly like the elimination it used to share a flag with: this
  // now runs ABOVE canOpenElimination (which carries the never-twice clause),
  // so a duplicate/replayed `sunk` inside one window must not re-banner.
  if (g.pendingFounder) return true;
  g.pendingFounder = true;
  if (!g.reconnecting) showBanner('GOING DOWN WITH THE SHIP!', { autoHideMs: CONFIG.ship.sinkingWindowMs });
  return true;
}

/**
 * FOUNDER: the deferred beat is over. Called once per sinking window from the
 * render loop, keyed on the window itself rather than on a spectate frame's
 * arrival, so a dropped or late frame can never strand a captain with no
 * debrief.
 *
 * The two keyboard resets moved here WITH the modal (they fire at sink-entry
 * today, in roomBindings.handleSunk): clearing the engine order would stop the
 * hull the window exists to keep sailing, and reverting the prime would steal
 * the primed torpedo a captain went down intending to fire. Both are the
 * shipped hard-boundary hygiene — they just belong at the boundary that is now
 * five seconds later. enterSpectateVisuals repeats resetThrottle when the
 * spectate frame lands; both are idempotent.
 *
 * TWO LATCHES, NOT ONE (review fix). The HYGIENE rides `pendingFounder` — every
 * window ends a life, in any phase — while the DEBRIEF rides
 * `pendingElimination`, which only a live match ever sets. A ready-room sinking
 * therefore resets its orders and its prime and shows no results table, which
 * is what a respawn wants.
 */
function tickSinkingWindow(g: Game): void {
  if (!founderDue(g.pendingFounder, isSinkingNow(g.state.net.you, g.clock.serverNow(), g.state.spectating))) return;
  g.pendingFounder = false;
  resetOwnOrders(g);
  g.keyboard.revertToGun();
  if (!g.pendingElimination) return; // a ready-room founder: hygiene only, no debrief
  g.pendingElimination = false;
  // THE GAME-END TABLE IS NEVER REPLACED: results and your own founder can
  // land on the SAME tick. Since the amendment-17 REVERSAL (Eric veto
  // 2026-08-12) the server holds the match open for every sinking captain's
  // window — the outcome is still decided at sink-entry, only the transition
  // waits — so when YOUR window is the last one (the 1v1 loser, the
  // revenge-sunk winner, the same-tick-wipe draw) `finish()` fires on your
  // founder tick and the final debrief may already be up when this runs. This
  // is the same clause canOpenElimination enforces at sink-entry, restated at
  // the deferred end because the state can change BETWEEN the two moments.
  // The resets above still run: the life is over either way.
  if (g.resultsFinal) return;
  showEliminationResults(g);
}

/**
 * THE HARD-BOUNDARY ORDER RESET — own spawn, own founder, the match-activation
 * teleport. Extracted from the roomBindings `resetThrottle` dep (which is still
 * its only other caller) because Story 5.2 gave it a SECOND call site: the
 * boundary moved off sink-entry and onto founder for a sinking hull, and the
 * two paths must do byte-identical work or a life would end differently
 * depending on whether it ended in a window.
 *
 * Drops any queued-but-unconsumed ability press (FINDING A) so a press queued
 * in one life (or mashed while dead/spectating) never fires into the next;
 * consumed counters stay monotonic (clearActivations leaves them), mirroring
 * the server's un-reset lastActSeq.
 */
function resetOwnOrders(g: Game): void {
  g.keyboard.resetThrottle();
  g.keyboard.clearActivations();
  // Story 2.9: the own-fire latch dies at that same boundary. A claim is a
  // promise about the next reveal on our own bow, and death/respawn breaks it —
  // the shot it describes either splashed unseen or belongs to a hull that no
  // longer exists, so letting it stand would dress the FIRST reveal of the next
  // life (quite possibly somebody else's shell, landing where we just spawned)
  // as our own barrage. An unclaimed reveal reads generic, the honest fallback.
  g.ownFire.clear();
  // Reset the denial dedup at the SAME boundary (Story 1.10): dropping queued
  // presses without advancing actCount would otherwise let the next press reuse
  // a still-marked (slot, seq), suppressing a genuine later server denial as an
  // echo.
  g.denialDedup.clear();
  g.abilityLatch = OPEN_LATCHES;
}

/** The elimination modal: personal score + placement, SPECTATE + RETURN TO PORT. */
function showEliminationResults(g: Game): void {
  presentResults(g, {
    // IGNORED AT AN ELIMINATION and deliberately empty: `bannerText()` owns the
    // death register (amendment 29 — the banner reads SUNK, with the placement
    // on its second line, per mockup F3 and EXPERIENCE.md's dry-naval voice).
    // The field carries GAME-END copy only (VICTORY / WINNER: NAME / DRAW).
    banner: '',
    victory: false,
    score: ownScore(g),
    rows: null,
    ownId: g.state.net.sessionId,
    canSpectate: true,
    own: ownResultsIdentity(g),
    fieldSize: captainCount(g),
  });
}

/**
 * The game-end modal: the same score card plus the full placement table.
 *
 * Winner, placement and kills come from the RESULTS MESSAGE, never from the
 * polled schema: the broadcast lands before the patch that sets `winnerId`, so
 * a schema-derived victory flag made the actual winner read "ELIMINATED —
 * PLACE #n" under a VICTORY banner until the patch caught up.
 */
function showMatchResults(g: Game, msg: ResultsMsg): void {
  const score = personalScoreFromResults(g.score, g.state.net.you?.cards, msg, g.state.net.sessionId, ownKills(g), ownMatchTime(g));
  presentResults(g, {
    banner: winnerBanner(msg, g.state.net.sessionId),
    victory: score.winner,
    score,
    rows: msg.rows,
    ownId: g.state.net.sessionId,
    canSpectate: false, // nothing left to watch
    own: ownResultsIdentity(g),
    // No fieldSize: the results table's own rows ARE the field (captains only,
    // departed captains included), so the module derives it for free.
  });
}

/**
 * One entry point for both modal moments: the refit modal never stays painted
 * under it (no stacking, either direction), the settings overlay closes for the
 * same reason, held helm keys are dropped (a focused overlay owns the input, and
 * axes() reads LATCHED keys the keydown-only suppression never sees released),
 * and the key-arming grace restarts so a keypress aimed at whatever was on
 * screen a frame ago can't instantly dismiss it.
 */
/**
 * Report the player's own exit from play, at most once per match (Eric ruling
 * R5), and ONLY if this page load reported the start. Both real exits route
 * here: the results/elimination modal, and a deliberate leave that never opens
 * one. The two reloads that reach port with no player action never call it.
 */
function sendMatchEndOnce(g: Game): void {
  if (!funnelStartSent || g.analyticsEndSent) return;
  g.analyticsEndSent = true;
  analytics.matchEnd();
}

function presentResults(g: Game, view: ResultsView): void {
  // FUNNEL: match_end (Eric ruling R5 — "the player's own exit from play,
  // elimination or results, whichever comes first, once per match"). This is
  // the ONE point both openers pass through (`showEliminationResults` and
  // `showMatchResults`), so a single latch here needs no second detector to
  // drift against. Latched because a spectating survivor reaches it twice.
  sendMatchEndOnce(g);
  g.offerGroup.hide();
  g.whiteout.hide(); // the score screen is never under white (gate fix F7)
  g.settingsOverlay.close();
  g.keyboard.clearKeys();
  g.resultsShownAt = performance.now();
  g.lastResultsView = view;
  // THE DISPLAY UNIT'S ONLY OPENER (Eric ruling 2026-08-19). It hangs off THIS
  // funnel rather than off either caller, so there is exactly one path from
  // "the score screen is up" to "an ad column is beside it" — and none at all
  // from live play. SPECTATE is what takes it away, and since amendment 17 ESC
  // from spectate lands back here and puts it up again; the unit itself pushes
  // only on the first of those, so a toggled ESC is CSS, not impressions.
  showResults(view, { onSpectate: () => hideResultsAd(), onReturn: () => returnToPort(g) });
  showResultsAd();
}

/**
 * ESC from spectate: put the score screen back (Eric ruling 2026-08-19).
 *
 * Two sources, and which one is correct depends on whether the match is over —
 * see `Game.lastResultsView` for why a snapshot is right for the game-end table
 * and wrong for an elimination placement. Guarded on having something to show
 * at all: a spectator who somehow never saw a modal gets nothing rather than an
 * empty one.
 */
function reopenResults(g: Game): void {
  if (g.resultsFinal) {
    if (g.lastResultsView) presentResults(g, g.lastResultsView);
    return;
  }
  if (g.score.eliminated) showEliminationResults(g);
}

/**
 * Converge the elimination placement on server truth as roster patches land
 * (fixes both the multi-death-tick placement inflation and the mutual-kill
 * tally race). Cheap by construction: the pure refine is a no-op once the
 * roster has applied our own sinking, and updateResultsScore compares a
 * signature before it touches the DOM. The game-end table is never re-derived
 * here — its numbers came from the results message, which is already final.
 *
 * THE REFINE RUNS WHETHER OR NOT THE MODAL IS ON SCREEN (Story 5.2). It used to
 * be gated on `resultsVisible()` because elimination and modal were the same
 * instant; with the modal deferred to founder, that gate would freeze the
 * placement at its provisional sink-entry value for the whole five seconds and
 * then open the modal on a number the roster had already corrected. Only the
 * DOM write stays behind the visibility check — there is nothing on screen to
 * update until founder, and the pure state is what the modal reads when it
 * finally opens.
 */
function updateOpenResults(g: Game): void {
  if (g.resultsFinal || !g.score.eliminated) return;
  g.score = refinePlacement(g.score, othersAlive(g), ownRosterSettled(g));
  if (resultsVisible()) updateResultsScore(ownScore(g));
}

/**
 * The elimination debrief's whole per-frame upkeep, in the ONE order that is
 * correct: converge the placement on roster truth FIRST, then check for founder
 * — so a modal deferred through a sinking window opens on the refined number
 * rather than on the provisional one latched at sink-entry. Both halves are
 * no-ops for a captain who has not been eliminated.
 */
function updateEliminationUx(g: Game): void {
  checkMissedElimination(g);
  updateOpenResults(g);
  tickSinkingWindow(g);
}

/**
 * THE DEATH THAT HAPPENED WHILE WE WERE AWAY (Story 6.7, ruling R7): synthesized
 * client-side, with NO WIRE.
 *
 * A captain whose hull sank during a disconnect got their own `sunk` delivered to
 * nobody — the room had no socket to send it down — so on a fresh-page resume
 * they would otherwise spectate forever with no ELIMINATED modal and no
 * placement, which reads as the game having quietly forgotten them. Everything
 * needed to reconstruct it is already in hand: the frame says `spec`, and the
 * public roster says our own row is no longer alive.
 *
 * IT WAITS FOR THE ROSTER, not for a particular frame. The schema patch and the
 * first frame arrive independently, so "check on the first resumed frame" would
 * read an empty `players` map about half the time; the latch clears only once
 * there is a row to read, and then exactly once.
 *
 * THE PLACEMENT IS APPROXIMATE and says so — `othersAlive` counts who is afloat
 * NOW, which is a lower bound on who outlived us if anyone sank during the
 * outage. R7 authorized exactly that ("an approximate placement"); the exact
 * number would need a wire field, and no wire field is authorized in this cycle.
 *
 * EVERY SUPPRESSION IS `canOpenElimination`'s, unchanged and re-used rather than
 * restated: not in a live match (a resume into `finished` — including the case
 * where the server's `lastResults` re-send has already landed and set
 * `resultsFinal`, which on a resume arrives BEFORE the welcome), and never twice
 * — so a real `sunk` replayed behind this cannot re-open the modal, because
 * `recordElimination` has already latched `eliminated`.
 */
function checkMissedElimination(g: Game): void {
  if (!g.resumeDeathCheck) return;
  const s = publicState(g);
  const action = missedEliminationAction({
    spectating: g.state.spectating,
    ownAlive: s.players?.get(g.state.net.sessionId)?.alive,
    phase: s.matchPhase ?? 'waiting',
    resultsFinal: g.resultsFinal,
    alreadyEliminated: g.score.eliminated,
  });
  if (action === 'wait') return; // nothing has landed that can answer yet
  g.resumeDeathCheck = false; // one shot, whichever way it answered
  if (action !== 'open') return;
  g.score = recordElimination(g.score, othersAlive(g));
  showEliminationResults(g);
}

// --- return to port / disconnect ---------------------------------------------

/**
 * The Game's return-to-port action (app/returnToPort.ts owns the chain and the
 * latch): ad break → leave() raced against a timeout → reload, so a socket the
 * server already disposed can never strand the player on the results screen.
 * Late-bound over gRef exactly like onSpendClick — the deps are read at
 * activation time, never captured at construction.
 */
function makeGameReturnToPort(getG: () => Game | null): () => void {
  return makeReturnToPort({
    requestAdBreak: () => getG()?.portal.requestAdBreak() ?? Promise.resolve(),
    leaveRoom: () => getG()?.room.leave() ?? Promise.resolve(),
    // RETURN TO PORT GOES TO `/` (Story 13.4): the game lives at `/play/` and
    // the site's Front is the port until 13.5 builds the remembered page. Still
    // a full navigation, so the teardown is the same as the reload it replaced.
    reload: () => location.assign('/'),
    onStart: () => {
      const g = getG();
      if (!g) return;
      // FUNNEL: requeue (Eric ruling R6's fifth moment). It fires HERE, before
      // the chain's reload, and by beacon transport — an ordinary request would
      // be killed by the navigation. The two reloads that reach port with NO
      // player action (the passive 45s room disposal at `handleRoomLeave`, and
      // the disconnect timeout) never enter this chain, so they are excluded
      // structurally rather than by a check that could rot. ABANDON MATCH does
      // arrive here, deliberately: it is a player choosing to return to port.
      // ABANDON MATCH reaches here without ever opening a results modal, so the
      // end is reported here too — latched, so the ordinary results path that
      // already reported it does not double-fire.
      sendMatchEndOnce(g);
      analytics.requeue();
      g.returning = true; // handleRoomLeave: the reload is already on its way
      // A DELIBERATE LEAVE IS NEVER UNDONE BY A LATER REFRESH (Story 6.7). This
      // chain ends in a reload, and root now means RESUME — so the stored token
      // has to go with the decision that made it meaningless. RETURN TO PORT and
      // ABANDON MATCH both arrive here (abandonMatch calls returnToPort), which
      // is exactly the pair amendment 19 names as the only sanctioned ways out.
      clearResumeToken();
      // THE SINGLE-SESSION LOCK is released HERE rather than left to the reload:
      // the ad break the chain awaits can legitimately run for tens of seconds,
      // and the port is free the moment this session ends, not whenever the page
      // finishes tearing itself down.
      releaseSessionLock();
      // THE DISPLAY UNIT'S TEARDOWN, and it has to be here rather than at the
      // button: this latched hook is the ONE point RETURN TO PORT, results-phase
      // Enter and ABANDON MATCH all pass through, and it runs BEFORE the awaited
      // ad break, so an interstitial never plays over a live display column.
      destroyResultsAd();
      cancelZoomFogRebake(g); // no trailing re-bake against a torn-down stage
      // Defensive: today the chain always ends in location.reload(), which
      // wipes every plume for free — but a plume is drawn at a hull's TRUE
      // world position, so if a future match-restart path ever skips the
      // reload, stale smoke must not survive to render at pre-reset
      // coordinates on the next match.
      g.smoke.clear();
      g.fire.clear(); // ...and the flames that ride the same pulses (cycle 162)
      // Same defence for the foghorn chevrons (Story 4.5): a bearing is a fact
      // about one moment on one ocean, and it must not survive into the next.
      g.foghorn.clear();
      // ...and for the wake (Story 4.12), which is the strongest case of the
      // three: it is a whole ribbon of TRUE world positions per hull, so a
      // survivor would draw the last ocean's water onto the next one.
      g.effects.clearWake();
    },
  });
}

/**
 * Back to the menu via a full reload: bulletproof teardown of the Pixi scene,
 * loop, listeners, and net state in one stroke; the next PLAY is a fresh
 * joinOrCreate. The saved callsign persists in localStorage. Reached from the
 * results button AND from results-phase Enter/ESC (UX-DR27) — one path.
 */
function returnToPort(g: Game): void {
  if (g.returning) return; // handleRoomLeave latched first — its reload is underway
  g.returnToPort();
}

/**
 * The arena's cohort-collapse signal reached us (Story 6.3): go home and queue
 * again, with no PLAY press and no page reload.
 *
 * The `returning` guard is the outer half of the double-join defence — if the
 * player has already left (abandon, return-to-port, a drop that gave up) that
 * exit owns the teardown and this one must not start a second. The inner half
 * is the chain's own latch, which covers the ordinary case: the signal, then
 * the socket close a beat behind it.
 */
function requeueAfterCollapse(g: Game): void {
  if (g.returning) return;
  g.requeue();
}

/**
 * THE AUTO-REQUEUE (Story 6.3, epic-6 amendment 18): the arena told us this
 * lobby is gone and can never refill.
 *
 * Same late-binding shape as `makeGameReturnToPort` and the same latch, but a
 * different terminal action — `enterPort` instead of `reload`, because the AC
 * is explicit that the survivor gets no page reload. `onStart` is the whole
 * synchronous teardown of the arena session: everything attached outside the
 * Pixi app has to go NOW, while we still hold the references, and before the
 * leave that follows can be re-read as a dropped connection.
 */
function makeGameRequeue(getG: () => Game | null): () => void {
  return makeRequeue({
    leaveRoom: () => getG()?.room.leave() ?? Promise.resolve(),
    // A private arena's collapse goes home WITHOUT re-queueing (cycle 167) —
    // and so hands the session lock back, as every other way home does.
    enterPort: () => void requeueToPort(collapseLanding(privateSession, releaseSessionLock)),
    onStart: () => {
      const g = getG();
      if (!g) return;
      g.returning = true; // handleRoomLeave: this exit is already owned
      clearResumeToken(); // the lobby is gone — nothing here to resume into
      endSession(g);
    },
  });
}

/**
 * Detach everything the live session attached OUTSIDE the Pixi app, and drop
 * the DOM chrome a match owns.
 *
 * Ordinarily the page reload does all of this for free; the auto-requeue is the
 * one exit that has no reload behind it, so each piece is named here. The input
 * chokepoints and the loop go FIRST — a sim tick or a keypress landing after
 * `room.leave()` would send into a socket that is gone.
 */
function endSession(g: Game): void {
  cancelZoomFogRebake(g);
  g.keyboard.detach();
  g.mouse.detach();
  for (const dispose of g.disposers) {
    try {
      dispose();
    } catch (err) {
      console.warn('[app] session teardown step failed', err);
    }
  }
  g.disposers.length = 0;
  hideResults(); // an elimination modal must not survive the teardown
  destroyResultsAd(); // ...nor the ad column beside it (this exit has no reload)
  hideBanner();
  g.offerGroup.hide();
  g.flyout.hide();
  g.settingsOverlay.close();
}

/** The room connection ended (server disposal, network death, or own leave). */
function handleRoomLeave(g: Game): void {
  if (g.returning) return; // we initiated it; the exit is already on its way
  haltShipAudio(g); // Story 10.13 review P1: no more frames are coming — nothing may drone on
  g.returning = true;
  g.reconnecting = false; // the reconnect window closed (retries exhausted / fast-fail)
  // THE RESUME-RETRY LOOP GUARD (Story 6.7). Both branches below end in
  // `location.reload()`, and a reload now attempts a resume — so a token left
  // behind here would send the page straight back at a room that has just
  // finished refusing us, forever. Getting to this function at all means the
  // socket is gone by a route that cannot be resumed: the SDK exhausted its
  // retries past the 60s grace, the seat was fast-failed, or the server disposed
  // the room. There is nothing left for the token to address.
  clearResumeToken();
  releaseSessionLock(); // the session is over — free the port before the delayed reload
  cancelZoomFogRebake(g); // same teardown hygiene as returnToPort
  if (g.state.matchOver) {
    // Expected: the server disconnects resultsSeconds after the finish.
    location.reload();
    return;
  }
  showBanner('DISCONNECTED', { error: true });
  setTimeout(() => location.reload(), DISCONNECT_MENU_DELAY_MS);
}

// --- game assembly -------------------------------------------------------------

/** Camera + input + own-hull-view/effects setup, factored out of buildGame() to keep it lean. */
function setupViewport(
  stage: Stage,
  cls: ShipClassId,
  hooks: KeyboardHooks,
  nowServer: () => number,
  fireLocked: () => boolean,
  onSlotPress: (p: ScreenPoint) => boolean,
  overConsole: (p: ScreenPoint) => boolean,
): {
  camera: Camera;
  keyboard: KeyboardInput;
  mouse: MouseInput;
  ownView: ShipView;
  effects: Effects;
} {
  const camera = new Camera({
    defaultSpanU: CLIENT_CONFIG.zoom.defaultSpanU,
    closeSpanU: CLIENT_CONFIG.zoom.closeSpanU,
    ringFitMargin: CLIENT_CONFIG.reveal.mapFitMargin,
    // Story 11.8: a zoom-in this close to the own ship stays FOLLOW.
    homeRadiusPx: CLIENT_CONFIG.camera.homeRadiusPx,
    // The intel waypoint (epic-9 amendment 208): the radar sweep disc.
    intelRadiusU: CONFIG.vision.radar,
    // Event-driven center jumps glide (amendment 208 ruling 10).
    slideEaseRate: CLIENT_CONFIG.camera.slideEaseRate,
  });
  camera.setViewport(stage.app.screen.width, stage.app.screen.height);
  // NO BOTTOM INSET (Story 10.10): the consoles stand at the SIDES, and the only
  // chrome left on a horizontal edge is the chrome bar at the TOP — nothing
  // covers the bottom of the water any more, so the intel waypoint frames the
  // radar disc against the full viewport (the camera's inset defaults to 0).

  // THE in-match keyboard chokepoint (Story 2.1): one keydown listener owns
  // every sim key through the hooks built in keyboardHooks() below.
  const keyboard = new KeyboardInput(hooks);
  keyboard.attach();
  // Inject the server-clock estimate so pointerdown can stamp an honest fire
  // time (D1). Lazy thunk: MouseInput is built before the clock exists, so it
  // resolves gRef.clock at click time, never captures it (serverNow() returns
  // 0 pre-ready → the fireT "no claim" sentinel). `fireLocked` is the combat
  // lockout — the held start line and the focused overlays (Story 10.10: an
  // offer never locks anything); attach() takes the game canvas so ONLY
  // canvas-target pointerdowns ever fire (DOM chrome clicks never do) and the
  // canvas contextmenu is suppressed.
  // `onSlotPress` is the console gate (Story 2.2 / 10.10): a canvas press over a
  // row-button or an ability button is its key-equivalent action and is
  // swallowed, never a shot. `overConsole` is its side-effect-free twin (review
  // gate C3a): the right button's secondaries are swallowed over a console.
  const mouse = new MouseInput(nowServer, fireLocked, onSlotPress, overConsole);
  mouse.attach(stage.app.canvas);

  // Guessed-class hull until the first frame confirms/corrects it, in the OWN
  // relation color from the first frame (Story 10.4, R6 — nothing to resolve).
  const own = relationStyle('own');
  const ownView = new ShipView(own, cls);
  ownView.gfx.visible = false;
  stage.layers.ownShip.addChild(ownView.gfx); // own hull above cloud + paints (Eric 2026-10-12)

  // Effects is built before Projectiles so the torpedo-wake trail can feed the
  // shared effects pool via a closure.
  const effects = new Effects(stage.layers.wake, stage.layers.projectile, stage.layers.burstFx);

  return { camera, keyboard, mouse, ownView, effects };
}

/** Predictor seeded with the guessed class config (first frame confirms/swaps it). */
function makePredictor(map: GameMap, cls: ShipClassId): Predictor {
  const base = effectiveStats(CONFIG.shipClasses[cls]); // the zero-card fold
  const p = new Predictor({ radius: map.radius, islands: map.islands }, base.kinematics, hullSilhouette(cls));
  p.setOwnMass(base.armor); // mass = ARMOR (Story 10.3); applyOwnStats re-sets it from effectiveStats
  return p;
}

/**
 * THE live-helm predicate: the player is conning a ship right now (own ship
 * present and alive, not spectating) — the telegraph bell's gate (silent while
 * spectating, where W/S pans the camera, or dead-awaiting-respawn: those taps
 * never reach a live engine room). A MISSING own ship (`conningNow` undefined —
 * pre-join, pre-first-frame, between lives) is NOT live. (The helm-glyph fade
 * it also gated left the HUD with the coach marks, Story 12.3 Part B.)
 */
function conningLive(g: Game | null): boolean {
  const s = g?.state;
  // A SINKING hull is still being conned (Story 5.2, amendment 16): the helm is
  // live all the way down — decayed by the ritardando, never cut — so the
  // telegraph bell rings.
  //
  // A HELD HULL IS NOT (Story 6.1, amendment 8), and this is the same rule read
  // the other way: the bell reports an order the engine room ACCEPTED, so it
  // must not ring against `helmAxes`'s dead helm.
  return s !== undefined && !atStartLine(g) && !s.spectating && conningNow(g) === true;
}

/**
 * `you.alive` WIDENED through the sinking window — the flag every CONTROL-side
 * gate reads (helm, weapons, abilities, horn, zoom, denied feedback) in place
 * of the raw `you?.alive` it used to. Returns `undefined` with no own ship, so
 * each caller keeps its own deliberate default (`?? true` for the ability
 * press, `?? false` for the horn, `=== true` for the helm/zoom); see
 * sim/sinkingWindow.ts. The ECONOMY gates deliberately do NOT use this — the
 * refit, the heal and the XP rail close at sink-entry (amendment 10).
 */
function conningNow(g: Game | null): boolean | undefined {
  if (!g) return undefined;
  return conningFlag(g.state.net.you, g.clock.serverNow(), g.state.spectating);
}

/**
 * Play the `denied` cue, floored to the SAME PULSE_RATE_MS the visual pulse
 * (render/deniedFire.ts's DeniedPulse) already rate-limits on — ONE shared
 * floor across every `denied` call site (audio/deniedCue.ts), because it is
 * one cue from the player's perspective. Without this the tone plays
 * unbounded while its chip twin caps at one flash per 300ms (the twin walk,
 * amendment 60, epic-4-context-amendments.md): a click-spam burst landing
 * 80-300ms after the last one played the tone with no visual at all.
 */
function playDenied(g: Game): void {
  if (g.deniedToneFloor.request(performance.now())) g.audio.playCue('denied');
}

/**
 * THE client-side denied feedback for a press that never reaches the wire: the
 * pressed slot's denied chip flash plus the (budget-floored) denial tone. Two
 * callers, and neither has a server echo to dedup against, because neither
 * press ever rides an input — the FIFO-full drop (Story 2.1, which closed the
 * silent-drop debt) and the EMPTY-SLOT key (Story 8.5, epic-8 amendment 26,
 * which is client-only by ruling).
 *
 * THE NO-TWIN GUARD IS THE POINT OF SHARING IT. With no live hotbar to flash
 * into (sunk / spectating) the tone's only twin cannot render, so the whole
 * feedback is suppressed — mirroring handleServerDenial's guard. The twin walk
 * (amendment 60, epic-4-context-amendments.md) found the FIFO-full path missing
 * exactly this, because the keyboard chokepoint deliberately doesn't gate on
 * life itself (onFoghorn's doc: "alive, spectating, cooldown — is main.ts's
 * call"). Story 5.2: a SINKING hull still has its hotbar on screen, so the twin
 * exists and the feedback plays — hence conningNow, not `alive`.
 */
function flashSlotDenied(g: Game, slot: number): void {
  if (deniedFeedbackHasNoTwin(g.state.spectating, conningNow(g))) return;
  g.abilityDeniedPress[slot] = true;
  playDenied(g);
}

/**
 * Would this `C` / `V` press be refused by a rule the client already holds
 * (Story 10.5 — `cooldownAbilityDenied`, the re-home of Story 8.8's belt
 * guard)? The hull's OWN numbers: `ownStats.maxHp` is the fold the HP globe
 * reads, the cooldown stamp is the own block's (never predicted), read against
 * the same server-clock estimate every other `…Until` field uses, and a
 * sinking — or no longer conning — hull cannot press at all. A null Game (the
 * brief construction gap) refuses nothing.
 */
function cooldownPressRefused(g: Game | null, id: CooldownAbilityId): boolean {
  if (g === null) return false;
  // A press of this ability already accepted and awaiting the server's word
  // (sim/abilityLatch.ts): refused like a cooling press, never sent again.
  if (latchHolds(g.abilityLatch, id)) return true;
  const you = g.state.net.you;
  const now = g.clock.serverNow();
  return cooldownAbilityDenied(id, {
    hp: you?.hp ?? 0,
    maxHp: g.ownStats.maxHp,
    sinking: isSinkingNow(you, now, g.state.spectating) || conningNow(g) === false,
    now,
    readyAt: id === 'repair' ? you?.repairReadyAt : you?.smokeReadyAt,
  });
}

/**
 * THE chokepoint's hook table (Story 2.1) — every in-match key action routed
 * over the late-bound Game (`getG` is the gRef late-binding — null only during
 * the brief construction gap). P and M fold in here (the old ad-hoc window
 * listener is gone); TAB + 1–4 picks an offer card (Story 10.10); X/Z step the alive
 * zoom; Q/E/R (weapon slots 2-4 since Story 8.5) and Shift (slot 1) consult
 * the own loadout — weapon-vs-ability via `EQUIPMENT_IS_WEAPON` only — and a
 * weapon key on an EMPTY slot DENIES on the client (onEmptySlotDenied); C / V
 * (Story 10.5) press their cooldown ability through the same FIFO.
 */
function keyboardHooks(getG: () => Game | null, audio: Audio): KeyboardHooks {
  const withG = (fn: (g: Game) => void) => (): void => {
    const g = getG();
    if (g) fn(g);
  };
  /** The ONE per-square refusal mark — a denied chip flash + the denial tone.
   *  The three refusals below all speak it: a press against the full FIFO, an
   *  EMPTY square, and (Story 10.5) a `C` / `V` press the client already knows
   *  is refused. A player should learn one mark for "that key did nothing",
   *  not three. */
  const denySlot = (slot: number): void => {
    const g = getG();
    if (g) flashSlotDenied(g, slot);
  };
  return {
    // Each throttle detent step clicks the telegraph — pitch distinguishes
    // ringing up (ahead) from down (astern); an end-stop tap is silent.
    onDetent: (dir, changed) => {
      if (!changed) return; // an end-stop tap is not a click
      if (conningLive(getG())) audio.playCue('telegraph', telegraphCue(dir));
    },
    isAbilitySlot: (slot) => {
      const g = getG();
      return g !== null && slotHoldsAbility(g.ownSlots, slot);
    },
    isSlotFitted: (slot) => (getG()?.ownSlots[slot] ?? null) !== null,
    onAbility: (id, actSeq) => {
      const g = getG();
      if (g) handleAbilityPress(g, id, actSeq);
    },
    // A press against the full FIFO is DROPPED WITH FEEDBACK (Story 2.1 closes
    // the silent-drop debt). No dedup marking: the press never rides an input,
    // so no server echo can ever arrive for it.
    onAbilityCapped: (id) => denySlot(squareOfAbility(id)),
    // A WEAPON key (or a hotbar click) on an EMPTY slot — Story 8.5, epic-8
    // amendment 26. CLIENT-ONLY BY RULING: the pulse and the tone play, and
    // NOTHING is sent. The server's `'empty-slot'` denial stays server-internal
    // (a fair client can no longer reach it), so no wire denial reason was
    // added and there is nothing to dedup against.
    onEmptySlotDenied: denySlot,
    // A `C` / `V` press the client already knows the server would refuse
    // (cooling, a repair on a full hull — Story 10.5): the SAME grammar an
    // empty square uses, one pulse, one tone, nothing on the wire.
    isAbilityDenied: (id) => cooldownPressRefused(getG(), id),
    onAbilityDenied: (id) => denySlot(abilitySquare(id)),
    // F — the foghorn (Story 4.5). The chokepoint has already edge-gated the
    // press and applied the overlay suspension; everything else is here.
    onFoghorn: withG(handleFoghornPress),
    // Slot keys / clicks suspend under a FOCUSED OVERLAY (Story 2.3: settings,
    // results) — and since Story 10.10 (R3) under nothing else: an offer
    // pending suspends no key.
    isModalOpen: () => modalOpen(getG()),
    // ...and the SLOT KEYS alone also suspend at the held start line (Story
    // 6.1, amendment 8). Its own hook rather than a wider `isModalOpen`,
    // because the FOGHORN must survive the lock: Eric named movement, weapons
    // and radar, and the horn is none of the three.
    isCombatLocked: () => combatLocked(getG()),
    // Focused-overlay rule (amendment 21 + the committed AC): while the settings
    // overlay or the results modal is up EVERY sim key is suppressed — helm
    // included — and only ESC/Enter still route.
    isOverlayFocused: () => overlayFocused(getG()),
    // TAB + 1–4 (R3): a pick, with no window to check — the group is live.
    onRefitPick: (choice) => {
      const g = getG();
      if (g) handleOfferPick(g, choice);
    },
    onEscape: withG(handleEscape),
    onConfirm: withG(handleConfirm),
    onZoom: (dir) => {
      const g = getG();
      if (g) handleZoomStep(g, dir);
    },
    // SPACE — CAMERA HOME (Story 11.8): FOLLOW the own (or watched) ship again.
    onCameraHome: withG((g) => g.camera.home()),
    onMute: withG(toggleMute),
    // P — THE NETCODE A/B TOGGLE, DEV-ONLY (NFR17, Story 7-8). The keyboard
    // chokepoint drops the binding under the same build-time constant; this is
    // the other half, and it is the half that matters for the BUNDLE: with the
    // only reference to `toggleMode` inside a branch Vite folds to `false`,
    // Rollup drops the function and its `NETCODE:` banner string with it. The
    // client build greps `dist` for that token and fails on a hit, so the
    // production absence is pinned by the build rather than by a unit test
    // (vitest runs with DEV truthy and can only ever see the dev branch).
    ...(import.meta.env.DEV ? { onNetDebug: withG(toggleMode) } : {}),
  };
}

/** True while ANY surface that suspends slot keys/clicks is open — since Story
 *  10.10 (R3: no combat lockout, no refit window) the focused overlays alone. */
function modalOpen(g: Game | null): boolean {
  return overlayFocused(g);
}

/**
 * THE COMBAT LOCKOUT — the held start line (Story 6.1, amendment 8) and the
 * focused overlays; NEVER an offer (Story 10.10, R3 — the refit window's
 * lockout is gone with the window). While it holds, a canvas pointerdown
 * counts no click (input/mouse.ts drops it before the counter ever moves) and
 * the slot keys are swallowed at the keyboard chokepoint.
 *
 * REUSED RATHER THAN INVENTED, and the reuse is the point: this lockout is
 * already specified as *"feedback-free by design"* — a swallowed press, never a
 * denial. That is exactly what the start line needs (ruling: locked must read
 * as LOCKED, not as DENIED), so a press against a held trigger produces no red
 * pulse and no denial tone anywhere, because it never becomes a press at all.
 *
 * DROPPING THE CLICK AT THE COUNTER IS LOAD-BEARING, not just cosmetic:
 * `InputMsg.fireSeq` is CUMULATIVE and the server consumes each new value as
 * one shot request, so clicks banked against a locked trigger would otherwise
 * cash in as a free shot on the frame the match went live.
 *
 * The helm is deliberately NOT part of it — the start line's movement lock is `helmAxes`, which
 * has to reach the PREDICTOR as well as the wire.
 */
function combatLocked(g: Game | null): boolean {
  return modalOpen(g) || atStartLine(g);
}

/** True while a FOCUSED overlay (settings / results) owns the input. */
function overlayFocused(g: Game | null): boolean {
  return g !== null && (g.settingsOverlay.visible || resultsVisible());
}

/**
 * An ability-activation keypress landed — the Shift (slot 1), or since Story
 * 10.5 (2026-11-05, epic-10 amendment 11) `C` HULL REPAIR / `V` SMOKE, which
 * hold no slot. The keyboard has QUEUED the press (it rides a later input,
 * drained one-per-tick so the server's one-ability-per-tick gate fires each in
 * turn) — the server decides. Here the client only predicts the verdict, at
 * PRESS time, for the Shift keyed on its slot:
 *  - predicted DENIED (slot cooling / own ship dead) → latch the pressed SLOT's
 *    denied pulse (the existing deniedFire grammar, chips-only — never silence,
 *    never the weapon-arc/reticle visuals: nothing is aimed). Per-slot so a
 *    denied press never flashes another slot's chip;
 *  - predicted READY → per equipment: the boost opens the predictor's optimistic
 *    boost window at the current server-clock estimate so the speed-up doesn't
 *    wait a round trip (the authoritative you.boostUntil overwrites it once
 *    acked; the predictor ignores a second press while pending, so a stale-ammo
 *    double press within RTT can't extend it).
 */
function handleAbilityPress(g: Game, id: AbilityId, actSeq: number): void {
  // `C` / `V` (Story 10.5): the client's known refusals already ran at the key
  // (`isAbilityDenied`), so a press that reaches here is predicted READY —
  // nothing is predicted (the cooldown stamp and the effect both arrive with
  // the server's frame; Story 10.10 retired the hotbar's ACTIVATED pop).
  if (id !== 'shift') {
    g.abilityLatch = latchPress(g.abilityLatch, id); // shut until the server answers
    return;
  }
  handleShiftPress(g, actSeq);
}

/** The Shift's press (slot 1): the pool-based verdict and the optimistic
 *  boost window — Story 1.6's path, unchanged but for the
 *  dedup source (the ability, Story 10.5). */
function handleShiftPress(g: Game, actSeq: number): void {
  const slot = SLOT_BOOST;
  const you = g.state.net.you;
  const a = ownAmmo(you, g.ownStats, g.ownSlots)[slot];
  const loaded = !!a && a.n > 0;
  // Story 5.2 / amendment 10 — NO RESTRICTION AT THE GATE: every fitted slot
  // activates while sinking (the criterion is fitment, not category), so this
  // reads the WIDENED flag. The `?? true`
  // default for a missing own ship is unchanged.
  if (abilityPressDenied(conningNow(g) ?? true, loaded)) {
    // No live hotbar to flash into (sunk / spectating) — the tone's only
    // twin can't render there, so suppress the whole predicted-denial
    // feedback here, mirroring handleServerDenial's guard below (Story
    // 1.10's server-denial path already has it — a matching server denial
    // for this same press is guarded there too, so nothing is lost by not
    // marking denialDedup on this branch). The twin walk (amendment 60,
    // epic-4-context-amendments.md) found this predicted path missing it —
    // the keyboard chokepoint deliberately doesn't gate on life itself
    // (onFoghorn's doc: "alive, spectating, cooldown — is main.ts's call").
    // Story 5.2: widened like the gate above — the sinking hotbar is the twin.
    if (deniedFeedbackHasNoTwin(g.state.spectating, conningNow(g))) return;
    g.abilityDeniedPress[slot] = true;
    // Story 1.10 exactly-one-feedback: this predicted denial IS the feedback
    // (chip flash above + the denial tone) — mark its (ability, actSeq) key
    // (Story 10.5: the wire names the ability) so the server's matching denial
    // echo is suppressed, never doubled.
    g.denialDedup.markPredicted(abilitySource(abilityCode('shift')), actSeq);
    playDenied(g);
    return;
  }
  // Predicted READY (Story 10.10 retired the hotbar's ACTIVATED pop on this
  // edge; the Shift button reads the predicted boost window below).
  const id = g.ownSlots[slot];
  // `actSeq` is the value THIS press will ride once the keyboard drains it onto
  // an input (it may sit behind other queued presses); the optimistic boost
  // window keys its clear-on-ack on exactly that counter, not the live count.
  if (id === 'boost') g.predictor.predictBoostActivation(g.clock.serverNow(), actSeq);
  // The other two class Shifts (Story 8.15) predict NOTHING: INSTANT RELOAD's refilled pools and HUNKER's
  // `hunkerUntil` window both arrive with the server's frame — neither moves
  // the hull, so there is no motion to hide a round trip behind.
}

/**
 * F LANDED — one foghorn press (Story 4.5, amendments 56 + 58).
 *
 * THE HONK IS NOT PREDICTED. Nothing sounds here. The honker hears their own
 * horn from the server's self-addressed `fh` event, exactly once
 * (roomBindings.handleFoghorn), so ONE code path serves every listener and no
 * dedup machinery exists to get wrong. Predicting it locally would double-play
 * the moment that event came back, which is why amendment 58 forbids it
 * outright.
 *
 * All this does is decide whether to advance the wire counter:
 *  - IGNORED while spectating or sunk — the server refuses both (world.ts
 *    consumeHonk gates on `ship.alive`), so feedback here would teach a rule
 *    the sim does not have. Deliberately NOT gated on match phase either; see
 *    hornPressVerdict for why.
 *  - DENIED inside the cooldown → COMPLETELY SILENT (Eric ruling 2026-08-05):
 *    no tone, no visual, nothing on the wire. The foghorn was the only
 *    `denied`-tone site with no visual twin of its own — weapons flash the aim
 *    arc, abilities flash their hotbar chip, and the horn has no surface to
 *    flash. Rather than invent one, Eric dropped the orphan cue: the press has
 *    no gameplay consequence, so nothing is owed to the player. No
 *    `denialDedup` mark is registered either, and that is a real difference
 *    from handleAbilityPress: the dedup exists to suppress a matching SERVER
 *    denial echo, and a honk has none — the server drops an early hornSeq
 *    silently — so a mark would sit unmatched forever.
 *  - ACCEPTED → bump the sampler's honk counter (it rides the next input, tick
 *    or tab-hide neutral alike) and arm the local cooldown.
 *
 * WHOSE CLOCK, AND WHY IT CAN ONLY COST A HONK. The gate is measured in
 * SERVER-CLOCK estimate against `CONFIG.foghorn.cooldownMs` — read straight
 * from shared CONFIG, never restated client-side (the amendment 41
 * `damageBands` rule). The client arms from SEND while the server arms from
 * EMIT, which is strictly later (one-way latency plus tick quantization), so
 * the client's window opens marginally EARLIER in absolute server time: a
 * second press right on the boundary can be dropped by the server. That is the
 * whole cost — because nothing was predicted, a dropped honk leaves no local
 * state to reconcile and no visual to retract. It simply does not sound.
 */
function handleFoghornPress(g: Game): void {
  const now = g.clock.serverNow();
  // THE FOGHORN STAYS LIVE WHILE SINKING (Story 5.2 — Eric named it explicitly
  // alongside the weapons: *"Weapons and equipment only. And foghorn."*), so
  // the gate reads the widened flag. The server's hornControl re-opens on the
  // same terms, which is what keeps this from teaching a rule the sim lacks.
  const verdict = hornPressVerdict(conningNow(g) ?? false, g.state.spectating, now, g.nextHonkAt);
  // 'ignore' and 'denied' are both a no-op from here: a denied honk (Eric
  // ruling 2026-08-05) gets NO side effect of any kind — no tone, no visual.
  // See the doc comment above for why the tone was cut rather than given a
  // visual twin.
  if (verdict !== 'honk') return;
  g.sampler.honk();
  g.nextHonkAt = now + CONFIG.foghorn.cooldownMs;
}

/**
 * The offer group's hooks (Story 10.10), late-bound over gRef like the keyboard
 * hooks: a card CLICK is the same pick Tab+digit makes (handleOfferPick — the
 * same latch, the same greyed refusal, the same denied pulse); REDRAW is
 * `tryMulligan`; the hovered card's line is the consoles' preview (R18). The
 * gun can never fire off a card: MouseInput only counts canvas-target clicks.
 */
function offerGroupHooks(getG: () => Game | null): ConstructorParameters<typeof OfferGroup>[0] {
  return {
    onPick: (choice) => {
      const g = getG();
      if (g) handleOfferPick(g, choice);
    },
    onRedraw: () => {
      const g = getG();
      if (g) tryMulligan(g);
    },
    onHover: (line) => {
      const g = getG();
      if (g) g.hoverLine = line;
    },
  };
}

/** Fresh per-slot denied-feedback state (Story 1.6/1.8): one latch +
 *  rate-limited pulse + flash per loadout slot, so two special slots never
 *  share a pulse/flash. Fed by predicted ability-press
 *  denials and — Story 1.10 — by unmatched server denials on any slot (the
 *  `ability` naming predates the weapon-slot extension). */
function abilityFeedbackState(): Pick<
  Game,
  'abilityDeniedPress' | 'abilityPulse' | 'abilityFlash' | 'abilityDegraded'
> {
  return {
    // Per hotbar SQUARE (Story 10.5 — the loadout slots, then `C` / `V`).
    abilityDeniedPress: Array.from({ length: HOTBAR_SQUARE_COUNT }, () => false),
    abilityPulse: Array.from({ length: HOTBAR_SQUARE_COUNT }, () => new DeniedPulse()),
    abilityFlash: Array.from({ length: HOTBAR_SQUARE_COUNT }, () => false),
    // Story 4.8: the budget verdict that rides each slot's flash (per-slot, so
    // one over-budget slot never flattens another's mark).
    abilityDegraded: Array.from({ length: HOTBAR_SQUARE_COUNT }, () => false),
  };
}

/**
 * ms — the REMAINING ability window per loadout slot (0 = none running), the
 * ACTIVE state's only input (amendment 48). The boost reads the same
 * (prediction-aware) `boostUntil` estimate the HUD's boost tag does; HUNKER (Story 8.15, the Battleship's
 * Shift) reads the server's self-private `you.hunkerUntil` — no prediction,
 * the window arrives with the frame — so the Shift square takes the boost's
 * ACTIVE grammar for its 8 s (amendment 34). INSTANT RELOAD has no window: it
 * goes straight to the cooldown wipe. Everything else (the `C` / `V`
 * cooldown abilities included — Story 10.5) has no window.
 */
function activeWindows(g: Game, status: OwnStatus): number[] {
  const now = g.clock.serverNow();
  const until: Partial<Record<string, number>> = {
    boost: boostUntilNow(g),
    hunker: g.state.net.you?.hunkerUntil ?? 0,
  };
  return status.loadout.map((id) => Math.max(0, (id === null ? 0 : until[id] ?? 0) - now));
}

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

function buildGame(
  stage: Stage,
  conn: Connection,
  map: GameMap,
  audio: Audio,
  cls: ShipClassId,
  portal: PortalAdapter,
  settingsOverlay: SettingsOverlay,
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
    sampler: new InputSampler((type, msg) => conn.room.send(type, msg)),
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
function applyOwnStats(g: Game, cls: ShipClassId, cards: readonly string[], shift: ShiftId, bonus: IndexBonus): void {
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
function ownMineRingParams(g: Game, t: number): OwnMineRings {
  const e = g.ownStats.equipment;
  return {
    rows: { naval: e.navalMines, captive: e.captiveMines, fouling: e.foulingMines },
    now: t,
  };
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

// --- alive rendering -----------------------------------------------------------

/**
 * EVERY HULL THE PLAYER CAN SEE, as the wake layer needs it (amendment 199,
 * Story 4.12).
 *
 * Own predicted pose first (or nothing, spectating), then every contact —
 * every captain, at the SAME interp-delayed time the hull renderer
 * samples them at, so the foam lands on the hull the player can see rather than
 * ~100ms ahead of it.
 *
 * THERE IS NO DECOY BRANCH HERE AND THERE MUST NOT BE (amendment 201, and
 * Story 8.16's amendment 123: a decoy lays no wake). A decoy is anchored at its
 * drop point, so it never travels one
 * sample cadence and lays nothing BY CONSTRUCTION. The resulting tell — a
 * stationary radar return with no wake behind it — is ACCEPTED by Eric's
 * ruling (amendment 123), not papered over.
 *
 * Each source carries its own tint, resolved off the SAME roster the hull's
 * silhouette reads (the relation color), so a wake is never a different colour from the ship
 * that made it.
 *
 * AND EVERY LIVE TORPEDO IS A SOURCE TOO (cycle-69 review gate, P10). A fish's
 * trail used to be a private one-shot dot chain inside `Projectiles` at 0.7s
 * while the same fish's radar ribbon ran 6s — the length fork amendment 204
 * forbids. It joins the ONE tracker here, so the water draws the same geometry
 * at the same life as the server's ribbon (the scope paints the fish's water
 * from wire `wk` rows only — amendment 210).
 */
function wakeHulls(g: Game, pose: RenderPose | null, now: number): WakeHull[] {
  const out: WakeHull[] = g.projectiles.torpWakeHulls(now);
  if (pose !== null) {
    const own = g.ownStats;
    out.push({
      id: g.state.net.sessionId,
      x: pose.x, y: pose.y, heading: pose.heading, speed: pose.speed,
      cls: g.ownClass,
      color: relationStroke('own'),
      // Mirrors the server's `World.wakeTopSpeed` so the two ring buffers are
      // provisioned alike; through the ONE shared hook, so the proportional
      // boost (amendment 55) is read off the post-fold cap on both sides and a
      // SPEED card lengthens both rings or neither. The full wake-draft lift
      // is folded on top through its own shared hook (Story 8.19), exactly as
      // `wakeTopSpeed` folds it — a drafting, boosted hull is the true ceiling.
      // The boost ceiling is the Shift's own factor (the speed buoy's tail
      // left with the buoys — Story 10.5).
      maxSpeedU: draftedKinematics(
        boostedKinematics(own.kinematics, CONFIG.boost.factor, true),
        CONFIG.wake.draft.lift,
        true,
      ).maxSpeed,
    });
  }
  const at = now - CLIENT_CONFIG.net.interpDelayMs;
  for (const id of g.contacts.ids()) {
    const s = g.contacts.get(id)?.sampleAt(at);
    const cls = g.contacts.classOf(id);
    if (s === null || s === undefined || cls === undefined) continue;
    out.push({
      id, x: s.x, y: s.y, heading: s.heading, speed: s.speed, cls,
      color: relationStroke(relationFor(g, id)),
    });
  }
  return out;
}

/**
 * Draws the own-ship frame and RETURNS this frame's Tier-1 (threat) read.
 *
 * The read has to happen HERE, not in the caller: `renderFiring` is what drives
 * the denied-fire pulse, so a tier1 sampled before it would miss a pulse born
 * this frame (a one-frame lie in both Tier-2 consumers). Everything downstream
 * of that call — the bar's payload, the storm vignette via renderAlive — shares
 * this one value.
 */
function renderOwn(
  g: Game,
  pose: RenderPose,
  status: OwnStatus,
  inStorm: boolean,
  bar: ChromeBarView,
  match: MatchUx,
  ownZones: readonly OwnZone[],
  frameDt: number,
  now: number,
  nowMs: number,
): boolean {
  if (!g.cameraSnapped) {
    g.camera.snapTo(pose);
    g.cameraSnapped = true;
  }
  g.ownView.gfx.visible = true;
  // THE OWN HULL'S SETTLE (Story 5.2 fix, Eric ruling 2026-08-13) — the same
  // ramp every enemy hull now runs, CAPPED (render/sinkSettle.ts `ownSettle`).
  //
  // It used to be `setDowned(!status.alive)`: a SNAP to the full wreck look on
  // the sink-entry tick, argued at the time as "the dying captain's honest read
  // on their last five seconds". Two things are wrong with that, and both are
  // why this line moved. Coherence is the smaller one — every other hull in the
  // game now walks continuously from alive to wreck across the window, and ours
  // was the only one that stepped. The larger one is a straight legibility
  // defect: `sunkTint` (DESIGN.md's dark crimson) has ZERO green and blue in
  // it and a Pixi tint
  // MULTIPLIES, so a cyan, lime or spring captain spent the entire window
  // steering a black silhouette at 0.4 alpha across a black ocean — on the hull
  // they are still aiming, still steering and still shooting with.
  //
  // So the own ramp is capped at `CLIENT_CONFIG.ship.ownSettleMax`: enough to
  // read "this hull is going down" without ever costing the player the ship
  // they are fighting from. DESIGN.md's ratified sinking mock (F1 of
  // mockups/death-reveal-results-1.html) draws the own hull at FULL personal
  // hue during the window and carries the death on the HP rail, the banner and
  // the sink rings, so even the capped ramp is a departure TOWARD the enemy
  // grammar — the cap may shrink, never grow.
  g.ownView.setSink(ownSettle(g.state.net.you, g.clock.serverNow()));
  g.ownView.update(pose.x, pose.y, pose.heading);
  g.ownView.setTurretAngles(g.ownBattery.angles()); // Story 10.4: the predicted turrets
  // Story 10.6: the predicted launchers, drawn with the tubes the own stats hold.
  g.ownView.setLaunchers(g.ownLaunchers.angles(), g.ownStats.tubesPerLauncher);
  driveCameraPan(g, frameDt, false); // Story 11.8: middle drag + held arrows
  g.camera.update(frameDt, pose);
  updateOwnPlate(g, pose); // own callsign plate above the hull (post camera update)
  // EVERY VISIBLE HULL LAYS A WAKE (amendment 199) — own predicted pose plus
  // every truesight contact. Before Story 4.12 this passed the
  // own pose alone and enemy hulls glided across the water leaving nothing.
  g.effects.update(frameDt, now, wakeHulls(g, pose, now));
  g.lastOwn = { x: pose.x, y: pose.y };
  const cursor = g.camera.screenToWorld(g.mouse.screenPos);
  const aim = worldAim(pose.x, pose.y, cursor);
  renderFiring(g, pose, status, aim, cursor, ownZones, nowMs);
  // ONE attention read per frame, taken AFTER renderFiring drove the denied
  // pulses and shared by every consumer (the chrome bar's amber ring segment and
  // the hull gauge here, the storm vignette back in renderAlive, the bank chip
  // below): two reads — or one taken before the pulses were driven — could
  // disagree inside a single frame.
  const attn = frameAttention(g, status, inStorm, bar.ring.urgent, nowMs);
  bar.tier1 = attn.tier1;
  // `now / 1000` — the server-clock estimate in SECONDS, the same clock the
  // storm vignette's pulse rides (the HP globe breathes on it).
  //
  // THE CONSOLES GO FIRST (the bar's rule, Story 8.6 ruling 10): they are the
  // surfaces the player's eye is on, laid out before the chrome that frames them.
  updateConsoles(g, status, pose, bar.ring.urgent, attn.freeze, now / 1000, nowMs);
  g.hud.update(status, inStorm, bar, match, hudWidth(g), hudHeight(g), now / 1000);
  return attn.tier1;
}

/**
 * THE HUD BAR, one call (Story 12.3 Part B; the consoles' contract, Story
 * 10.10). It shows while the player is CONNING a hull in-match — the held start
 * line and the dev/sandbox ready room included (the weapons and abilities
 * dimmed at the line, see `dim`) and the WHOLE sinking window: amendment 10
 * keeps every fitted slot activatable all the way down, so the surface those
 * slots live on stays on screen. It dies with the hull at FOUNDER (spectate /
 * reveal) and on return to port. SPACE-HOME follows it (AC 28): the camera's
 * focus is the centre of the open water beside the bar while it shows.
 *
 * Called after renderFiring so this frame's denied pulses are resolved.
 */
function updateConsoles(
  g: Game,
  status: OwnStatus,
  pose: RenderPose,
  ringUrgent: boolean,
  freeze: boolean,
  nowSec: number,
  nowMs: number,
): void {
  if (!conning(status)) {
    hideConsoles(g);
    return;
  }
  const layout = consoleLayoutNow(g);
  const shiftWin = shiftWindowNow(g);
  const readouts = consoleReadoutsNow(g, shiftWin);
  const preview = hoverMarksNow(g, shiftWin);
  const frame: ConsoleFrame = { status, pose, readouts, preview, ringUrgent, freeze, nowSec, nowMs };
  const rows = weaponRowModels(weaponsInput(g, frame));
  const abilities = abilityModels(abilitiesInput(g, status));
  const hover = barHoverAt(layout.bar, hudPoint(g, g.mouse.screenPos), { shown: g.consolesShown, inside: g.mouse.pointerInside, onCanvas: g.mouse.pointerOnCanvas });
  g.hudBar.update(hudBarView(g, frame, rows, abilities, hover), layout.bar);
  g.consolesShown = true;
  // Space-home at the centre of the open water beside the SCALED bar (fix 10).
  g.camera.setFocusOffset(openWaterOffset(layout.side, layout.bar.scale) * g.uiScale);
  updateFlyout(g, layout, status, rows, abilities, hover);
}

/** One frame's shared bar inputs. */
interface ConsoleFrame {
  status: OwnStatus;
  pose: RenderPose;
  readouts: readonly Readout[];
  preview: PreviewMarks | null;
  ringUrgent: boolean;
  freeze: boolean;
  nowSec: number;
  nowMs: number;
}

/** The bar gone with the hull (founder / spectate / port); the camera's focus
 *  back on the screen centre. */
function hideConsoles(g: Game): void {
  g.hudBar.hide();
  g.flyout.hide();
  g.consolesShown = false;
  g.camera.setFocusOffset(0);
}

/** A TRANSIENT pose gap: the bar hidden, its breathing state (and the focus) kept. */
function hideConsolesTransient(g: Game): void {
  g.hudBar.hideTransient();
  g.flyout.hide();
  g.consolesShown = false;
}
/**
 * EVERY CONSOLE NUMBER (O7), off the own fold — memoised on the fold's
 * identity (`applyOwnStats` swaps `ownStats` / `ownSlots` together whenever the
 * class, the cards, the Shift or the index bonus change), so a frame with
 * nothing new reuses the same array and the consoles redraw nothing — and on
 * the running Shift window (`shiftWindowNow`), so ENGINES / ARMOR move exactly
 * when a Speed Boost / Hunker window opens or closes.
 */
function consoleReadoutsNow(g: Game, shiftWin: ShiftWindow): readonly Readout[] {
  const c = g.consoleCache;
  if (c.stats === g.ownStats && c.slots === g.ownSlots && c.window === shiftWin) return c.readouts;
  c.stats = g.ownStats;
  c.slots = g.ownSlots;
  c.window = shiftWin;
  c.readouts = consoleReadouts({ stats: g.ownStats, loadout: g.ownSlots, cards: g.state.net.you?.cards ?? NO_CARDS, cls: g.ownClass, window: shiftWin });
  return c.readouts;
}

/**
 * The fitted Shift's running window this frame — the same sources
 * `activeWindows` reads: the fitted Shift slot, the prediction-aware
 * `boostUntilNow` for Speed Boost, the server's self-private `you.hunkerUntil`
 * for Hunker. A frozen constant
 * (`shiftWindowFor`), so the per-frame path allocates nothing.
 */
function shiftWindowNow(g: Game): ShiftWindow {
  const you = g.state.net.you;
  if (!you) return NO_SHIFT_WINDOW;
  const now = g.clock.serverNow();
  return shiftWindowFor(g.ownSlots[SLOT_BOOST] ?? null, now < boostUntilNow(g), now < (you.hunkerUntil ?? 0));
}

/**
 * THE LAYOUT (the pure spine), recomputed only when the logical viewport,
 * the countdown flag (REDRAW in the offer group) or the HUD SIDE changes — the
 * bar, its flyout and the offer group draw from, and the press gate hit-tests
 * against, this ONE object.
 */
function consoleLayoutNow(g: Game): ConsoleLayout {
  const c = g.consoleCache;
  const w = hudWidth(g);
  const h = hudHeight(g);
  const countdown = (publicState(g).matchPhase ?? 'waiting') === 'countdown';
  // The player's HUD SIDE (AC 28) is in the key: a settings change re-lays.
  const side = settings.current.hudSide;
  const key = `${w}|${h}|${countdown ? 1 : 0}|${side}`;
  if (c.layout !== null && key === c.layoutKey) return c.layout;
  c.layoutKey = key;
  c.layout = consoleLayout(w, h, { countdown, side });
  return c.layout;
}

/** THE HOVER PREVIEW (R18 / AC 36): the hovered offer card's marks — a REAL
 *  re-fold of `effectiveStats` with the card (`hoverPreview`), memoised on
 *  (line, fold), and the tile they point at (`previewTarget`). A REFUSED card
 *  (the shared `pickRefusal` over the replayed slot ids — the refusal
 *  `offerView` greys it on) previews nothing: no amber lie. Both re-folds
 *  carry the same Shift window, so an open window marks nothing. */
function hoverMarksNow(g: Game, shiftWin: ShiftWindow): PreviewMarks | null {
  const c = g.consoleCache;
  if (c.previewLine === g.hoverLine && c.previewStats === g.ownStats && c.previewWindow === shiftWin) return c.preview;
  c.previewLine = g.hoverLine;
  c.previewStats = g.ownStats;
  c.previewWindow = shiftWin;
  const ship = ownReadoutShip(g, shiftWin);
  c.preview = ship ? hoverPreview(ship, g.hoverLine, g.ownSlots) : null;
  c.target = previewTarget(c.preview);
  targetFolds(c, ship, g.hoverLine);
  return c.preview;
}

/** The before / after reads the target's boxes diff: a ship-stat card's two
 *  folds, a weapon card's two row tables. */
function targetFolds(c: ConsoleCache, ship: ReadoutShip | null, line: string | null): void {
  const t = c.target;
  c.folds = ship !== null && t?.kind === 'ship' ? foldPair(ship, line) : null;
  c.rowTables = ship !== null && t?.kind === 'row' ? rowTablePair(ship, t.row, line) : null;
}

/** A weapon row's whole stat table without and with a hovered card line, or null. */
function rowTablePair(ship: ReadoutShip, kind: WeaponRowKind, line: string | null): ConsoleCache['rowTables'] {
  if (line === null) return null;
  const before = rowTableReadouts(ship, kind);
  const after = rowTableReadouts(ship, kind, line);
  return before === null || after === null ? null : { before, after };
}

/** The own ship's fold inputs under the running Shift window, or null. */
function ownReadoutShip(g: Game, shiftWin: ShiftWindow): ReadoutShip | null {
  const you = g.state.net.you;
  return you ? { cls: you.cls, cards: you.cards, ib: you.ib ?? {}, shift: you.shift ?? DEFAULT_SHIFT, window: shiftWin } : null;
}

/** The own fold without and with a hovered card line, or null. */
function foldPair(ship: ReadoutShip, line: string | null): FoldPair | null {
  if (line === null) return null;
  const before = shipFold(ship);
  const after = shipFold(ship, line);
  return before === null || after === null ? null : { before, after };
}

/** The bar's frame — the sources the consoles read, unchanged: the hull off
 *  `status`, the throttle off the predicted pose and the helm axes, the level
 *  verbatim off `you`, the rows and buttons off the loadout and the PREDICTED
 *  turrets / launchers / heat. */
function hudBarView(g: Game, f: ConsoleFrame, rows: readonly WeaponRowModel[], abilities: readonly AbilityModel[], hover: BarHover | null): HudBarView {
  const { status, pose } = f;
  const you = g.state.net.you;
  const frac = hullFraction(status.hp, status.stats.maxHp);
  // THE AMBER COROLLARY's hull half: held lit when the ring outranks it.
  const hullWins = amberPulseWinner({ ring: f.ringUrgent, hullGauge: hullAmberChannel(frac) }) === 'hullGauge';
  return {
    hp: status.hp,
    maxHp: status.stats.maxHp,
    repairHp: status.repairHp,
    hullHold: hullHoldsLit(frac, hullWins),
    speed: pose.speed,
    orderedDetent: detentIndexOf(helmAxes(g).throttle),
    // The boost's cap through the ONE shared mutator, as the predictor steps it.
    kin: helmKinematics(status.stats.kinematics, CONFIG.boost.factor, status.boostActive),
    lvl: you?.lvl ?? 0,
    xp: you?.xp ?? 0,
    pts: you?.pts ?? 0,
    freeze: f.freeze,
    nowSec: f.nowSec,
    nowMs: f.nowMs,
    uiScale: g.uiScale,
    rows,
    abilities,
    readouts: f.readouts,
    preview: f.preview,
    ib: you?.ib ?? null, // the level-up flash (Story 12.4)
    previewTarget: g.consoleCache.target,
    hover,
    turrets: turretMounts(status.cls).length,
    denied: consoleDenied(g, status),
    motion: settings.current.motion,
    // The held start line (and a focused overlay): the controls dim, keys AND
    // clicks off — NEVER an offer (R3).
    dim: combatLocked(g),
  };
}

/** Where the flyout opens: the model, the tile's index and its section. */
interface FlyoutAt {
  model: FlyoutModel;
  row: number;
  ability: boolean;
}

/** What the ONE flyout shows this frame and where (AC 34 / 36), or null: a
 *  hovered card that changes a weapon or ability tile opens its changes
 *  there; else the tile under the pointer opens its stats. (A ship-stat card
 *  opens its boxes in `updateFlyout`.) */
function flyoutNow(
  g: Game,
  status: OwnStatus,
  rows: readonly WeaponRowModel[],
  abilities: readonly AbilityModel[],
  hover: BarHover | null,
  card: { id: string; name: string; rows: Parameters<typeof cardFlyout>[1] } | null,
): FlyoutAt | null {
  if (card !== null) return cardOpensBox(card.id) ? cardFlyoutAt(g.consoleCache, card.name, card.rows) : null;
  if (hover === null) return null;
  if (hover.kind === 'ability') {
    const i = ABILITY_KINDS.indexOf(hover.ability);
    return { model: abilityFlyout(abilities[i], status.stats, g.state.net.you?.shift ?? DEFAULT_SHIFT), row: i, ability: true };
  }
  const i = WEAPON_ROW_KINDS.indexOf(hover.row);
  const model = rows[i] === undefined ? null : weaponFlyout(rows[i]);
  return model === null ? null : { model, row: i, ability: false };
}

/** A hovered card's flyout at the tile it changes (none for a ship card): a
 *  weapon card's is its row table's fold diff (`rowCardFlyout`), an ability
 *  card's its face rows. */
function cardFlyoutAt(c: ConsoleCache, name: string, rows: readonly CardStatRow[]): FlyoutAt | null {
  const t = c.target;
  if (t === null || t.kind === 'ship') return null;
  const model = t.kind === 'row' ? rowCardModel(c, name, rows) : cardFlyout(name, rows);
  if (model === null) return null;
  return t.kind === 'row'
    ? { model, row: WEAPON_ROW_KINDS.indexOf(t.row), ability: false }
    : { model, row: ABILITY_KINDS.indexOf(t.ability), ability: true };
}

/** A hovered weapon card's box, memoised on its tables and face rows (the
 *  offer's card objects are stable while it is shown). */
function rowCardModel(c: ConsoleCache, name: string, rows: readonly CardStatRow[]): FlyoutModel | null {
  const m = c.rowCard;
  if (m.tables === c.rowTables && m.rows === rows && m.name === name) return m.model;
  m.tables = c.rowTables;
  m.name = name;
  m.rows = rows;
  m.model = c.rowTables === null ? null : rowCardFlyout(name, c.rowTables.before, c.rowTables.after, rows);
  return m.model;
}

/** Open the flyout(s) beside the bar, level with their rows — or close them.
 *  A hovered SHIP-stat card opens one box per tile whose shown stats it
 *  moves (Eric 2026-11-20); anything else opens at most one. */
function updateFlyout(
  g: Game,
  layout: ConsoleLayout,
  status: OwnStatus,
  rows: readonly WeaponRowModel[],
  abilities: readonly AbilityModel[],
  hover: BarHover | null,
): void {
  const card = g.hoverLine === null ? null : g.offerGroup.hoveredCard();
  if (card !== null && g.consoleCache.target?.kind === 'ship') {
    const items = shipFlyoutItems(g, layout, rows, abilities);
    if (items.length === 0) g.flyout.hide();
    else g.flyout.showAll(items, g.uiScale, g.stage.app.screen.height);
    return;
  }
  const f = flyoutNow(g, status, rows, abilities, hover, card);
  const anchor = f === null ? null : flyoutAnchor(layout, f);
  if (f === null || anchor === null) g.flyout.hide();
  else g.flyout.show(f.model, anchor, g.uiScale, g.stage.app.screen.height);
}

/** Where a box opens: the bar's water-side edge, level with its tile's top
 *  (bar space × the bar's fit factor to the logical screen); null for a
 *  tile the layout does not hold. */
function flyoutAnchor(layout: ConsoleLayout, f: { row: number; ability: boolean }): FlyoutItem['anchor'] | null {
  const tile = f.ability ? layout.bar.abilities.tiles[f.row] : layout.bar.weapons.tiles[f.row];
  return tile === undefined ? null : { x: layout.bar.openEdge, y: tile.y * layout.bar.scale, side: layout.side };
}

/** A hovered ship-stat card's boxes, placed (`shipCardFlyouts`), memoised on
 *  the marks, the readouts the rows print and the layout. */
function shipFlyoutItems(g: Game, layout: ConsoleLayout, rows: readonly WeaponRowModel[], abilities: readonly AbilityModel[]): readonly FlyoutItem[] {
  const c = g.consoleCache;
  const key = c.shipItemsKey;
  if (key.preview === c.preview && key.readouts === c.readouts && key.layout === layout) return c.shipItems;
  key.preview = c.preview;
  key.readouts = c.readouts;
  key.layout = layout;
  const boxes = c.preview === null ? [] : shipCardFlyouts(rows, abilities, c.preview, c.folds, g.state.net.you?.shift ?? DEFAULT_SHIFT);
  c.shipItems = boxes.flatMap((b) => {
    const anchor = flyoutAnchor(layout, b);
    return anchor === null ? [] : [{ model: b.model, anchor }];
  });
  return c.shipItems;
}

/** The five rows' inputs (readouts.ts `WeaponsInput`). */
function weaponsInput(g: Game, f: ConsoleFrame): Parameters<typeof weaponRowModels>[0] {
  const { status } = f;
  const you = g.state.net.you;
  return {
    stats: status.stats, cards: you?.cards ?? NO_CARDS, cls: status.cls, loadout: status.loadout, ammo: status.ammo,
    turrets: g.ownBattery.turrets, launchers: g.ownLaunchers.states, racks: you?.racks ?? [],
    sec: { heat: g.ownBattery.heat }, primedSlot: status.primedSlot, readouts: f.readouts,
  };
}

/** The three buttons' inputs (readouts.ts `AbilitiesInput`). */
function abilitiesInput(g: Game, status: OwnStatus): Parameters<typeof abilityModels>[0] {
  const you = g.state.net.you;
  return {
    stats: status.stats, cards: you?.cards ?? NO_CARDS, shift: you?.shift ?? DEFAULT_SHIFT, nowMs: g.clock.serverNow(),
    repairReadyAt: you?.repairReadyAt, smokeReadyAt: you?.smokeReadyAt,
    shiftAmmo: status.ammo[SLOT_BOOST] ?? null, shiftActiveMsLeft: activeWindows(g, status)[SLOT_BOOST] ?? 0,
  };
}

/** The square each ability button speaks for (C · V · Shift). */
const ABILITY_BUTTON_SQUARE: readonly number[] = ABILITY_KINDS.map((k) => (k === 'shift' ? SLOT_BOOST : abilitySquare(k)));

/**
 * Per row-button / ability button denied state: the per-square latch
 * (predicted ability denials + unmatched SERVER denials — Story 1.10) OR, for
 * the SELECTED weapon, this frame's denied-fire click pulse. The hotbar's
 * wiring, re-pointed at the consoles; written into the cache's reused arrays.
 */
function consoleDenied(g: Game, status: OwnStatus): { rows: boolean[]; abilities: boolean[] } {
  const d = g.consoleCache.denied;
  for (let i = 0; i < WEAPON_ROW_KINDS.length; i++) d.rows[i] = squareDenied(g, status, rowSlot(WEAPON_ROW_KINDS[i]));
  for (let i = 0; i < ABILITY_KINDS.length; i++) d.abilities[i] = squareDenied(g, status, ABILITY_BUTTON_SQUARE[i]);
  return d;
}

function squareDenied(g: Game, status: OwnStatus, square: number | null): boolean {
  if (square === null) return false;
  const id = status.loadout[square] ?? null;
  const isWeapon = id !== null && EQUIPMENT_IS_WEAPON[id];
  return g.abilityFlash[square] === true || (isWeapon && square === status.primedSlot && g.deniedFlash);
}

/** The flash-budget element each per-square pulse claims (Story 10.10, O10):
 *  a weapon row's `consoleRow(i)`, an ability button's `consoleAbility(i)`. */
function squareFlashKey(square: number): string {
  const ability = square === SLOT_BOOST ? 'shift' : abilityAtSquare(square);
  if (ability !== null) return consoleAbilityKey(ABILITY_KINDS.indexOf(ability));
  const row = WEAPON_ROW_KINDS.findIndex((k) => rowSlot(k) === square);
  return consoleRowKey(row >= 0 ? row : square);
}

const SQUARE_FLASH_KEYS: readonly string[] = Array.from({ length: HOTBAR_SQUARE_COUNT }, (_, s) => squareFlashKey(s));

/**
 * A pointerdown landed somewhere on the canvas (input/mouse.ts's injected
 * console gate, amendment 11). If it fell on a console, hand it to the SAME
 * keyboard entry the keys use — ONE decision path (the suspension, the
 * fail-closed fitted check, the ability FIFO, the prime toggle), so a click
 * cannot drift from its key. The press is reported SWALLOWED either way — a
 * console is never a shot. The ship console swallows with no action (as the HP
 * globe did), and so do the MAIN BATTERY / SECONDARIES rows (LMB / RMB are
 * their keys — O9). A press anywhere else returns false and fires as ever.
 */
function handleConsolePress(g: Game | null, p: ScreenPoint): boolean {
  const hit = consoleHitAt(g, p);
  if (hit === null) return false;
  consoleAction(g!.keyboard, hit);
  return true;
}

/** Would a press at `p` be swallowed by a console? Acts on nothing (review
 *  gate C3a — the right button's gate). */
function consoleCovers(g: Game | null, p: ScreenPoint): boolean {
  return consoleHitAt(g, p) !== null;
}

/** The console element under a raw screen point — only while the consoles are
 *  on screen, against the very layout they were drawn from. */
function consoleHitAt(g: Game | null, p: ScreenPoint): ConsoleHit | null {
  if (g === null || !g.consolesShown || g.consoleCache.layout === null) return null;
  return consoleHit(g.consoleCache.layout, hudPoint(g, p));
}

/** A console press IS its key: Q / E / R rows toggle their slot's prime, C / V
 *  press their ability, the Shift button its slot; the rest swallow. */
function consoleAction(keyboard: KeyboardInput, hit: ConsoleHit): void {
  if (hit.kind === 'ability') {
    if (hit.ability === 'shift') keyboard.slotAction(SLOT_BOOST);
    else keyboard.abilityAction(hit.ability);
    return;
  }
  if (hit.kind === 'slot' && hit.slot !== null && hit.row !== 'mainBattery') keyboard.slotAction(hit.slot);
}

/**
 * Weapon arc/marker + crosshair while alive; hidden once sunk. Also derives
 * the denied-click predicate — a fresh click (clickCount advanced since last
 * frame) that is out of arc OR not ready blips red; click-on-cooldown blips
 * too now that firing is click-to-fire (see render/deniedFire.ts) — and feeds
 * it into the rate-limited pulse; g.deniedFlash carries this frame's result
 * to hud.update() for the chip flash. NOT gated on the waiting/countdown
 * "weapons safe" phase: the server fires all weapons there too (only damage
 * is suppressed), so denying fire on that phase alone would red-pulse
 * "denied" while shells visibly leave the tube.
 */
/**
 * ONE chrome one-shot's claim against the aggregate flash budget (Story 4.8,
 * amendment 240), latched for the flash's whole life.
 *
 * The claim happens at the ONSET and nowhere else — `DeniedPulse.onsetAt` is the
 * read-only report of the frame `update()` accepted a trigger on — because the
 * budget counts onsets: claiming per lit frame would charge one 80ms flash five
 * times over and hold the window permanently full, starving the very animations
 * it exists to protect. The verdict then rides the rest of the flash unchanged,
 * so a mark can never switch form halfway through its own life.
 */
function claimPulseFlash(g: Game, key: string, pulse: DeniedPulse, live: boolean, nowMs: number, was: boolean): boolean {
  if (!live) return false; // no flash on screen, nothing to degrade
  if (!pulse.onsetAt(nowMs)) return was; // mid-life: carry the onset's verdict
  return g.flashBudget.claim(key, nowMs) === 'degrade';
}

/**
 * Drive every per-slot one-shot pulse for this frame, and claim the ones the
 * ratified floor scopes as ELEMENTS (render/flashBudget.ts FLASH_ELEMENTS).
 *
 * Deliberately OUTSIDE renderFiring's alive gate: a dead press is denied too and
 * must still pulse, and a spend is legal while dead (the consoles are simply
 * hidden there). Story 10.10 retired the hotbar's ACTIVATED pop and FIT pulse
 * (nothing on the consoles drew them) and the FIT frame's budget key.
 */
function drivePulses(g: Game, nowMs: number): void {
  for (let s = 0; s < g.abilityPulse.length; s++) {
    // Ability denied pulse (Story 1.6): consume each slot's one-shot press latch
    // into its rate-limited pulse (per-slot since Story 1.8 — the ML fits two
    // ability slots). Chips-only feedback, never fed into the weapon-arc/reticle
    // denied visuals (nothing is aimed).
    g.abilityFlash[s] = g.abilityPulse[s].update(g.abilityDeniedPress[s], nowMs);
    g.abilityDeniedPress[s] = false;
    g.abilityDegraded[s] = claimPulseFlash(g, SQUARE_FLASH_KEYS[s], g.abilityPulse[s], g.abilityFlash[s], nowMs, g.abilityDegraded[s]);
  }
}

function renderFiring(
  g: Game,
  pose: RenderPose,
  status: OwnStatus,
  aim: number,
  cursor: { x: number; y: number },
  ownZones: readonly OwnZone[],
  nowMs: number,
): void {
  const clicked = g.mouse.clickCount !== g.prevClickCount;
  g.prevClickCount = g.mouse.clickCount;
  drivePulses(g, nowMs);
  // Story 5.2: the arc, the reticle and the aim preview survive the sinking
  // window — you cannot go down shooting without being able to aim. They tear
  // down at FOUNDER, which is where `conning` goes false.
  //
  // ...and at the HELD START LINE (Story 6.1, amendment 8), through the SAME
  // teardown rather than a locked-looking variant of the live one: nothing is
  // aimed from a held trigger, so the honest presentation is the absence of the
  // aiming surfaces, not a red one. Taking this branch also puts every denial
  // channel structurally out of reach — `isClickDenied` is never evaluated, and
  // a `serverDeniedClick` echo that raced the lock is cleared unpulsed below.
  if (!conning(status) || atStartLine(g)) {
    g.firing.hide();
    g.aimPreview.hide();
    g.deniedFlash = false;
    g.deniedDegraded = false; // no flash on screen, so no verdict to carry
    g.serverDeniedClick = false; // a denial landing on the death frame has no arc to pulse
    return;
  }
  // Drive the firing UX from the client-primed slot (immediate), reading the
  // pool count + reload from the server-authoritative slot-aligned ammo array.
  // `ready` for the denied-fire gate is "the slot has a round" (ammo.n > 0); the
  // firing behavior keys off the fitted equipment ID (gun-family is 360° so
  // clickInArc is always true for it), never on a slot-index literal.
  const slot = g.keyboard.primedSlot;
  const a = status.ammo[slot] ?? null;
  const hasAmmo = slotHasRound(g, slot, a, aim, Math.hypot(cursor.x - pose.x, cursor.y - pose.y));
  // EFFECTIVE reload duration (per-weapon reload upgrades) from the OWN
  // loadout's slot id — a primed slot always holds a weapon (the ability path
  // never primes), so the null branch is defensive only.
  //
  // NARROWED through `ownWeaponAt` (Story 8.7, ruling 1), never cast: a primed
  // BELT slot holds a CONSUMABLE line id, which has no row in any of the six
  // EquipmentId-keyed surfaces below. It answers null here, so a primed
  // consumable reads no reload numeral (a stack never reloads). Its ARC is read
  // off the raw slot item below instead.
  const primedId = ownWeaponAt(g, slot);
  const reloadFrac = a && primedId !== null ? reloadFraction(a.reloadMsLeft, equipmentReloadMs(status.stats, primedId)) : 0;
  // THE PRIMED SLOT'S RAW CONTENT, which may be a BELT line. Story 8.13 gave
  // one consumable real geometry — the SUPERCAV TORPEDO's bow ±15° sector
  // (epic-8 amendment 74) — so the arc, the reticle and the aim preview are
  // driven from the slot item, while the ROW-keyed reads above (the reload
  // numeral) stay on `ownWeaponAt`, because a stack has no row and never
  // reloads.
  const primedItem = g.ownSlots[slot] ?? null;
  // Gate on the PREDICTED heading, the same source clickPrediction/consumePrimeOnFire
  // read — NOT the alpha-interpolated pose.heading. At a sector boundary while
  // turning the two disagree, so a render pulse could fire without the sim-tick
  // dedup marking (→ later server denial double-pulses), or vice versa.
  // The bearing arc gate (a mine is never out of arc — it rolls off the stern
  // whatever the aim, 2026-11-23). THE SAME
  // PREDICATE the sim-tick prediction uses (review patch P8), over the slot's
  // RAW content: these two must agree exactly, or the red pulse and the
  // denial-dedup marking come apart — and for a click-placed consumable they
  // came apart the same way, a predicted denial over a shot the server takes.
  const aimDist = Math.hypot(cursor.x - pose.x, cursor.y - pose.y);
  const inArc = slotAimInArc(g, slot, aim, aimDist);
  // Predicted denial (a fresh click that can't fire) OR an unmatched SERVER
  // weapon denial (Story 1.10 one-shot latch, consumed here) drives the same
  // rate-limited red pulse — the late server case replaces total silence.
  const denied = isClickDenied({ clicked, ready: hasAmmo, inArc }) || g.serverDeniedClick;
  g.serverDeniedClick = false;
  // The FRAME's timestamp, not a fresh sample: the attention seam (ownTier1)
  // reads this same pulse's liveness later in the same frame, and two
  // performance.now() calls can straddle the envelope's tail — a hold that
  // disagrees with the flash the player actually saw.
  g.deniedFlash = g.deniedPulse.update(denied, nowMs);
  // The on-water arc/marker is its OWN element (FLASH_ELEMENTS.deniedArc), never
  // pooled with the hotbar slots: one surface flashing is one element's budget.
  g.deniedDegraded = claimPulseFlash(
    g, FLASH_ELEMENTS.deniedArc, g.deniedPulse, g.deniedFlash, nowMs, g.deniedDegraded,
  );
  // ONE reach for this aim, feeding BOTH the range-clamp marker and the aim
  // preview (R2.15, amendment 114): a deck gun's clamp (cannon, machine gun,
  // flak) LIFTS to the click when the click lands inside one of our own live lit
  // zones — you may shell what your own flare is lighting — and every other id keeps its own weaponRangeU byte-for-byte. Two
  // derivations of one reach would let the marker and the burst circle disagree
  // about where the shell stops.
  const reachU = weaponReachU(status.stats, primedItem, pose, aim, aimDist, g.mapRadius, ownZones);
  // Story 11.1 (R15 / R18 / R21): AIM COLOR tints every aim surface; AIM SIZE
  // scales the reticle. (R19, F-A): the main battery's clamp marker — on the salvo center the oval is drawn at, from the
  // SAME helper (`mainBatteryAim`) and the same pose the preview reads.
  g.firing.setAimStyle(aimColorTint(settings.current.aimColor), settings.current.aimSize, mainBatteryView(g, pose, status, primedItem, aim, aimDist, ownZones));
  g.firing.update(
    pose,
    aim,
    primedItem,
    { hasAmmo, reloadFrac },
    cursor,
    g.deniedFlash,
    reachU, // gun: radar-derived clamp ring, lifted inside our own flare
    broadsideArcs(g, status), // the per-turret wedge display (Eric ruling 2026-08-27)
    status.stats.torpedoLaunchers, // Story 10.6: the torpedo wedge is the held launchers' arcs
    g.ownLaunchers.hullId, // R28: each wedge springs from its launcher's station on this hull
  );
  renderAimPreview(g, pose, aim, aimDist, status, primedItem, inArc, reachU, ownZones);
}

/** The pose the main battery's preview and clamp marker are resolved from: the
 *  render position with the PREDICTED heading (the fire gate's heading). */
function batteryPreviewPose(g: Game, pose: RenderPose): PreviewShip {
  return { x: pose.x, y: pose.y, heading: predictedHeading(g), cls: g.ownClass };
}

/** The main battery's display inputs for the firing UX (Story 11.1, R19) — null unless the battery is the primed weapon. */
function mainBatteryView(
  g: Game,
  pose: RenderPose,
  status: OwnStatus,
  primedItem: EquipmentId | null,
  aim: number,
  aimDist: number,
  ownZones: readonly OwnZone[],
): MainBatteryView | null {
  if (primedItem !== 'mainBattery') return null;
  const ship = batteryPreviewPose(g, pose);
  const b = mainBatteryAim({
    stats: status.stats,
    hullId: ship.cls,
    pose: ship,
    aim,
    aimDist,
    turrets: g.ownBattery.turrets,
    mapRadius: g.mapRadius,
    ownLitZones: ownZones,
  });
  return { clamp: batteryClampMark(b) };
}

/** The bearing half of the click gate for the primed slot: a TORPEDO asks the
 *  shared tube pick (Story 10.6, R16 — some held launcher's arc holds the aim,
 *  measured from its own station); every other weapon its `arcFor` descriptor
 *  (`clickInArc` — always true for a mine, which drops astern). */
function slotAimInArc(g: Game, slot: number, aim: number, aimDist: number): boolean {
  const id = g.ownSlots[slot] ?? null;
  if (isTorpedoItem(id)) return torpedoClickPrediction(g.ownLaunchers, true, ownBatteryPose(g), aim, aimDist).inArc;
  return clickInArc(predictedHeading(g), aim, id);
}

/** Does the primed slot have a round? The pool count off the server's ammo —
 *  except the MAIN BATTERY (Story 10.4), which is "loaded" when the shared pick
 *  would fire a PREDICTED turret for this aim (a ready turret whose arc holds
 *  it — arc-only fire, epic-10 amendment 10): the same read the sim-tick click
 *  prediction makes. A MINE (2026-11-23) has no round to drop while its stern
 *  drop point is blocked — the server refuses it `'blocked'`, so the click
 *  predicts DENIED, the reticle verdict goes dim and the selection is kept,
 *  agreeing with the preview's blocked tell (`mineDropSpot`, one read). */
function slotHasRound(g: Game, slot: number, a: WeaponAmmo | null, aim: number, aimDist: number): boolean {
  const id = g.ownSlots[slot] ?? null;
  if (id === 'mainBattery') return batteryWouldFire(g.ownBattery, ownBatteryPose(g), aim, aimDist);
  // Story 10.6 (R16): a torpedo is "loaded" exactly when the shared tube pick fires.
  if (isTorpedoItem(id)) return torpedoClickPrediction(g.ownLaunchers, true, ownBatteryPose(g), aim, aimDist).loaded;
  if (isMineEquipment(id) && ownMineDropBlocked(g)) return false;
  return !!a && a.n > 0;
}

/** Is the own stern drop point blocked right now — read off the PREDICTED pose
 *  (the one the click is applied to) through the same `mineDropSpot` the aim
 *  preview draws its blocked tell from. */
function ownMineDropBlocked(g: Game): boolean {
  const pose = ownBatteryPose(g);
  if (pose === null) return false;
  return mineDropSpot({ x: pose.x, y: pose.y, heading: pose.heading, cls: g.ownClass }, g.islands, g.mapRadius).blocked;
}

/**
 * The ordnance aim preview for this frame: the shot's OWN geometry (shared
 * sim/aim.ts, the same helpers the server fires with) one frame early. Drawn
 * off the PREDICTED pose — the same pose the fire gate reads — so the circle
 * sits where the shell will actually burst, not where the last server echo put
 * our hull. An out-of-arc / out-of-reach aim previews nothing: the denied
 * treatment is already the honest answer there.
 */
/**
 * The BROADSIDE's per-turret arc display inputs (Eric ruling 2026-08-27): the
 * hull whose muzzles the wedges spring from, plus the SPREAD rung's TWO derived
 * half-angles — straight off effectiveStats, the same numbers the aim preview
 * and the server's own fire path read. Handed on every frame regardless of the
 * primed weapon; render/firing.ts uses it only when the broadside is up.
 */
let arcsMemo: BroadsideArcs | null = null;

function broadsideArcs(g: Game, status: OwnStatus): BroadsideArcs {
  const b = status.stats.equipment.broadside;
  // ONE SLOT: these four move only on a boon grant (or a new match's hull), so
  // the frame loop hands the renderer the SAME object it had last frame rather
  // than minting one every tick. render/firing.ts memoizes the wedge geometry
  // off the same four scalars.
  const m = arcsMemo;
  if (m !== null && m.hullId === g.ownClass && m.turrets === b.turrets
    && m.traverseRad === b.traverseRad && m.mountSpreadRad === b.mountSpreadRad) return m;
  arcsMemo = {
    hullId: g.ownClass,
    turrets: b.turrets,
    traverseRad: b.traverseRad,
    mountSpreadRad: b.mountSpreadRad,
  };
  return arcsMemo;
}

function renderAimPreview(
  g: Game,
  pose: RenderPose,
  aim: number,
  aimDist: number,
  status: OwnStatus,
  primedId: EquipmentId | null,
  legal: boolean,
  gunReachU: number,
  ownZones: readonly OwnZone[],
): void {
  const model = computeAimPreview({
    id: primedId,
    ship: batteryPreviewPose(g, pose),
    aim,
    aimDist,
    stats: status.stats,
    mapRadius: g.mapRadius,
    islands: g.islands,
    legal,
    gunReachU,
    ownLitZones: ownZones, // the main battery measures its reach from the firing turret (F-A)
    turrets: g.ownBattery.turrets, // Story 10.4: the predicted turrets the next salvo picks from
    launchers: g.ownLaunchers.states, // Story 10.6: the predicted launchers the next torpedo picks from
  });
  g.aimPreview.update(model, previewTint(primedId, aimColorTint(settings.current.aimColor)), g.camera.zoom);
}

/**
 * The heading the fire-arc gate should use: the CLIENT-PREDICTED heading (the
 * same source renderFiring's `pose.heading` derives from — predictor.predicted),
 * NOT the stale server-echo `you.heading`. At click time the predicted hull has
 * already turned; gating a skillshot on the server echo would deny/consume a
 * bow-arc torpedo click the player sees as in-arc. Falls back to the server echo
 * only in raw (non-predict) debug mode or before prediction initializes.
 */
function predictedHeading(g: Game): number {
  if (g.state.mode === 'predict' && g.predictor.isInitialized) return g.predictor.predicted.heading;
  return g.state.net.you?.heading ?? 0;
}

/**
 * Client-predicted prime consumption on a fired click (Eric ruling 2026-07-21):
 * a NEW click this sim tick consumes the primed skillshot (reverts to gun) only
 * when the client predicts it FIREABLE — the slot is loaded (own ammo) AND in
 * the weapon's arc (against the PREDICTED heading). A predicted-denied click
 * (reloading / out of bow arc) KEEPS the prime; the denied pulse (renderFiring)
 * supplies the feedback. A dead / not-yet-spawned own ship never consumes the
 * prime (death resets it to gun anyway — handleSunk). Prime state is pure
 * client UX — the wire slot was already sampled at click time.
 */
/** Predicted fireability of a click on `primedSlot` this tick — the same
 *  (deliberately stale-frame) reads the denied-pulse predicate uses. */
function clickPrediction(
  g: Game,
  primedSlot: number,
  aim: number,
  aimDist: number,
): { alive: boolean; loaded: boolean; inArc: boolean } {
  const picked = pickedClickPrediction(g, primedSlot, aim, aimDist);
  if (picked !== null) return picked;
  const a = g.state.net.you?.ammo[primedSlot] ?? null;
  return {
    // Story 5.2: WIDENED through the sinking window — a click from a sinking
    // hull genuinely fires (the server's gate re-opens for it), so it must also
    // consume the prime and latch the own-fire correlation, exactly as an alive
    // click does. Left un-widened, a sinking captain's torpedo would fire while
    // the client kept the prime armed and mis-attributed the reveal.
    alive: conningNow(g) ?? false,
    // The same round read the denied pulse makes (`slotHasRound`): the pool
    // count, and for a MINE an open stern drop point (2026-11-23).
    loaded: slotHasRound(g, primedSlot, a, aim, aimDist),
    // The bearing gate, over the slot's raw content (`clickInArc`). A mine is
    // always in arc: it rolls off the stern whatever the aim (2026-11-23).
    inArc: clickInArc(predictedHeading(g), aim, g.ownSlots[primedSlot] ?? null),
  };
}

/**
 * The click verdict of the two weapons whose shot is a shared PICK over a
 * predicted mount state, or null for every other slot:
 *  - STORY 10.4: the MAIN BATTERY fires when the shared pick names a ready
 *    turret whose arc holds the aim (arc-only fire, epic-10 amendment 10) —
 *    read off the predicted turrets — and is never out of arc as a weapon;
 *  - STORY 10.6 (R16): a TORPEDO's verdict is the shared tube pick over the
 *    predicted launchers — out of every held launcher's arc is the bearing
 *    denial, an arc with no loaded tube the reload denial.
 */
function pickedClickPrediction(
  g: Game,
  primedSlot: number,
  aim: number,
  aimDist: number,
): { alive: boolean; loaded: boolean; inArc: boolean } | null {
  const id = g.ownSlots[primedSlot] ?? null;
  const alive = conningNow(g) ?? false;
  if (id === 'mainBattery') return batteryClickPrediction(g.ownBattery, alive, ownBatteryPose(g), aim, aimDist);
  if (isTorpedoItem(id)) return torpedoClickPrediction(g.ownLaunchers, alive, ownBatteryPose(g), aim, aimDist);
  return null;
}

/**
 * THE STREAM LATCH (Story 8.15; Story 10.4): a sampled input carrying
 * `sec: true` — the SECONDARIES held on the right button — stamps the
 * non-consuming stream claim, so every own `w: 'mg'` reveal inside the window
 * reads as ours (sim/ownFire.ts).
 */
function stampOwnStream(g: Game, sec: boolean): void {
  if (sec) g.ownFire.holdStream(g.clock.serverNow());
}

/**
 * THE OWN BATTERY'S GATE this tick (review gate C1) — the server's two answers:
 * the turret angles chase the aim only while AFLOAT; the secondaries run on the
 * real right-button level while the hull is afloat OR SINKING (`conningNow`,
 * the widened flag every control gate reads) AND the weapons lock is not
 * holding (`atStartLine` — the held start line, the client's mirror of the
 * server's frozen room; the same lockout `combatLocked` drops clicks on).
 */
function ownBatteryGate(g: Game): OwnBatteryGate {
  return {
    afloat: g.state.net.you?.alive === true,
    weaponsLive: conningNow(g) === true && !atStartLine(g),
  };
}

/** The pose the own battery steps from: the PREDICTED hull (the pose the
 *  outgoing input will be applied to), else the last server echo. */
function ownBatteryPose(g: Game): { x: number; y: number; heading: number } | null {
  if (g.state.mode === 'predict' && g.predictor.isInitialized) return g.predictor.predicted;
  return g.state.net.you ?? null;
}

/** A torpedo click predicted FIREABLE starts the shared pick's tube clock at
 *  the held torpedo's folded reload (Story 10.6). */
function predictOwnTorpedo(
  g: Game,
  primedSlot: number,
  p: { alive: boolean; loaded: boolean },
  aim: number,
  aimDist: number,
  seq: number,
): void {
  const id = g.ownSlots[primedSlot] ?? null;
  if (!p.alive || !p.loaded || !isTorpedoItem(id)) return;
  predictTorpedoClick(g.ownLaunchers, ownBatteryPose(g), aim, aimDist, equipmentReloadMs(g.ownStats, id), seq);
}

/**
 * Latch which weapon this click fired, for the own-fire correlation
 * (roomBindings.ownFireWeapon → OwnFireLatch.claim). Only a click the client
 * PREDICTS will fire counts: a denied press (reloading, out of arc) produces no
 * shell, so latching it would leave a stale claim for the next reveal to pick
 * up. Ability slots never reach here — the wire click is a weapon click.
 */
function latchOwnFire(g: Game, primedSlot: number, p: { alive: boolean; loaded: boolean; inArc: boolean }): void {
  // THE SLOT'S RAW CONTENT, not `ownWeaponAt` (Story 8.13): the SUPERCAV
  // TORPEDO is a BELT line that produces a real `torp` reveal, so it has to be
  // claimable like any other fish. `OwnFireLatch.claim` rejects anything that
  // is not a ballistic id, which is where a non-firing consumable stops.
  const id = g.ownSlots[primedSlot] ?? null;
  if (!p.alive || !p.loaded || !p.inArc || id === null) return;
  g.ownFire.latch(id, g.clock.serverNow());
}

/**
 * The EQUIPMENT in a slot, or null for an empty one (or an index off the
 * loadout). Every slot holds an `EquipmentId` since the kit retired (Story
 * 10.5), so this is a plain read kept as the one named seam its callers use.
 */
function ownWeaponAt(g: Game, slot: number): EquipmentId | null {
  return g.ownSlots[slot] ?? null;
}

/**
 * CLAIM the latch for an own-looking reveal: the weapon behind our most recent
 * shot, or null once it has gone stale, was already claimed, or was never set.
 * Consuming (one click is one round — see sim/ownFire.ts), so this is called
 * exactly once per reveal, and only for a reveal already on our own hull.
 */
function ownFireWeapon(g: Game): OwnFire {
  return g.ownFire.claim(g.clock.serverNow());
}

/**
 * ARM the revert for `clickSeq` — and pay it IMMEDIATELY when the mouse already
 * reports that very click released (the ordinary fast tap: pointerdown and
 * pointerup inside one 50ms tick). The release edge ran earlier in this tick,
 * before the debt existed, so this is the one place that tap can be settled.
 */
function armPrimeRevert(g: Game, clickSeq: number): void {
  g.keyboard.armReleaseRevert(clickSeq);
  if (g.mouse.releasedClickSeq === clickSeq) g.keyboard.consumeReleaseRevert(clickSeq);
}

/** The server's loaded stock for a slot (0 before the first frame). */
function serverStockOf(g: Game, slot: number): number {
  return g.state.net.you?.ammo[slot]?.n ?? 0;
}

/**
 * A new click: a predicted-FIREABLE one records its shot against the predicted
 * stock and ARMS the release revert when the PRIME | TOGGLE rule says so
 * (sim/toggleSelect.ts `recordShot` — `revertsAfterShot` over the stock before
 * this shot); a predicted-DENIED one records and arms nothing. Only ever arms;
 * the release pays.
 */
function armFireRevert(g: Game, primedSlot: number, clickSeq: number, seq: number, fireable: boolean): void {
  const r = recordShot(g.toggle, {
    fireable,
    mode: settings.current.weaponSelect,
    slot: primedSlot,
    seq,
    clickSeq,
    serverN: serverStockOf(g, primedSlot),
    ackSeq: g.state.net.ackSeq,
  });
  g.toggle = r.state;
  if (r.arm) armPrimeRevert(g, clickSeq);
}

/**
 * TOGGLE's out-of-stock backstop, run every sim tick on the release edge
 * (sim/toggleSelect.ts `toggleBackstop`): a watched slot whose PREDICTED stock
 * reads 0 arms the revert for the click that emptied it. Only ever arms.
 */
function toggleOutOfStock(g: Game): void {
  const r = toggleBackstop(g.toggle, {
    mode: settings.current.weaponSelect,
    primedSlot: g.keyboard.primedSlot,
    serverStock: (slot) => serverStockOf(g, slot),
    ackSeq: g.state.net.ackSeq,
    clickCount: g.mouse.clickCount,
    releasedClickSeq: g.mouse.releasedClickSeq,
  });
  g.toggle = r.state;
  if (r.armSeq !== null) armPrimeRevert(g, r.armSeq);
}

function consumePrimeOnFire(g: Game, primedSlot: number, aim: number, aimDist: number, wire: Pick<InputMsg, 'fireSeq' | 'seq'>): void {
  const fireSeq = wire.fireSeq;
  const clickSeq = g.mouse.clickCount;
  const newClick = clickSeq !== g.lastTickClick;
  g.lastTickClick = clickSeq;
  if (!newClick) return;
  const p = clickPrediction(g, primedSlot, aim, aimDist);
  latchOwnFire(g, primedSlot, p);
  // Story 10.4: a predicted main-battery shot starts the picked turret's reload
  // locally, tagged with this input's seq (a frame older than it keeps the
  // reload — review gate C2; the acking frame corrects it).
  if (p.alive && p.loaded && g.ownSlots[primedSlot] === 'mainBattery') {
    predictBatteryClick(g.ownBattery, ownBatteryPose(g), aim, aimDist, g.ownStats.equipment.mainBattery.reloadMs, wire.seq);
  }
  // Story 10.6: a predicted torpedo shot starts the picked tube's clock locally
  // (one click, one torpedo), tagged with this input's seq like the battery's.
  predictOwnTorpedo(g, primedSlot, p, aim, aimDist, wire.seq);
  // ARM, DON'T REVERT (Story 8.5, ruling 9 / UX-DR42). The PREDICATE still
  // decides here, at pointerdown, where the fire input and its D1 fire-time
  // stamp are built — nothing about the shot moved. What moved is the revert
  // itself, which is now owed until the button comes back up
  // (consumePrimeOnRelease below): a held trigger must keep its prime for the
  // whole hold, which is what Story 8.14's machine gun is built on. A
  // predicted-DENIED click arms nothing and keeps its prime, exactly as before.
  // WEAPON SELECT (2026-11-23): PRIME arms the revert on every fireable click;
  // TOGGLE only on the shot that empties the slot's loaded stock.
  armFireRevert(g, primedSlot, clickSeq, wire.seq, shouldConsumePrime(p.alive, primedSlot, p.loaded, p.inArc));
  // Story 1.10 exactly-one-feedback (weapon clicks): a click predicted DENIED
  // (reloading / out of the bow arc) fires its feedback NOW — the denial tone
  // here plus renderFiring's existing red pulse — and marks its
  // (slot, fireSeq) key, so the server's matching denial echo is suppressed.
  // `fireSeq` is THIS click's wire counter (the input just sampled), so the
  // key aligns exactly with the DeniedView the server would send. A click
  // predicted FIREABLE marks nothing — if the server still refuses (stale-ammo
  // race), that unmatched denial triggers the feedback late-but-explicit.
  if (p.alive && !(p.loaded && p.inArc)) {
    g.denialDedup.markPredicted(primedSlot, fireSeq);
    playDenied(g);
  }
}

/**
 * THE RELEASE EDGE (Story 8.5, UX-DR42: *"firing auto-reverts on RELEASE, never
 * on press"*). Polled once per sim tick — FIRST, before this tick's fire input
 * reads the primed slot: a hold that has ended pays whatever revert its own
 * pointerdown armed, so the weapon the next click fires is already the reverted
 * one. Run after the press edge instead (as it first shipped) and a fast
 * double-click — up(A) and down(B) inside one 50ms tick — builds B's input off
 * the still-primed weapon and fires the torpedo twice.
 *
 * The edge is the RELEASED CLICK'S SEQUENCE NUMBER, not a release count, and
 * the keyboard pays only when that seq is the one that owes the debt: a second
 * pointer's release, or a release with no shot behind it, pays nothing. A blur
 * or a pointercancel ends the hold in the adapter, so a lost pointerup cannot
 * leave a latch standing either.
 *
 * The keyboard owns the latch, not this function, so "a weapon key or a hotbar
 * click in between wins" is true by construction — both go through
 * `slotAction`, which clears it.
 */
function consumePrimeOnRelease(g: Game): void {
  const releasedSeq = g.mouse.releasedClickSeq;
  if (releasedSeq === g.lastTickRelease) return;
  g.lastTickRelease = releasedSeq;
  g.keyboard.consumeReleaseRevert(releasedSeq);
}

/**
 * A SELF-PRIVATE server denial arrived (Story 1.10 — FrameMsg.denied via
 * roomBindings). Route it through the exactly-one-feedback dedup: a predicted
 * denial already fed back suppresses this echo; an UNMATCHED denial — the
 * previously-silent cases (within-RTT double press, reload-boundary race,
 * blocked stern drop) — fires the full feedback late-but-explicit: the denial
 * tone, the denied slot's chip flash (per-slot, weapon or ability), and — for
 * a weapon slot — the arc/reticle red pulse a predicted denied click drives.
 */
function handleServerDenial(g: Game, d: DeniedView): void {
  releaseAbilityLatch(g, d);
  if (g.state.spectating) return; // no live conning UI to feed back into
  // A denial for a pre-death press is moot once sunk: renderFiring discards
  // serverDeniedClick on a dead frame, so play the whole path only while there
  // is still an arc on screen to pulse (otherwise the tone + chip latch fire
  // with no matching visual). Story 5.2 widens that to the sinking window,
  // where the arc, the reticle and the hotbar are all still rendering — and
  // where a denial (an empty pool, an out-of-arc torpedo) is now routine.
  if (conningNow(g) === false) return;
  // Story 10.5: an ABILITY denial dedupes on (act, seq) and flashes its
  // ability's square; a click denial on (slot, seq) and its slot.
  if (!g.denialDedup.serverDenied(denialSource(d), d.seq)) return; // predicted echo — already fed back
  playDenied(g);
  const ability = d.act === undefined ? null : abilityFromCode(d.act);
  if (ability !== null) {
    g.abilityDeniedPress[squareOfAbility(ability)] = true;
    return;
  }
  g.abilityDeniedPress[d.slot] = true; // per-slot chip flash (any slot as of 1.10)
  const id = g.ownSlots[d.slot] ?? null;
  // Only pulse the arc/reticle when the DENIED slot is the one currently primed
  // — renderFiring pulses whatever slot is primed at render time, so a torpedo
  // denial arriving ~RTT late (prime already consumed, reverted to gun) would
  // otherwise flash the GUN's reticle. The per-slot chip flash + tone above are
  // already slot-correct; the arc pulse is the only slot-sensitive piece.
  if (id !== null && EQUIPMENT_IS_WEAPON[id] && d.slot === g.keyboard.primedSlot) g.serverDeniedClick = true;
}

/** A server denial of a `C` / `V` press is that press's answer: open its latch
 *  (sim/abilityLatch.ts) before any feedback guard, so a denial that plays no
 *  feedback still frees the key. */
function releaseAbilityLatch(g: Game, d: DeniedView): void {
  const ability = d.act === undefined ? null : abilityFromCode(d.act);
  if (ability === null || ability === 'shift') return;
  g.abilityLatch = latchRelease(g.abilityLatch, ability);
}

/**
 * The own hull's FLASH SHELLS mark (Story 8.17; restored by Story 10.9; the
 * whiteout since Eric 2026-10-29, epic-10 amendment 5): read VERBATIM off the
 * victim-private `you.dazzledUntil` — never predicted, never interpolated. No
 * own ship (death / spectate / the pre-first-frame gap) holds no mark (0).
 */
function dazzleUntil(g: Game): number {
  return g.state.net.you?.dazzledUntil ?? 0;
}

/**
 * THE DAZZLE CHAIN (the 8.17 shape, re-cut for the whiteout, epic-10
 * amendment 5): ONE mark `(dazzledUntil, serverNow)` fanned out to every
 * client mirror of the server's truesight, every frame —
 *   • the FOG hole (`fogHoleRadiusU`), rebaked only when its QUANTIZED radius
 *     moves (Fog.setDazzle reports staleness: ~60 steps over the 8.5 s clear);
 *   • the RADAR's sight radius (`sightHoleU` — the dim mask's anchor, the
 *     cloud return gate's bubble, the hull feather's radius);
 *   • the PROJECTILE cull's ENEMY rings (the server corrects an enemy's
 *     ballistics only inside `sightOf(me, now)`, which IS the clear circle;
 *     own tracks keep the undazzled ring);
 *   • and THE WHITEOUT overlay over the whole screen (`renderWhiteout`).
 * All resolve the radius through the shared `effectiveSight(stats, until,
 * now)` — the function the server's `sightOf` calls — never a local curve.
 * The radar, the projectiles and the overlay are set UNCONDITIONALLY and
 * before the fog's changed-flag early-return: that flag guards the expensive
 * rebake and nothing else. Radar RANGE is never touched: a flash blinds, it
 * does not deafen.
 */
function updateDazzle(g: Game, now: number, pose: Point | null): void {
  const until = dazzleUntil(g);
  g.radar.setDazzle(until, now);
  g.projectiles.setDazzle(until, now);
  renderWhiteout(g, until, now, pose);
  if (!g.fog.setDazzle(until, now)) return;
  g.fog.rebake(g.stage.app.screen.width, g.stage.app.screen.height, g.camera.zoom);
}

/**
 * THE WHITEOUT's frame (ui/flashWhiteout.ts): the clear circle centred on the
 * own hull's screen position — the fog hole's own anchor rule, screen centre
 * through a forceSnap gap so one missing pose never flashes the screen clear —
 * at the camera's composed zoom. The soft edge drops at motion `off`.
 * Spectating hides it outright (renderSpectate), and so does a visible results
 * modal (gate fix F7): the results message lands one server message before
 * the first `finished` spec frame, so a render can run between the two with
 * `spectating` still false — the score screen must never sit under white.
 */
function renderWhiteout(g: Game, until: number, now: number, pose: Point | null): void {
  if (resultsVisible()) {
    g.whiteout.hide(); // never white over the score screen (gate fix F7)
    return;
  }
  const at = pose ? g.camera.worldToScreen(pose) : g.camera.screenCenter;
  const screen: WhiteoutScreen = { x: at.x, y: at.y, pxPerU: g.camera.zoom };
  g.whiteout.render(whiteoutModel(until, now, g.ownStats, screen, g.whiteout.carriedAlpha), screen, motionIntensity(settings.current.motion) > 0);
}

/**
 * THIS FRAME'S HULL FEATHER (this cycle) — the spatial alpha multiplier a
 * contact hull wears, now that hulls render ABOVE the fog composite and no longer
 * inherit its feathered sight hole (render/stage.ts).
 *
 * IT IS THE FOG'S OWN GEOMETRY, READ OFF THE FOG'S OWN NUMBERS. The radius is
 * `radar.sightHoleU` — i.e. `fogHoleRadiusU`, the very radius the hole is baked
 * at and the same one the server's `sightOf` gates contacts with — so a sight
 * change (a boon) moves the hull feather on the same frame it moves the fog. And an
 * owned star-shell zone is EXEMPT for exactly the reason it punches a fog hole
 * (`ownZoneFogHoles`, one line down): the server grants truesight parity inside
 * it, so a hull revealed there is fully seen and must draw fully — feathering it
 * against a bubble it is nowhere near would dim the whole point of the flare.
 * The zone's own dying fade scales its radius, the same closing circle the fog
 * hole uses.
 *
 * With no own pose (the forceSnap gap) there is no observer to feather against,
 * so hulls draw at full strength — the direction every unwired path here fails.
 */
function hullSoftnessFor(g: Game, pose: Point | null, zones: readonly OwnZone[], now: number): HullSoftness {
  if (!pose) return NO_SOFTENING;
  const sightU = g.radar.sightHoleU;
  return (x, y) => {
    for (const z of zones) {
      const r = z.r * litZoneFade(z.until - now);
      if ((x - z.x) ** 2 + (y - z.y) ** 2 <= r * r) return 1;
    }
    // Retired by epic-9 amendment 212 (cycle 203): this is 1 everywhere — a
    // delivered hull draws at full alpha; only the 150 ms sight fade removes it.
    return hullSightSoftness(Math.hypot(x - pose.x, y - pose.y), sightU);
  };
}

/** SCREEN-space fog holes for the own ACTIVE lit zones — center via the camera,
 *  radius = world radius × zoom × the zone's fade (a closing hole as it dies).
 *  Only owned zones reach here; enemy zones never clear the own fog. */
function ownZoneFogHoles(g: Game, zones: readonly OwnZone[], now: number): FogHole[] {
  return zones.map((z) => {
    const s = g.camera.worldToScreen({ x: z.x, y: z.y });
    return { sx: s.x, sy: s.y, sr: z.r * g.camera.zoom * litZoneFade(z.until - now) };
  });
}

/**
 * The zone plane's per-frame inputs (Story 3.2). Beyond the derived ring view it
 * carries the CAMERA ZOOM + CENTER (the strokes are screen-locked and the storm
 * fill must cover the screen from the ring's center, so both are part of the
 * drawn geometry), the MAP EXTENT (the fill's floor), and the TIER-1 attention
 * state (the vignette holds at its lit keyframe while a threat channel owns the
 * eye). `nowMs` is deliberately the monotonic clock, not the server estimate: it
 * drives the reveal one-shot's 80ms envelope and the vignette's hold easing,
 * which a clock resync must never stretch or rewind. It is also THE ONE frame
 * timestamp (sampled once in makeCallbacks' render callback) — re-sampling
 * performance.now() here would let the vignette's hold disagree by a frame with
 * the denied pulse that caused it.
 */
function updateZone(
  g: Game,
  zv: ZoneView,
  inStorm: boolean,
  tier1: boolean,
  now: number,
  nowMs: number,
): void {
  g.zone.update({
    cur: zv.cur,
    next: zv.next,
    state: zv.state,
    inStorm,
    tier1,
    nowSec: now / 1000,
    nowMs,
    zoom: g.camera.zoom,
    // The camera's world center: the storm fill is drawn about the RING's
    // center, so the disc's outer radius has to reach whatever the camera has
    // wandered to (spectate free-pan is unclamped).
    camX: g.camera.center.x,
    camY: g.camera.center.y,
    mapRadius: g.mapRadius,
    screenW: g.stage.app.screen.width,
    screenH: g.stage.app.screen.height,
    // The reveal beat's 80ms one-shot claims FLASH_ELEMENTS.zoneReveal against
    // the aggregate budget (Story 4.8). It fires once per ring identity behind a
    // 300ms floor, so this can never realistically bind — it is the guarantee
    // stated in code, not a filter the channel needs.
    flash: g.flashBudget,
  });
}

/**
 * THE BAND STINGS (Story 4.7): the own hull crossing `CONFIG.damageBands`
 * downward — 50% and 25% — gets a one-shot alarm. The fraction and the cue id
 * are both decided by the pure helpers in audio/hpSting.ts (`ownHpFrac`,
 * `hpStingCue`, themselves built on `hpBandEdge` in audio/tones.ts, which owns
 * the downward-only / re-arming / worse-one-only rules and reads the
 * thresholds straight out of shared CONFIG) — extracted there so the wiring
 * itself is covered by a test, not just the edge math (amendment 60).
 *
 * IT LIVES IN main.ts AND NOWHERE ELSE because this is the only place that holds
 * BOTH numbers: net/roomBindings.ts sees `you.hp` but has no `maxHp` seam —
 * `maxHp` is an effectiveStats() output, swapped wholesale whenever a boon
 * lands. The shape is the `stormEnterEdge` idiom two lines up: previous value on
 * `g`, edge function, cue.
 *
 * NO PAN AND NO GAIN, deliberately (amendment 55, the foghorn's own honk): these
 * are SELF cues, and a bearing to yourself is meaningless. Only the world cues
 * in net/roomBindings.ts are ever placed.
 *
 * The sting is also wounded smoke's voice — the smoke tiers and the rail bands
 * are the SAME two thresholds, so the moment a band is crossed IS the moment
 * your plume starts (spec design note; amendment 49's parked question, answered
 * without inventing a continuous-audio class).
 *
 * IT IS FLOORED like every world cue (review gate): an edge is not a bound while
 * a repair and incoming fire trade a hull back and forth across a
 * threshold. `nowMs` is the frame's ONE timestamp, the same instant every other
 * cue in this frame is measured against. The remembered fraction is stored
 * whether or not the cue was voiced — a refused sting is silent, never deferred
 * (audio/hpSting.ts spells out why, and what the owner still has to rule on).
 */
function playHpSting(g: Game, status: OwnStatus, nowMs: number): void {
  const frac = ownHpFrac(status);
  const cue = hpStingCueAt(g.wasHpFrac, frac, nowMs, g.hpStingFloor);
  // Story 10.13: the KLAXON (Eric's pick) sounds the edge — one blast under
  // half, three under a quarter (audio/klaxon.ts); the stings are its fallback.
  if (cue) g.engineMix.klaxonEdge(cue === 'hpCritical' ? 'critical' : 'hurt');
  g.wasHpFrac = frac;
}

/**
 * ANY denied-fire pulse is live this frame — the on-water arc pulse OR any of
 * the per-slot hotbar pulses.
 *
 * The tier table says *"denied pulses"*, PLURAL, and until Story 4.8 only the
 * on-water one reached the seam: an ability denied on a hotbar slot flashed a
 * threat-register mark while the storm vignette and the ring segment carried on
 * breathing underneath it. The OR happens HERE because `Tier1Input.deniedLive`
 * is one boolean by design — the tier question is "is a threat channel
 * animating", never "which one".
 *
 * Every read is `liveAt`, the READ-ONLY liveness: asking must not be able to
 * trigger or extend a pulse, which is exactly why that method exists.
 */
function anyDeniedLive(g: Game, nowMs: number): boolean {
  if (g.deniedPulse.liveAt(nowMs)) return true;
  return g.abilityPulse.some((p) => p.liveAt(nowMs));
}

/** Tier-1 (THREAT) channels as this story knows them (amendments 16 + 239): the
 *  HP rail's CRIMSON-band pulse and any live denied-fire pulse.
 *  render/attention.ts owns the composition; this only resolves the own-ship
 *  inputs. `nowMs` is the frame's ONE timestamp — the same instant renderFiring
 *  drove the denied pulses with, so the hold can never read a pulse the visible
 *  flash has already ended (or miss one it just started).
 *
 *  NULL IS NOT ZERO: with no hull (no maxHp — spectate, the respawn gap) the HP
 *  input is `null`, never 0, or a missing hull would pin every Tier-2 channel
 *  lit and freeze the Tier-3 chip for the rest of the match. The fraction itself
 *  comes from the hull gauge's own `hullFraction`, so the seam and the band the
 *  player sees are the same number. */
function ownTier1(g: Game, status: OwnStatus, nowMs: number): boolean {
  const maxHp = status.stats.maxHp;
  return tier1Active({
    hpFrac: maxHp > 0 ? hullFraction(status.hp, maxHp) : null,
    deniedLive: anyDeniedLive(g, nowMs),
  });
}

/** This frame's whole attention state (render/attention.ts's tier table). */
interface AttentionFrame {
  /** A THREAT channel is animating — both Tier-2 channels hold at their lit
   *  keyframe while it is. */
  tier1: boolean;
  /** A MATCH channel is animating (in-storm vignette / final-10s ring). */
  tier2: boolean;
  /** Tier 3 (the XP bank chip) freezes at its DIM keyframe — under Tier 2 ALONE
   *  as well as under Tier 1 (amendment 243's literal reading of the table). */
  freeze: boolean;
}

/**
 * THE frame's tier read, taken ONCE and shared by every consumer.
 *
 * It must be taken AFTER renderFiring has driven the denied pulses (see
 * renderOwn): a read taken before them would miss a pulse born this frame and
 * lie to both Tier-2 channels for a frame. `ringUrgent` comes off the chrome
 * bar's own readout rather than a second countdown derivation, so the segment
 * that pulses and the tier that says a match channel is animating can never
 * disagree.
 */
function frameAttention(g: Game, status: OwnStatus, inStorm: boolean, ringUrgent: boolean, nowMs: number): AttentionFrame {
  const tier1 = ownTier1(g, status, nowMs);
  const tier2 = tier2Active({ inStorm, ringUrgent });
  return { tier1, tier2, freeze: freezeAtDimKeyframe(tier1, tier2) };
}

function renderAlive(
  g: Game,
  alpha: number,
  frameDt: number,
  now: number,
  nowMs: number,
  zv: ZoneView,
  mu: MatchUx,
): void {
  feedCameraRing(g, zv); // before renderOwn's camera.update: the slide aims at this ring
  const pose = ownPose(g, alpha, frameDt);
  const status = ownStatus(g);
  // Own ACTIVE star-shell zones (net → state → render): keep beyond-sight shells
  // revealed by our flare (projectiles) and clear our own fog over them (fog).
  const ownZones = ownActiveZones(g.state.net.litZones, g.state.net.sessionId, now);
  const inStorm = !!pose && zv.state !== 'idle' && isOutside(pose, zv.cur.cx, zv.cur.cy, zv.cur.r);
  // Story 10.13: the one-shot storm warning is retired (Eric: a CONTINUOUS storm
  // bed instead); `wasInStorm` now feeds the bed (updateShipAudio, next frame).
  g.wasInStorm = inStorm;
  // The 50%/25% band alarms (Story 4.7) — same edge idiom. The two HP-driven
  // channels here are deliberately NOT symmetric through the sinking window
  // (Story 5.2), and the difference is not a choice — it falls out of what each
  // one reads:
  //   • THE STING IS SILENT for the whole window, because `ownHpFrac` returns
  //     NULL unless `status.alive`, and `alive` is false from sink-entry
  //     (amendment 11). It cannot even fire on the KILLING BLOW: that frame is
  //     already the first `alive: false` one, so the fraction is null before any
  //     band could be crossed, and `hpBandEdge` reports nothing against a null.
  //     (An earlier version of this comment ledgered a sting alongside the
  //     `sink` tone as an accepted consequence. It cannot happen — corrected at
  //     the review gate.)
  //   • THE TIER-1 LOW-RAIL PULSE DOES run, for the whole five seconds, holding
  //     both Tier-2 channels at their lit keyframe — `ownTier1` reads
  //     `status.hp` against `maxHp` with no `alive` gate at all, so a hull at 0
  //     reads as mortally damaged, which is the honest read and not a bug.
  // Both stop at founder, where renderSpectate resets the edge to null.
  playHpSting(g, status, nowMs);
  // THE frame's Tier-1 read comes back OUT of renderOwn: it is taken there,
  // after renderFiring has driven the denied pulse, and both Tier-2 consumers
  // (the chrome bar's amber ring segment and the storm vignette below) share
  // that one value. The payload is built with a provisional `false`, which
  // renderOwn overwrites with the real read before the HUD draws it.
  let tier1: boolean;
  if (pose) tier1 = renderOwn(g, pose, status, inStorm, chromeBarView(g, zv, now, false), mu, ownZones, frameDt, now, nowMs);
  else {
    // No own frame this tick (forceSnap gap): nothing drove the denied pulse, so
    // the vignette reads the Tier-1 state directly.
    tier1 = ownTier1(g, status, nowMs);
    g.ownView.gfx.visible = false; // forceSnap gap (respawn/P-toggle): no stale-pose flicker
    g.nameplates.hide(g.state.net.sessionId); // plate follows the hull's visibility
    g.mouse.consumePanDrag(); // no camera pan this gap: the drag's delta is discarded, not banked
    // No frame renders here — the bar must not linger, nor route clicks. This
    // gap is TRANSIENT (the pose returns next frame), so the XP chip's breathing
    // state survives it: a full hide() would reset it and re-arm a decayed
    // chip's 10s window off a gap the player never saw (see hideTransient).
    hideConsolesTransient(g);
  }
  updateZone(g, zv, inStorm, tier1, now, nowMs);
  updateContactFx(g, pose, nowMs);
  // AHEAD OF THE RADAR AND THE PROJECTILES ON PURPOSE (FLASH SHELLS, restored
  // by Story 10.9): the fog hole, the radar's sight radius and the enemy
  // projectile cull rings are one dazzle-scaled radius, and both read it
  // during their render — a flip adopted after them would leave them one frame
  // behind the fog and the server. Camera zoom (which the fog rebake reads)
  // was updated in renderOwn.
  updateDazzle(g, now, pose);
  // Own pose feeds the projectile cull; own active zones keep a shell revealed
  // by our flare from being culled (exactly-once — Story 1.7).
  g.projectiles.render(now, pose ?? undefined, ownZones);
  // The contact store is NOT a radar source (epic-9 amendment 210): every hull
  // return, inside the sight bubble or beyond it, arrives as a wire blip, so
  // the scope is handed no contacts at all.
  // The third argument is the camera's world rect (amendment 96): the heatmap
  // buffer is sized and centred on WHAT IS ON SCREEN, so a paint can never be
  // clipped by a ring-sized box around the ship. It reaches the buffer extent
  // and nothing else — no paint is created, retired or culled by it — which is
  // what makes a paint recorded while zoomed in appear when you zoom out.
  // The fourth is the screen's world rect (the masked pass's clip). There is no
  // zone argument any more. It used to be the live zone view, which
  // the radar read to paint the storm's closing wall as a volume return; cycle 72
  // deleted that material on Eric's ruling (*"I don't want the storm ring
  // highlighted by radar anymore"*). The storm is still fully legible on the water
  // — updateZone below draws the solid live edge, the dashed telegraph and the
  // storm-side fill — it simply stops returning an echo.
  // THE SCOPE IS OFF AT THE START LINE (Story 6.1, amendment 8: *"radar off"*),
  // and it is turned off by passing NO OBSERVER — the exact call the spectate
  // path already makes. One argument does all of it: the sweep wedge and the
  // range rings hide, the beam march never runs and no parked wire paint
  // resolves (so no paint is ever created), and the heat surface is hidden AND
  // blanked. An OFF scope, not an empty one — no wedge sweeping a clear screen.
  //
  // TRUESIGHT IS UNTOUCHED. "Radar off" is the radar SENSOR, not blindness: the
  // fog hole, the contacts inside it and their nameplates all render exactly as
  // they do live, so a neighbour on the start line is still visible.
  //
  // Resuming is clean for free — `updateSweep` drops `sliceFrom` whenever the
  // sweep is hidden, so the first live frame marches from the current bearing
  // instead of replaying a whole revolution of crossings at once.
  if (atStartLine(g)) g.radar.render(null, now, null);
  else g.radar.render(pose, now, g.camera.worldView, g.camera.screenWorldRect);
  renderRadarDisplay(g, pose);
  // Wounded smoke ages on the SERVER clock, so it is driven here rather than
  // inside renderOwn: a forceSnap gap (respawn / P-toggle) leaves us with no
  // own pose for a frame, and a plume that stopped drifting whenever our own
  // hull blinked would stutter for a reason the player cannot see. Nothing
  // about it depends on the own ship — your own plume rides the same anonymous
  // row as everyone else's (amendment 46).
  g.smoke.render(now);
  g.fire.render(now); // flames age on the same server clock (cycle 162)
  // The chevron ray originates at the own hull's screen position — same rule
  // as the fog hole just below: in a panned or slid view the screen centre is
  // NOT where the hull sits (review fix). An off-screen hull (Story 11.8's free
  // camera) is clamped onto the screen first, so every bearing still reaches
  // the edge on its own side instead of collapsing to the centre.
  const foghornOrigin = pose ? clampToChevronBox(g, g.camera.worldToScreen(pose)) : g.camera.screenCenter;
  renderFoghorn(g, now, foghornOrigin);
  // ALERTS (Story 9.11): the mines advance the ONE shared alert clock first, so
  // every enemy mine and every other captain's zone below breathes on the same
  // phase (render/alertBlend.ts). Then fade each lit-zone glow by its
  // timestamp expiry, the PHOSPHOR burning zones too (white fire, flickering),
  // each zone tinted own white / another's by that clock.
  g.mines.render(now / 1000);
  g.litZones.render(now, now / 1000);
  g.burnZones.render(now, now / 1000);
  g.foulZones.render(now, now / 1000); // ...and the weed sways (motion-gated)
  // spray + fade each countermeasure cloud to its server-clock age (the radar
  // marched it above, through setCloudSource, as one more return source) —
  // seen by eye only inside the flash-rung halo centred on the own hull (session 5)
  g.countermeasure.render(now, pose, g.camera.screenWorldRect); // mask pass clipped to the screen
  // the rain: the density raster refreshed on its cadence from this frame's
  // storm eye, the wisps scrolled (motion-gated); seen by eye only inside the same halo
  updateAliveFogField(g, frameDt, now, pose); // no pose yet → nothing drawn
  // The fog hole tracks the own ship's screen position (post camera update).
  const hole = pose ? g.camera.worldToScreen(pose) : g.camera.screenCenter;
  g.fog.update(hole.x, hole.y);
  g.fog.updateHoles(ownZoneFogHoles(g, ownZones, now)); // clear fog over owned lit zones
  // ...and everything that renders ABOVE that fog carries its feather itself:
  // the hull and — since this cycle's lift — its NAMEPLATE.
  // Built from the SAME pose, the same effective sight radius and the same owned
  // zones the two lines above use, so the surfaces cannot disagree about where
  // the bubble ends.
  g.hullSoftness = hullSoftnessFor(g, pose, ownZones, now);
  g.rainEye = rainEyeFor(g, pose, now, ownZones);
  g.drops.render(g.rainEye, frameDt * 1000); // crates fade like hulls, through the same eye (epic-12 amendment 10)
}

/** The alive rain raster: about the own hull, or the screen once it is panned
 *  off (the off-screen test reads the shake-free rect — Story 11.8 review). */
function updateAliveFogField(g: Game, frameDt: number, now: number, pose: RenderPose | null): void {
  const motionOn = motionIntensity(settings.current.motion) > 0;
  g.fogField.update(frameDt * 1000, now, motionOn, pose, g.camera.screenWorldRect, 'alive', g.camera.steadyWorldRect);
}

/**
 * The own hull through this frame's rain, smoke and distance haze (Story 11.6),
 * or null with no pose. The haze rides the own EFFECTIVE reaches — the shared
 * whiteout-scaled `effectiveSight` / `effectiveHullSight`, the functions the
 * server's eye gates call (Eric 2026-11-15: crisp to sight, gone at hull
 * sight). `lit` = the own live star-shell zones: a hull inside one is lit from
 * above (the server's `ownZoneCovers`) and gets no eye.
 */
function rainEyeFor(g: Game, pose: Point | null, now: number, lit: readonly OwnZone[]): RainEye | null {
  if (!pose) return null;
  const frame = g.fogField.frameAt(now);
  const smoke = smokeDiscsInto(g.state.net.clouds ?? [], now, g.smokeDiscPool, g.smokeDiscs);
  const until = dazzleUntil(g);
  const sightU = effectiveSight(g.ownStats, until, now);
  const hullSightU = effectiveHullSight(g.ownStats, until, now);
  return { frame, smoke, lit, sightU, hullSightU, x: pose.x, y: pose.y };
}

/** The radar's eye-reach fan reads the SAME held clouds `rainEyeFor` does (Story 11.6), into its own scratch. */
function armSmokeReach(g: Game): void {
  const pool: SmokeDiscSlot[] = [];
  const out: SmokeDiscSlot[] = [];
  g.fogField.setSmokeSource((tMs) => smokeDiscsInto(g.state.net.clouds ?? [], tMs, pool, out));
}

// --- spectate rendering ----------------------------------------------------------

/**
 * One-time visual switch into spectate — and, since Story 5.3, THE OMNISCIENT
 * REVEAL ITSELF. The fog comes off, the sweep and blips go, the combat surfaces
 * die with the hull, and the camera pulls back to frame the whole ocean.
 *
 * THE FOG IS HIDDEN, NEVER FADED (amendment 24's `Never` clause) — and the
 * CONCLUSION outlived its original premise, so the premise is restated rather
 * than left to rot. It used to be an asymmetry argument: `plateRoot` sat BELOW
 * `fogSprite` while hulls sat above it in `chartRoot`, so a fade would have
 * dimmed every nameplate on the water while leaving the hulls they label at full
 * brightness. That asymmetry is GONE — the nameplate container is now the
 * `plate` CHART layer, seated between `ship` and `aim` this cycle (Eric: a name
 * is *"never obscured by terrain"*), so plates and hulls are both above
 * `fogSprite`. A fade is still wrong, for the simpler reason: the reveal's
 * whole job is to take the fog OFF, and a half-transparent composite would leave
 * a uniform grey wash over the revealed ocean the modal is read against. Only a
 * hide takes the composite off screen in one step.
 *
 * YOUR OWN WRECK STAYS ON SCREEN — BUT ONLY IF YOU ACTUALLY SANK. It used to be
 * hidden here unconditionally, which was defensible when the reveal was a
 * curtain nobody saw through; mockup F2/F3 draw the wreck marking the water
 * where you went down, with your callsign on it, and under amendment 24 the
 * reveal is the backdrop the results modal sits over. `net.you` is never
 * cleared on death, so the last pose is still in hand, and the wreck's LOOK is
 * already right: amendment 21's settle holds it at `ownSettleMax` with readable
 * colour rather than completing to the black-silhouette wreck tint.
 *
 * THE WINNER IS THE CASE THAT MAKES THIS CONDITIONAL (review finding). Everyone
 * spectates at `phase === 'finished'`, the winner included — and an AFLOAT hull
 * reaches its own client as an ordinary spectator CONTACT (`signals.ts`'s
 * spectator branch precedes the self-exclusion). So a winner who kept `ownView`
 * visible would render TWO copies of their own ship: the frozen predicted one
 * and the live interpolated one, visibly diverging for the whole results
 * period. Only a hull that is genuinely gone is absent from the contact set and
 * therefore needs drawing itself. `=== false` rather than `!alive` on purpose:
 * a missing `you` must read as afloat here, never as a wreck (main.ts's
 * standing `alive ?? true` trap).
 */
function enterSpectateVisuals(g: Game): void {
  if (g.spectate.visualsSet) return;
  g.spectate.visualsSet = true;
  const wrecked = g.state.net.you?.alive === false;
  g.fog.setVisible(false);
  g.radar.clearBlips();
  if (!wrecked) {
    g.ownView.gfx.visible = false;
    g.nameplates.hide(g.state.net.sessionId);
  } else {
    // ONE DATUM, TWO CONSUMERS (epic-7 amendment 29). The hull was left wherever
    // PREDICTION last put it while its nameplate is placed from `ownWreckPose`
    // (the last SERVER pose) every frame below — so plate and hull could sit a
    // whole prediction error apart, and the reveal's pull-back makes any such
    // gap read as a label floating off its mark. Seated ONCE at the
    // authoritative pose: a wreck does not move, so re-placing it per frame
    // would be pure cost on a render leg epic-7 amendment 4 already records as
    // BREACHING (11.8 ms vs 10 ms).
    // AND IT MUST BE MADE VISIBLE, not merely left visible (review finding).
    // `renderOwn` is the ONLY place that sets this true, and `renderAlive`'s
    // null-own-pose branch sets it FALSE — reachable on the very last frames
    // before the handover (a reconnect force-snaps the predictor and drains
    // `ownBuffer`; the `P` toggle does the same). Spectator frames carry no
    // `you`, so the pose never returns and this one-shot never runs again:
    // without this line the wreck is simply absent for the whole reveal while
    // `updateOwnPlate` keeps re-showing its callsign over open water — the exact
    // failure the seating below exists to prevent.
    g.ownView.gfx.visible = true;
    const pose = ownWreckPose(g);
    if (pose) g.ownView.update(pose.x, pose.y, pose.heading);
  }
  g.firing.hide();
  g.aimPreview.hide(); // nothing is aimed from a sunk hull
  hideConsoles(g); // both consoles die with the hull at FOUNDER
  g.offerGroup.hide(); // the offer group never lingers into spectate
  // Hand the zoom to the spectate factor: the alive user zoom resets to the
  // base framing so the spectate wheel path behaves exactly as it always has.
  // Any debounced zoom re-bake still in flight dies with it (fog is off here).
  g.camera.resetUserZoom();
  g.camera.home(); // Story 11.8: spectate starts on the watched ship (FOLLOW)
  g.mouse.cancelPanDrag(); // ...with no alive-phase drag carried across
  g.camera.setSpectating(true); // ...and slides on the spectate ring waypoint
  cancelZoomFogRebake(g);
  // THE REVEAL FRAMING (Story 5.3, amendment 25). Ordered AFTER resetUserZoom
  // deliberately: that call clears the alive user zoom and must not cancel the
  // reveal target set here. The framing is derived from the live map radius and
  // radar range, never a literal, so Story 6.2's roster-dynamic map sizing moves
  // it automatically. It is exempt from the spectate clamp; the first manual
  // wheel or pan releases it back to the clamped path (since Eric's 2026-10-14
  // ruling the alive range: close framing in, the whole-map fit out, amendment 142).
  g.camera.beginReveal(g.mapRadius, CLIENT_CONFIG.reveal.mapFitMargin, CLIENT_CONFIG.reveal.zoomRate);
  // Drop any WASD held at the moment of death so updateSpectateCamera sees a
  // clean edge — otherwise steering into your own death instantly (and
  // permanently) engages free-pan, skipping the follow-your-killer default.
  g.keyboard.clearKeys();
  // Clear the engine order too: entering spectate is a hard boundary, and the
  // order must not survive into the next life (respawn re-rings from STOP).
  g.keyboard.resetThrottle();
  // Same for any queued ability press (FINDING A) — dropped so a press mashed at
  // the moment of death can't fire on respawn (respawn's resetThrottle also
  // clears, this is the belt-and-braces at spectate entry).
  g.keyboard.clearActivations();
  // Reset the denial dedup with the queue drop (Story 1.10): a dropped press
  // must not leave a marked (slot, seq) the next life's press can reuse.
  g.denialDedup.clear();
  g.abilityLatch = OPEN_LATCHES;
}

/**
 * THE SPECTATE CAMERA (Story 11.8 — the alive model): FOLLOW the watched ship
 * (your killer while afloat, else any hull; with nobody to watch the anchor
 * holds) until the player pans — WASD (the shipped spectate pan), the arrows or
 * the middle drag — which is PANNED; Space returns to the watched ship.
 *
 * THE REVEAL NEEDS NO CENTRE OF ITS OWN any more (Story 5.3, amendment 25):
 * it animates the zoom out to the whole-board fit, and the strategic slide
 * (render/cameraSlide.ts) puts the drawn centre on the board centre at that
 * span whatever the anchor is, gliding there as the zoom eases — at `motion:
 * off` the zoom snaps and the centre with it (amendment 26). Any pan or wheel
 * releases the reveal, exactly as before.
 */
function updateSpectateCamera(g: Game, frameDt: number, now: number): void {
  driveCameraPan(g, frameDt, true);
  const target = pickSpectateTarget(g.state.killerId, [...g.contacts.ids()]);
  const pose = target ? g.contacts.get(target)?.sampleAt(now - CLIENT_CONFIG.net.interpDelayMs) : null;
  // A switch of watched hull glides; a missing sample holds (Story 11.8 review).
  followSpectateTarget(g.camera, g.spectate.follow, target, pose ?? null, frameDt);
}

/**
 * THE CAMERA PAN (Story 11.8, Eric 2026-11-15), once per frame before the
 * camera update: the middle drag's screen delta (1:1 under the cursor) and the
 * held pan keys at spectate's shipped screen-constant rate (`spectatePan` over
 * the composed zoom factor). The arrows pan in both phases; `wasd` adds the
 * spectate WASD pan (alive, WASD steers). Either enters PANNED (camera.pan).
 */
function driveCameraPan(g: Game, frameDt: number, wasd: boolean): void {
  const drag = g.mouse.consumePanDrag();
  if (drag.x !== 0 || drag.y !== 0) g.camera.panScreen(drag.x, drag.y);
  const axes = panKeyAxes(g, wasd);
  if (!shouldEngageFreePan(axes)) return;
  const d = spectatePan(axes, frameDt, g.camera.composedFactor);
  g.camera.pan(d.dx, d.dy);
}

/** The held pan-key axes: the arrows, plus WASD while spectating, each axis
 *  clamped to [-1, 1] (W and ↑ together pan at one speed). */
function panKeyAxes(g: Game, wasd: boolean): Axes {
  const a = g.keyboard.arrowPanAxes();
  if (!wasd) return a;
  const w = g.keyboard.panAxes();
  return { throttle: unitClamp(a.throttle + w.throttle), rudder: unitClamp(a.rudder + w.rudder) };
}

/** `v` clamped to [-1, 1]. */
function unitClamp(v: number): number {
  return Math.max(-1, Math.min(1, v));
}

/**
 * THE OWN WRECK FINISHES GOING DOWN (Eric ruling 2026-08-20, epic-7 amendment
 * 29). `renderOwn` owns the only other `setSink` call in the client and it
 * stops running at founder, so before this the sprite froze at exactly the
 * `ownSettleMax` cap — a nearly full-hue hull parked motionless on the water
 * for the whole spectate/results period. `render/sinkSettle.ts`'s
 * `spectateSettle` walks it from that cap to `setSink(1)`, the one wreck look
 * every enemy hull already gets; nothing here invents a second treatment.
 *
 * IT LATCHES, and the latch is a budget requirement rather than tidiness: epic-7
 * amendment 4 records the omniscient reveal already BREACHING its render leg at
 * 11.8 ms against 10 ms, so no unbounded per-frame work may be added to it. Once
 * the ramp reaches 1 the sprite is at its terminal look and `setSink` is never
 * called again.
 *
 * THE LATCH IS NEVER RESET, and that is stated plainly because the tidy-sounding
 * version of this sentence would be false: `sinkSettled` is INITIALISED in the
 * per-join `Game` literal and only ever written true, exactly like its neighbour
 * `visualsSet`, which no code resets either. It survives a requeue because
 * `requeue` rebuilds `Game` wholesale, and it is never wrong within one join
 * because `state.spectating` is itself a one-way latch — there is no second life
 * after a sinking. If `spectating` ever becomes resettable, BOTH flags go stale
 * together and this is the comment that says so.
 *
 * `now` is the FRAME's timestamp, passed in rather than re-sampled: the render
 * loop samples `g.clock.serverNow()` exactly once per frame precisely so a
 * driver and its readers cannot straddle a clock correction.
 */
function driveOwnWreckSettle(g: Game, now: number): void {
  if (g.spectate.sinkSettled) return;
  const s = spectateSettle(g.state.net.you, now);
  g.ownView.setSink(s);
  if (s >= 1) g.spectate.sinkSettled = true;
}

function renderSpectate(g: Game, frameDt: number, now: number, nowMs: number, zv: ZoneView, mu: MatchUx): void {
  enterSpectateVisuals(g); // idempotent belt-and-braces with onSpectate
  g.whiteout.hide(); // a spectator has no hull to be flashed (epic-10 amendment 5)
  // A spectator has no hull and no bubble, and the fog overlay is off entirely
  // here — so there is no feather to mirror and every hull (and every plate that
  // now rides the same product) draws at full strength, exactly as it did before
  // either moved above the fog.
  g.hullSoftness = NO_SOFTENING;
  // ...and no observer to see through the rain from: a spectator's frames are
  // unfogged and the reveal follows no captain, so no hull dissolves (Story 11.6).
  g.rainEye = null;
  // No hull, so no band edge exists to be crossed (Story 4.7): dropping the
  // remembered fraction to null keeps a death from reading as a crossing into
  // critical, and re-arms both stings for the next life for free.
  g.wasHpFrac = null;
  feedCameraRing(g, zv); // the spectate waypoint is the live ring fit (amendment 142)
  updateSpectateCamera(g, frameDt, now);
  // THE REVEAL'S PULL-BACK (Story 5.3, amendments 25/26). Driven after the
  // spectate camera so a manual pan in the same frame releases the target
  // before it eases. The motion INTENSITY is passed in rather than read inside
  // camera.ts, which stays pure math: `full` travels, `reduced` halves the
  // duration, `off` arrives on this frame at the identical framing.
  g.camera.tickZoom(frameDt * 1000, motionIntensity(settings.current.motion));
  // THE WRECK'S PLATE MUST BE RE-PROJECTED EVERY FRAME (review finding).
  // Nameplates are SCREEN-space (the `plate` layer is seated in the chart stack
  // but has the chart transform inverted off it by applyCamera), and the own
  // plate is placed only by updateOwnPlate inside renderOwn — which does not
  // run here. The wreck's HULL is world-space and stays put on its own, but a
  // plate left unplaced would freeze at the pixels it occupied on the last alive
  // frame and then drift free of the wreck as the reveal zooms out and the
  // camera eases away — a callsign floating over open water. Placed AFTER the
  // camera work, exactly as renderOwn orders it, so the projection matches.
  const wreck = ownWreckPose(g);
  if (wreck) {
    updateOwnPlate(g, wreck);
    driveOwnWreckSettle(g, now);
  }
  // A spectator is never IN the storm and owns no Tier-1 channel (no hull, no
  // fire control) — the plane renders, the vignette does not.
  updateZone(g, zv, false, false, now, nowMs);
  g.projectiles.render(now); // no sight cull: spec frames are unfogged
  // A SPECTATOR HAS NO HULL BUT SEES EVERY OTHER ONE, and spec frames are
  // unfogged — so the water keeps working exactly as it does alive (amendment
  // 199 is about visible hulls, and from here they all are).
  g.effects.update(frameDt, now, wakeHulls(g, null, now));
  // Hides the sweep + rings. The zone view rides along for consistency with the
  // alive path, and paints nothing either way: with no own pose there is no
  // observer to freeze a paint against, so no source opens (Story 4.10).
  g.radar.render(null, now, null);
  renderRadarDisplay(g, null);
  g.smoke.render(now); // a spectator receives every `sm` pulse — the plumes keep drifting
  g.fire.render(now); // ...and the flames on every tier-2 one
  // Spectator origin is the camera centre — honkBearing (roomBindings.ts)
  // derives the spectator bearing from the camera centre too, so origin and
  // bearing must agree (review fix).
  renderFoghorn(g, now, g.camera.screenCenter); // ...and every `fh`, on the omniscient position path
  g.mines.render(now / 1000); // the shared alert clock, first (Story 9.11)
  g.drops.render(null, frameDt * 1000); // spectators see every drop, clear
  g.litZones.render(now, now / 1000); // spectators see all zones
  g.burnZones.render(now, now / 1000); // ...and every burning zone
  g.foulZones.render(now, now / 1000); // ...and every foul zone, weed swaying
  g.countermeasure.render(now); // ...and every countermeasure cloud
  g.fogField.update(frameDt * 1000, now, motionIntensity(settings.current.motion) > 0, null, g.camera.screenWorldRect, 'spectate'); // ...and the whole fog field, unmasked
  const s = publicState(g);
  const banner = spectateBannerText(s.matchPhase ?? 'waiting', s.winnerId ?? '', g.state.net.sessionId);
  // A spectator owns no Tier-1 channel (no hull, no fire control), so the bar's
  // amber ring segment breathes uninterrupted here — same view, tier1 false.
  g.hud.updateSpectate(chromeBarView(g, zv, now, false), mu, hudWidth(g), hudHeight(g), banner, now / 1000);
}

// --- UI scale (Story 2.3) -----------------------------------------------------

/**
 * THE UI-scale seam. The accessibility scale multiplies the Pixi HUD ROOT
 * (`stage.layers.hud` — the consoles' container) and divides the layout
 * inputs fed to it, so every screen-space HUD element grows/shrinks together
 * while staying anchored to the real viewport corners. It must NEVER touch
 * `app.stage`: the WORLD is not chrome, and scaling it would change how much
 * ocean a player can see — a fog/vision exploit.
 *
 * The fullscreen out-of-zone vignette (`layers.vignette`) is deliberately its
 * own sibling layer and is left alone: it is a full-viewport wash, not chrome.
 * DOM HUD-tier chrome follows through the `--hc-ui-scale` var (ui/theme.ts).
 * The factor is the VIEWPORT factor × the settings tier (`hudScale`, epic-10
 * amendment 18 R25), so a resize re-evaluates it every frame.
 */
function applyUiScale(g: Game): void {
  const factor = hudScale(settings.current, g.stage.app.screen.width, g.stage.app.screen.height);
  if (factor === g.uiScale) return;
  g.uiScale = factor;
  g.stage.layers.hud.scale.set(factor);
  setUiScaleVar(factor);
}

/** Viewport width in the (possibly scaled) HUD's own coordinate space. */
function hudWidth(g: Game): number {
  return g.stage.app.screen.width / g.uiScale;
}

/** Viewport height in the (possibly scaled) HUD's own coordinate space. */
function hudHeight(g: Game): number {
  return g.stage.app.screen.height / g.uiScale;
}

/**
 * Age + re-pin the FOGHORN chevrons (Story 4.5) against SERVER time. Driven
 * from BOTH the alive and the spectate paths — a spectator receives every honk
 * on the omniscient position path, and a bearing that froze the moment you
 * sank would be a lie about a live ocean.
 *
 * Fed the RAW screen dimensions, not hudWidth/hudHeight: the chevron layer is a
 * sibling of `layers.hud` and deliberately outside the UI-scale transform (see
 * stage.ts), so its px inset is measured against the real viewport edge.
 *
 * `origin` is the screen point the bearing was actually measured FROM (review
 * fix): the caller's own hull on screen while alive, the camera centre while
 * spectating (honkBearing in roomBindings.ts derives the spectator bearing
 * from the camera centre at receipt, so origin and bearing must agree).
 * renderAlive computes it exactly like the fog hole just below it in that
 * function — own pose if one rendered this frame, camera centre otherwise
 * (a forceSnap gap); renderSpectate passes the camera centre outright.
 */
/** `p` clamped into the chevron's inset rectangle (px) — the box every
 *  chevron ray is cast against, so a clamped origin reaches its own edge. */
function clampToChevronBox(g: Game, p: ScreenPoint): ScreenPoint {
  const { width, height } = g.stage.app.screen;
  const i = Math.min(CLIENT_CONFIG.foghorn.chevron.insetPx, width / 2, height / 2);
  return { x: Math.max(i, Math.min(width - i, p.x)), y: Math.max(i, Math.min(height - i, p.y)) };
}

function renderFoghorn(g: Game, now: number, origin: ScreenPoint): void {
  g.foghorn.render(now, origin.x, origin.y, g.stage.app.screen.width, g.stage.app.screen.height);
}

/** A raw screen point projected into the HUD's coordinate space (hover/hit-test). */
function hudPoint(g: Game, p: ScreenPoint): ScreenPoint {
  return g.uiScale === 1 ? p : { x: p.x / g.uiScale, y: p.y / g.uiScale };
}

// --- the loop --------------------------------------------------------------------

/**
 * Advance the frame's CAMERA-derived state: the decaying screen-shake offset,
 * and the charted terrain layer, which is fed the live zoom because its contour
 * strokes are screen-locked. The terrain call is self-throttled (two float
 * compares unless the zoom has meaningfully moved), so this stays a cheap
 * per-frame step and the map layer stays a build-once graphic.
 */
function advanceCameraFrame(g: Game, frameDt: number): void {
  const shakeOff = g.shake.update(frameDt);
  g.camera.shake.x = shakeOff.x;
  g.camera.shake.y = shakeOff.y;
  g.mapChart.update(g.camera.zoom);
}

/**
 * THIS TICK'S WORLD AIM: the bearing and the aim-point distance from the own
 * ship to the cursor (InputMsg.aim / aimDist). Hoisted out of simTick only to
 * keep that body inside its line budget — the math is the same pure pair
 * (worldAim / worldAimDist) over the same one camera unprojection.
 */
function tickAim(g: Game): { aim: number; aimDist: number } {
  const cursor = g.camera.screenToWorld(g.mouse.screenPos);
  return {
    aim: worldAim(g.lastOwn.x, g.lastOwn.y, cursor),
    aimDist: worldAimDist(g.lastOwn.x, g.lastOwn.y, cursor),
  };
}

/** This tick's fire-facing wire fields (the sampler's `Aiming`). Called ONCE
 *  per sim tick: `consumeHeld` clears the tap latch as it reads it. */
function tickAiming(g: Game, aim: number, aimDist: number, primedSlot: number): Aiming {
  return {
    aim,
    fireSeq: g.mouse.clickCount,
    aimDist,
    slot: primedSlot,
    fireT: g.mouse.lastClickT, // honest fire instant (server-clock estimate at pointerdown)
    actSeq: g.keyboard.actSeq, // cumulative CONSUMED activation count (0-sentinel; keyboard owns it)
    act: g.keyboard.act,
    held: g.mouse.consumeHeld(), // Story 8.15: the held-fire level (live hold OR a latched tap)
    sec: g.mouse.consumeSec(), // Story 10.4: the secondaries level — right button (live hold OR a latched tap)
  };
}

function makeCallbacks(g: Game): LoopCallbacks {
  // Story 1.13: hoist the per-contact nameplate frame — the camera is stable
  // and nameOf closes over g, so build it ONCE and reuse it every render frame
  // (no per-frame object/closure allocation in the render hot path).
  const plateFrame: PlateFrame = { nameOf: (id) => rosterNameOrNull(g, id), camera: g.camera };
  return {
    simTick: () => {
      // RULING: a dead (or post-match) client stops sending inputs entirely —
      // the keyboard drives the spectator camera instead. KEYED ON
      // `spectating`, WHICH IS WHY THIS LINE NEEDED NO CHANGE FOR STORY 5.2: a
      // sinking captain is emphatically not spectating (frames.ts's
      // `spectates()` is `isSunk`-based, so the window stays fogged and keeps
      // `you`), so helm, aim and trigger keep riding the wire all the way down.
      if (g.state.spectating) return;
      const { aim, aimDist } = tickAim(g);
      // THE RELEASE EDGE RUNS FIRST, before the wire slot is read: a hold that
      // ended pays its revert now, so a click arriving in this same tick is
      // built against the weapon the player actually has primed (a fast
      // double-click after a torpedo shot fires the GUN, not a second torpedo).
      consumePrimeOnRelease(g);
      toggleOutOfStock(g);
      // The wire slot is the primed slot AT click time — sampled before the
      // PRESS edge below, so a fireable skillshot click still sends its slot
      // even when its own release reverts the prime later in this same tick.
      const primedSlot = g.keyboard.primedSlot;
      // Drain exactly ONE queued ability press onto this tick's wire counters
      // (FINDING A): the server fires one ability per tick, so multiple presses
      // in one 50ms window must ride successive inputs — consume before reading
      // actSeq/act so this input carries the drained press (if any).
      g.keyboard.consumeActivation();
      const input = g.sampler.sample(helmAxes(g), tickAiming(g, aim, aimDist, primedSlot));
      // This tick's server-time estimate rides into the pending ring so a later
      // replay re-evaluates the boost gate at the identical per-tick time.
      if (g.state.mode === 'predict') g.predictor.localTick(input, g.clock.serverNow());
      // Story 10.4 — the server's step order: the hull moves, THEN the turrets
      // reload and snap to this input's aim (no traverse — Story 11.1 R16),
      // THEN fire control reads them, so a turret that finishes reloading this
      // tick counts this tick.
      stepOwnBattery(g.ownBattery, ownBatteryPose(g), input, ownBatteryGate(g));
      // Story 10.6: the launchers step beside the turrets, before fire control (R13: always).
      stepOwnLaunchers(g.ownLaunchers, ownBatteryPose(g), input, ownBatteryGate(g).afloat);
      consumePrimeOnFire(g, primedSlot, aim, aimDist, input);
      stampOwnStream(g, input.sec);
    },
    render: (alpha, frameDt) => {
      applyUiScale(g); // no-op unless the stored tier or the viewport moved
      // THE frame's monotonic timestamp, sampled EXACTLY once: every one-shot
      // pulse driven this frame and every reader of those pulses (the attention
      // seam → the storm vignette's hold) must see the same instant, or a
      // channel can be "live" for its driver and dead for its reader inside one
      // rendered frame.
      const nowMs = performance.now();
      const now = g.clock.serverNow();
      const zv = zoneView(g, now);
      g.fogField.setZone(zv.state === 'idle' ? null : zv.startT, zv.cur.cx, zv.cur.cy); // the rain's eye rides the live ring (Story 11.6)
      const mu = matchUxFromRoom(g, now);
      updateMatchEpoch(g); // score epoch + the start line's release edge
      updateBounty(g); // the throne's claim register + the self toast/tone (4.6)
      updateEliminationUx(g); // converge the placement, then open a deferred modal at founder
      updateMatchAudioCues(g, now);
      advanceCameraFrame(g, frameDt);
      renderSupplyDrops(g, now); // public: the same for a captain and a spectator
      // Story 10.13: engines, sink fade, boost / supply-landing / torpedo edges
      // — AFTER the supply rows are derived, so the cue reads this frame's set (P14).
      updateShipAudio(g, now);
      // THE WAKE STORE MUST NOT CROSS A VISIBILITY REGIME (Story 4.12,
      // cycle-69 review gate P11): a spectator's frames are UNFOGGED, so every
      // ribbon laid while dead was observed with no sight bubble and no island
      // LOS. Ahead of the dispatch, so the first frame of either regime already
      // has a clean store. See Effects.setSpectating.
      g.effects.setSpectating(g.state.spectating);
      if (g.state.spectating) renderSpectate(g, frameDt, now, nowMs, zv, mu);
      else renderAlive(g, alpha, frameDt, now, nowMs, zv, mu);
      g.flashBursts.render(nowMs); // FLASH SHELLS discs age on the frame clock they spawned on
      syncOfferGroup(g);
      g.contactViews.render(
        g.contacts,
        now - CLIENT_CONFIG.net.interpDelayMs,
        g.clock.frameNow(), // staleness by FRAME time — a lagging server never drops a delivered hull
        frameDt * 1000,
        (id) => relationFor(g, id), // Story 10.4: per-contact relation color
        // `plateFrame` — Story 1.13: per-contact truesight nameplate (hoisted,
        // reused). `hullSoftness` — this frame's sight-boundary feather, set by
        // whichever of the two renderers above just ran (this cycle: hulls draw
        // ABOVE the fog now, so they carry its feather themselves). Kept on one
        // line so this callback stays inside its line budget.
        plateFrame, g.hullSoftness, g.rainEye,
      );
      feedContactBodies(g, now);
      renderChartMarks(g, g.camera.zoom, now); // Story 11.8: brackets, chart icons, splash pegs
      applyCamera(g.camera, g.stage.worldRoot, g.stage.chartRoot, g.stage.layers.plate);
    },
  };
}

/**
 * THE PREDICTOR'S CONTACT BODIES (Story 9.5, epic-9 amendment 74), once per
 * render frame, off the SAME store and sample time the contact renderer just
 * drew (`serverNow − interpDelayMs`). Only while the own hull is predicted:
 * spectating or in interp mode the predictor steps nothing, so it holds none
 * (and a later return to predict starts from a fresh frame's set).
 */
function feedContactBodies(g: Game, now: number): void {
  const p = g.predictor;
  const ownId = g.state.net.sessionId;
  p.setOwnId(ownId);
  if (g.state.spectating || g.state.mode !== 'predict') {
    p.setContacts(NO_CONTACT_BODIES);
    return;
  }
  p.setContacts(g.contactBodies.build(g.contacts, now - CLIENT_CONFIG.net.interpDelayMs, ownId));
}
const NO_CONTACT_BODIES: readonly ContactBody[] = [];

/**
 * THE SUPPLY DROPS (Story 12.4), once per render frame after the camera
 * moved: derive this frame's charted set from the public schema against the
 * server clock (sim/supplyChart.ts — the shared landing clock, never
 * re-derived), then draw the marks (render/supplyDrops.ts). No motion
 * setting: the mark and its fade are information.
 */
function renderSupplyDrops(g: Game, now: number): void {
  supplyChartFrom(publicState(g), now, g.supplyRows);
  g.supplyDrops.render(g.supplyRows, now, g.camera.zoom);
}

/**
 * HULL CONTACT legibility for this frame (Story 9.5, amendment 79): the
 * predictor's last live tick → render/contactFx.ts. Render reads sim; nothing
 * flows back. Without a predicted own pose the layer only lets its sparks die.
 */
function updateContactFx(g: Game, pose: RenderPose | null, nowMs: number): void {
  const p = g.predictor;
  const live = pose !== null && g.state.mode === 'predict' && p.isInitialized;
  const env = hullEnvelope(g.ownClass).hull;
  const own = live
    ? {
        id: g.state.net.sessionId,
        x: pose.x,
        y: pose.y,
        heading: pose.heading,
        color: relationStroke('own'),
        halfBeamU: env.beam / 2,
        halfLengthU: env.length / 2,
      }
    : null;
  g.contactFx.update(nowMs, own, p.ownContacts, p.lastLand, (id) => contactFxColor(g, id), settings.current.motion !== 'off');
  stampContactBleeding(g, live, nowMs);
}

/**
 * Sim → state: whether the own hull is BLEEDING this frame (a hull row's
 * `vt + vn` or a coast slide over `grindMinVt`), held `bleedGraceMs` past the
 * last bleeding frame so the server's trailing 500 ms window flush still reads
 * as bleed. net/roomBindings.ts flushDamage reads the flag to keep that small
 * `dmg` off the thud and the shake (amendments 79 + 83). Without a live
 * predicted pose nothing bleeds.
 */
function stampContactBleeding(g: Game, live: boolean, nowMs: number): void {
  const fx = CLIENT_CONFIG.contactFx;
  const p = g.predictor;
  if (!live) g.lastBleedMs = -Infinity;
  else if (bleedSpeed(p.ownContacts, p.lastLand) > fx.grindMinVt) g.lastBleedMs = nowMs;
  g.state.contactBleeding = nowMs - g.lastBleedMs <= fx.bleedGraceMs;
}

/** The other hull's color for a strike spark — the color its hull is drawn in. */
function contactFxColor(g: Game, id: string): number {
  return relationStroke(relationFor(g, id));
}

/**
 * A frame-path callback threw and app/loop.ts contained it. The loop cannot see
 * game state by design, so THIS is where the useful part of the report comes
 * from: the fitted boon list at the moment of the throw is exactly the evidence
 * the boon-cards investigation named as its highest-value missing gap and could
 * not obtain — a report carrying it names the offending card outright instead
 * of leaving the next reader to guess. The loop rate-limits us to one call per
 * distinct failure signature, so this is cheap even when a throw repeats.
 */
function reportFrameFailure(g: Game, err: unknown, phase: LoopPhase): void {
  const you = g.state.net.you;
  console.error(
    `[app] frame ${phase} threw — the loop contained it`,
    { cls: you?.cls ?? null, cards: you?.cards ?? [], spectating: g.state.spectating },
    err,
  );
}

/** Trailing-edge debounce (ms) for the fog re-bake during drag-resizing. */
const FOG_REBAKE_DEBOUNCE_MS = 150;

/**
 * Track viewport + fog across resizes. Hooks the renderer's own 'resize'
 * event rather than window 'resize': Pixi 8's ResizePlugin defers the actual
 * renderer.resize() to the next rAF, so a raw window listener reads
 * stage.app.screen.width/height BEFORE that resize lands and stays one event
 * behind. The renderer's 'resize' event fires synchronously once the GPU
 * resize has actually happened (with the fresh width/height as arguments),
 * so camera.setViewport always sees current dimensions.
 *
 * The camera viewport update is cheap and applies immediately; the fog
 * re-bake is a full-canvas OffscreenCanvas draw, so it's debounced to the
 * trailing edge of a resize burst (~150ms of quiet) to avoid hitching while
 * the user drags the window edge.
 */
function bindResize(stage: Stage, game: Game): () => void {
  let fogRebakeTimer: ReturnType<typeof setTimeout> | null = null;
  const onResize = (width: number, height: number): void => {
    game.camera.setViewport(width, height);
    if (fogRebakeTimer !== null) clearTimeout(fogRebakeTimer);
    fogRebakeTimer = setTimeout(() => {
      fogRebakeTimer = null;
      // Zoom derives from the viewport, so resize covers the fog's rebake-on-zoom too.
      game.fog.rebake(width, height, game.camera.zoom);
    }, FOG_REBAKE_DEBOUNCE_MS);
  };
  stage.app.renderer.on('resize', onResize);
  // The listener itself dies with the renderer, but THE PENDING RE-BAKE DOES
  // NOT: a resize inside the debounce window before Story 6.3's in-place
  // teardown would fire this timer against a fog and camera that no longer
  // exist. The reload every other exit ends in swept that up for free.
  return () => {
    stage.app.renderer.off('resize', onResize);
    if (fogRebakeTimer !== null) clearTimeout(fogRebakeTimer);
    fogRebakeTimer = null;
  };
}

/**
 * Immediately send + locally apply a rudder-neutral input that KEEPS the
 * current throttle order. Wired to document visibility + window blur so a
 * backgrounded tab can't leave a stale rudder locked over for the whole time
 * it's hidden (the server keeps applying the latest input it has every tick)
 * — but the throttle is a deliberate engine order, so the ship is meant to
 * keep steaming straight at its set speed while backgrounded. Fire can't
 * stick: fireSeq is a click counter, and the sampler re-sends the last value
 * ("no new clicks"). Routes through the sampler so seq stays monotonic with
 * the regular tick cadence, and through the predictor so the pending-input
 * ring (replayed on reconcile) stays consistent with what was actually sent.
 */
function sendNeutralInput(g: Game): void {
  if (g.state.spectating) return; // spectators send nothing at all
  // Drain one queued press onto this neutral input too (FINDING A), so a
  // gap-press landing right at tab-hide activates NOW instead of waiting for
  // refocus (mirrors the fireSeq gap-handling).
  g.keyboard.consumeActivation();
  const msg = g.sampler.sendNeutralNow(
    // THE ONE INPUT PATH THAT DOES NOT GO THROUGH `helmAxes` (Story 6.1): this
    // one deliberately PRESERVES the engine order across a tab hide, so it
    // needs the same dead-helm answer stated again here rather than inherited.
    // It feeds the predictor's pending ring as well as the wire, so a blur at
    // the start line would otherwise have the local hull steam off while the
    // server held it fast — the exact rubber-band the lock exists to prevent.
    atStartLine(g) ? 0 : g.keyboard.throttle,
    g.mouse.clickCount,
    g.mouse.lastClickT,
    g.keyboard.actSeq, // a gap-press activates NOW, not on refocus (mirrors fireSeq)
    g.keyboard.act,
  );
  if (g.state.mode === 'predict') g.predictor.localTick(msg, g.clock.serverNow());
}

/** Neutralize input the moment the tab is hidden or the window loses focus.
 *  Returns a disposer (Story 6.3): these listeners `send` on the room, so an
 *  in-place teardown that left them attached would post input into a socket the
 *  session has already left. */
function bindVisibility(game: Game): () => void {
  const onHidden = (): void => {
    if (document.hidden) sendNeutralInput(game);
  };
  const onBlur = (): void => sendNeutralInput(game);
  document.addEventListener('visibilitychange', onHidden);
  window.addEventListener('blur', onBlur);
  return () => {
    document.removeEventListener('visibilitychange', onHidden);
    window.removeEventListener('blur', onBlur);
  };
}

// --- camera zoom (Story 2.1, Eric ruling 2026-07-24) --------------------------

/**
 * Apply an alive user-zoom target (clamped by Camera.setUserZoom between the
 * whole-map fit and the close framing, amendment 142; the ring fit is a waypoint) and schedule the fog re-bake the new zoom
 * needs. CONNING-ONLY (canUserZoom): inert while spectating (the spectate wheel
 * path below owns zoom there), while sunk-awaiting-respawn, AND before the
 * first frame ever lands (no `you` yet = not conning). Client-render-only — fog
 * visibility stays server-authoritative, so zoom is never an information
 * exploit (the fog hole scales with the zoom; what is revealed does not).
 *
 * Story 5.2 widens it through the sinking window: framing is part of aiming,
 * and a captain fighting their last five seconds must not have the camera go
 * rigid under them. It costs nothing on the anti-cheat side for the same reason
 * it never did — zoom reveals no water the server has not already sent.
 */
function applyUserZoom(g: Game, next: number, sx: number, sy: number): void {
  if (!canUserZoom(g.state.spectating, conningNow(g))) return;
  const before = g.camera.userZoom;
  // THE STRATEGIC ZOOM (Story 11.8): out about the anchor, in toward (sx, sy).
  g.camera.zoomUserAbout(sx, sy, next);
  if (g.camera.userZoom === before) return;
  scheduleZoomFogRebake(g);
}

/** X (+1, in) / Z (-1, out) keyboard zoom step (chokepoint onZoom hook): at
 *  the LAST KNOWN cursor (Eric 2026-10-14; alive too since Story 11.8), or at
 *  the screen centre before any pointermove has reported one (NaN → centre). */
function handleZoomStep(g: Game, dir: 1 | -1): void {
  const sx = g.mouse.hasPosition ? g.mouse.screenPos.x : NaN;
  const sy = g.mouse.hasPosition ? g.mouse.screenPos.y : NaN;
  if (g.state.spectating) {
    spectateZoomAt(g, sx, sy, stepZoom(g.camera.zoomFactor, dir * CLIENT_CONFIG.zoom.keyStep, g.camera.zoomDetent));
    return;
  }
  applyUserZoom(g, stepZoom(g.camera.userZoom, dir * CLIENT_CONFIG.zoom.keyStep, g.camera.aliveZoomDetents), sx, sy);
}

/**
 * THE SPECTATE ZOOM (Eric 2026-10-14: *"The full zoom-out needs to apply to
 * spectate mode, as well. In this case, the zoom in/out should be localized
 * around my mouse cursor (since my ship has sunk/is otherwise nonexistent)."*).
 * The range is the alive range (Camera.spectateZoomLimits — close framing in,
 * the whole-map fit out, the ring fit a waypoint — amendment 142) and the
 * strategic-zoom rules of Story 11.8 apply (Camera.zoomAbout: out about the
 * anchor, in toward (sx, sy)). No fog re-bake: the fog is off for the whole
 * spectate.
 */
function spectateZoomAt(g: Game, sx: number, sy: number, next: number): void {
  g.camera.zoomAbout(sx, sy, next);
}

/**
 * The fog's sight hole is baked at a pixel radius derived from the zoom, so a
 * zoom change needs a re-bake — a full-canvas OffscreenCanvas draw, debounced
 * to the trailing edge of a zoom burst (wheel spins / held X/Z) exactly like
 * the resize path, so smooth zooming never hitches on per-event bakes.
 */
function scheduleZoomFogRebake(g: Game): void {
  cancelZoomFogRebake(g);
  g.fogZoomTimer = setTimeout(() => {
    g.fogZoomTimer = null;
    g.fog.rebake(g.stage.app.screen.width, g.stage.app.screen.height, g.camera.zoom);
  }, FOG_REBAKE_DEBOUNCE_MS);
}

/**
 * Drop any pending debounced zoom re-bake. Called at every hard boundary that
 * ends the alive zoom's life — spectate entry, return to port, room leave — so
 * a trailing-edge bake can never fire against a torn-down stage.
 */
function cancelZoomFogRebake(g: Game): void {
  if (g.fogZoomTimer === null) return;
  clearTimeout(g.fogZoomTimer);
  g.fogZoomTimer = null;
}

/**
 * THE LIVE RING FEEDS THE CAMERA, every alive frame (Story 9.8, rulings
 * 127/128): the zoom-out limit re-fits to the ring and the centre slide aims at
 * its centre. A captain sitting at the out limit is carried in as the ring
 * closes — which moves the zoom EVERY tick, so the fog re-bake runs on
 * HYSTERESIS: only once the zoom has drifted more than `redrawZoomFrac` (the
 * same 2 % sub-pixel precedent the terrain and storm layers redraw on) from
 * the zoom the fog was last baked at, and never re-arming a bake already
 * pending (re-arming every frame would starve the trailing-edge debounce).
 */
function feedCameraRing(g: Game, zv: ZoneView): void {
  g.camera.setRing(zv.cur.cx, zv.cur.cy, zv.cur.r);
  // SPECTATE RIDES THE SAME FEED (Eric 2026-10-14): the spectate ring waypoint is
  // the live ring fit too (the out limit is the map, amendment 142). The fog is hidden for the whole spectate, so there
  // is nothing to re-bake.
  if (g.state.spectating) return;
  if (g.fogZoomTimer !== null) return;
  if (!fogZoomStale(g.fog.bakedZoom, g.camera.zoom, CLIENT_CONFIG.terrain.redrawZoomFrac)) return;
  scheduleZoomFogRebake(g);
}

/**
 * The one wheel listener: while SPECTATING it zooms at the cursor across the
 * alive range (Eric 2026-10-14 — render/spectate.ts wheelZoom into
 * Camera.zoomAbout); while ALIVE it drives the smooth user zoom
 * (Story 2.1; since Story 9.8 a log step between the whole-map fit (ring waypoint on the way) and the
 * close framing).
 *
 * Returns a disposer for the same reason bindVisibility does: it holds a camera
 * that an in-place teardown destroys under it.
 */
function bindWheelZoom(game: Game): () => void {
  const onWheel = (e: WheelEvent): void => {
    // A WHEEL AIMED AT THE RESULTS MODAL IS NOT A CAMERA INTENT (review
    // finding). The modal is a scrollable panel and Story 5.3 made it taller
    // — match log, boons, last offer — so scrolling it is now an ordinary
    // action. This listener is on `window`, so every one of those ticks also
    // drove the spectate zoom behind it, which CLEARS the reveal target and
    // pops the backdrop from the whole-map framing to the clamp floor. It was
    // near-invisible before (the dim was almost opaque and the zoom stayed
    // inside [0.5, 1]); against the 0.62 dim it destroys the reveal by
    // reading a scroll as a zoom.
    //
    // THE ESC MENU IS THE SAME CASE (Eric 2026-10-01, cycle 162): the settings
    // overlay is a scrollable panel too, and a wheel over it is the player
    // scrolling the menu — the pure `wheelScrollsSurface` names both surfaces.
    if (wheelScrollsSurface(openSurfaces(game))) return;
    if (game.state.spectating) {
      spectateZoomAt(game, e.clientX, e.clientY, wheelZoom(game.camera.zoomFactor, e.deltaY, game.camera.zoomDetent));
      return;
    }
    const amount = -e.deltaY * CLIENT_CONFIG.zoom.wheelRate;
    applyUserZoom(game, stepZoom(game.camera.userZoom, amount, game.camera.aliveZoomDetents), e.clientX, e.clientY);
  };
  window.addEventListener('wheel', onWheel, { passive: true });
  return () => window.removeEventListener('wheel', onWheel);
}

// --- bootstrap ---------------------------------------------------------------------

/**
 * The live Game, or null pre-join. The settings overlay is built BEFORE any
 * connection (the home gear opens it), so its `inMatch` / `onAbandon` deps read
 * the game through this late binding rather than capturing it.
 */
let gameRef: Game | null = null;

/** Is the player in a match that can still be ABANDONED? (Gates the overlay's
 *  danger button — see ui/settings.ts canAbandon for the ruled phase set.) */
function inLiveMatch(): boolean {
  const g = gameRef;
  if (g === null) return false;
  return canAbandon(publicState(g).matchPhase ?? 'waiting', g.state.matchOver);
}

/**
 * ABANDON MATCH (amendment 19) — confirmed inside the settings overlay. Leaves
 * through the EXISTING return-to-port chain (ad break → leave() raced against a
 * timeout → reload), so the room sees a clean leave, other clients get the
 * roster update, and no reconnect is attempted. Never a page refresh.
 */
function abandonMatch(): void {
  const g = gameRef;
  if (!g) return;
  hideResults(); // an elimination modal must not survive the teardown
  returnToPort(g);
}

/** Toggle master mute (M key), persisted through the settings store. */
function toggleMute(game: Game): void {
  game.audio.toggleMute();
  // Suppress the transient toast while reconnecting so it can't displace the
  // persistent RECONNECTING banner (mute still toggles).
  if (!game.reconnecting) showBanner(game.audio.muted ? 'MUTED' : 'UNMUTED', { autoHideMs: 1200 });
}

/**
 * THE SHELL — everything that outlives a single arena session: the Pixi stage,
 * the audio engine, the portal adapter, the settings overlay and the build
 * version.
 *
 * It exists because Story 6.3 gave the client a second way back to port that is
 * NOT a page reload (the auto-requeue), so "the stuff a reload used to rebuild"
 * had to become a value something can hold. `stage` is `let`-shaped for exactly
 * that reason: the in-place teardown destroys the Pixi app and mounts a fresh
 * one, and every late-bound reader (the settings overlay's viewport width, the
 * next `enterPort`) must see the new one.
 */
interface Shell {
  stage: Stage;
  audio: Audio;
  portal: PortalAdapter;
  settingsOverlay: SettingsOverlay;
  version: string;
}

/** The shell, once boot has built it. Null only before `main()` gets there. */
let shellRef: Shell | null = null;

/** The live home screen, or null once we deploy — the settings overlay yields
 *  the home while it is open, and must reach whichever home is current. */
let homeRef: HomeHandle | null = null;

/**
 * The home's live stream (`/liveness/stream` — pushed, never polled since
 * epic-13 amendment 37; the name `livenessPoll` is historical), live ONLY while
 * the home screen is up and the player has not committed to a deploy (Story 6.6).
 *
 * It stops the moment a deploy starts — no polling during a match, and none
 * while pooled either: from the join onward the live queue status push
 * owns the queue's status, and a second, slower, cruder copy of the same number
 * on the button behind it would just contradict it. A failed or cancelled
 * connect puts the player back in front of a live home, so it restarts there.
 */
let livenessPoll: LivenessStream | null = null;

/** Tear down the poll itself (and abort whatever it has in the air). Used on
 *  its own only where a NEW poll is about to repaint the same surfaces. */
function stopLivenessPoll(): void {
  livenessPoll?.stop();
  livenessPoll = null;
}

// `stopHomeLiveness` (stop the poll AND blank the paint) is DELETED, not kept
// for a future caller: Eric's 2026-08-18 ruling removed its only one. The door
// now DEMOTES the poll instead of killing it, and the outright stop at
// `home.hide()` needs no repaint because the home is already gone. The hazard it
// was written for is also gone at the root — the button carries a bare count with
// no clock (amendment 41), so there is no 1 Hz tick to strand and no stale
// countdown to keep ticking behind the modal.

/**
 * Start (or restart) the home's liveness poll against a live HomeHandle. Any
 * previous poll is stopped first, so a re-entered port never runs two — but the
 * PAINT is left standing, since the new poll is about to replace it and a blink
 * through "unavailable" would be a flicker with no meaning.
 *
 * `countMe` is what separates a VIEWER from a READER. From the port the player
 * is a home-screen viewer and beacons. Once POOLED they still want the numbers,
 * but the server already counts them via their queue socket — so the wait
 * re-starts the poll here with `countMe: false`, which keeps the register live
 * without counting one person twice.
 */
function startHomeLiveness(home: HomeHandle, countMe = true): void {
  stopLivenessPoll();
  livenessPoll = startLivenessStream((payload) => home.setLiveness(payload), { countMe });
}

/**
 * The identity the player last deployed with (callsign + hull + MODE). The
 * auto-requeue joins the next queue with EXACTLY these — not with whatever
 * localStorage holds — so a survivor sails the same ship they were about to
 * sail, and a name typed for one match carries into its replacement.
 *
 * The mode is here on Eric's ruling (2026-08-17): *"Lobby collapse should
 * return to whatever the last mode the player/group had queued for."* This
 * field is the SESSION copy; Story 6.6 added the durable one (`hullcracker.mode`
 * via ui/home.ts's `saveMode`/`loadSavedMode`), which is what the auto-requeue
 * falls back to across a reload. Both are consumed in exactly one place —
 * `enterPort`'s autoQueue branch — and the session copy always wins, because a
 * mode chosen this page-load is fresher than one chosen days ago.
 *
 * WORTH KNOWING, because it reads like dead code: the collapse path CANNOT fire
 * in Solo vs AI. `rq` only reaches a sealed queue-formed cohort that drops below
 * `minHumans` during its countdown; a solo room has no cohort, and if its one
 * human leaves the room simply disposes. The field earns its keep for DUO/TRIO,
 * where a collapse is real and re-queueing into Standard would be wrong.
 */
let lastDeploy: { name: string; cls: ShipClassId; shift: ShiftId; mode: DeployMode } | null = null;

/** Did the live session come through a private lobby (cycle 167)? Read only by
 *  the collapse requeue, which sends a private captain home instead of into the
 *  Standard queue. Set at each launch through `markPrivateSession`, which also
 *  persists it beside the resume token so a refresh-resume restores it
 *  (`tryResumeMatch`); cleared from storage wherever the token is. */
let privateSession = false;

function markPrivateSession(on: boolean): void {
  privateSession = on;
  savePrivateMatch(on);
}

// RETIRED (Eric rulings 2026-08-18): `REQUEUE_STATUS_HOLD_MS` and
// `makeStatusHold`. Both existed for ONE reason — the home had a single status
// register and TWO callers competing for it, the collapse reason and the queue's
// live liveness line, so one had to hold the other off for a readable beat.
//
// Neither caller exists any more. The queue's wait moved to its own surface
// (ui/queueModal.ts) and the collapse register was deleted outright with no
// replacement copy. (Since Eric's 2026-11-27 split the probe has its own server
// icon and the connect flow's messages their own notice under CREATE | JOIN,
// which holds and fades on its own clock.) A hold with nothing to arbitrate is
// a dead knob, so it goes rather than being kept "in case". `startGame` lost its
// `statusHoldMs` parameter with it.

/**
 * Tear the arena session's Pixi app down and hand the shell back to port,
 * queueing again automatically (Story 6.3, amendment 18). NO PAGE RELOAD.
 *
 * The whole Pixi application goes rather than each layer: one `destroy` takes
 * the renderer (and its resize listener), the ticker and every sprite the match
 * built, which is strictly safer than clearing twenty-odd layer containers by
 * hand and hoping the list stays current. Everything attached OUTSIDE the app
 * was already dropped synchronously by `endSession` at signal time.
 *
 * A failure here is terminal for the session, so it falls back to the reload
 * that every other exit uses — the player still gets home.
 */
async function requeueToPort(autoQueue = true): Promise<void> {
  const shell = shellRef;
  if (!shell) return;
  gameRef = null;
  try {
    shell.stage.app.destroy({ removeView: true }, { children: true, texture: true });
    shell.stage = await createStage();
    document.getElementById('app')?.replaceChildren(shell.stage.app.canvas);
    // Re-seed the DOM chrome's UI scale off the new viewport, exactly as boot
    // does — the in-match value was last written by applyUiScale, and only the
    // game loop refreshes it.
    setUiScaleVar(hudScale(settings.current, shell.stage.app.screen.width, shell.stage.app.screen.height));
    // THE HANDOFF IS INSIDE THE TRY (review gate). This is the last step of the
    // requeue chain and the only one with nothing behind it: a throw out of
    // enterPort/showHome would reject a `void`-ed promise, leaving the player
    // staring at a blank canvas with no home, no ambient and no error. The
    // fallback below is the same one every earlier step already has.
    enterPort(shell, autoQueue);
  } catch (err) {
    console.error('[app] in-place requeue failed; falling back to a reload', err);
    location.reload();
  }
}

/**
 * Show the home screen over a fresh stage and start the ambient scene behind it.
 * `autoQueue` is the Story 6.3 path: the home appears with the collapse register
 * on its status line and the queue join starts immediately, with no PLAY press.
 * Every other route into port is `false` and waits for the player, exactly as it
 * always has.
 */
function enterPort(shell: Shell, autoQueue: boolean): void {
  // NO MATCH BANNER SURVIVES THE DOOR (review gate). The RECONNECTING… banner
  // is PERSISTENT — it is cleared only by a successful resume (startGame's
  // hideBanner, which on the auto-requeue path is minutes away behind a queue
  // wait, and never arrives at all if the re-queue fails). A drop landing
  // between the `rq` signal and the new join would otherwise leave it painted
  // over the fresh home screen. Clearing it HERE makes that structurally
  // impossible for every route into port, not just the one that noticed.
  hideBanner();
  const { start: startAmbient, stop: stopAmbient } = makeAmbient(shell.stage);
  const home = showHome(
    shell.version,
    (name, cls, shift) => {
      shell.audio.resume(); // must happen inside the PLAY click's user-gesture handler
      // FUNNEL: mode_pick. This closure runs only AFTER home's `deploy()` has
      // cleared its busy and no-class guards, so "a press that actually
      // deploys" is structural — a press that opens the class bay instead
      // never reaches here, and neither does the machine-driven auto-requeue.
      analytics.modePick('standard');
      void startGame(shell, home, stopAmbient, name, cls, 'standard', shift);
    },
    () => shell.settingsOverlay.toggle(),
    // SOLO VS AI (Story 6.5): same deploy identity, queue-free door.
    (name, cls, shift) => {
      shell.audio.resume(); // same user-gesture rule as the SOLO primary
      analytics.modePick('soloVsAi'); // FUNNEL: mode_pick, same guard story
      void startGame(shell, home, stopAmbient, name, cls, 'soloVsAi', shift);
    },
    // PRIVATE LOBBIES (cycle 167): CREATE / JOIN — the flow is app/privateLobby.ts.
    {
      onCreate: (name, cls, shift) => {
        shell.audio.resume(); // same user-gesture rule as the other doors
        void createPrivateLobby(privateDeps(shell, home, stopAmbient, cls), { name, cls, shift });
      },
      onJoin: (name, cls, shift) => {
        shell.audio.resume();
        openJoinPrivateLobby(privateDeps(shell, home, stopAmbient, cls), { name, cls, shift });
      },
    },
    // Story 10.13: the class bay's HORN chip previews the horn once. The click
    // is a user gesture, so the context may be created here.
    // Review P16 / P17: sound only once the context runs (a not-running one
    // drops cues), and a new pick stops the previous preview.
    (horn) => void shell.audio.resume().then(() => shell.audio.previewHorn(horn)),
  );
  homeRef = home;
  startAmbient(); // the backdrop, once the menu the player came for is up
  if (autoQueue) {
    // No audio.resume() here: there is no user gesture to ride, and none is
    // needed — the context was resumed by the PLAY that started the collapsed
    // match and has been running ever since.
    //
    // AND NO OPENING REGISTER (Eric ruling 2026-08-18). The collapse used to
    // paint `LOBBY DISBANDED — SEARCHING FOR A NEW MATCH` onto the home's status
    // line and hold it there for a beat; that line is deleted, and the state now
    // shows where every other queue wait shows — the queue modal, reading the
    // same `N/20 QUEUED` as any ordinary join. No sentence replaces it.
    // The fallback can only be reached if a collapse somehow preceded any
    // deploy, which the lifecycle does not allow; it takes the saved hull rather
    // than inventing one — and the queue, which is the only door a collapse can
    // arrive from today.
    const { name, cls, shift, mode } = lastDeploy ?? {
      name: '',
      cls: loadSavedClass(),
      shift: loadSavedShift(),
      // Story 6.6: the persisted mode, so a reload between the deploy and the
      // collapse still re-enters the door the player actually chose.
      mode: loadSavedMode() ?? 'standard',
    };
    // Eric ruling 2026-08-17: re-enter the mode the player last chose, not
    // always Standard. (Unreachable for `soloVsAi` — see `lastDeploy`.)
    void startGame(shell, home, stopAmbient, name, cls, mode, shift);
    return;
  }
  // THE CONSENT CARD IS DELETED (Story 7.4, Eric ruling 2026-08-19). Nothing is
  // mounted here any more: Google's own certified CMP is the single consent
  // dialog now, it covers ads AND analytics, and it is delivered by the ad
  // script rather than by anything this file constructs. Outside the EEA/UK/CH
  // no dialog appears at all. The settings PRIVACY row is the surviving local
  // analytics door, wired at the SettingsOverlay construction site below.
  // FUNNEL: home (Story 7.2). Deliberately NOT a page load — a refresh-resume
  // goes straight into the match and never builds a home at all — and
  // deliberately not on the `autoQueue` branch above, which returns before this
  // line: that home exists for a fraction of a frame and re-deploys itself, so
  // counting it would inflate home→mode_pick with a step no human took.
  analytics.home();
  // Client-side server-health probe → the top-left server icon + its tooltip
  // (probing → ready/unreachable). It never touches the notice.
  // A late boot probe must not overwrite a reachability a live socket proved.
  void probeServer().then((ok) => {
    if (!serverProven) home.setServerProbe(ok ? 'ready' : 'unreachable');
  });
  // Story 6.6: the population register + the SOLO door's queue count. Started
  // only on THIS branch — the autoQueue path above returns straight into a
  // deploy, which would stop the poll on its first line anyway.
  startHomeLiveness(home);
}

/**
 * THE SINGLE-SESSION LOCK (app/sessionLock.ts, Eric ruling 2026-08-17) — one
 * match per browser at a time.
 *
 * Claimed HERE, at deploy, rather than at page load: a second tab merely sitting
 * on the home screen is harmless, and only an actual connection attempt is worth
 * refusing. A refusal shows in the home's notice under CREATE | JOIN (no
 * alert, no dead button, no silent no-op) and un-busies both doors, so the
 * tab stays fully usable: press SOLO again once the other tab finishes and it
 * deploys, with no reload.
 *
 * It is a NO-OP on the auto-requeue path — this tab already holds the lock —
 * and it FAILS OPEN on any machinery failure, so it can never be the reason a
 * player cannot start a game.
 */
async function claimPortForDeploy(home: HomeHandle): Promise<boolean> {
  if (await claimSessionForDeploy(home)) return true;
  home.setBusy(false); // the ambient keeps breathing behind the still-live home
  return false;
}

/** True once a live socket proved the server reachable (see handStatusBackToServer). */
let serverProven = false;

/**
 * Hand the home back to a live port (Eric 2026-11-27): the server icon reads
 * READY and the notice under CREATE | JOIN is cleared.
 *
 * Called on the two deliberate hand-backs — entering the pool (or a private
 * lobby), and cancelling out of it — so CONNECTING… is not left standing for
 * a wait the queue modal now owns. READY rather than a re-probe because
 * reachability was just PROVEN: we held a socket to the queue room. No text is
 * written anywhere; the probe and the notice are independent surfaces.
 */
function handStatusBackToServer(home: HomeHandle): void {
  serverProven = true;
  home.setServerProbe('ready');
  home.clearStatus();
}

/** Re-probe after a failed connect: the earlier proof no longer stands. A hidden
 *  home's icon is a detached element, so a late answer is harmless. */
function reprobeServer(home: HomeHandle): void {
  serverProven = false;
  home.setServerProbe('probing');
  void probeServer().then((ok) => home.setServerProbe(ok ? 'ready' : 'unreachable'));
}

/** A genuine connect failure: the reason goes to the notice, and the server icon
 *  is re-probed so it never reads ONLINE beside a failure it can't vouch for. */
function reportConnectFailure(home: HomeHandle, err: unknown): void {
  home.setStatus(connectErrorStatus(err), 'denied');
  reprobeServer(home);
}

async function startGame(
  shell: Shell,
  home: HomeHandle,
  stopAmbient: () => void,
  name: string,
  cls: ShipClassId,
  mode: DeployMode = 'standard',
  shift: ShiftId = DEFAULT_SHIFT,
): Promise<void> {
  const solo = mode === 'soloVsAi';
  home.setBusy(true);
  // THE REGISTER SURVIVES THE DOOR (Eric ruling 2026-08-18: "keep the heartbeat
  // running"). It used to stand down here, which blanked PLAYERS ONLINE for the
  // whole pooled wait — the one moment a waiting player most wants it. The poll
  // is DEMOTED instead: it keeps reading, but stops beaconing, because the queue
  // socket the player is about to hold is what counts them from now on. Counting
  // both would read `2` to somebody sitting alone in the pool.
  //
  // Safe for SOLO VS AI too, which never pools: it simply spends the moment
  // between here and the arena welcome as a reader, then the poll is stopped
  // outright once the home is gone. No branch on mode, so nothing to keep in
  // sync with the queue/solo split.
  startHomeLiveness(home, false);
  if (!(await claimPortForDeploy(home))) {
    startHomeLiveness(home); // another tab is at sea; this home stays live + informed
    return;
  }
  lastDeploy = { name, cls, shift, mode }; // what the auto-requeue re-deploys with
  markPrivateSession(false);
  saveMode(mode); // ...and what a RELOAD re-deploys with (Story 6.6)
  // Every deploy opens on CONNECTING… now, the auto-requeue included: the
  // collapse's own opening register is gone (Eric ruling 2026-08-18), so there
  // is nothing left for it to be held off by.
  home.setStatus('CONNECTING…', 'info');
  let conn: Connection;
  try {
    // Story 6.1: `connect()` now queues first and only resolves once the ARENA
    // welcome lands, so the home stays up (and the ambient keeps breathing)
    // for the whole pooled wait. The two hooks are that wait's entire surface,
    // and BOTH now drive the queue MODAL rather than the home's notice
    // (Eric ruling 2026-08-18): `onQueued` opens and closes it, `onQueue` feeds
    // it the live count. Story 6.5: a SOLO VS AI deploy never enters the pool,
    // so it is handed NO queue hooks at all — there is no modal to open and
    // nothing to cancel out of. Belt and braces with `connect(..., solo)`,
    // which never joins the queue room in the first place.
    conn = await connect(
      name || undefined,
      cls,
      solo
        ? {}
        : {
            onQueue: (q) => home.setQueue(q),
            onQueued: (cancel) => {
              home.setCancel(cancel);
              // ...and hand the home back the moment the modal takes over: the
              // server icon reads READY and the notice clears. Being pooled is
              // not "connecting" — the socket is up, which is exactly what
              // joining the queue proved. `null` (the modal closing)
              // deliberately does NOT touch it: by then either the catch block
              // below has spoken, or the match is starting.
              if (cancel) handStatusBackToServer(home);
            },
          },
      solo,
      shift); // Story 10.4: the captain's Shift pick, frozen at queue as the seat's `shift`
  } catch (err) {
    // A CANCEL rejects through the same door but is NOT a failure: it is quiet
    // (tertiary, not denied) and never reaches the console.
    // The session never started, so the port is free again — a failed or
    // cancelled connect must not hold the single-session lock against the next
    // press (or against another tab) for the life of the page.
    releaseSessionLock();
    const cancelled = isQueueCancelled(err);
    if (!cancelled) console.error('[net] connection failed', err);
    // A CANCEL WRITES NO MESSAGE (Eric ruling 2026-08-18). Leaving the pool is
    // not a connection outcome: the notice is cleared and the server icon reads
    // READY rather than re-probing, because we demonstrably just held a socket
    // to it. A genuine FAILURE still speaks, in the notice under CREATE | JOIN
    // (Eric 2026-11-27): EXPERIENCE.md requires a failed connection to surface
    // on the home rather than a dead screen.
    if (cancelled) handStatusBackToServer(home);
    else reportConnectFailure(home, err);
    home.setBusy(false);
    startHomeLiveness(home); // back at a live port — resume the population read
    return; // the ambient keeps breathing behind the still-live home
  }
  launchFromPort(shell, home, stopAmbient, conn, cls);
}

/**
 * The deploy door's landing, shared by the queue/solo path and the private
 * lobby (cycle 167): the arena welcome is in hand, so the port comes down and
 * the session starts.
 */
function launchFromPort(
  shell: Shell,
  home: HomeHandle,
  stopAmbient: () => void,
  conn: Connection,
  cls: ShipClassId,
): void {
  home.hide();
  // THE POLL ENDS WITH THE HOME, not with the button press. It was demoted to a
  // reader at the door so the register stayed live through the pooled wait; now
  // there is no register to feed and no player to inform, so it stops outright.
  // `stopLivenessPoll` rather than `stopHomeLiveness`: the handle is already torn
  // down, and painting a dead home would be the one thing hide() exists to end.
  stopLivenessPoll();
  // (Story 7.2's consent-card teardown stood here. The card is deleted — Story
  // 7.4 — so there is nothing left to take down: Google's CMP owns its own
  // lifetime and never rides the port into a live match.)
  stopAmbient(); // tear down the pre-join CIC scene now that we're joining
  hideBanner();
  launchSession(shell, conn, cls);
  // FUNNEL: match_start (Story 7.2, Eric ruling R4 — "room joined + welcome",
  // not the countdown ending). It sits HERE rather than in `launchSession`
  // because the refresh-resume calls that function too, and a resume is not a
  // match starting: that match predates the page. Same reason R13 exists.
  funnelStartSent = true;
  analytics.matchStart();
}

/**
 * The port-side seams the private-lobby doors drive (app/privateLobby.ts) —
 * each one the queue door's own step, so a lobby deploy claims the same lock,
 * says the same things in the notice and launches the same way.
 */
function privateDeps(
  shell: Shell,
  home: HomeHandle,
  stopAmbient: () => void,
  cls: ShipClassId,
): PrivateLobbyDeps {
  return {
    home,
    claimPort: async () => {
      startHomeLiveness(home, false); // the lobby socket counts this player now
      if (await claimPortForDeploy(home)) return true;
      startHomeLiveness(home);
      return false;
    },
    serverReady: () => handStatusBackToServer(home),
    backToPort: () => {
      releaseSessionLock();
      home.setBusy(false);
      startHomeLiveness(home);
    },
    launch: (conn) => {
      markPrivateSession(true);
      launchFromPort(shell, home, stopAmbient, conn, cls);
    },
  };
}

/**
 * Turn a completed connection into the live arena session.
 *
 * Extracted from `startGame` for Story 6.7's refresh-resume, which reaches this
 * point by an entirely different door — no home screen, no ambient scene, no
 * queue — but owes the session exactly the same assembly. Two copies of it would
 * be two ideas of what a live match is.
 */
function launchSession(shell: Shell, conn: Connection, cls: ShipClassId): Game {
  // The server's map, regenerated deterministically from the welcome seed + cap.
  // The chart layer is built inside buildGame — it needs the camera's zoom.
  const map = mapFromWelcome(conn.welcome);
  const { stage } = shell;
  const game = buildGame(stage, conn, map, shell.audio, cls, shell.portal, shell.settingsOverlay);
  gameRef = game; // the settings overlay's late-bound view of the live match
  // Everything that outlives a frame is collected here and dropped by
  // endSession(): the reload behind every OTHER exit swept these up for free,
  // and Story 6.3's in-place teardown has no reload behind it.
  game.disposers.push(bindResize(stage, game));
  game.disposers.push(bindVisibility(game));
  // P (netcode debug) and M (mute) ride the keyboard chokepoint now — the old
  // ad-hoc window keydown listener is gone (Story 2.1 single-chokepoint rule).
  game.disposers.push(bindWheelZoom(game));

  game.disposers.push(startLoop(stage.app, { ...makeCallbacks(game), onError: (e, p) => reportFrameFailure(game, e, p) }));
  return game;
}

/**
 * THE REFRESH RESUME (Story 6.7) — the whole reason root means *resume*.
 *
 * There is no match URL (R0, withdrawn): `hullcracker.io/` is the only address a
 * player ever has, and leaving is the explicit act amendment 19 already ratified
 * (RETURN TO PORT / ABANDON MATCH — *never ESC, never a page refresh*). So a
 * reload of the root can only mean "put me back", and every deliberate exit
 * clears the token so it cannot mean anything else.
 *
 * EVERY FAILURE IS AN ORDINARY OUTCOME, never an error. An expired grace, a
 * disposed room, a redeployed server all land on the home screen with one plain
 * sentence — no dead screen, and no reload loop, because the token is cleared
 * before we get here (`resumeConnection`) and again at every exit that reloads.
 *
 * IT CLAIMS THE SINGLE-SESSION LOCK FIRST, and hands it straight back on a
 * failure. A refusal here means another tab genuinely is at sea, so this page
 * simply boots to port with the token untouched — a later reload, once that tab
 * is done, can still resume inside the grace.
 */
async function tryResumeMatch(shell: Shell): Promise<'none' | 'resumed' | 'failed'> {
  if (loadResumeToken() === null) return 'none';
  if (!(await acquireSessionLock())) return 'none'; // another tab holds the port
  // Read BEFORE the rejoin: a failed resume clears the token and this flag with it.
  privateSession = loadPrivateMatch();
  let conn: Connection | null;
  try {
    conn = await resumeConnection();
  } catch (err) {
    // Not console.error: this is the designed landing for an expired grace, and
    // it must not read in the console as a fault.
    console.info('[net] could not rejoin the last match; returning to port', err);
    releaseSessionLock();
    return 'failed';
  }
  if (conn === null) {
    releaseSessionLock(); // the token vanished under us — nothing was resumed
    return 'none';
  }
  // What the auto-requeue would re-deploy with, had we come through the home.
  const mode = loadSavedMode() ?? 'standard';
  lastDeploy = { name: loadSavedName(), cls: loadSavedClass(), shift: loadSavedShift(), mode };
  // `loadSavedClass()` is a GUESS and is meant to be: `buildGame` seeds the
  // predictor and the hull view from it, and the very first frame's `you.cls`
  // replaces every derived stat through `applyOwnStats` — the same desync
  // firewall an ordinary join already relies on.
  const game = launchSession(shell, conn, loadSavedClass());
  game.resumeDeathCheck = true; // R7: did our hull sink while we were away?
  game.resumeCueSeed = true; // R13: this match predates us — do not fire its start cue
  return 'resumed';
}

/**
 * Was the staged worst-case scene asked for (`?stage=worstcase`)?
 *
 * The opt-in is EXPLICIT and the gate is DOUBLE: this predicate only ever runs
 * inside a `(import.meta.env.DEV || __HC_PERF__)` branch — so the query
 * parameter is not merely ignored in production, the code that reads it is not
 * shipped. Same posture as the server's `HC_DEV_OPTIONS`: a production client
 * cannot reach it at all.
 *
 * THERE ARE NOW TWO DOORS AND BOTH ARE DELIBERATE (Story 7.1). The first is the
 * dev server (`import.meta.env.DEV`); the second is the PERF BUILD
 * (`__HC_PERF__`, true only under `vite build --mode perf`, which writes to
 * `dist-perf`). The second exists because NFR1's frame-budget verdict must be
 * taken on a production-identical bundle rather than a Vite dev build (Eric
 * ruling 2026-08-11) while the only split sim/render instrument lived behind
 * the dev gate.
 *
 * THE DEAD-STRIP STILL HOLDS, and that is the whole point of the defaults: in
 * `npm run build` Vite substitutes `false` for BOTH terms before Rollup runs, so
 * the branch folds to `false && …`, this function has no live caller, the
 * dynamic import goes with it, and the whole `src/stage/*` module graph is
 * eliminated. Checked rather than asserted — `client/scripts/
 * readabilityCapture.mjs --verify-bundle` greps the built assets for
 * `STAGE_MARKER`.
 */
function stagedSceneRequested(): boolean {
  try {
    return new URLSearchParams(location.search).get('stage') === 'worstcase';
  } catch {
    return false; // a hostile/absent location must never break boot
  }
}

/**
 * Which staged POPULATION was asked for (`?profile=nfr1`), as the raw query
 * value — resolved to a profile by `sceneProfile()` inside the stage module,
 * which is where the fallback and its warning live.
 *
 * Absent (the Story 4.8 readability gate's own URL) reads `null` and stages
 * exactly today's scene. Read here, beside the `stage` parameter, so both halves
 * of the opt-in sit in one dead-strippable place.
 */
function stagedSceneProfile(): string | null {
  try {
    return new URLSearchParams(location.search).get('profile');
  } catch {
    return null;
  }
}

/**
 * Boot the staged worst-case scene (Story 4.8, amendment 242) — the readability
 * gate's capture subject, and since Story 7.1 the NFR1 frame budget's too.
 *
 * DEAD-STRIPPED FROM PRODUCTION: the sole call site sits inside a
 * `(import.meta.env.DEV || __HC_PERF__)` branch, and Vite substitutes `false`
 * for both terms before Rollup runs in the shipped build, so the branch, this
 * function's dynamic import, and the whole `src/stage/*` module graph behind it
 * are eliminated. Verified by grepping the built assets for `STAGE_MARKER`
 * (client/scripts/readabilityCapture.mjs --verify-bundle).
 *
 * The scene runs the REAL game — `buildGame` against a staged connection —
 * because a gate that measured a mock would prove nothing about the shipped
 * arbitration.
 */
async function startStagedScene(
  stage: Stage,
  audio: Audio,
  portal: PortalAdapter,
  settingsOverlay: SettingsOverlay,
  profile: string | null,
): Promise<void> {
  const { runWorstCaseScene } = await import('./stage/worstCase.js');
  runWorstCaseScene({
    profile,
    stage,
    start: (conn, map, cls) => {
      const g = buildGame(stage, conn, map, audio, cls, portal, settingsOverlay);
      gameRef = g;
      bindResize(stage, g);
      return { callbacks: makeCallbacks(g), camera: g.camera, fog: g.fog, effects: g.effects };
    },
  });
}

/**
 * THE HOME SCENE's lifecycle (UX-DR25, rebuilt cycle 82): a real, seeded slice
 * of the game's own ocean breathing behind the DOM home — the shipped map,
 * radar, hulls, wake and fog, composed directly rather than imitated. It claims
 * worldRoot, chartRoot and the fog sprite (all empty + identity-transformed
 * pre-join) and animates off its OWN ticker callback — the game loop
 * (`startLoop`) only spins up post-connect. Torn down the moment we deploy (see
 * `startGame`), so the scene never fights the real world for the same roots.
 *
 * THE SCENE IS A BACKDROP AND IS THEREFORE SUBORDINATE TO THE MENU, in both
 * failure and timing. `stop` exists from the first line (so every call site can
 * hold it unconditionally) but the scene is CONSTRUCTED only when `start` is
 * called — after `showHome` has returned — and then only on the next animation
 * frame, for two independent reasons:
 *   • a throw in the constructor — map generation, a WebGL texture bake, a lost
 *     context — used to reject `main()` and leave the player staring at a blank
 *     page with NO MENU AT ALL. A backdrop must never be able to cost someone
 *     the PLAY button, so it is built inside a try/catch and a failure is logged
 *     and forgotten;
 *   • `generateMap` blocks the main thread for a measured 333ms steady-state /
 *     526ms first call, and it was doing so AFTER the loader reported 100% and
 *     BEFORE the menu existed — half a second of nothing on screen. Deferring
 *     past the frame that paints the menu buys that back at no cost to the
 *     picture, which nobody is looking at yet.
 */
function makeAmbient(stage: Stage): { start: () => void; stop: () => void } {
  let ambient: AmbientScene | null = null;
  // Latched, because the deferral opens a window `stop` can land in: a PLAY (or
  // the dev staged-scene branch) between the schedule and the frame would
  // otherwise be followed by a scene starting up behind the real world, with
  // nothing left to tear it down.
  let stopped = false;
  const tick = (t: Ticker): void => ambient?.update(t.deltaMS);
  return {
    start: () =>
      requestAnimationFrame(() => {
        if (stopped || ambient !== null) return;
        try {
          ambient = new AmbientScene(stage);
          stage.app.ticker.add(tick);
        } catch (err) {
          console.error('[home] ambient scene failed to start; the menu runs without it', err);
        }
      }),
    stop: () => {
      stopped = true;
      stage.app.ticker.remove(tick);
      ambient?.destroy();
      ambient = null;
    },
  };
}

/**
 * THE ONE PORTAL CONSTRUCTION SITE (Story 7.4).
 *
 * The real AdSense adapter is built only when a publisher ID was configured at
 * BUILD time. Without one there is no loader in the page and no `ads.txt` on the
 * site, so the null adapter is not a fallback but the honest answer: this build
 * has no ad layer. Either way the result is `safeAdapter`-wrapped, which is what
 * guarantees a misbehaving vendor can never block boot or strand a player — its
 * 35 s cap is the ONLY backstop for a blocked ad script, because a blocked
 * `adsbygoogle.js` fires no callback at all, not even `adBreakDone`.
 *
 * THE AUDIO DUCK IS WIRED BY CALLBACK, both ways: `ads/` never imports the audio
 * module and `audio/` never imports `ads/`. `audioAt` is a getter because the
 * boot ORDER is a portal contract (init → loadingProgress(0) → stage →
 * loadingProgress(1)) and the audio engine is built after the stage; an ad break
 * cannot happen until a match has ended, so it is always resolved by the time
 * either hook can fire.
 *
 * `muted` reads the SETTINGS STORE rather than the audio engine because
 * `adConfig({ sound })` is sent during `init()`, before the engine exists — and
 * the store is where that value lives anyway.
 */
function buildPortal(audioAt: () => Audio | null): PortalAdapter {
  return safeAdapter(
    isAdsConfigured()
      ? createAdsAdapter({
          muted: () => settings.current.muted,
          onBreakStart: () => audioAt()?.duck(),
          onBreakEnd: () => audioAt()?.unduck(),
        })
      : createNullAdapter(),
  );
}

async function main(): Promise<void> {
  // A tester's link carries the dev stack's key in its fragment (`#key=…`):
  // take it and strip it from the address bar before anything else runs, so no
  // later code can read it off the URL or send it anywhere (net/devKey.ts).
  adoptDevKey();
  // Design tokens first: inject the --hc-* CSS custom properties + type registers
  // before any DOM chrome (the menu below) builds, so every overlay resolves its
  // colors/fonts from the single token source (Story 1.11).
  injectTheme();
  // Build the tag and resolve any stored local override before anything else can
  // fire a funnel event. Since Story 7.4 this ALWAYS builds the tag (Consent
  // Mode ADVANCED — Google's CMP is delivered by the ad script, so there is no
  // pre-consent window left to withhold it across); the player's decision rides
  // consent signals, and the EEA/UK/CH region default is what holds until their
  // CMP answer arrives.
  analytics.boot();
  // The host ad-SDK seam: a real SDK requires init before any loading/gameplay
  // events, so encode that ordering now (init → loadingProgress(0) → stage load →
  // loadingProgress(1) → menu). The null adapter resolves immediately, so an
  // unconfigured build's boot timing is unchanged. The safeAdapter wrap
  // guarantees a misbehaving SDK can never block boot or any later lifecycle
  // moment.
  // STORY 7.4 PUT ADSENSE BEHIND THE SEAM — see `buildPortal`, which is the one
  // place that chooses between the AdSense adapter and the null one.
  let audioRef: Audio | null = null;
  const portal = buildPortal(() => audioRef);
  await portal.init();
  portal.loadingProgress(0);
  const stage = await createStage();
  portal.loadingProgress(1);
  document.getElementById('app')?.replaceChildren(stage.app.canvas);

  const audio = new Audio();
  audioRef = audio;
  const version = typeof __APP_VERSION__ === 'undefined' ? 'dev' : __APP_VERSION__;
  // Adopt the served home NOW, ahead of every branch that skips the home (a
  // resume, the staged scene): its links must never sit focusable under `#app`.
  servedHome(version);

  // The settings overlay outlives the join — and, since Story 6.3, it outlives
  // the STAGE too: the home gear and home ESC open it pre-connect, the same
  // instance is the in-match ESC surface, and the auto-requeue's in-place
  // teardown swaps the Pixi app underneath it. Hence `viewportWidth` reads the
  // stage through `shellRef` rather than capturing one.
  //
  // `onVisibility` is how the PRE-JOIN entry point works at all: the ratified z
  // register puts this overlay (1050) UNDER the fullscreen home (1100), so the
  // home has to yield — stop painting, stop hit-testing — for as long as the
  // overlay is up, whichever way it was opened or closed (gear, home ESC, the
  // panel's own CLOSE button, a confirmed RESET). See ui/home.ts homeYieldStyle.
  const settingsOverlay = new SettingsOverlay({
    store: settings,
    inMatch: inLiveMatch,
    onAbandon: abandonMatch,
    viewportWidth: () => shellRef?.stage.app.screen.width ?? 0,
    onVisibility: (visible) => homeRef?.setYielded(visible),
    // THE ONLY IN-PRODUCT ANALYTICS DOOR since Story 7.4 deleted the consent
    // card. `null` means no LOCAL override, which the row renders as ON — under
    // Consent Mode ADVANCED the global default grants analytics, so a player who
    // has set nothing is being measured and OFF would be a lie. It has no
    // authority over the three ad signals; those are Google's CMP's.
    consent: {
      granted: () => {
        const state = analytics.consentState();
        return state === 'undecided' ? null : state === 'granted';
      },
      set: (granted) => {
        if (granted) analytics.grantConsent();
        else analytics.denyConsent();
      },
    },
  });
  const shell: Shell = { stage, audio, portal, settingsOverlay, version };
  shellRef = shell;
  // Live effect: every stored setting is applied at boot and re-applied on every
  // change, so a reload restores exactly what the player left (the AC's
  // "takes effect live, persists across reload").
  setUiScaleVar(hudScale(settings.current, stage.app.screen.width, stage.app.screen.height));

  // THE READABILITY GATE's staged worst-case scene (Story 4.8, amendment 242),
  // and since Story 7.1 the NFR1 frame-budget subject as well. Reachable from
  // the DEV server or the PERF BUILD, and dead-stripped from the shipped build
  // — both terms fold to `false` there (see startStagedScene).
  if ((import.meta.env.DEV || __HC_PERF__) && stagedSceneRequested()) {
    // This branch returns BEFORE `enterPort`, which is where the ambient scene
    // is now built at all — so the staged scene gets `worldRoot` uncontested and
    // skips half a second of map generation it would only have thrown away.
    await startStagedScene(stage, audio, portal, settingsOverlay, stagedSceneProfile());
    return; // no home, no connection — the staged scene is the whole page
  }

  // ROOT MEANS RESUME (Story 6.7). Ahead of `enterPort` deliberately: a
  // successful resume never builds a home screen or an ambient scene at all, so
  // the player goes straight back to the ocean rather than watching the menu
  // paint and vanish.
  const resumed = await tryResumeMatch(shell);
  if (resumed === 'resumed') return;

  enterPort(shell, false); // the ordinary door: the home waits for PLAY
  if (resumed === 'failed') {
    // One plain sentence in the home's notice under CREATE | JOIN (Eric
    // 2026-11-27; EXPERIENCE.md: a failed connection surfaces on the home, never
    // a dead screen). The server icon is independent and keeps its probe.
    const line = resumeFailedStatus();
    homeRef?.setStatus(line.text, line.tone);
  }
}

main().catch((err) => {
  console.error('client boot failed', err);
});
