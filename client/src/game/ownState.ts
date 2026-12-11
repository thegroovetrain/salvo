// READING THE OWN SHIP AND THE ROOM: the own pose, ammo and status the HUD and
// the predictor read each frame, and the public match state (phase, zone,
// start line) off the Colyseus schema.

import {
  CATALOG,
  DEFAULT_SHIFT,
  type EffectiveStats,
  type EquipmentId,
  equipmentMaxAmmo,
  type OwnShip,
  type ShiftId,
  type ShipClassId,
  slotsWithCards,
  type WeaponAmmo,
} from '@salvo/shared';
import { CLIENT_CONFIG } from '../config.js';
import { type OwnStatus, victimWindows } from '../render/hud.js';
import type { Axes } from '../input/keyboard.js';
import { isSinkingNow } from '../sim/sinkingWindow.js';
import { type ZoneView, zoneViewFrom } from '../sim/zoneView.js';
import type { RenderPose } from '../sim/prediction.js';
import type { SupplyPlane } from '../sim/supplyChart.js';
import { showBanner } from '../util/banner.js';
import { boardingCount, epochLatchReset, heldAtStartLine, matchUx, type MatchUx } from '../ui/phase.js';
import { freshScore } from '../score.js';
import type { Game } from './gameTypes.js';
import { resetOwnOrders } from './matchResults.js';

/** Toggle predict <-> interp (A/B comparison per the plan). Key: P. */
export function toggleMode(g: Game): void {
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
export function renderRadarDisplay(g: Game, pose: RenderPose | null): void {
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

export function ownPose(g: Game, alpha: number, frameDt: number): RenderPose | null {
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
export function slotIdsFor(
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
export function ownAmmo(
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
export function boostUntilNow(g: Game): number {
  if (g.state.mode === 'predict' && g.predictor.isInitialized) return g.predictor.boostUntilEstimate;
  return g.state.net.you?.boostUntil ?? 0;
}

/** Derive HUD/combat status from the latest server own-ship + respawn ETA. */
export function ownStatus(g: Game): OwnStatus {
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
  /** THE BOARDING COUNT (Story 13.5, amendment 39 (f) Q5) — count-only
   *  mirrors, live while matchPhase is 'waiting' (see ui/phase.ts boardingCount). */
  boardedCaptains?: number;
  expectedCaptains?: number;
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

export function publicState(g: Game): PublicState {
  return (g.room.state ?? {}) as PublicState;
}

/** Read the public zone plane off the polled room schema (fail-safe to idle) —
 *  the pure derivation (shared zoneLiveState + the stale-boundary guard) lives
 *  in sim/zoneView.ts so it stays unit-testable without Pixi. */
export function zoneView(g: Game, now: number): ZoneView {
  return zoneViewFrom(publicState(g), g.mapRadius, now);
}

/** Read the public match plane and map it to HUD strings. */
export function matchUxFromRoom(g: Game, now: number): MatchUx {
  const s = publicState(g);
  const phase = s.matchPhase ?? 'waiting';
  const boarding = boardingCount(phase, s.boardedCaptains ?? 0, s.expectedCaptains ?? 0);
  return matchUx(phase, s.players?.size ?? 1, s.countdownEndT ?? 0, now, boarding);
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
export function atStartLine(g: Game | null): boolean {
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
export function helmAxes(g: Game): Axes {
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
export function updateMatchEpoch(g: Game): void {
  const phase = publicState(g).matchPhase ?? 'waiting';
  const prev = g.scorePhase;
  if (phase === prev) return;
  g.scorePhase = phase;
  if (!epochLatchReset(prev, phase)) return;
  g.score = freshScore();
  resetOwnOrders(g);
}
