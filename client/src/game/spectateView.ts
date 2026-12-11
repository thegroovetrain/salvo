// THE SPECTATE FRAME: entering spectate, the follow / free-pan camera, the own
// wreck's settle, and `renderSpectate`.

import { CLIENT_CONFIG } from '../config.js';
import { NO_SOFTENING } from '../render/contacts.js';
import { spectateSettle } from '../render/sinkSettle.js';
import {
  followSpectateTarget,
  pickSpectateTarget,
  shouldEngageFreePan,
  spectatePan,
} from '../render/spectate.js';
import type { Axes } from '../input/keyboard.js';
import type { ZoneView } from '../sim/zoneView.js';
import { OPEN_LATCHES } from '../sim/abilityLatch.js';
import { type MatchUx, spectateBannerText } from '../ui/phase.js';
import { motionIntensity, settings } from '../settings/store.js';
import { hideConsoles } from './consoleHud.js';
import { hudHeight, hudWidth, renderFoghorn } from './frameLoop.js';
import type { Game } from './gameTypes.js';
import { chromeBarView, ownWreckPose, updateOwnPlate } from './matchChrome.js';
import { wakeHulls } from './ownRender.js';
import { publicState, renderRadarDisplay } from './ownState.js';
import { updateZone } from './renderAlive.js';
import { cancelZoomFogRebake, feedCameraRing } from './zoom.js';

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
 * a missing `you` must read as afloat here, never as a wreck (the game's
 * standing `alive ?? true` trap).
 */
export function enterSpectateVisuals(g: Game): void {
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
export function driveCameraPan(g: Game, frameDt: number, wasd: boolean): void {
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

export function renderSpectate(g: Game, frameDt: number, now: number, nowMs: number, zv: ZoneView, mu: MatchUx): void {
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
