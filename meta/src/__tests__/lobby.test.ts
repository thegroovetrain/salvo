// The private lobby's POLICY (cycle 167, Eric rulings 2026-10-02), row by row
// against the spec's I/O matrix. MOVED with the policy from the game server's
// lobby.test.ts (Story 13.3, AC 9); the rows are unchanged. What did not move:
// the in-process code reservation (a code is reserved in Redis now —
// lobbyService.test.ts) and the Colyseus room's own tests.

import { describe, it, expect } from 'vitest';
import { CONFIG, LOBBY_RULES } from '@salvo/shared';
import { LobbyPolicy, cleanSeedText, legacyBotFill, mintCode, normalizeCode, type LobbyPolicySnapshot } from '../lobby.js';

const T0 = 1_800_000_000_000;
const COUNT = CONFIG.lobby.countdownMs;
const LEN = CONFIG.lobby.codeLength;

/** A policy with the given captains aboard (ids a, b, c, … in join order). */
function lobby(n: number): LobbyPolicy {
  const p = new LobbyPolicy();
  for (let i = 0; i < n; i += 1) p.onJoin(String.fromCharCode(97 + i), `CAP-${i}`);
  return p;
}

function readyAll(p: LobbyPolicy, now = T0): void {
  for (const id of p.captains.keys()) p.onReady(id, true, now);
}

const LAST = LOBBY_RULES.berths - 1;

/** The host adds one Normal bot in the last berth. */
function addOneBot(p: LobbyPolicy, now = T0): boolean {
  return p.addBot(p.hostId, LAST, 'normal', now);
}

/** The host removes every bot. */
function dropBots(p: LobbyPolicy, now = T0): void {
  for (const id of [...p.bots.keys()]) p.removeBot(p.hostId, id, now);
}


describe('LobbyPolicy — eligibility (ruling 2)', () => {
  it('1 captain without a bot is NOT eligible; 2 captains are; 1 with a bot is', () => {
    const p = lobby(1);
    expect(p.startEligible()).toBe(false);
    addOneBot(p);
    expect(p.startEligible()).toBe(true);
    expect(lobby(2).startEligible()).toBe(true);
    expect(new LobbyPolicy().startEligible()).toBe(false);
  });

  it('all ready + eligible ARMS the countdown at now + countdownMs', () => {
    const p = lobby(2);
    p.onReady('a', true, T0);
    expect(p.countdownEndT).toBe(0);
    p.onReady('b', true, T0 + 500);
    expect(p.countdownEndT).toBe(T0 + 500 + COUNT);
  });

  it('all ready but NOT eligible (lone host, no bots) never arms', () => {
    const p = lobby(1);
    p.onReady('a', true, T0);
    expect(p.countdownEndT).toBe(0);
    expect(p.evaluate(T0 + COUNT * 3)).toBe('idle');
  });

  it('a bot for an all-ready lone host is a fresh all-ready moment: it arms (bots are always ready)', () => {
    const p = lobby(1);
    p.onReady('a', true, T0);
    addOneBot(p, T0 + 1000);
    expect(p.countdownEndT).toBe(T0 + 1000 + COUNT);
  });

  it('a second ready does not EXTEND a running count', () => {
    const p = lobby(2);
    readyAll(p, T0);
    p.onReady('a', true, T0 + 4000);
    expect(p.countdownEndT).toBe(T0 + COUNT);
  });
});

// --- cancel rules --------------------------------------------------------------

describe('LobbyPolicy — what stops the count', () => {
  it('any un-ready cancels it', () => {
    const p = lobby(2);
    readyAll(p);
    p.onReady('b', false, T0 + 4000);
    expect(p.countdownEndT).toBe(0);
    expect(p.evaluate(T0 + COUNT)).toBe('idle');
  });

  it('re-readying after an un-ready starts a FRESH full count', () => {
    const p = lobby(2);
    readyAll(p);
    p.onReady('b', false, T0 + 4000);
    p.onReady('b', true, T0 + 5000);
    expect(p.countdownEndT).toBe(T0 + 5000 + COUNT);
  });

  it('a late join cancels it — the newcomer is not ready (ruling 10)', () => {
    const p = lobby(2);
    readyAll(p);
    const late = p.onJoin('z', 'LATE');
    expect(late.ready).toBe(false);
    expect(p.countdownEndT).toBe(0);
  });

  it('removing the last bot, leaving a lone captain ineligible, cancels a running count', () => {
    const p = lobby(1);
    addOneBot(p);
    p.onReady('a', true, T0);
    expect(p.countdownEndT).toBeGreaterThan(0);
    dropBots(p, T0 + 2000);
    expect(p.countdownEndT).toBe(0);
  });

  it('removing bots with 2 aboard leaves an eligible count alone', () => {
    const p = lobby(2);
    addOneBot(p);
    readyAll(p);
    dropBots(p, T0 + 2000);
    expect(p.countdownEndT).toBe(T0 + COUNT);
  });
});

// --- leaves --------------------------------------------------------------------

describe('LobbyPolicy — a leave is a fresh all-ready moment', () => {
  it('RESTARTS the full count when the rest are all ready and still eligible', () => {
    const p = lobby(3);
    readyAll(p);
    p.onLeave('c', T0 + 6000);
    expect(p.countdownEndT).toBe(T0 + 6000 + COUNT);
  });

  it('arms when the one un-ready captain leaves an all-ready eligible remainder', () => {
    const p = lobby(3);
    p.onReady('a', true, T0);
    p.onReady('b', true, T0);
    expect(p.countdownEndT).toBe(0);
    p.onLeave('c', T0 + 1000);
    expect(p.countdownEndT).toBe(T0 + 1000 + COUNT);
  });

  it('STOPS when the leave makes the lobby ineligible (2 -> 1, bot-fill off)', () => {
    const p = lobby(2);
    readyAll(p);
    p.onLeave('b', T0 + 3000);
    expect(p.countdownEndT).toBe(0);
  });

  it('an unknown leave changes nothing', () => {
    const p = lobby(2);
    readyAll(p);
    expect(p.onLeave('nobody', T0 + 3000)).toBe(false);
    expect(p.countdownEndT).toBe(T0 + COUNT);
  });
});

// --- evaluate --------------------------------------------------------------------

describe('LobbyPolicy — evaluate', () => {
  it('idle -> counting -> form at the deadline', () => {
    const p = lobby(2);
    expect(p.evaluate(T0)).toBe('idle');
    readyAll(p);
    expect(p.evaluate(T0 + COUNT - 1)).toBe('counting');
    expect(p.evaluate(T0 + COUNT)).toBe('form');
  });
});

// --- host ------------------------------------------------------------------------

describe('LobbyPolicy — host (ruling 6)', () => {
  it('the creator (first join) is host', () => {
    expect(lobby(3).hostId).toBe('a');
  });

  it('host leaves -> the captain with the LOWEST join sequence takes it', () => {
    const p = lobby(4);
    p.onLeave('b', T0); // a non-host leave: host unchanged
    expect(p.hostId).toBe('a');
    expect(p.onLeave('a', T0)).toBe(true);
    expect(p.hostId).toBe('c'); // c joined before d
  });

  it('the last captain leaving empties the host', () => {
    const p = lobby(1);
    p.onLeave('a', T0);
    expect(p.hostId).toBe('');
  });

  it('a rejoin goes to the back of the line (fresh join sequence)', () => {
    const p = lobby(3);
    p.onLeave('a', T0); // b is host
    p.onJoin('a', 'BACK');
    p.onLeave('b', T0);
    expect(p.hostId).toBe('c');
  });

  it('a non-host bot change is dropped; force start needs host AND eligibility', () => {
    const p = lobby(1);
    p.onJoin('b', 'B');
    expect(p.fillBots('b', 'hard', T0)).toBe(false);
    expect(p.addBot('b', LAST, 'hard', T0)).toBe(false);
    expect(p.bots.size).toBe(0);
    expect(p.forceStart('b', T0)).toBe(false);
    expect(p.forceStart('a', T0)).toBe(true);
    const solo = lobby(1);
    expect(solo.forceStart('a', T0)).toBe(false); // 2 CAPTAINS, OR 1 AND A BOT, REQUIRED
    addOneBot(solo);
    expect(solo.forceStart('a', T0)).toBe(true);
  });

  it('inJoinOrder is the seat order', () => {
    const p = lobby(3);
    p.onLeave('a', T0);
    p.onJoin('a', 'BACK');
    expect(p.inJoinOrder().map((c) => c.id)).toEqual(['b', 'c', 'a']);
  });
});

// --- seating: lowest free slot, names never move (Eric 2026-10-02) ---------------

describe('LobbyPolicy — slots (lowest free, never moved)', () => {
  const slots = (p: LobbyPolicy): Record<string, number> =>
    Object.fromEntries([...p.captains.values()].map((c) => [c.id, c.slot]));

  it('join A, B, C -> slots 0, 1, 2', () => {
    expect(slots(lobby(3))).toEqual({ a: 0, b: 1, c: 2 });
  });

  it("B leaves, D joins -> D takes B's empty slot 1; A and C never move", () => {
    const p = lobby(3);
    p.onLeave('b', T0);
    expect(slots(p)).toEqual({ a: 0, c: 2 });
    p.onJoin('d', 'D');
    expect(slots(p)).toEqual({ a: 0, c: 2, d: 1 });
  });

  it('A leaves, then E and F join -> E 0, F 3 (earliest empty first)', () => {
    const p = lobby(3);
    p.onLeave('a', T0);
    p.onJoin('e', 'E');
    p.onJoin('f', 'F');
    expect(slots(p)).toEqual({ b: 1, c: 2, e: 0, f: 3 });
    expect(p.inSlotOrder().map((c) => c.id)).toEqual(['e', 'b', 'c', 'f']);
  });

  it('a full lobby fills slots 0..cap-1 exactly once', () => {
    const p = new LobbyPolicy();
    for (let i = 0; i < CONFIG.map.playerCap; i += 1) p.onJoin(`p${i}`, `P${i}`);
    expect([...p.captains.values()].map((c) => c.slot)).toEqual([...Array(CONFIG.map.playerCap).keys()]);
  });

  it('host succession follows joinSeq, not slot', () => {
    const p = lobby(3); // a0 b1 c2
    p.onLeave('b', T0);
    p.onJoin('d', 'D'); // d takes slot 1 but joined last
    p.onLeave('a', T0); // host: c (joinSeq 2) beats d (slot 1, joinSeq 3)
    expect(p.hostId).toBe('c');
    expect(p.inJoinOrder().map((c) => c.id)).toEqual(['c', 'd']);
  });
});

// --- START NOW arms a FORCED countdown (Eric 2026-10-02) -------------------------

describe('LobbyPolicy — START NOW arms a forced countdown', () => {
  it('forced arms: START NOW with nobody ready arms now + countdownMs and marks it forced', () => {
    const p = lobby(2);
    expect(p.forceStart('a', T0)).toBe(true);
    expect(p.countdownEndT).toBe(T0 + COUNT);
    expect(p.forced).toBe(true);
    expect(p.evaluate(T0 + COUNT - 1)).toBe('counting');
    expect(p.evaluate(T0 + COUNT)).toBe('form');
  });

  it('forced survives un-ready (regardless of ready status)', () => {
    const p = lobby(2);
    readyAll(p);
    p.forceStart('a', T0 + 1000);
    p.onReady('b', false, T0 + 2000);
    expect(p.countdownEndT).toBe(T0 + COUNT);
    expect(p.forced).toBe(true);
    expect(p.evaluate(T0 + COUNT)).toBe('form');
  });

  it('forced survives a late join — the newcomer rides along', () => {
    const p = lobby(2);
    p.forceStart('a', T0);
    p.onJoin('z', 'LATE');
    expect(p.countdownEndT).toBe(T0 + COUNT);
    expect(p.forced).toBe(true);
    expect(p.evaluate(T0 + COUNT)).toBe('form');
    expect(p.inJoinOrder().map((c) => c.id)).toEqual(['a', 'b', 'z']);
  });

  it('forced survives a leave that keeps the lobby eligible (same end time)', () => {
    const p = lobby(3);
    p.forceStart('a', T0);
    p.onLeave('c', T0 + 4000);
    expect(p.countdownEndT).toBe(T0 + COUNT);
    expect(p.forced).toBe(true);
  });

  it('forced is cancelled by lost eligibility: 2 -> 1 with no bots', () => {
    const p = lobby(2);
    p.forceStart('a', T0);
    p.onLeave('b', T0 + 3000);
    expect(p.countdownEndT).toBe(0);
    expect(p.forced).toBe(false);
    expect(p.evaluate(T0 + COUNT)).toBe('idle');
  });

  it('forced is cancelled by lost eligibility: the last bot removed with 1 aboard', () => {
    const p = lobby(1);
    addOneBot(p);
    expect(p.forceStart('a', T0)).toBe(true);
    dropBots(p, T0 + 2000);
    expect(p.countdownEndT).toBe(0);
    expect(p.forced).toBe(false);
  });

  it('all-ready -> START NOW converts the running count to forced (same end time)', () => {
    const p = lobby(2);
    readyAll(p, T0);
    expect(p.forced).toBe(false);
    expect(p.forceStart('a', T0 + 4000)).toBe(true);
    expect(p.countdownEndT).toBe(T0 + COUNT);
    expect(p.forced).toBe(true);
    p.onJoin('z', 'LATE'); // now immune
    expect(p.countdownEndT).toBe(T0 + COUNT);
  });

  it('START NOW during a running forced count is a no-op', () => {
    const p = lobby(2);
    p.forceStart('a', T0);
    expect(p.forceStart('a', T0 + 5000)).toBe(false);
    expect(p.countdownEndT).toBe(T0 + COUNT);
    expect(p.forced).toBe(true);
  });

  it('non-host START NOW is dropped', () => {
    const p = lobby(2);
    expect(p.forceStart('b', T0)).toBe(false);
    expect(p.countdownEndT).toBe(0);
    expect(p.forced).toBe(false);
  });

  it('ineligible START NOW is dropped (lone host, no bots)', () => {
    const p = lobby(1);
    expect(p.forceStart('a', T0)).toBe(false);
    expect(p.countdownEndT).toBe(0);
    expect(p.forced).toBe(false);
  });

  it('a cleared forced count goes back to the all-ready rules (forced resets)', () => {
    const p = lobby(2);
    p.forceStart('a', T0);
    p.onLeave('b', T0 + 1000); // ineligible: cleared
    p.onJoin('c', 'C');
    readyAll(p, T0 + 2000);
    expect(p.forced).toBe(false);
    p.onReady('c', false, T0 + 3000); // an all-ready count cancels on un-ready
    expect(p.countdownEndT).toBe(0);
  });
});

// --- codes ---------------------------------------------------------------------

describe('mintCode / normalizeCode (ruling 5)', () => {
  it('mints codeLength letters A–Z', () => {
    let x = 0;
    const rng = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
    const shape = new RegExp(`^[A-Z]{${CONFIG.lobby.codeLength}}$`);
    for (let i = 0; i < 200; i += 1) expect(mintCode(rng, new Set())).toMatch(shape);
  });

  it('covers both ends of the alphabet (rng 0 -> A, rng just under 1 -> Z)', () => {
    expect(mintCode(() => 0, new Set())).toBe('A'.repeat(CONFIG.lobby.codeLength));
    expect(mintCode(() => 0.999999, new Set())).toBe('Z'.repeat(CONFIG.lobby.codeLength));
  });

  it('never returns a taken code', () => {
    let i = 0;
    const rng = () => (i++ < LEN ? 0 : 0.999999); // first draw all-A (taken), then all-Z
    expect(mintCode(rng, new Set(['A'.repeat(LEN)]))).toBe('Z'.repeat(LEN));
  });

  it('throws rather than spinning when every draw is taken', () => {
    expect(() => mintCode(() => 0, new Set(['A'.repeat(LEN)]))).toThrow();
  });

  it('normalizes case and whitespace; anything else is null', () => {
    expect(normalizeCode(` 7${'k'.repeat(LEN - 1)} `)).toBeNull(); // a digit is not a code letter
    expect(normalizeCode(` ${'k'.repeat(LEN)} `)).toBe('K'.repeat(LEN));
    const badCodes = ['', 'A'.repeat(LEN - 1), 'A'.repeat(LEN + 1), `A ${'A'.repeat(LEN - 2)}`, `Ä${'A'.repeat(LEN - 1)}`];
    for (const bad of [...badCodes, 42, null, undefined, ['A'.repeat(LEN)]]) {
      expect(normalizeCode(bad), String(bad)).toBeNull();
    }
  });
});

describe('cleanSeedText', () => {
  it('trims, strips control/format code points, caps at 32 code points', () => {
    expect(cleanSeedText('  bananas  ')).toBe('bananas');
    expect(cleanSeedText('ba\u0000na‮nas')).toBe('bananas');
    expect(cleanSeedText('x'.repeat(40))).toBe('x'.repeat(CONFIG.lobby.seedTextMax));
    expect(cleanSeedText('   ')).toBe('');
    expect(cleanSeedText(5)).toBeNull();
  });
});

describe('LobbyPolicy — kept in Redis between actions', () => {
  it('a restored snapshot decides exactly as the policy it was taken from', () => {
    const p = lobby(3);
    p.onLeave('b', T0); // a hole in the grid, and a join sequence past the count
    addOneBot(p);
    readyAll(p);
    const copy = LobbyPolicy.restore(JSON.parse(JSON.stringify(p.snapshot())));
    expect(copy.snapshot()).toEqual(p.snapshot());
    // The next joiner takes the same slot and sequence on both...
    expect(copy.onJoin('d', 'CAP-D')).toEqual(p.onJoin('d', 'CAP-D'));
    // ...and the same host succeeds.
    copy.onLeave('a', T0);
    p.onLeave('a', T0);
    expect(copy.hostId).toBe(p.hostId);
    expect(copy.evaluate(T0 + COUNT)).toBe(p.evaluate(T0 + COUNT));
  });
});

describe('LobbyPolicy — the host\'s bots (Eric 2026-12-14)', () => {
  it('autofill puts a bot of the tier in EVERY empty berth, around the captains', () => {
    const p = lobby(3);
    p.onLeave('b', T0); // slot 1 is a hole
    expect(p.fillBots('a', 'hard', T0)).toBe(true);
    expect(p.bots.size).toBe(LOBBY_RULES.berths - 2);
    const held = [...p.captains.values()].map((c) => c.slot).concat([...p.bots.values()].map((b) => b.slot));
    expect(new Set(held).size).toBe(LOBBY_RULES.berths);
    expect([...p.bots.values()].every((b) => b.tier === 'hard')).toBe(true);
    expect(p.fillBots('a', 'easy', T0)).toBe(false); // nothing left to fill
  });

  it('autofill fills around bots already there, leaving them as they were', () => {
    const p = lobby(1);
    p.addBot('a', 5, 'easy', T0);
    p.fillBots('a', 'hard', T0);
    expect(p.botsInSlotOrder().find((b) => b.slot === 5)?.tier).toBe('easy');
    expect(p.bots.size).toBe(LOBBY_RULES.berths - 1);
  });

  it('add takes only an empty whole berth in range', () => {
    const p = lobby(2); // slots 0, 1
    expect(p.addBot('a', 7, 'normal', T0)).toBe(true);
    expect(p.botsInSlotOrder()).toEqual([expect.objectContaining({ slot: 7, tier: 'normal' })]);
    for (const bad of [7, 1, -1, LOBBY_RULES.berths, 2.5, Number.NaN]) {
      expect(p.addBot('a', bad, 'normal', T0), String(bad)).toBe(false);
    }
    expect(p.bots.size).toBe(1);
  });

  it('a joiner takes the lowest berth neither a captain nor a bot holds', () => {
    const p = lobby(1); // slot 0
    p.addBot('a', 1, 'normal', T0);
    p.addBot('a', 3, 'normal', T0);
    expect(p.onJoin('z', 'Z').slot).toBe(2);
    expect(p.onJoin('y', 'Y').slot).toBe(4);
  });

  it('tier changes in place; remove empties the berth; unknown bots and non-hosts are refused', () => {
    const p = lobby(2);
    p.addBot('a', 9, 'normal', T0);
    const [bot] = p.botsInSlotOrder();
    expect(p.setBotTier('b', bot.id, 'easy', T0)).toBe(false);
    expect(p.setBotTier('a', 'nobody', 'easy', T0)).toBe(false);
    expect(p.setBotTier('a', bot.id, 'easy', T0)).toBe(true);
    expect(p.botsInSlotOrder()).toEqual([{ id: bot.id, slot: 9, tier: 'easy' }]);
    expect(p.removeBot('b', bot.id, T0)).toBe(false);
    expect(p.removeBot('a', bot.id, T0)).toBe(true);
    expect(p.removeBot('a', bot.id, T0)).toBe(false);
    expect(p.bots.size).toBe(0);
  });

  it('bot ids are unique and never shaped like a captain id (base64url)', () => {
    const p = lobby(1);
    p.addBot('a', 4, 'normal', T0);
    const [first] = p.botsInSlotOrder();
    p.removeBot('a', first.id, T0);
    p.addBot('a', 4, 'normal', T0);
    const [second] = p.botsInSlotOrder();
    expect(second.id).not.toBe(first.id);
    for (const id of [first.id, second.id]) expect(id).not.toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('bots survive the snapshot; an old snapshot with no bots (and a botFill switch) restores with none', () => {
    const p = lobby(1);
    p.fillBots('a', 'easy', T0);
    const copy = LobbyPolicy.restore(JSON.parse(JSON.stringify(p.snapshot())) as LobbyPolicySnapshot);
    expect(copy.snapshot()).toEqual(p.snapshot());
    copy.removeBot('a', copy.botsInSlotOrder()[0].id, T0);
    p.removeBot('a', p.botsInSlotOrder()[0].id, T0);
    copy.addBot('a', 1, 'hard', T0);
    p.addBot('a', 1, 'hard', T0);
    expect(copy.snapshot()).toEqual(p.snapshot()); // the same next bot id on both

    const { bots: _b, botSeq: _s, ...bare } = lobby(1).snapshot();
    const old = LobbyPolicy.restore({ ...bare, botFill: true } as LobbyPolicySnapshot);
    expect(old.bots.size).toBe(0);
    expect(old.startEligible()).toBe(false);
    expect(old.snapshot()).not.toHaveProperty('botFill');
  });

  it('reads the legacy Bot-fill switch only for a stored snapshot with no bots', () => {
    const { bots: _b, botSeq: _s, ...bare } = lobby(1).snapshot();
    expect(legacyBotFill({ ...bare, botFill: true })).toBe(true);
    expect(legacyBotFill(bare)).toBe(false);
    const p = lobby(1);
    p.addBot('a', 3, 'easy', T0);
    expect(legacyBotFill({ ...p.snapshot(), botFill: true })).toBe(false);
  });

  it('a join with every berth held throws rather than seating past the berths', () => {
    const p = lobby(1);
    p.fillBots('a', 'easy', T0);
    expect(() => p.onJoin('late', 'LATE')).toThrow();
    expect(p.captains.size).toBe(1);
    expect(p.botsInSlotOrder().every((b) => b.slot < LOBBY_RULES.berths)).toBe(true);
  });
});
