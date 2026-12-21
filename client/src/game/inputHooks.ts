// INPUT INTO THE LIVE MATCH: the viewport (camera, keyboard, mouse, own hull
// view), the keyboard chokepoint's hooks, the combat lockout, and the ability /
// Shift / foghorn presses with their denied feedback.

import {
  abilityCode,
  type AbilityId,
  CONFIG,
  type CooldownAbilityId,
  effectiveStats,
  type GameMap,
  hullSilhouette,
  type ShipClassId,
  SLOT_BOOST,
} from '@salvo/shared';
import { CLIENT_CONFIG } from '../config.js';
import type { Stage } from '../render/stage.js';
import { Camera } from '../render/camera.js';
import { ShipView } from '../render/ships.js';
import { relationStyle } from '../hullArt/relationColor.js';
import { Effects } from '../render/effects.js';
import type { OwnStatus } from '../render/hud.js';
import { abilitySource, DeniedPulse } from '../render/deniedFire.js';
import { abilitySquare, HOTBAR_SQUARE_COUNT, squareOfAbility } from '../render/hotbarSquares.js';
import { deniedFeedbackHasNoTwin } from '../audio/deniedCue.js';
import {
  cooldownAbilityDenied,
  type KeyboardHooks,
  KeyboardInput,
  slotHoldsAbility,
} from '../input/keyboard.js';
import { OfferGroup } from '../ui/offerGroup.js';
import { MouseInput, type ScreenPoint } from '../input/mouse.js';
import { abilityPressDenied, hornPressVerdict } from '../sim/inputSampler.js';
import { conningFlag, isSinkingNow } from '../sim/sinkingWindow.js';
import { latchHolds, latchPress } from '../sim/abilityLatch.js';
import { Predictor } from '../sim/prediction.js';
import { resultsVisible } from '../ui/results.js';
import { Audio } from '../audio/context.js';
import type { Game } from './gameTypes.js';
import { telegraphCue, toggleMute } from './matchAudio.js';
import { handleConfirm, handleEscape, handleOfferPick, tryMulligan } from './offerSpend.js';
import { atStartLine, boostUntilNow, ownAmmo, toggleMode } from './ownState.js';
import { handleZoomStep } from './zoom.js';

// --- game assembly -------------------------------------------------------------

/** Camera + input + own-hull-view/effects setup, factored out of buildGame() to keep it lean. */
export function setupViewport(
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
export function makePredictor(map: GameMap, cls: ShipClassId): Predictor {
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
export function conningNow(g: Game | null): boolean | undefined {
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
export function playDenied(g: Game): void {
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
 * life itself (onFoghorn's doc: "alive, spectating, cooldown — is the game's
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
export function keyboardHooks(getG: () => Game | null, audio: Audio): KeyboardHooks {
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
export function modalOpen(g: Game | null): boolean {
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
export function combatLocked(g: Game | null): boolean {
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
    // (onFoghorn's doc: "alive, spectating, cooldown — is the game's call").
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
export function offerGroupHooks(getG: () => Game | null): ConstructorParameters<typeof OfferGroup>[0] {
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
export function abilityFeedbackState(): Pick<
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
export function activeWindows(g: Game, status: OwnStatus): number[] {
  const now = g.clock.serverNow();
  const until: Partial<Record<string, number>> = {
    boost: boostUntilNow(g),
    hunker: g.state.net.you?.hunkerUntil ?? 0,
  };
  return status.loadout.map((id) => Math.max(0, (id === null ? 0 : until[id] ?? 0) - now));
}
