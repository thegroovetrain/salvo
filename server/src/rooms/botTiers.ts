// BOT DIFFICULTY PER BOT (epic-13 amendment 59) — which tier each bot a room
// builds gets. The room knows its door; the World only ever hears one tier per
// bot (`addBot`'s last argument), so game/ never learns what kind of door made
// the room (Story 6.5's boundary).
//
//   Solo vs AI      every bot at the join's tier (absent = the default)
//   private lobby   the host's list, in berth order (Eric 2026-12-14); the
//                   default once the list runs out, or with no list at all
//   standard fill   (Casual) each bot rolls its own tier off CONFIG.bots.casualMix,
//                   on a seeded stream of its own — never the fleet stream,
//                   whose draws deal the hull order.

import {
  BOT_DIFFICULTIES,
  CONFIG,
  DEFAULT_BOT_DIFFICULTY,
  mulberry32,
  type BotDifficulty,
} from '@salvo/shared';
import type { SanitizedRoomOptions } from './roomOptions.js';

/** Relative weights per tier; any non-negative numbers, need not sum to 1. */
export type TierWeights = Readonly<Record<BotDifficulty, number>>;

/** Hands out the next bot's tier. */
export type TierDealer = () => BotDifficulty;

/** The casual-mix stream's mixing constant: distinct from every other seeded
 *  stream the room, the World and mapgen derive from the map seed. */
const TIER_STREAM_SALT = 0x68e31da4;

function weightOf(weights: TierWeights, tier: BotDifficulty): number {
  const w = weights[tier];
  return Number.isFinite(w) && w > 0 ? w : 0;
}

/**
 * The tier a uniform draw `u` in [0, 1) lands on, the tiers laid end to end in
 * `BOT_DIFFICULTIES` order, each as wide as its weight. Pure. A tier weighted 0
 * (or garbage) is never returned; with no positive weight at all the answer is
 * the default.
 */
export function pickTier(weights: TierWeights, u: number): BotDifficulty {
  const live = BOT_DIFFICULTIES.filter((t) => weightOf(weights, t) > 0);
  if (live.length === 0) return DEFAULT_BOT_DIFFICULTY;
  const total = live.reduce((sum, t) => sum + weightOf(weights, t), 0);
  let at = Math.min(Math.max(u, 0), 1) * total;
  for (const tier of live) {
    at -= weightOf(weights, tier);
    if (at < 0) return tier;
  }
  return live[live.length - 1]; // u at (or rounding to) the top edge
}

/** A dealer that rolls each bot's tier from `weights` off its own stream,
 *  seeded from the room's map seed. Deterministic for a seed. */
export function mixDealer(seed: number, weights: TierWeights): TierDealer {
  const rng = mulberry32((seed ^ TIER_STREAM_SALT) >>> 0);
  return () => pickTier(weights, rng.next());
}

/** A dealer that hands out `tiers` in order, then the default once they run
 *  out (the room never builds more than the list, so that is only a safe
 *  floor). Pure apart from its own cursor; never touches `tiers`. */
export function listDealer(tiers: readonly BotDifficulty[]): TierDealer {
  let next = 0;
  return () => tiers[next++] ?? DEFAULT_BOT_DIFFICULTY;
}

/** The room's dealer, chosen by its door (see the header). */
export function tierDealerFor(
  door: Pick<SanitizedRoomOptions, 'solo' | 'mode' | 'botDifficulty' | 'botTiers'>,
  seed: number,
  weights: TierWeights = CONFIG.bots.casualMix,
): TierDealer {
  if (door.solo) {
    const tier = door.botDifficulty ?? DEFAULT_BOT_DIFFICULTY;
    return () => tier;
  }
  if (door.mode === 'private') return listDealer(door.botTiers ?? []);
  return mixDealer(seed, weights);
}
