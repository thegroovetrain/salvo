// THE ALIVE FRAME: dazzle and whiteout, fog softness and zone holes, the zone,
// the hp stings, the attention arbitration, and `renderAlive` itself.

import { CONFIG, effectiveHullSight, effectiveSight, isOutside, zoneRingRadii } from '@salvo/shared';
import type { Point } from '../render/camera.js';
import { type HullSoftness, NO_SOFTENING } from '../render/contacts.js';
import { litZoneFade, ownActiveZones, type OwnZone } from '../render/litZones.js';
import { type RainEye, smokeDiscsInto, type SmokeDiscSlot } from '../render/rainSight.js';
import { type FogHole, hullSightSoftness } from '../render/fog.js';
import { whiteoutModel, type WhiteoutScreen } from '../ui/flashWhiteout.js';
import { freezeAtDimKeyframe, tier1Active, tier2Active } from '../render/attention.js';
import type { OwnStatus } from '../render/hud.js';
import { hullFraction } from '../render/console/readouts.js';
import type { ZoneView } from '../sim/zoneView.js';
import type { RenderPose } from '../sim/prediction.js';
import type { MatchUx } from '../ui/phase.js';
import { resultsVisible } from '../ui/results.js';
import { motionIntensity, settings } from '../settings/store.js';
import { hpStingCueAt, ownHpFrac } from '../audio/hpSting.js';
import { hideConsolesTransient } from './consoleHud.js';
import { clampToChevronBox, renderFoghorn, updateContactFx } from './frameLoop.js';
import type { Game } from './gameTypes.js';
import { chromeBarView } from './matchChrome.js';
import { renderOwn } from './ownRender.js';
import { atStartLine, ownPose, ownStatus, renderRadarDisplay } from './ownState.js';
import { feedCameraRing } from './zoom.js';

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
export function updateZone(
  g: Game,
  zv: ZoneView,
  inStorm: boolean,
  tier1: boolean,
  now: number,
  nowMs: number,
): void {
  g.zone.update({
    // Pre-match (idle) the storm is drawn around the OPENING ring — ring 0 is
    // always the map-centred, seed-free first ring — so the countdown shows the
    // storm the match starts with (Eric 2026-12-21, epic-13 amendment 67).
    cur: zv.state === 'idle' ? { cx: 0, cy: 0, r: zoneRingRadii(g.mapRadius, CONFIG.zone)[0] } : zv.cur,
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
 * IT LIVES HERE AND NOWHERE ELSE because this is the only place that holds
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
export function frameAttention(g: Game, status: OwnStatus, inStorm: boolean, ringUrgent: boolean, nowMs: number): AttentionFrame {
  const tier1 = ownTier1(g, status, nowMs);
  const tier2 = tier2Active({ inStorm, ringUrgent });
  return { tier1, tier2, freeze: freezeAtDimKeyframe(tier1, tier2) };
}

export function renderAlive(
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
export function armSmokeReach(g: Game): void {
  const pool: SmokeDiscSlot[] = [];
  const out: SmokeDiscSlot[] = [];
  g.fogField.setSmokeSource((tMs) => smokeDiscsInto(g.state.net.clouds ?? [], tMs, pool, out));
}
