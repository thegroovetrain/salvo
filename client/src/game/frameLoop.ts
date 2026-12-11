// THE LOOP: UI scale and HUD geometry, the per-frame and per-tick callbacks
// (`makeCallbacks`), contact bodies and contact FX, frame-failure reporting,
// and the resize / visibility bindings.

import { type ContactBody, hullEnvelope } from '@salvo/shared';
import { CLIENT_CONFIG } from '../config.js';
import { applyCamera, type Stage } from '../render/stage.js';
import { relationStroke } from '../hullArt/relationColor.js';
import type { PlateFrame } from '../render/contacts.js';
import { renderChartMarks } from '../render/chartMarks.js';
import { type ScreenPoint, worldAim, worldAimDist } from '../input/mouse.js';
import type { Aiming } from '../sim/inputSampler.js';
import { stepOwnLaunchers } from '../sim/ownLaunchersTick.js';
import { stepOwnBattery } from '../sim/ownBatteryTick.js';
import type { LoopCallbacks, LoopPhase } from '../app/loop.js';
import type { RenderPose } from '../sim/prediction.js';
import { supplyChartFrom } from '../sim/supplyChart.js';
import { bleedSpeed } from '../sim/contactBleed.js';
import { hudScale, settings } from '../settings/store.js';
import { setUiScaleVar } from '../ui/theme.js';
import type { Game } from './gameTypes.js';
import { updateMatchAudioCues, updateShipAudio } from './matchAudio.js';
import { relationFor, rosterNameOrNull, updateBounty } from './matchChrome.js';
import { updateEliminationUx } from './matchResults.js';
import { syncOfferGroup } from './offerSpend.js';
import {
  consumePrimeOnFire,
  consumePrimeOnRelease,
  ownBatteryGate,
  ownBatteryPose,
  stampOwnStream,
  toggleOutOfStock,
} from './ownFireControl.js';
import {
  atStartLine,
  helmAxes,
  matchUxFromRoom,
  publicState,
  updateMatchEpoch,
  zoneView,
} from './ownState.js';
import { renderAlive } from './renderAlive.js';
import { renderSpectate } from './spectateView.js';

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
export function hudWidth(g: Game): number {
  return g.stage.app.screen.width / g.uiScale;
}

/** Viewport height in the (possibly scaled) HUD's own coordinate space. */
export function hudHeight(g: Game): number {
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
export function clampToChevronBox(g: Game, p: ScreenPoint): ScreenPoint {
  const { width, height } = g.stage.app.screen;
  const i = Math.min(CLIENT_CONFIG.foghorn.chevron.insetPx, width / 2, height / 2);
  return { x: Math.max(i, Math.min(width - i, p.x)), y: Math.max(i, Math.min(height - i, p.y)) };
}

export function renderFoghorn(g: Game, now: number, origin: ScreenPoint): void {
  g.foghorn.render(now, origin.x, origin.y, g.stage.app.screen.width, g.stage.app.screen.height);
}

/** A raw screen point projected into the HUD's coordinate space (hover/hit-test). */
export function hudPoint(g: Game, p: ScreenPoint): ScreenPoint {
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

export function makeCallbacks(g: Game): LoopCallbacks {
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
export function updateContactFx(g: Game, pose: RenderPose | null, nowMs: number): void {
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
export function reportFrameFailure(g: Game, err: unknown, phase: LoopPhase): void {
  const you = g.state.net.you;
  console.error(
    `[app] frame ${phase} threw — the loop contained it`,
    { cls: you?.cls ?? null, cards: you?.cards ?? [], spectating: g.state.spectating },
    err,
  );
}

/** Trailing-edge debounce (ms) for the fog re-bake during drag-resizing. */
export const FOG_REBAKE_DEBOUNCE_MS = 150;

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
export function bindResize(stage: Stage, game: Game): () => void {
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
  // NOT: a resize inside the debounce window before the collapse requeue's
  // teardown (game/wayOut.ts) would fire this timer against a session that
  // has ended.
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
 *  Returns a disposer (Story 6.3): these listeners `send` on the room, so a
 *  teardown that left them attached would post input into a socket the
 *  session has already left. */
export function bindVisibility(game: Game): () => void {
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
