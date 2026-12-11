// THE HORN PREVIEW (Story 13.5; 1.1-front.md: "picking one plays it"). The
// horns are not recordings: each is one of Eric's layered recipes
// (audio/horns.ts `hornVoice`), rendered by the game's own recipe renderer
// (audio/synth/render.ts `Synth`) through the same master chain (compressor +
// limiter) the game's buses use. The game's audio engine (audio/context.ts) is
// not used: the site has no stage. The player's mute and volumes (the game's
// settings store) apply, as they do to today's ship-select preview.

import { HORN_MAX_CONCURRENT, MAX_HORN_S, hornGain, hornVoice } from '../../audio/horns.js';
import { createMasterChain } from '../../audio/synth/master.js';
import { Synth, type ShotHandle } from '../../audio/synth/render.js';
import { settings, volumeGain } from '../../settings/store.js';

interface PreviewOut {
  ctx: AudioContext;
  synth: Synth;
  master: GainNode;
  effects: GainNode;
}

let out: PreviewOut | null | undefined;
let sounding: ShotHandle | null = null;

function build(): PreviewOut | null {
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
    return { ctx, synth: new Synth(ctx, effects, { maxVoices: HORN_MAX_CONCURRENT }), master, effects };
  } catch {
    return null;
  }
}

/** The preview output, built on first use (a click is the user gesture). */
function output(): PreviewOut | null {
  if (out === undefined) out = build();
  return out;
}

/** Play horn `id` once, stopping a preview still sounding. Never throws. */
export function previewHorn(id: string): void {
  const s = settings.current;
  if (s.muted) return;
  const o = output();
  if (o === null) return;
  try {
    void o.ctx.resume().catch(() => undefined);
    o.master.gain.value = volumeGain(s.masterVolume);
    o.effects.gain.value = volumeGain(s.effectsVolume);
    sounding?.stop();
    const voice = hornVoice(id);
    if (voice.kind !== 'recipe') return;
    sounding = o.synth.launch(voice.recipe, { gain: hornGain(voice, 1), maxS: MAX_HORN_S }).handle;
  } catch {
    // no sound is not an error
  }
}
