// THE OWN SHIP'S FIRE CONTROL: click prediction for the battery and the
// torpedo tubes, the own-fire latch, prime and toggle selection, and the
// server's denials.

import {
  abilityFromCode,
  type DeniedView,
  EQUIPMENT_IS_WEAPON,
  type EquipmentId,
  equipmentReloadMs,
  type InputMsg,
} from '@salvo/shared';
import type { OwnFire } from '../render/projectiles.js';
import { clickInArc, isTorpedoItem } from '../render/weaponArc.js';
import { denialSource } from '../render/deniedFire.js';
import { squareOfAbility } from '../render/hotbarSquares.js';
import { shouldConsumePrime } from '../sim/inputSampler.js';
import { recordShot, toggleBackstop } from '../sim/toggleSelect.js';
import { predictTorpedoClick, torpedoClickPrediction } from '../sim/ownLaunchersTick.js';
import { latchRelease } from '../sim/abilityLatch.js';
import { batteryClickPrediction, type OwnBatteryGate, predictBatteryClick } from '../sim/ownBatteryTick.js';
import { settings } from '../settings/store.js';
import type { Game } from './gameTypes.js';
import { conningNow, playDenied } from './inputHooks.js';
import { slotHasRound } from './ownRender.js';
import { atStartLine } from './ownState.js';

/**
 * The heading the fire-arc gate should use: the CLIENT-PREDICTED heading (the
 * same source renderFiring's `pose.heading` derives from — predictor.predicted),
 * NOT the stale server-echo `you.heading`. At click time the predicted hull has
 * already turned; gating a skillshot on the server echo would deny/consume a
 * bow-arc torpedo click the player sees as in-arc. Falls back to the server echo
 * only in raw (non-predict) debug mode or before prediction initializes.
 */
export function predictedHeading(g: Game): number {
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
export function stampOwnStream(g: Game, sec: boolean): void {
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
export function ownBatteryGate(g: Game): OwnBatteryGate {
  return {
    afloat: g.state.net.you?.alive === true,
    weaponsLive: conningNow(g) === true && !atStartLine(g),
  };
}

/** The pose the own battery steps from: the PREDICTED hull (the pose the
 *  outgoing input will be applied to), else the last server echo. */
export function ownBatteryPose(g: Game): { x: number; y: number; heading: number } | null {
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
export function ownWeaponAt(g: Game, slot: number): EquipmentId | null {
  return g.ownSlots[slot] ?? null;
}

/**
 * CLAIM the latch for an own-looking reveal: the weapon behind our most recent
 * shot, or null once it has gone stale, was already claimed, or was never set.
 * Consuming (one click is one round — see sim/ownFire.ts), so this is called
 * exactly once per reveal, and only for a reveal already on our own hull.
 */
export function ownFireWeapon(g: Game): OwnFire {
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
export function toggleOutOfStock(g: Game): void {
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

export function consumePrimeOnFire(g: Game, primedSlot: number, aim: number, aimDist: number, wire: Pick<InputMsg, 'fireSeq' | 'seq'>): void {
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
export function consumePrimeOnRelease(g: Game): void {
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
export function handleServerDenial(g: Game, d: DeniedView): void {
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
