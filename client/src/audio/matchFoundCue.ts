// THE "MATCH FOUND!" CUE (Story 13.5, epic-13 amendment 39 g′). Eric picked
// `bell-two` from the audition page (client/scripts/matchFoundAudition.mjs):
// the Bell horn (`HORN_BELL`) with its ring cut 900 → 160 ms, struck twice —
// built here exactly as the audition built it, no new sound design. The site's
// play slot plays it once when a queue enters MATCH_FOUND (`site/play/flow.ts`
// loads this module lazily, so it is never in Front's main chunk).
//
// Rendered by the game's own recipe renderer through the same master chain,
// like the ship picker's horn preview (`site/picker/horn.ts`); the game's audio
// engine is not used (the site has no stage). The player's mute and master /
// effects volumes (the game's settings store) apply. Every audio failure
// (no Web Audio, autoplay refused) is silent.

import { createMasterChain } from './synth/master.js';
import type { CueRecipe, Envelope, Layer } from './synth/recipe.js';
import { Synth } from './synth/render.js';
import { HORN_BELL } from './synth/candidates/hornVoices.js';
import { settings, volumeGain } from '../settings/store.js';

const bell = HORN_BELL.candidates[0].recipe;
/** The audition's `withEnv`: every layer's envelope with `env` laid over it. */
const withEnv = (layers: readonly Layer[], env: { tauMs: number }): Layer[] =>
  layers.map((l) => ({ ...l, env: { ...l.env, ...env } as Envelope }));

/** `bell-two`: as the audition built it. */
export const MATCH_FOUND_RECIPE: CueRecipe = {
  ...bell,
  family: 'matchFound',
  maxVoices: 4,
  layers: withEnv(bell.layers, { tauMs: 160 }),
};

interface CueOut {
  ctx: AudioContext;
  synth: Synth;
  master: GainNode;
  effects: GainNode;
}

let out: CueOut | null | undefined;

function build(): CueOut | null {
  const Ctor = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
  if (Ctor === undefined) return null;
  try {
    const ctx = new Ctor();
    const master = ctx.createGain();
    master.connect(ctx.destination);
    const chain = createMasterChain(ctx);
    chain.output.connect(master);
    const effects = ctx.createGain();
    effects.connect(chain.input);
    return { ctx, synth: new Synth(ctx, effects), master, effects };
  } catch {
    return null;
  }
}

/** Play the match-found cue once. Muted: nothing. Never throws. */
export function playMatchFound(): void {
  try {
    const s = settings.current;
    if (s.muted) return;
    out ??= build();
    if (out === null) return;
    out.master.gain.value = volumeGain(s.masterVolume);
    out.effects.gain.value = volumeGain(s.effectsVolume);
    void out.ctx.resume().catch(() => undefined);
    out.synth.playResult(MATCH_FOUND_RECIPE);
  } catch {
    // no sound is not an error
  }
}
