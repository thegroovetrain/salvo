// Audio tone map (audio/tones.ts): pure event-kind -> tone-id mapping,
// spec-table completeness, and the match-phase cue
// edge-detectors. audio/context.ts (the AudioContext adapter) is a thin,
// untested adapter per convention — this file covers everything pure.

import { describe, it, expect } from 'vitest';
import { CATALOG, CONFIG, type LineKind } from '@salvo/shared';
import { CLIENT_CONFIG } from '../config.js';
import {
  TONES,
  FIT_KINDS,
  fitDetune,
  fitTone,
  telegraphTone,
  hpBandEdge,
  worldCue,
  worldPlacement,
  fitPitch,
  fitGain,
  audioCues,
  INITIAL_CUE_STATE,
  type ToneId,
  type AudioCueState,
} from '../audio/tones.js';

const ALL_TONE_IDS: ToneId[] = [
  'fireGun',
  'fireTorp',
  'fireMine',
  'fireStarShells',
  'denied',
  'damage',
  'kill',
  'point',
  'fitCommon',
  'fitRare',
  'fitExclusive',
  'heal',
  'burn',
  'hitCall',
  'slowed',
  'dazzled',
  'sink',
  'bounty',
  // the SOUND MAP (Story 4.7) — the six world cues
  'gunReport',
  'impact',
  'splash',
  'sunkWitness',
  'hpHurt',
  'hpCritical',
  'tick',
  'matchStart',
  'telegraphUp',
  'telegraphDown',
  // HULL CONTACT (Story 9.5) — the sliding scrape
  'grind',
];

describe('TONES — spec table completeness', () => {
  it('has a spec for every ToneId with positive, finite envelope values', () => {
    for (const id of ALL_TONE_IDS) {
      const spec = TONES[id];
      expect(spec).toBeDefined();
      expect(spec.freqStart).toBeGreaterThan(0);
      expect(spec.freqMid).toBeGreaterThan(0);
      expect(spec.freqEnd).toBeGreaterThan(0);
      expect(spec.duration).toBeGreaterThan(0);
      expect(spec.volume).toBeGreaterThan(0);
      expect(spec.volume).toBeLessThanOrEqual(1);
    }
  });

  it('carries no extra/undocumented tone ids beyond the known set', () => {
    expect(Object.keys(TONES).sort()).toEqual([...ALL_TONE_IDS].sort());
  });

  // Story 4.5 / amendment 57. The ~1.8s foghorn got its OWN play path
  // (Audio.playHorn + audio/horns.ts) precisely so this ceiling would not have
  // to move for it. If a horn ever appears in TONES, or MAX_TONE_S drifts up to
  // accommodate one, the ceiling has stopped meaning anything for the short cues
  // it was written for — which is the thing that ruling protected.
  it('holds no horn — the horn rides its own path, never an exemption from the short-tone ceiling', () => {
    expect(Object.keys(TONES)).not.toContain('foghorn');
    expect(Object.keys(TONES).filter((id) => /horn/i.test(id))).toEqual([]);
  });
});

describe('grind tone (Story 9.5) — the retriggered sliding scrape', () => {
  it('peaks at the feel knob', () => {
    expect(TONES.grind.volume).toBe(CLIENT_CONFIG.contactFx.grindGainMax);
  });
});

describe('telegraphTone — detent-click direction', () => {
  it('rings up (ahead) vs down (astern) to distinct tones', () => {
    expect(telegraphTone(1)).toBe('telegraphUp');
    expect(telegraphTone(-1)).toBe('telegraphDown');
  });
});

describe('the FIT family (Story 2.9) — kind routing', () => {
  it('routes a card KIND to its cue, and fails OPEN (never silent) on junk', () => {
    // Story 8.1: rarity is deleted with the v2 catalog — the kind is the one
    // audible axis now, and an EQUIPMENT fit (a whole new weapon) is the fuller
    // cue the RARE tier used to own.
    expect(fitTone('equipment')).toBe('fitRare');
    expect(fitTone('ladder')).toBe('fitCommon');
    expect(fitTone('addon')).toBe('fitCommon');
    expect(fitTone(undefined)).toBe('fitCommon');
    expect(fitTone('legendary' as LineKind)).toBe('fitCommon');
  });

  it('every catalog line maps to a fit cue with a real spec (no silent fit)', () => {
    const silent = Object.values(CATALOG).filter((line) => TONES[fitTone(line.kind)] === undefined);
    expect(silent).toEqual([]);
  });
});

describe('audioCues — countdown tick + match-start edge detection', () => {
  it('ticks once per second inside the last 5s of countdown', () => {
    let state = INITIAL_CUE_STATE;
    const r1 = audioCues(state, 'countdown', 5);
    expect(r1.tick).toBe(true);
    state = r1.state;
    // Same second again (called again this frame, or a re-render at the same tick): no re-fire.
    const r2 = audioCues(state, 'countdown', 5);
    expect(r2.tick).toBe(false);
    state = r2.state;
    // Next second: fires again.
    const r3 = audioCues(state, 'countdown', 4);
    expect(r3.tick).toBe(true);
  });

  it('does not tick outside the last-5s window', () => {
    const r = audioCues(INITIAL_CUE_STATE, 'countdown', 6);
    expect(r.tick).toBe(false);
  });

  it('does not tick outside the countdown phase', () => {
    const r = audioCues(INITIAL_CUE_STATE, 'waiting', 2);
    expect(r.tick).toBe(false);
  });

  it('fires matchStart exactly once on the waiting/countdown -> active transition', () => {
    let state: AudioCueState = { lastPhase: 'countdown', lastTickSec: 1 };
    const r1 = audioCues(state, 'active', 0);
    expect(r1.matchStart).toBe(true);
    state = r1.state;
    const r2 = audioCues(state, 'active', 0);
    expect(r2.matchStart).toBe(false); // already active — no repeat
  });

  it('does not fire matchStart for a phase that was already active', () => {
    const state: AudioCueState = { lastPhase: 'active', lastTickSec: null };
    expect(audioCues(state, 'active', 0).matchStart).toBe(false);
  });

  // --- Story 7.2, Eric ruling R13: the refresh-resume false start ----------
  //
  // The defect these pin: INITIAL_CUE_STATE.lastPhase is 'connecting', meaning
  // "the match plane has not been observed yet" — but the edge rule reads it as
  // an ordinary previous phase, so resuming INTO a live match manufactured a
  // match-start for a match that began minutes ago. It fired the horn and
  // portal.matchStart(); Story 7.2 hangs a funnel event on the same edge.

  it('WITHOUT the suppressor, a resume seed manufactures a false match start', () => {
    // This is the shipped defect, pinned so the fix cannot be quietly undone by
    // "simplifying" the caller: the seed alone still produces the bad edge.
    expect(audioCues(INITIAL_CUE_STATE, 'active', 0).matchStart).toBe(true);
  });

  it('suppressStart kills that edge', () => {
    expect(audioCues(INITIAL_CUE_STATE, 'active', 0, true).matchStart).toBe(false);
  });

  it('suppressStart does NOT swallow the countdown tick', () => {
    // A player who resumes mid-countdown should still hear it. This is why the
    // fix is a parameter on the start edge and not an early return in the caller.
    const r = audioCues(INITIAL_CUE_STATE, 'countdown', 3, true);
    expect(r.tick).toBe(true);
    expect(r.matchStart).toBe(false);
  });

  it('suppressStart leaves the returned state byte-identical', () => {
    // The suppressor must not corrupt the edge detector it is protecting: the
    // NEXT frame has to behave exactly as if nothing had been suppressed.
    const plain = audioCues(INITIAL_CUE_STATE, 'active', 0);
    const held = audioCues(INITIAL_CUE_STATE, 'active', 0, true);
    expect(held.state).toEqual(plain.state);
  });

  it('a real start still fires on the frame AFTER the seed is consumed', () => {
    // Resume into a waiting room, then the match genuinely starts. The one-shot
    // is spent on the first frame, so the real transition is unaffected.
    const seeded = audioCues(INITIAL_CUE_STATE, 'waiting', 0, true);
    expect(seeded.matchStart).toBe(false);
    expect(audioCues(seeded.state, 'active', 0).matchStart).toBe(true);
  });

  it('defaults to the shipped behaviour when the parameter is omitted', () => {
    const state: AudioCueState = { lastPhase: 'countdown', lastTickSec: 1 };
    expect(audioCues(state, 'active', 0).matchStart).toBe(true);
  });
});

// --- STORY 2.9 (re-keyed in 8.1): the per-KIND fit transposition ----------------
//
// The kind picks the cue's weight (fitTone) and moves it up or down the scale
// (fitDetune, in cents). One family, FOUR voices — the v2 catalog's nine
// categories are deleted, so the kind is the only axis the catalog still states.

describe('fitDetune — one fit family, four kind voices', () => {
  // The THREE kinds the catalog's type declares since Story 10.5 deleted the
  // `consumable` kind with the kit (2026-11-05, epic-10 amendment 11).
  const KINDS: readonly LineKind[] = ['equipment', 'ladder', 'addon'];
  const USED = [...new Set(Object.values(CATALOG).map((line) => line.kind))];

  it('covers EXACTLY the catalog\'s kinds — no gap, no orphan', () => {
    expect([...FIT_KINDS].sort()).toEqual([...KINDS].sort());
    for (const k of USED) expect(KINDS).toContain(k);
  });

  it('fails OPEN to the untransposed root on a junk/absent kind', () => {
    expect(fitDetune('')).toBe(0);
    expect(fitDetune('notAKind')).toBe(0);
  });

  it('every catalog line therefore has BOTH a weight and a voice', () => {
    for (const line of Object.values(CATALOG)) {
      expect(TONES[fitTone(line.kind)]).toBeDefined();
      expect(Number.isFinite(fitDetune(line.kind))).toBe(true);
    }
  });
});

describe('worldCue (Story 4.7) — attenuate + place a cue that happened out there', () => {
  // ONE reach for every world cue: the eighths ladder's 8/8 rung. It is a
  // FALLOFF SCALE, never a gate — the server already decided what reaches this
  // client, and re-deriving that here would be a second implementation of a
  // perception rule.
  const REACH = CONFIG.vision.radar;
  const { worldFloorGain, panMax } = CLIENT_CONFIG.audio;

  /** Non-null helper — a cue inside the reach must always resolve. */
  const cue = (dx: number, dy: number, reach = REACH) => {
    const c = worldCue(dx, dy, reach);
    if (!c) throw new Error(`expected a cue at (${dx},${dy})`);
    return c;
  };

  it('is at full gain and dead centre at the listener', () => {
    const c = cue(0, 0);
    expect(c.gain).toBeCloseTo(1, 12);
    expect(c.pan).toBe(0);
  });

  it('falls LINEARLY to exactly the floor at the reach — not inverse-square', () => {
    expect(cue(0, REACH).gain).toBeCloseTo(worldFloorGain, 12);
    // Halfway out is halfway between 1 and the floor. Under a 1/d² curve it
    // would already be at a quarter, which is the whole reason that shape was
    // rejected: everything past truesight would be indistinguishably silent.
    expect(cue(0, REACH / 2).gain).toBeCloseTo((1 + worldFloorGain) / 2, 12);
    expect(cue(REACH / 4, 0).gain).toBeCloseTo(worldFloorGain + (1 - worldFloorGain) * 0.75, 12);
  });

  it('never exceeds 1 and never drops below the floor, anywhere in the reach', () => {
    for (let i = 0; i <= 20; i++) {
      const d = (REACH * i) / 20;
      for (const g of [cue(d, 0).gain, cue(-d, 0).gain, cue(0, d).gain]) {
        expect(g).toBeLessThanOrEqual(1);
        expect(g).toBeGreaterThanOrEqual(worldFloorGain - 1e-12);
      }
    }
    // ...and a diagonal is attenuated by TRUE distance, not by either axis.
    expect(cue(REACH * 0.3, REACH * 0.4).gain).toBeCloseTo(cue(0, REACH * 0.5).gain, 12);
  });

  it('pans toward the side the cue is on, and NEVER hard', () => {
    expect(cue(REACH, 0).pan).toBeCloseTo(panMax, 12);
    expect(cue(-REACH, 0).pan).toBeCloseTo(-panMax, 12);
    expect(cue(REACH * 0.4, 0).pan).toBeGreaterThan(0);
    expect(cue(-REACH * 0.4, 0).pan).toBeLessThan(0);
    expect(Math.abs(cue(REACH * 0.4, 0).pan)).toBeLessThan(panMax);
  });

  it('the cross-axis carries no pan at all — dead ahead and dead astern are both centred', () => {
    expect(cue(0, REACH * 0.5).pan).toBe(0);
    expect(cue(0, -REACH * 0.5).pan).toBe(0);
  });

  it('CLAMPS past the reach — it keeps the bearing and holds the floor, never null', () => {
    // The reach is a FALLOFF SCALE, and events legitimately arrive from beyond
    // it: a captain with intel-range boons fires out past base radar, and a
    // spectator's frames are unfogged. Returning null there dropped the PAN —
    // the one thing the cue exists to carry — for a mark already on screen.
    const far = worldCue(REACH * 1.2, 0, REACH);
    expect(far).not.toBeNull();
    expect(far!.gain).toBeCloseTo(worldFloorGain, 12); // already the floor at the reach
    expect(far!.pan).toBeCloseTo(panMax, 12); // ...and still to starboard
    expect(worldCue(-REACH * 2, 0, REACH)!.pan).toBeCloseTo(-panMax, 12);
    expect(worldCue(REACH, REACH, REACH)).not.toBeNull(); // a diagonal past the reach
    expect(worldCue(REACH, 0, REACH)).not.toBeNull(); // exactly AT the reach still sounds
  });

  it('is CONTINUOUS across the old cutoff — no pan snapping to centre at the boundary', () => {
    const inside = cue(REACH - 1, 0);
    const outside = worldCue(REACH + 1, 0, REACH)!;
    expect(outside.pan).toBeCloseTo(inside.pan, 2); // not 0.7 → 0
    expect(outside.pan).toBeGreaterThan(0);
    expect(outside.gain).toBeCloseTo(inside.gain, 2); // gain was already continuous
  });

  it('degrades safely on junk rather than throwing', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(worldCue(bad, 0, REACH)).toBeNull();
      expect(worldCue(0, bad, REACH)).toBeNull();
      expect(worldCue(0, 0, bad)).toBeNull();
    }
    expect(worldCue(0, 0, 0)).toBeNull(); // a zero reach would divide by zero
    expect(worldCue(0, 0, -1)).toBeNull();
  });
});

describe('hpBandEdge (Story 4.7) — one sting per DOWNWARD band crossing', () => {
  const { amberBelow, criticalBelow } = CONFIG.damageBands;
  // One fraction strictly inside each band, derived from the bands themselves.
  const healthy = (amberBelow + 1) / 2;
  const hurt = (amberBelow + criticalBelow) / 2;
  const hurtLower = (hurt + criticalBelow) / 2;
  const critical = criticalBelow / 2;

  it('reads its thresholds from shared CONFIG, never from local literals', () => {
    // amendment 41's binding: 0.5 / 0.25 exist exactly once in the codebase, and
    // moving them must move the rail, the smoke tiers and this sting together.
    expect(hpBandEdge(amberBelow + 0.01, amberBelow - 0.01)).toBe('hurt');
    expect(hpBandEdge(criticalBelow + 0.01, criticalBelow - 0.01)).toBe('critical');
  });

  it('fires once on each crossing and is silent while you stay inside a band', () => {
    expect(hpBandEdge(healthy, hurt)).toBe('hurt');
    expect(hpBandEdge(hurt, hurtLower)).toBeNull(); // still hurt — no repeat
    expect(hpBandEdge(hurt, critical)).toBe('critical');
    expect(hpBandEdge(critical, critical / 2)).toBeNull(); // still critical — no repeat
    expect(hpBandEdge((1 + healthy) / 2, healthy)).toBeNull(); // healthy the whole way
  });

  it('is silent going UP — recovery makes no alarm', () => {
    expect(hpBandEdge(critical, hurt)).toBeNull();
    expect(hpBandEdge(hurt, healthy)).toBeNull();
    expect(hpBandEdge(critical, 1)).toBeNull();
  });

  it('RE-ARMS by construction: heal above a band, take it again, and it fires again', () => {
    // There is no latch to reset — the edge is a function of two adjacent
    // frames, so nothing can get stuck armed or stuck fired.
    expect(hpBandEdge(healthy, hurt)).toBe('hurt');
    expect(hpBandEdge(hurt, healthy)).toBeNull(); // healed back over
    expect(hpBandEdge(healthy, hurtLower)).toBe('hurt'); // and down again
    expect(hpBandEdge(critical, healthy)).toBeNull();
    expect(hpBandEdge(healthy, critical)).toBe('critical');
  });

  it('crossing BOTH bands in one step reports the WORSE one only, never two', () => {
    expect(hpBandEdge(healthy, critical)).toBe('critical');
    expect(hpBandEdge(1, 0)).toBe('critical');
  });

  it('treats a band bound as the BETTER state — the shared exclusive-lower-bound rule', () => {
    expect(hpBandEdge(healthy, amberBelow)).toBeNull(); // exactly amberBelow is healthy
    expect(hpBandEdge(hurt, criticalBelow)).toBeNull(); // exactly criticalBelow is hurt
  });

  it('never reads a MISSING hull as 0 HP (spectating, the respawn gap, maxHp <= 0)', () => {
    expect(hpBandEdge(null, critical)).toBeNull();
    expect(hpBandEdge(healthy, null)).toBeNull();
    expect(hpBandEdge(null, null)).toBeNull();
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(hpBandEdge(bad, critical)).toBeNull();
      expect(hpBandEdge(healthy, bad)).toBeNull();
    }
  });
});

describe('worldPlacement (Story 10.13) — a layered world cue’s pan and distance', () => {
  const REACH = CONFIG.vision.radar;

  it('pans exactly as worldCue does, and carries the distance as a fraction of the same reach', () => {
    for (const [dx, dy] of [[REACH / 2, 0], [-REACH / 4, REACH / 4], [0, 0]]) {
      const p = worldPlacement(dx, dy, REACH)!;
      expect(p.pan).toBe(worldCue(dx, dy, REACH)!.pan);
      expect(p.distance01).toBeCloseTo(Math.hypot(dx, dy) / REACH, 12);
    }
  });

  it('Story 10.13: the fit cue’s pitch ratio is the cents table as a ratio, and fails open to the root', () => {
    for (const k of FIT_KINDS) expect(fitPitch(k)).toBeCloseTo(Math.pow(2, fitDetune(k) / 1200), 12);
    expect(fitPitch('junk')).toBe(1);
  });

  it('Story 10.13: the fit cue’s level routes an absent kind like a ladder rung', () => {
    expect(fitGain(undefined)).toBe(fitGain('ladder'));
  });

  it('clamps past the reach (never dropped) and rejects the input worldCue rejects', () => {
    expect(worldPlacement(REACH * 3, 0, REACH)!.distance01).toBe(1);
    expect(worldPlacement(NaN, 0, REACH)).toBeNull();
    expect(worldPlacement(0, 0, 0)).toBeNull();
  });
});
