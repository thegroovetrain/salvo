// DRAWING THE OWN SHIP: the hull and its wake, the firing UX (arcs, reticle,
// main battery) and the aim preview.

import {
  boostedKinematics,
  CONFIG,
  draftedKinematics,
  type EquipmentId,
  equipmentReloadMs,
  isMineEquipment,
  type WeaponAmmo,
} from '@salvo/shared';
import { CLIENT_CONFIG } from '../config.js';
import { relationStroke } from '../hullArt/relationColor.js';
import { ownSettle } from '../render/sinkSettle.js';
import type { BroadsideArcs, MainBatteryView } from '../render/firing.js';
import { computeAimPreview, type PreviewShip, previewTint } from '../render/aimPreview.js';
import {
  batteryClampMark,
  clickInArc,
  isTorpedoItem,
  mainBatteryAim,
  weaponReachU,
} from '../render/weaponArc.js';
import type { WakeHull } from '../render/wake.js';
import type { OwnZone } from '../render/litZones.js';
import { FLASH_ELEMENTS } from '../render/flashBudget.js';
import { conning, type OwnStatus, reloadFraction } from '../render/hud.js';
import { isClickDenied } from '../render/deniedFire.js';
import { worldAim } from '../input/mouse.js';
import { mineDropSpot } from '../sim/mineDrop.js';
import { torpedoClickPrediction } from '../sim/ownLaunchersTick.js';
import { batteryWouldFire } from '../sim/ownBatteryTick.js';
import type { RenderPose } from '../sim/prediction.js';
import type { MatchUx } from '../ui/phase.js';
import type { ChromeBarView } from '../ui/chromeBar.js';
import { aimColorTint, settings } from '../settings/store.js';
import { claimPulseFlash, drivePulses, updateConsoles } from './consoleHud.js';
import { hudHeight, hudWidth } from './frameLoop.js';
import type { Game } from './gameTypes.js';
import { relationFor, updateOwnPlate } from './matchChrome.js';
import { ownBatteryPose, ownWeaponAt, predictedHeading } from './ownFireControl.js';
import { atStartLine } from './ownState.js';
import { frameAttention } from './renderAlive.js';
import { driveCameraPan } from './spectateView.js';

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
export function wakeHulls(g: Game, pose: RenderPose | null, now: number): WakeHull[] {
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
export function renderOwn(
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
export function slotHasRound(g: Game, slot: number, a: WeaponAmmo | null, aim: number, aimDist: number): boolean {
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
