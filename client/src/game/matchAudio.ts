// THE MATCH'S SOUND: the ship audio frame (engine, remote hulls, sinking), the
// once-per-match cues off the phase, and mute.

import { CONFIG, type OwnShip } from '@salvo/shared';
import { CLIENT_CONFIG } from '../config.js';
import type { Stage } from '../render/stage.js';
import { GrindCue } from '../audio/grindCue.js';
import { conningFlag, isSinkingNow } from '../sim/sinkingWindow.js';
import type { SupplyChartRow } from '../sim/supplyChart.js';
import { ContactFx } from '../render/contactFx.js';
import { showBanner } from '../util/banner.js';
import { secondsUntil } from '../ui/phase.js';
import { type EngineFrame, type RemoteHull, sinkingProgress, speedFraction } from '../audio/engineMix.js';
import { audioCues, telegraphTone } from '../audio/tones.js';
import type { Game } from './gameTypes.js';
import { boostUntilNow, helmAxes, publicState } from './ownState.js';

/** The engine telegraph's click (Story 10.13): one recipe, pitched up for
 *  ringing ahead and down for astern; the legacy tone keeps its own pair. */
export function telegraphCue(dir: number): { pitch: number; fallback: ReturnType<typeof telegraphTone> } {
  const { telegraphAheadPitch, telegraphAsternPitch } = CLIENT_CONFIG.audio;
  return { pitch: dir > 0 ? telegraphAheadPitch : telegraphAsternPitch, fallback: telegraphTone(dir) };
}

/** The hull-contact scrape (Story 10.13): ContactFx asks every 120 ms while
 *  grinding and says when the scrape ends; audio/grindCue.ts starts a ~1.5 s
 *  shot every `grindCuePeriodMs` (overlapping into one continuous scrape whose
 *  level follows the bleed) and stops the live shots at the end. */
export function contactFx(stage: Stage, cue: GrindCue): ContactFx {
  return new ContactFx(stage.layers.burstFx, (gain) => cue.play(gain), () => cue.end());
}

/**
 * STOP AND HOLD THE SHIP AUDIO (Story 10.13 review P1 / P4 / P5): the engines,
 * the storm bed, the klaxon, the grind and the sink insert — on a session
 * teardown, a lost room, a hidden tab or a dropped connection. `resumeShipAudio`
 * undoes it (edge detectors re-seeded); a teardown never resumes.
 */
export function haltShipAudio(g: Game): void {
  g.engineMix.halt();
  g.grindCue.end();
  g.audio.setSinkFade(null, { immediate: true });
}

export function resumeShipAudio(g: Game): void {
  if (document.hidden || g.returning) return; // the hidden-tab / teardown halt still holds
  g.engineMix.resume();
}

/** Halt the ship audio while the tab is hidden (the rAF loop does not run, so
 *  nothing would ever release it) and resume on return. Returns a disposer. */
export function bindAudioVisibility(g: Game): () => void {
  const onChange = (): void => {
    if (document.hidden) haltShipAudio(g);
    else if (!g.reconnecting) resumeShipAudio(g);
  };
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

/** Story 10.13: this frame's ship audio (audio/engineMix.ts decides). */
export function updateShipAudio(g: Game, now: number): void {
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
export function updateMatchAudioCues(g: Game, now: number): void {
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

/** Toggle master mute (M key), persisted through the settings store. */
export function toggleMute(game: Game): void {
  game.audio.toggleMute();
  // Suppress the transient toast while reconnecting so it can't displace the
  // persistent RECONNECTING banner (mute still toggles).
  if (!game.reconnecting) showBanner(game.audio.muted ? 'MUTED' : 'UNMUTED', { autoHideMs: 1200 });
}
