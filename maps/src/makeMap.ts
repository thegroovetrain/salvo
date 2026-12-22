// ONE FINISHED MAP: the generator's map, and the nav grid and distance raster
// the bots read, so the game server builds none of them.

import { performance } from 'node:perf_hooks';
import {
  MAP_VERSION,
  MapGenerationError,
  buildNavGrid,
  distanceToLand,
  resolveSeedText,
  type CountedMap,
  type MapEntry,
} from '@salvo/shared';

/** The generator (`generateMapCounted`); the tests pass a fast one. */
export type Generate = (seed: number) => CountedMap;

function finish(seed: number, made: CountedMap, from: number): MapEntry {
  const navGrid = buildNavGrid(made.map);
  const distToLand = distanceToLand(navGrid);
  const buildMs = Math.round(performance.now() - from);
  return { v: MAP_VERSION, seed, draws: made.draws, buildMs, map: made.map, navGrid, distToLand };
}

/** The map of a seed. Throws what the generator throws. */
export function mapFromSeed(seed: number, generate: Generate): MapEntry {
  const from = performance.now();
  return finish(seed, generate(seed), from);
}

/**
 * The map of a lobby host's seed TEXT: hash the text; if that seed's map does
 * not generate, try text0, text1, … (`resolveSeedText`). Only
 * MapGenerationError means "try the next one"; anything else propagates. The
 * entry's `seed` is the one that won, and its map is the one the probe made —
 * never made a second time.
 */
export function mapFromText(text: string, generate: Generate): MapEntry {
  const from = performance.now();
  const probe: { made?: CountedMap } = {};
  const winner = resolveSeedText(text, (seed) => {
    try {
      probe.made = generate(seed);
      return true;
    } catch (err) {
      if (err instanceof MapGenerationError) return false;
      throw err;
    }
  });
  if (winner === null || probe.made === undefined) throw new Error('a blank seed text names no map');
  return finish(winner.seed, probe.made, from);
}
