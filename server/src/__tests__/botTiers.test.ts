// Which tier each bot a room builds gets (epic-13 amendment 59): the pure mix
// picker, the seeded dealer, and the door → dealer choice. No room needed.
import { describe, expect, it } from 'vitest';
import { BOT_DIFFICULTIES, CONFIG, DEFAULT_BOT_DIFFICULTY, isBotDifficulty, type BotDifficulty } from '@salvo/shared';
import { listDealer, mixDealer, pickTier, tierDealerFor, type TierDealer, type TierWeights } from '../rooms/botTiers.js';

/** A fine sweep of [0, 1), plus the top edge itself. */
const DRAWS = [...Array.from({ length: 1000 }, (_, i) => i / 1000), 1 - Number.EPSILON, 1];

function only(tier: BotDifficulty, w = 1): TierWeights {
  return { easy: 0, normal: 0, hard: 0, [tier]: w };
}

function deal(dealer: TierDealer, n: number): BotDifficulty[] {
  return Array.from({ length: n }, () => dealer());
}

describe('pickTier', () => {
  it('always returns a tier, whatever the weights and the draw', () => {
    const weightSets: TierWeights[] = [
      CONFIG.bots.casualMix,
      { easy: 1, normal: 1, hard: 1 },
      { easy: 0, normal: 0, hard: 0 },
      { easy: -5, normal: Number.NaN, hard: Number.POSITIVE_INFINITY },
      { easy: 0.001, normal: 1e9, hard: 0 },
    ];
    for (const weights of weightSets) {
      for (const u of [...DRAWS, -1, 2, Number.NaN]) expect(isBotDifficulty(pickTier(weights, u))).toBe(true);
    }
  });

  it('never returns a tier weighted 0', () => {
    for (const zero of BOT_DIFFICULTIES) {
      const weights = { easy: 3, normal: 5, hard: 2, [zero]: 0 };
      for (const u of DRAWS) expect(pickTier(weights, u), `${zero} @ ${u}`).not.toBe(zero);
    }
  });

  it('with one tier weighted, returns it for every draw', () => {
    for (const tier of BOT_DIFFICULTIES) {
      for (const u of DRAWS) expect(pickTier(only(tier), u)).toBe(tier);
    }
  });

  it('every weighted tier is reachable, in proportion to its weight', () => {
    const weights = { easy: 1, normal: 2, hard: 1 };
    const counts = { easy: 0, normal: 0, hard: 0 };
    for (let i = 0; i < 400; i++) counts[pickTier(weights, (i + 0.5) / 400)] += 1;
    expect(counts).toEqual({ easy: 100, normal: 200, hard: 100 });
  });

  it('with nothing weighted, falls back to the default', () => {
    expect(pickTier({ easy: 0, normal: 0, hard: 0 }, 0.5)).toBe(DEFAULT_BOT_DIFFICULTY);
  });
});

describe('mixDealer', () => {
  const EVEN = { easy: 1, normal: 1, hard: 1 };

  it('is deterministic for a seed', () => {
    for (const seed of [0, 1, 0xdeadbeef, 123_456_789]) expect(deal(mixDealer(seed, EVEN), 64)).toEqual(deal(mixDealer(seed, EVEN), 64));
  });

  it('different seeds deal different fleets', () => {
    expect(deal(mixDealer(1, EVEN), 64)).not.toEqual(deal(mixDealer(2, EVEN), 64));
  });

  it('honors a zero weight over a long run', () => {
    for (const zero of BOT_DIFFICULTIES) {
      expect(deal(mixDealer(7, { ...EVEN, [zero]: 0 }), 500)).not.toContain(zero);
    }
  });
});

describe('listDealer', () => {
  it('hands out the list in order, then the default once it runs out', () => {
    const list = [...BOT_DIFFICULTIES, ...BOT_DIFFICULTIES];
    expect(deal(listDealer(list), list.length + 3)).toEqual([...list, ...Array(3).fill(DEFAULT_BOT_DIFFICULTY)]);
    expect(deal(listDealer([]), 2)).toEqual([DEFAULT_BOT_DIFFICULTY, DEFAULT_BOT_DIFFICULTY]);
  });

  it('never changes the list it was given, and each dealer keeps its own place', () => {
    const list = [...BOT_DIFFICULTIES];
    const copy = [...list];
    const a = listDealer(list);
    const b = listDealer(list);
    a();
    expect(b()).toBe(list[0]);
    expect(list).toEqual(copy);
  });
});

describe('tierDealerFor — the room’s door picks the dealer', () => {
  it('Solo vs AI: every bot at the join’s tier; none named is the default', () => {
    for (const tier of BOT_DIFFICULTIES) expect(new Set(deal(tierDealerFor({ solo: true, botDifficulty: tier }, 9), 30))).toEqual(new Set([tier]));
    expect(new Set(deal(tierDealerFor({ solo: true }, 9), 30))).toEqual(new Set([DEFAULT_BOT_DIFFICULTY]));
  });

  it('a private lobby with no list: every bot at the default, even under a stray tier', () => {
    const dealer = tierDealerFor({ mode: 'private', botDifficulty: BOT_DIFFICULTIES[0] }, 9, only(BOT_DIFFICULTIES[0]));
    expect(new Set(deal(dealer, 30))).toEqual(new Set([DEFAULT_BOT_DIFFICULTY]));
  });

  it('a private lobby with a list: the host\'s tiers, in berth order', () => {
    const list = [...BOT_DIFFICULTIES].reverse();
    expect(deal(tierDealerFor({ mode: 'private', botTiers: list }, 9, only(BOT_DIFFICULTIES[0])), list.length)).toEqual(list);
  });

  it('a list on any other door is ignored', () => {
    const list = [BOT_DIFFICULTIES[0]];
    for (const tier of BOT_DIFFICULTIES) {
      expect(new Set(deal(tierDealerFor({ solo: true, botDifficulty: tier, botTiers: list }, 9), 5))).toEqual(new Set([tier]));
      expect(new Set(deal(tierDealerFor({ botTiers: list }, 9, only(tier)), 5))).toEqual(new Set([tier]));
    }
  });

  it('a standard (Casual) fill: each bot rolls from the mix, deterministically for the map seed', () => {
    for (const tier of BOT_DIFFICULTIES) expect(new Set(deal(tierDealerFor({}, 9, only(tier)), 30))).toEqual(new Set([tier]));
    expect(deal(tierDealerFor({}, 9), 30)).toEqual(deal(tierDealerFor({}, 9), 30));
    for (const tier of deal(tierDealerFor({}, 9), 30)) expect(isBotDifficulty(tier)).toBe(true);
  });
});
