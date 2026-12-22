// The map stock's contract: the generator's recorded identity (MAP_VERSION),
// what counts as an ask, and the reply frame a game server routes by id.

import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  LINK_KEYS,
  MAP_STOCK_KEYS,
  MAP_VERSION,
  buildNavGrid,
  distanceToLand,
  encodeMapFailure,
  encodeMapReply,
  generateMap,
  generateMapCounted,
  isMapEntry,
  parseMapReply,
  parseWantedMap,
  type MapEntry,
} from '../index.js';

/** Seeds of the identity check. The second one's first draw fails an invariant,
 *  so the reseed chain is inside what is guarded. */
const SEEDS = [0, 1045, 4_000_000_001];

const entryOf = (seed: number): MapEntry => {
  const { map, draws } = generateMapCounted(seed);
  const navGrid = buildNavGrid(map);
  return { v: MAP_VERSION, seed, draws, buildMs: 1, map, navGrid, distToLand: distanceToLand(navGrid) };
};
const entries = SEEDS.map(entryOf);

/** Every number exactly (JSON prints a double so it reads back the same; -0 is
 *  told apart) and every typed array by its bytes. */
function digest(value: unknown): string {
  const exact = (_key: string, v: unknown): unknown => {
    if (ArrayBuffer.isView(v)) {
      return createHash('sha256').update(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)).digest('hex');
    }
    return Object.is(v, -0) ? '-0' : v;
  };
  return createHash('sha256').update(JSON.stringify(value, exact)).digest('hex');
}

/** What the generator of `version` makes for SEEDS. Recorded, never edited by
 *  hand: see the failure message. */
const RECORDED = {
  version: 1,
  digests: [
    '9a2523cb2fce03c5b23361ec010aca5673c1b3173a4f0159feb9167f6c2f077c',
    'cbbec9246a53e70c84519e85b0c36df92ba7ab122ad525abb848271e25412bc7',
    '55493e1c2818cf268544aec5ebab57dfaea00bd31452473b2cc12be63d95c6fa',
  ],
};

describe('MAP_VERSION names the generator output', () => {
  it('the same seeds still give the recorded map, nav grid and distance-to-land', () => {
    const made = {
      version: MAP_VERSION,
      digests: entries.map((e) => digest([e.map, e.navGrid, e.distToLand])),
    };
    expect(
      made,
      'The generator no longer makes the recorded maps. Finished maps already in Redis, and other running builds, ' +
        'disagree with this one. Bump MAP_VERSION in shared/src/mapStock.ts and copy the received version and digests ' +
        'into RECORDED here. If you did not mean to change a map, this is a bug.',
    ).toEqual(RECORDED);
  });
});

describe('generateMapCounted', () => {
  it('is generateMap, with the number of draws beside it', () => {
    expect(digest(entries[1].map)).toBe(digest(generateMap(SEEDS[1])));
    expect(entries[1].draws).toBeGreaterThan(1);
  });
});

describe('the keys', () => {
  it('all carry the version, one reply list per server, and none is a key of the link', () => {
    const keys = [MAP_STOCK_KEYS.ready, MAP_STOCK_KEYS.wanted, MAP_STOCK_KEYS.replies('gs1'), MAP_STOCK_KEYS.replies('gs2')];
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) {
      expect(key.split(':')).toContain(String(MAP_VERSION));
      expect(key.startsWith(LINK_KEYS.server(''))).toBe(false);
    }
  });
});

describe('isMapEntry', () => {
  it('takes a real entry', () => {
    for (const e of entries) expect(isMapEntry(e)).toBe(true);
  });

  it('refuses another version, a missing part, rasters that do not match, and anything that is not an entry', () => {
    const [e] = entries;
    const bad: unknown[] = [
      null, 'x', [], {},
      { ...e, v: MAP_VERSION + 1 },
      { ...e, seed: -1 },
      { ...e, map: undefined },
      { ...e, map: { ...e.map, heightRaster: undefined } },
      { ...e, navGrid: undefined },
      { ...e, distToLand: new Float32Array(3) },
    ];
    for (const v of bad) expect(isMapEntry(v)).toBe(false);
  });
});

describe('parseWantedMap', () => {
  const ask = { v: MAP_VERSION, id: 'room-1', serverId: 'gs1' };

  it('reads an ask by seed and an ask by text', () => {
    expect(parseWantedMap(JSON.stringify({ ...ask, seed: 0 }))).toEqual({ ...ask, seed: 0 });
    expect(parseWantedMap(JSON.stringify({ ...ask, seedText: ' bananas ' }))).toEqual({ ...ask, seedText: 'bananas' });
  });

  it('refuses what is not one: bytes, another version, an unsafe id, no seed, a blank text, both at once', () => {
    const bad = [
      '', 'not json', 'null', '[]', '7',
      JSON.stringify(ask),
      JSON.stringify({ ...ask, v: MAP_VERSION + 1, seed: 1 }),
      JSON.stringify({ ...ask, id: 'a:b', seed: 1 }),
      JSON.stringify({ ...ask, serverId: '', seed: 1 }),
      JSON.stringify({ ...ask, seed: 1.5 }),
      JSON.stringify({ ...ask, seed: -1 }),
      JSON.stringify({ ...ask, seed: 2 ** 32 }),
      JSON.stringify({ ...ask, seed: '1' }),
      JSON.stringify({ ...ask, seedText: '   ' }),
      JSON.stringify({ ...ask, seedText: 7 }),
      JSON.stringify({ ...ask, seed: 1, seedText: 'bananas' }),
    ];
    for (const raw of bad) expect(parseWantedMap(raw), raw).toBeUndefined();
  });
});

describe('the reply frame', () => {
  it('gives back the id and the untouched entry bytes', () => {
    const entry = Uint8Array.from({ length: 300 }, (_, i) => i & 0xff);
    expect(parseMapReply(encodeMapReply('room-1', entry))).toEqual({ id: 'room-1', ok: true, entry });
  });

  it('gives back the id and the reason of a failure, whatever the reason holds', () => {
    expect(parseMapReply(encodeMapFailure('room-1', 'no map'))).toEqual({ id: 'room-1', ok: false, reason: 'no map' });
    const odd = parseMapReply(encodeMapFailure('room-1', `é\n${'x'.repeat(5000)}`));
    expect(odd).toMatchObject({ id: 'room-1', ok: false });
  });

  it('reads nothing out of bytes that are not a reply', () => {
    const good = encodeMapReply('room-1', new Uint8Array(0));
    const unknownKind = Uint8Array.from(good);
    unknownKind[0] = 9;
    const unsafeId = Uint8Array.from(good);
    unsafeId[3] = ':'.charCodeAt(0);
    for (const bytes of [new Uint8Array(0), good.subarray(0, 1), good.subarray(0, 4), Uint8Array.from([1, 0]), unknownKind, unsafeId]) {
      expect(parseMapReply(bytes)).toBeUndefined();
    }
  });

  it('refuses to frame a reply without a usable id', () => {
    for (const id of ['', 'a:b', 'x'.repeat(65)]) expect(() => encodeMapReply(id, new Uint8Array(1))).toThrow(RangeError);
  });
});
