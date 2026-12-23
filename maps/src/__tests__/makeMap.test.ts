// One finished map: the real generator once, and the seed text rule.

import { isDeepStrictEqual } from 'node:util';
import { deserialize } from 'node:v8';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  MapGenerationError,
  buildNavGrid,
  distanceToLand,
  generateMap,
  generateMapCounted,
  hashSeedText,
  isMapEntry,
  resolveSeedText,
  type CountedMap,
} from '@salvo/shared';
import { mapFromSeed, mapFromText } from '../makeMap.js';
import { packEntry } from '../pack.js';

const TEXT = 'bananas';

describe('a real map', () => {
  it('by seed text is the map its seed gives, and survives the packing exactly', () => {
    const entry = mapFromText(TEXT, generateMapCounted);
    // The game server's own rule: any seed that generates.
    const seed = resolveSeedText(TEXT, () => true)?.seed;
    expect(entry.seed).toBe(seed);
    const map = generateMap(entry.seed);
    const navGrid = buildNavGrid(map);
    const unpacked: unknown = deserialize(gunzipSync(packEntry(entry)));
    if (!isMapEntry(unpacked)) throw new Error('not a map entry');
    // node's own exact compare: vitest's takes seconds on rasters this size.
    expect(isDeepStrictEqual(unpacked.map, map)).toBe(true);
    expect(isDeepStrictEqual(unpacked.navGrid, { ...navGrid })).toBe(true);
    expect(isDeepStrictEqual(unpacked.distToLand, distanceToLand(navGrid))).toBe(true);
    expect(unpacked.map.heightRaster.height).toBe(unpacked.map.heightRaster.pyramid[0].cells);
  }, 60_000);
});

describe('the seed text rule', () => {
  const made: number[] = [];
  /** Refuses the listed seeds the way the real generator does. */
  const refusing = (...seeds: number[]) => (seed: number): CountedMap => {
    made.push(seed);
    if (seeds.includes(seed)) throw new MapGenerationError(seed, 1);
    return { map: { ...generated, radius: seed % 100 }, draws: 1 };
  };
  const generated = { radius: 1, spawnRing: 1, islands: [], heightRaster: { height: new Uint8Array(1) } } as never as CountedMap['map'];

  it('moves to the next candidate, as the game server does, and makes each map once', () => {
    made.length = 0;
    const refused = [hashSeedText(TEXT), hashSeedText(`${TEXT}0`)];
    const entry = mapFromText(TEXT, refusing(...refused));
    const today = resolveSeedText(TEXT, (seed) => !refused.includes(seed));
    expect(entry.seed).toBe(today?.seed);
    expect(entry.map.radius).toBe(entry.seed % 100); // the winner's own map
    expect(made).toEqual([...refused, entry.seed]);
  });

  it('takes any other error for what it is, not for "try the next"', () => {
    const broken = (): CountedMap => {
      throw new TypeError('broken');
    };
    expect(() => mapFromText(TEXT, broken)).toThrow(TypeError);
    expect(() => mapFromSeed(1, broken)).toThrow(TypeError);
  });
});
