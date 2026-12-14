// THE ATTENTION MODEL (bot difficulty tiers, Eric 2026-12-13, epic-13
// amendment 59) — how much of the fogged picture a bot ACTS on.
//
// HARD is perfect attention: the bot as it was. A mind with no difficulty, or
// 'hard', reads `tierOf` null and every helper here is the identity — no new
// branch, no new draw, byte-identical decisions (the batch-sim harness and
// every bot test enrol tierless bots).
//
// NORMAL has LIMITED ATTENTION FOR ITS GUNS ONLY:
//   - ONE FOCUS. The target the brain acts on (`mind.targetKey`) is a focus
//     that changes only after the selector's new pick has STAYED its pick for
//     `focusSwitchMs` (`gateFocus`, run on the deliberation after
//     `selectTargetKey`). Acquiring from no focus costs the same delay, so
//     there is no salvo on the whistle. A focus whose track is gone, pruned or
//     sunk, or a deliberation with no pick at all, drops to no focus at once.
//   - SETTLING AIM. The main battery's HELD unit scatter is scaled at use by
//     `aimFactor` — `settleScatterMult` × on a brand-new focus, shrinking
//     linearly to 1 × over `settleMs` of focus age. No new rng draw.
//   - THE BOT KNOWS ITS SKILL, NOT ITS ERROR (Story 11.9's rule): the hit bar
//     and the gun band / kite hold are priced at the tier's BASE scatter
//     (`gunAimScatterU` × `scatterMult`) through a per-bot HitChanceCfg on the
//     situation — one dial set per tier, so the hit-chance memos stay bounded.
//
// EASY has limited attention for EVERYTHING and is "just worse": all of the
// above, plus `scatterMult` on both scatter discs, the tier's `reactionMs`
// in the reaction gate, and threats noticed late — a mine steers the helm
// (navigate.ts avoidMines) and a torpedo counts as inbound (torpedoThreat.ts)
// only once it has been seen for `threatNoticeMs`. (There is no torpedo-
// dodging steering; the torpedo read feeds the HUNKER cue alone.)
//
// Attention filters what the brain ACTS on, never what perception delivers:
// observe() is still called exactly once a tick and folded whole.
//
// Pure apart from the mind seats it owns (`focusKey`, `focusSince`,
// `pendingKey`, `pendingSince`, `mineSeenAt`). No rng, no `world.js`.

import { CONFIG, type BotDifficulty } from '@salvo/shared';
import type { BotMind, MineSighting } from './types.js';
import { liveHitChanceCfg, type HitChanceCfg } from './hitChance.js';

/** One limited-attention tier's dials (`CONFIG.bots.tiers.<tier>`). */
export type AttentionTier = (typeof CONFIG.bots.tiers)[keyof typeof CONFIG.bots.tiers];

/** The tier row for a difficulty: null for Hard (perfect attention) and for
 *  no difficulty at all. Read at the call, so a harness arm moves it. */
export function tierFor(difficulty: BotDifficulty | undefined): AttentionTier | null {
  return difficulty === 'normal' || difficulty === 'easy' ? CONFIG.bots.tiers[difficulty] : null;
}

/** The mind's tier row (null = Hard / tierless). */
export function tierOf(mind: Pick<BotMind, 'difficulty'>): AttentionTier | null {
  return tierFor(mind.difficulty);
}

/** The attention seats, in their enroll / new-life state — one literal so
 *  the driver's enroll and per-life release can never drift. */
export function freshAttentionSeats(): Required<Pick<BotMind, 'focusKey' | 'focusSince' | 'pendingKey' | 'pendingSince' | 'mineSeenAt'>> {
  return { focusKey: null, focusSince: 0, pendingKey: null, pendingSince: 0, mineSeenAt: new Map() };
}

/** The focus seats `gateFocus` reads and writes. */
export type FocusSeats = Pick<BotMind, 'focusKey' | 'focusSince' | 'pendingKey' | 'pendingSince'>;

/** Clear the pending pick. */
function clearPending(s: FocusSeats): void {
  s.pendingKey = null;
  s.pendingSince = 0;
}

/** Make `key` the focus at `now` (null = no focus). */
function setFocus(s: FocusSeats, key: string | null, now: number): void {
  s.focusKey = key;
  s.focusSince = now;
  clearPending(s);
}

/** Note `pick` as the pending switch. The clock runs from the first
 *  deliberation the pick DIFFERED from the focus, whichever key it names —
 *  two near-equal targets trading places every deliberation still mature
 *  (review E1); true once the bot has wanted a change for `switchMs`, and
 *  the latest pick is the one taken. */
function pendingMatured(s: FocusSeats, pick: string, now: number, switchMs: number): boolean {
  if (s.pendingKey === null || s.pendingKey === undefined) s.pendingSince = now;
  s.pendingKey = pick;
  return now - (s.pendingSince ?? now) >= switchMs;
}

/**
 * THE FOCUS GATE, one deliberation: the selector's raw `pick` in, the FOCUS
 * out. `alive(key)` says whether a key's track is still a target at all (in
 * the store and not sunk). A dead focus drops to no focus (a pending pick
 * keeps its clock); no pick returns no target but KEEPS a live focus; a pick
 * that differs from the focus becomes it only after the bot has wanted a
 * change for `switchMs` (from no focus too). Writes the seats.
 */
export function gateFocus(s: FocusSeats, pick: string | null, now: number, switchMs: number, alive: (key: string) => boolean): string | null {
  const focus = s.focusKey ?? null;
  if (focus !== null && !alive(focus)) {
    s.focusKey = null;
    s.focusSince = now;
  }
  if (pick === null) {
    clearPending(s); // the focus is KEPT (review B3): one empty deliberation never throws a settled aim away
    return null;
  }
  if (pick === s.focusKey) {
    clearPending(s);
    return pick;
  }
  if (pendingMatured(s, pick, now, switchMs)) setFocus(s, pick, now);
  return s.focusKey ?? null;
}

/**
 * THE DELIBERATED TARGET under the mind's tier: the raw pick itself for Hard
 * (identity), else the gated focus over the mind's track store.
 */
export function attendTo(mind: BotMind, pick: string | null, now: number): string | null {
  const tier = tierOf(mind);
  if (tier === null) return pick;
  return gateFocus(mind, pick, now, tier.focusSwitchMs, (key) => {
    const t = mind.contacts.get(key);
    return t !== undefined && !t.sunk;
  });
}

/** Does the mind's attention limit EVERYTHING (Easy), not just its guns? */
export function attentionCoversAll(mind: Pick<BotMind, 'difficulty'>): boolean {
  return mind.difficulty === 'easy';
}

/** The key every SHOT aims at: Normal's focus (its guns are limited, its
 *  helm is not); everyone else's target. */
export function gunKeyOf(mind: Pick<BotMind, 'difficulty' | 'targetKey' | 'focusKey'>): string | null {
  return mind.difficulty === 'normal' ? mind.focusKey ?? null : mind.targetKey;
}

/** The SETTLE FACTOR at `focusAgeMs` of focus: `settleScatterMult` on a
 *  brand-new focus, down linearly to 1 at `settleMs`, 1 after. */
export function aimFactor(focusAgeMs: number, tier: AttentionTier): number {
  if (!(tier.settleMs > 0)) return 1;
  const k = Math.min(1, Math.max(0, focusAgeMs / tier.settleMs));
  return tier.settleScatterMult + (1 - tier.settleScatterMult) * k;
}

/** The tier's standing scatter multiple (1 for Hard). */
export function scatterMultOf(mind: Pick<BotMind, 'difficulty'>): number {
  return tierOf(mind)?.scatterMult ?? 1;
}

/** The main battery's scale on its HELD unit scatter at `now`: the tier's
 *  standing multiple × the settle factor for the current focus age (1 for
 *  Hard — the held offset untouched). */
export function batteryScatterScale(mind: BotMind, now: number): number {
  const tier = tierOf(mind);
  if (tier === null) return 1;
  return tier.scatterMult * aimFactor(now - (mind.focusSince ?? now), tier);
}

/** ms — the reaction gate for the mind's tier; undefined for Hard (the
 *  gate's own default, `CONFIG.bots.reactionMs`). */
export function reactionMsOf(mind: Pick<BotMind, 'difficulty'>): number | undefined {
  return tierOf(mind)?.reactionMs;
}

/** The hit-chance dials a tiered bot prices its hit bar and band with: the
 *  live dials with the guns' wobble at the tier's BASE scatter (never the
 *  settling one — one dial set per tier keeps the memos bounded); undefined
 *  for Hard (the live dials, the chance's own default). */
export function hitCfgOf(mind: Pick<BotMind, 'difficulty'>): HitChanceCfg | undefined {
  const tier = tierOf(mind);
  if (tier === null) return undefined;
  const live = liveHitChanceCfg();
  const gunAimScatterU = live.gunAimScatterU * tier.scatterMult;
  const hit = HIT_CFG_CACHE.find((c) => c.dispersion === live.dispersion && c.aimScatterRefU === live.aimScatterRefU && c.gunAimScatterU === gunAimScatterU);
  if (hit !== undefined) return hit;
  const cfg = { ...live, gunAimScatterU };
  HIT_CFG_CACHE.push(cfg);
  if (HIT_CFG_CACHE.length > 8) HIT_CFG_CACHE.shift();
  return cfg;
}

/** The few tier cfgs in use, reused so a tiered bot builds no object per
 *  situation (review B10); bounded, a harness arm that moves a dial just
 *  adds one. */
const HIT_CFG_CACHE: HitChanceCfg[] = [];

/** Has a threat first seen at `firstSeenAt` been NOTICED by `now`? Always
 *  for Hard and for a tier with no notice delay. */
export function threatNoticed(firstSeenAt: number, now: number, tier: AttentionTier | null): boolean {
  if (tier === null || !(tier.threatNoticeMs > 0)) return true;
  return now - firstSeenAt >= tier.threatNoticeMs;
}

/** Does this mind notice threats late (a tier with a notice delay)? */
function noticesLate(mind: Pick<BotMind, 'difficulty'>): boolean {
  return !threatNoticed(0, 0, tierOf(mind));
}

/**
 * THE MINE TABLE, one folded view: every hostile mine in view keeps the
 * server ms it was FIRST seen and the ms it was LAST seen. A mine out of view
 * is remembered for `CONFIG.bots.contactMemoryMs` (mines do not move — a mine
 * flickering at the edge of sight keeps its clock, review B4/E4), then
 * forgotten. Only kept by a mind that notices late.
 */
export function noteMines(mind: BotMind, now: number): void {
  if (mind.view === null || !noticesLate(mind)) return;
  const seen = mind.mineSeenAt ?? new Map<string, MineSighting>();
  mind.mineSeenAt = seen;
  for (const m of mind.view.mines) {
    if (m.own) continue;
    const had = seen.get(m.id);
    seen.set(m.id, { first: had?.first ?? now, last: now });
  }
  for (const [id, sighting] of seen) if (now - sighting.last > CONFIG.bots.contactMemoryMs) seen.delete(id);
}

/** Has the bot noticed the mine `id` by `now`? A mine with no record is
 *  brand new (not yet noticed) — for a mind that notices late. */
export function mineNoticed(mind: BotMind, id: string, now: number): boolean {
  const tier = tierOf(mind);
  return threatNoticed(mind.mineSeenAt?.get(id)?.first ?? now, now, tier);
}
