// THE LIVE MATCH'S STATE: the `Game` every loop closure shares, assembled once
// at join (game/session.ts `buildGame`), and the console readout cache.

import type { Room } from '@colyseus/sdk';
import type { EffectiveStats, EquipmentId, Island, ShipClassId } from '@salvo/shared';
import type { GameState } from '../state.js';
import type { Stage } from '../render/stage.js';
import type { MapChart } from '../render/map.js';
import { Camera } from '../render/camera.js';
import { ShipView } from '../render/ships.js';
import { ContactViews, type HullSoftness } from '../render/contacts.js';
import { NameplateLayer } from '../render/nameplates.js';
import { Projectiles } from '../render/projectiles.js';
import { FiringUX } from '../render/firing.js';
import { AimPreview } from '../render/aimPreview.js';
import { Effects } from '../render/effects.js';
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
import type { RainEye, SmokeDiscSlot } from '../render/rainSight.js';
import { Fire } from '../render/fire.js';
import { Foghorn } from '../render/foghorn.js';
import { Fog } from '../render/fog.js';
import { FlashBursts } from '../render/flashBurst.js';
import { FlashWhiteout } from '../ui/flashWhiteout.js';
import { Radar } from '../render/radar.js';
import { RadarDisplay } from '../render/radarDisplay.js';
import { Zone } from '../render/zone.js';
import type { FlashBudget } from '../render/flashBudget.js';
import { Hud } from '../render/hud.js';
import { ABILITY_KINDS, type ConsoleLayout, WEAPON_ROW_KINDS } from '../render/console/layout.js';
import type { CardStatRow } from '../ui/boonCopy.js';
import {
  NO_SHIFT_WINDOW,
  type PreviewMarks,
  type Readout,
  type RowTable,
  type ShiftWindow,
} from '../render/console/readouts.js';
import { HudBar } from '../render/console/hudBar.js';
import type { FlyoutModel, FoldPair, PreviewTarget } from '../render/console/flyout.js';
import { type FlyoutItem, HudFlyout } from '../ui/hudFlyout.js';
import type { SpectateFollow } from '../render/spectate.js';
import { ShakeDriver } from '../render/shake.js';
import { DenialDedup, DeniedPulse } from '../render/deniedFire.js';
import type { ToneFloor } from '../render/gunneryFeed.js';
import { GrindCue } from '../audio/grindCue.js';
import { KeyboardInput } from '../input/keyboard.js';
import type { SpendLatch } from '../ui/offerCore.js';
import { OfferGroup } from '../ui/offerGroup.js';
import { MouseInput } from '../input/mouse.js';
import { InputSampler } from '../sim/inputSampler.js';
import type { ToggleState } from '../sim/toggleSelect.js';
import { OwnFireLatch } from '../sim/ownFire.js';
import { OwnBattery } from '../sim/ownBattery.js';
import { OwnLaunchers } from '../sim/ownLaunchers.js';
import type { AbilityLatches } from '../sim/abilityLatch.js';
import { ServerClock } from '../net/clock.js';
import { ContactStore, SnapshotBuffer } from '../net/snapshots.js';
import { Predictor } from '../sim/prediction.js';
import { ContactBodies } from '../sim/contactBodies.js';
import type { SupplyChartRow } from '../sim/supplyChart.js';
import { ContactFx } from '../render/contactFx.js';
import type { ResultsView } from '../ui/results.js';
import { SettingsOverlay } from '../ui/settings.js';
import type { ScoreState } from '../score.js';
import { Audio } from '../audio/context.js';
import { EngineMix } from '../audio/engineMix.js';
import type { AudioCueState } from '../audio/tones.js';
import type { Marble } from '../app/marbleBag.js';
import type { PortalAdapter } from '../portal/portalAdapter.js';

/** Everything the loop closures share, assembled once at join. */
export interface Game {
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
  /** A way out is already scheduled/underway (game/wayOut.ts). This session is
   *  over: it is what stops the socket close behind an exit from starting a
   *  second one. */
  returning: boolean;
  /** THE way-out chain (app/returnToPort.ts), latched + always settling to one
   *  navigation. Shared by the results button, results-phase Enter/ESC and
   *  ABANDON MATCH. */
  returnToPort: () => void;
  /**
   * THE COLLAPSE REQUEUE CHAIN (app/requeue.ts, Story 6.3; Story 13.5, R11) —
   * latched, and always settling to the hand-back: the site re-joins the
   * queues with NO press from the captain. Driven by the arena's `rq` signal
   * and by nothing else: an ordinary match-end disconnect leaves and waits.
   */
  requeue: () => void;
  /**
   * Everything this session attached OUTSIDE the Pixi app and must detach when
   * it ends: the loop's ticker callback, the visibility/blur listeners and the
   * wheel-zoom listener. The collapse requeue tears the session down ahead of
   * its navigation (game/wayOut.ts `endSession`), and a stale listener here
   * would drive a dead room — `sendNeutralInput` alone would `send` into a
   * socket we have already left.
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
  /** This match's marble (app/marbleBag.ts), once drawn — see game/wayOut.ts
   *  `drawBreakOnce`. Null until the score screen opens or the captain leaves. */
  breakMarble: Marble | null;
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
export interface ConsoleCache {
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

export function freshConsoleCache(): ConsoleCache {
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
