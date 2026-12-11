// THE MARBLE BAG (Story 13.5, R8; Eric 2026-12-04): the rate cap on the ad
// break between matches. One browser holds one bag of marbles, some black;
// every way out of a match draws one WITHOUT replacement, and the bag is
// refilled only when it is empty. A black marble is an ad break, a white one
// goes straight on. So over any full bag the share of breaks is exact, never
// a coin flip that can run hot.
//
// Pure draw/refill logic first; the `localStorage` adapter is the last
// function. The bag's size is `CLIENT_CONFIG.ads.marbleBag`.

import { CLIENT_CONFIG } from '../config.js';

export type Marble = 'black' | 'white';

/** The marbles still in the bag. */
export interface Bag {
  black: number;
  white: number;
}

/** A full bag's make-up: `size` marbles, `black` of them black. */
export interface BagSpec {
  size: number;
  black: number;
}

/** localStorage key: the bag left in this browser, as JSON `Bag`. */
export const MARBLES_KEY = 'hullcracker.marbles';

function wholeCount(n: number, max: number): number {
  return Math.min(Math.max(Math.floor(Number.isFinite(n) ? n : 0), 0), max);
}

/** A full bag. A spec with more black than marbles is all black. */
export function freshBag(spec: BagSpec): Bag {
  const size = wholeCount(spec.size, Number.MAX_SAFE_INTEGER);
  const black = wholeCount(spec.black, size);
  return { black, white: size - black };
}

function validCount(n: unknown, max: number): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max;
}

/** The stored bag, or null for anything that is not a bag this spec could
 *  have left behind (absent, not JSON, wrong shape, more marbles than a full
 *  bag holds). An EMPTY bag is valid: the next draw refills it. */
export function parseBag(raw: string | null, spec: BagSpec): Bag | null {
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const full = freshBag(spec);
  const { black, white } = (parsed ?? {}) as Partial<Record<keyof Bag, unknown>>;
  if (!validCount(black, full.black) || !validCount(white, full.white)) return null;
  return { black, white };
}

/**
 * Draw one marble. An empty bag is refilled first; `rand` is a number in
 * [0, 1) and picks among the marbles left, each equally likely. Returns the
 * marble and the bag after the draw. A spec with no marbles at all is white.
 */
export function drawFrom(bag: Bag, spec: BagSpec, rand: number): { marble: Marble; bag: Bag } {
  const from = bag.black + bag.white > 0 ? bag : freshBag(spec);
  const total = from.black + from.white;
  if (total === 0) return { marble: 'white', bag: from };
  const pick = Math.min(Math.floor(wholeUnit(rand) * total), total - 1);
  return pick < from.black
    ? { marble: 'black', bag: { black: from.black - 1, white: from.white } }
    : { marble: 'white', bag: { black: from.black, white: from.white - 1 } };
}

function wholeUnit(rand: number): number {
  return Number.isFinite(rand) ? Math.min(Math.max(rand, 0), 1) : 0;
}

/** What the adapter touches, injected so tests can stand in for the browser. */
export interface MarbleStore {
  read(): string | null;
  write(value: string): void;
}

const browserStore: MarbleStore = {
  read: () => localStorage.getItem(MARBLES_KEY),
  write: (value) => localStorage.setItem(MARBLES_KEY, value),
};

function readBag(store: MarbleStore, spec: BagSpec): Bag {
  try {
    return parseBag(store.read(), spec) ?? freshBag(spec);
  } catch {
    return freshBag(spec); // blocked storage: every draw is from a fresh bag
  }
}

/**
 * Draw this browser's next marble and store what is left. Corrupt or missing
 * storage starts a fresh bag; storage that cannot be written still answers.
 * Never throws.
 */
export function drawMarble(
  store: MarbleStore = browserStore,
  spec: BagSpec = CLIENT_CONFIG.ads.marbleBag,
  rand: () => number = Math.random,
): Marble {
  const { marble, bag } = drawFrom(readBag(store, spec), spec, rand());
  try {
    store.write(JSON.stringify(bag));
  } catch {
    /* the draw stands; the bag just is not remembered */
  }
  return marble;
}
