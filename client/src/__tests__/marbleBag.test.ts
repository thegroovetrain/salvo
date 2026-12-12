// THE MARBLE BAG (app/marbleBag.ts; Story 13.5, R8). Structural: the bag is
// drawn without replacement, refilled only when empty, and survives corrupt
// storage. Every size is read from the spec under test or from config — the
// ruled numbers themselves are not restated here.

import { describe, it, expect } from 'vitest';
import {
  MARBLES_KEY,
  drawFrom,
  drawMarble,
  freshBag,
  parseBag,
  type Bag,
  type BagSpec,
  type Marble,
  type MarbleStore,
} from '../app/marbleBag.js';
import { CLIENT_CONFIG } from '../config.js';

const RULED: BagSpec = CLIENT_CONFIG.ads.marbleBag;
/** A second, differently shaped bag, so nothing passes by matching the ruled one. */
const OTHER: BagSpec = { size: RULED.size + 3, black: RULED.black + 1 };
const SPECS: readonly BagSpec[] = [RULED, OTHER];

/** A deterministic `rand` cycling through fixed points of [0, 1). */
function cycle(points: readonly number[]): () => number {
  let i = 0;
  return () => points[i++ % points.length]!;
}

const RANDS: ReadonlyArray<readonly number[]> = [[0], [0.999], [0.5], [0.13, 0.71, 0.42, 0.97, 0.05]];

/** Draw `n` marbles through the pure function, threading the bag. */
function drawMany(spec: BagSpec, n: number, rand: () => number, from: Bag = freshBag(spec)): { marbles: Marble[]; bag: Bag } {
  const marbles: Marble[] = [];
  let bag = from;
  for (let i = 0; i < n; i += 1) {
    const d = drawFrom(bag, spec, rand());
    marbles.push(d.marble);
    bag = d.bag;
  }
  return { marbles, bag };
}

const blacks = (ms: readonly Marble[]): number => ms.filter((m) => m === 'black').length;

function memoryStore(initial: string | null = null): MarbleStore & { value: string | null } {
  const store = {
    value: initial,
    read: () => store.value,
    write: (v: string) => {
      store.value = v;
    },
  };
  return store;
}

describe('freshBag', () => {
  it('holds the spec: `size` marbles, `black` of them black', () => {
    for (const spec of SPECS) {
      const bag = freshBag(spec);
      expect(bag.black).toBe(spec.black);
      expect(bag.black + bag.white).toBe(spec.size);
    }
  });

  it('never holds more black than marbles', () => {
    const bag = freshBag({ size: 2, black: 9 });
    expect(bag).toEqual({ black: 2, white: 0 });
  });
});

describe('drawFrom: without replacement, refill only when empty', () => {
  it('one full bag yields exactly the spec, whatever the order', () => {
    for (const spec of SPECS) {
      for (const points of RANDS) {
        const { marbles, bag } = drawMany(spec, spec.size, cycle(points));
        expect(blacks(marbles), `black of ${spec.size}`).toBe(spec.black);
        expect(bag).toEqual({ black: 0, white: 0 });
      }
    }
  });

  it('every draw takes exactly one marble out', () => {
    for (const spec of SPECS) {
      let bag = freshBag(spec);
      for (let left = spec.size; left > 0; left -= 1) {
        expect(bag.black + bag.white).toBe(left);
        bag = drawFrom(bag, spec, 0.5).bag;
      }
    }
  });

  it('an empty bag is refilled by the next draw, and only then', () => {
    for (const spec of SPECS) {
      const emptied = drawMany(spec, spec.size, cycle([0.3])).bag;
      const next = drawFrom(emptied, spec, 0.3);
      expect(next.bag.black + next.bag.white).toBe(spec.size - 1);
      // A bag with ONE marble left is not refilled: the draw takes that marble.
      const oneLeft = drawMany(spec, spec.size - 1, cycle([0.3])).bag;
      expect(drawFrom(oneLeft, spec, 0.3).bag).toEqual({ black: 0, white: 0 });
    }
  });

  it('several bags in a row each yield exactly the spec', () => {
    for (const spec of SPECS) {
      const rand = cycle([0.13, 0.71, 0.42, 0.97, 0.05, 0.6, 0.33]);
      let bag = freshBag(spec);
      for (let round = 0; round < 4; round += 1) {
        const drawn = drawMany(spec, spec.size, rand, bag);
        expect(blacks(drawn.marbles), `round ${round}`).toBe(spec.black);
        bag = drawn.bag;
      }
    }
  });

  it('a bag that is all one color can only give that color', () => {
    const spec: BagSpec = { size: 4, black: 0 };
    expect(blacks(drawMany(spec, 12, cycle([0, 0.5, 0.999])).marbles)).toBe(0);
    const allBlack: BagSpec = { size: 3, black: 3 };
    expect(blacks(drawMany(allBlack, 9, cycle([0, 0.5, 0.999])).marbles)).toBe(9);
  });

  it('a `rand` outside [0, 1), or not a number, still draws a marble that is in the bag', () => {
    for (const rand of [-1, 1, 7, Number.NaN, Number.POSITIVE_INFINITY]) {
      const { bag } = drawFrom({ black: 0, white: 2 }, RULED, rand);
      expect(bag).toEqual({ black: 0, white: 1 });
    }
  });

  it('a spec with no marbles is white and stays empty', () => {
    const none: BagSpec = { size: 0, black: 0 };
    expect(drawFrom(freshBag(none), none, 0.5)).toEqual({ marble: 'white', bag: { black: 0, white: 0 } });
  });
});

describe('parseBag: what storage may hand back', () => {
  it('round-trips every bag a spec can leave behind, the empty one included', () => {
    for (const spec of SPECS) {
      let bag = freshBag(spec);
      for (let i = 0; i <= spec.size; i += 1) {
        expect(parseBag(JSON.stringify(bag), spec)).toEqual(bag);
        if (i < spec.size) bag = drawFrom(bag, spec, 0.5).bag;
      }
    }
  });

  it('refuses anything that is not such a bag', () => {
    const full = freshBag(RULED);
    const corrupt: Array<string | null> = [
      null,
      '',
      'not json',
      'null',
      '[]',
      '7',
      '{}',
      JSON.stringify({ black: 1 }),
      JSON.stringify({ black: '1', white: 1 }),
      JSON.stringify({ black: -1, white: 1 }),
      JSON.stringify({ black: 0.5, white: 1 }),
      JSON.stringify({ black: full.black + 1, white: 0 }),
      JSON.stringify({ black: 0, white: full.white + 1 }),
    ];
    for (const raw of corrupt) expect(parseBag(raw, RULED), String(raw)).toBeNull();
  });
});

describe('drawMarble: the per-browser bag', () => {
  it('stores what is left after each draw, under its own key', () => {
    expect(MARBLES_KEY.startsWith('hullcracker.')).toBe(true);
    const store = memoryStore();
    drawMarble(store, RULED, () => 0.5);
    const left = parseBag(store.value, RULED);
    expect(left).not.toBeNull();
    expect(left!.black + left!.white).toBe(RULED.size - 1);
  });

  it('a full bag of draws through storage yields exactly the spec, then starts a new bag', () => {
    for (const spec of SPECS) {
      const store = memoryStore();
      const rand = cycle([0.13, 0.71, 0.42, 0.97, 0.05]);
      const marbles: Marble[] = [];
      for (let i = 0; i < spec.size; i += 1) marbles.push(drawMarble(store, spec, rand));
      expect(blacks(marbles)).toBe(spec.black);
      expect(parseBag(store.value, spec)).toEqual({ black: 0, white: 0 });
      drawMarble(store, spec, rand);
      const next = parseBag(store.value, spec)!;
      expect(next.black + next.white).toBe(spec.size - 1);
    }
  });

  it('corrupt storage starts a fresh bag', () => {
    for (const raw of ['not json', '{"black":99,"white":99}', '{"black":-3,"white":1}', '[]']) {
      const store = memoryStore(raw);
      drawMarble(store, RULED, () => 0.5);
      const left = parseBag(store.value, RULED)!;
      expect(left.black + left.white, raw).toBe(RULED.size - 1);
    }
  });

  it('storage that throws on read or on write still answers, and never throws', () => {
    const blocked: MarbleStore = {
      read: () => {
        throw new Error('SecurityError');
      },
      write: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const allBlack: BagSpec = { size: 2, black: 2 };
    expect(drawMarble(blocked, allBlack, () => 0.5)).toBe('black');
    expect(drawMarble(blocked, { size: 2, black: 0 }, () => 0.5)).toBe('white');
  });

  it('defaults to this browser\'s localStorage and the configured bag', () => {
    localStorage.removeItem(MARBLES_KEY);
    try {
      const marble = drawMarble();
      expect(['black', 'white']).toContain(marble);
      const left = parseBag(localStorage.getItem(MARBLES_KEY), RULED)!;
      expect(left.black + left.white).toBe(RULED.size - 1);
    } finally {
      localStorage.removeItem(MARBLES_KEY);
    }
  });
});
