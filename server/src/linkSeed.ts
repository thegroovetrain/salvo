// THE HOST'S SEED TEXT → THE MAP SEED (private lobbies, ruling 3), on the game
// server's trusted link path (Story 13.3). The Meta API sends the host's
// cleaned TEXT in "host this match"; this module turns it into the map seed
// exactly as the old LobbyRoom did: hash the text; if that seed's map does not
// generate (the deferred map-gen throw, about 1 seed in 3000), try text0,
// text1, … — `resolveSeedText` in @salvo/shared, driven by a real
// test-generate of the map. The same text names the same map as it always has.
//
// It lives HERE because a map generation is a match's own work: the Meta API
// holds no game code and never runs one.

import { CONFIG, MapGenerationError, cleanSeedText, generateMap, resolveSeedText } from '@salvo/shared';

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

/** The seed text off a raw link message: cleaned again on arrival (the link is
 *  trusted and every field is still sanitized); '' when absent or not text. */
export function linkSeedText(raw: unknown): string {
  return cleanSeedText(raw) ?? '';
}

/**
 * The map seed a request's seed text names, or undefined for none. ANY throw —
 * the resolver's attempt cap or an unexpected generator error — is reported
 * and falls back to no seed (a random map): a lobby that has already started
 * must still get its match rather than wedge.
 */
export function mapSeedFromText(
  text: string,
  resolve: SeedResolver,
  onError: (err: unknown) => void,
): number | undefined {
  if (text === '') return undefined;
  try {
    return resolve(text) ?? undefined;
  } catch (err) {
    onError(err);
    return undefined;
  }
}
