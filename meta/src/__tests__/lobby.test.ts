// The private lobby's POLICY (cycle 167, Eric rulings 2026-10-02), row by row
// against the spec's I/O matrix. MOVED with the policy from the game server's
// lobby.test.ts (Story 13.3, AC 9); the rows are unchanged. What did not move:
// the in-process code reservation (a code is reserved in Redis now —
// lobbyService.test.ts) and the Colyseus room's own tests.

import { describe, it, expect } from 'vitest';
import { CONFIG } from '@salvo/shared';
import { LobbyPolicy, cleanSeedText, mintCode, normalizeCode } from '../lobby.js';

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


describe('LobbyPolicy — eligibility (ruling 2)', () => {
  it('1 captain without bot-fill is NOT eligible; 2 captains are; 1 with bot-fill is', () => {
    const p = lobby(1);
    expect(p.startEligible()).toBe(false);
    p.onBotFill('a', true, T0);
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

  it('all ready but NOT eligible (lone host, bot-fill off) never arms', () => {
    const p = lobby(1);
    p.onReady('a', true, T0);
    expect(p.countdownEndT).toBe(0);
    expect(p.evaluate(T0 + COUNT * 3)).toBe('idle');
  });

  it('turning bot-fill on for an all-ready lone host is a fresh all-ready moment: it arms', () => {
    const p = lobby(1);
    p.onReady('a', true, T0);
    p.onBotFill('a', true, T0 + 1000);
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

  it('bot-fill OFF that leaves a lone captain ineligible cancels a running count', () => {
    const p = lobby(1);
    p.onBotFill('a', true, T0);
    p.onReady('a', true, T0);
    expect(p.countdownEndT).toBeGreaterThan(0);
    p.onBotFill('a', false, T0 + 2000);
    expect(p.countdownEndT).toBe(0);
  });

  it('bot-fill off with 2 aboard leaves an eligible count alone', () => {
    const p = lobby(2);
    p.onBotFill('a', true, T0);
    readyAll(p);
    p.onBotFill('a', false, T0 + 2000);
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

  it('non-host bot-fill is dropped; force start needs host AND eligibility', () => {
    const p = lobby(1);
    p.onJoin('b', 'B');
    p.onBotFill('b', true, T0);
    expect(p.botFill).toBe(false);
    expect(p.forceStart('b', T0)).toBe(false);
    expect(p.forceStart('a', T0)).toBe(true);
    const solo = lobby(1);
    expect(solo.forceStart('a', T0)).toBe(false); // 2 CAPTAINS OR BOT-FILL REQUIRED
    solo.onBotFill('a', true, T0);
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

  it('forced is cancelled by lost eligibility: 2 -> 1 with bot-fill off', () => {
    const p = lobby(2);
    p.forceStart('a', T0);
    p.onLeave('b', T0 + 3000);
    expect(p.countdownEndT).toBe(0);
    expect(p.forced).toBe(false);
    expect(p.evaluate(T0 + COUNT)).toBe('idle');
  });

  it('forced is cancelled by lost eligibility: bot-fill turned off with 1 aboard', () => {
    const p = lobby(1);
    p.onBotFill('a', true, T0);
    expect(p.forceStart('a', T0)).toBe(true);
    p.onBotFill('a', false, T0 + 2000);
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

  it('ineligible START NOW is dropped (lone host, bot-fill off)', () => {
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
    p.onBotFill('a', true, T0);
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
