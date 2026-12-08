// THE HOST'S SEED TEXT → THE MAP SEED (private lobbies, ruling 3), moved with
// the lobby from the game server's LobbyRoom (Story 13.3). Hash the text; if
// that seed's map does not generate (the deferred map-gen throw, about 1 seed
// in 3000), try text0, text1, … — `resolveSeedText` in @salvo/shared, driven
// here by a real test-generate of the map.
//
// A FULL, SYNCHRONOUS MAP GENERATION per candidate. That is why it runs ONCE
// per lobby, at form time, never per keystroke: while it runs this copy
// answers nothing else.

import { CONFIG, MapGenerationError, generateMap, resolveSeedText } from '@salvo/shared';

/** Seed text in; the uint32 map seed out, or null for "no seed: a random map". */
export type SeedResolver = (text: string) => number | null;

/** Same arguments as the arena's own map generation. */
function generateArenaMap(seed: number): unknown {
  return generateMap(seed, CONFIG.map.playerCap);
}

/** Does this seed generate a map? Only MapGenerationError means "no"; anything
 *  else propagates (the caller falls back to a random map). */
function seedGenerates(generate: (seed: number) => unknown, seed: number): boolean {
  try {
    generate(seed);
    return true;
  } catch (err) {
    if (err instanceof MapGenerationError) return false;
    throw err;
  }
}

/** A resolver over `generate` (the tests pass their own). Blank text is null. */
export function seedResolver(generate: (seed: number) => unknown = generateArenaMap): SeedResolver {
  return (text) => resolveSeedText(text, (seed) => seedGenerates(generate, seed))?.seed ?? null;
}
