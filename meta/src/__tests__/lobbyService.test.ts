// Private lobbies in the Meta API (Story 13.3, AC 6 / AC 9): the code's
// reservation, the compare-and-set actions, host rules, presence and its
// grace, the once-only start, and the pushed state. Everything runs over the
// in-memory stand-ins (harness.ts) with a clock the test moves by hand: no
// Redis, no HTTP, no real wait. Two copies over ONE world are two Meta API
// copies. (What a started lobby does next is lobbyForming.test.ts.)

import { describe, expect, it, vi } from 'vitest';
import {
  CONFIG,
  DEFAULT_CLASS_ID,
  DEFAULT_SHIFT,
  LOBBY_EVENT,
  LOBBY_REFUSAL,
  LOBBY_RULES,
  SHIFT_IDS,
  SHIP_CLASS_IDS,
  type LobbyStateEvent,
} from '@salvo/shared';
import { LOBBY_TIMING, banned, browserHash, joinRefusal, type LobbyJoinResult } from '../lobbyService.js';
import type { LobbyStreams } from '../lobbyStreams.js';
import { FakeStream, seat } from './fakeQueue.js';
import { SEAT_BUILD, SEAT_PV, captain, metaCopy, stepLobbies, world } from './harness.js';
import { COUNT, boarded, countedDown, lobbyOf, recordOf, runOut, vouch } from './lobbyHarness.js';

const CAP = CONFIG.map.playerCap;
const GRACE = LOBBY_TIMING.presenceGraceMs;
const TTL = LOBBY_TIMING.recordTtlMs;

/** The same draws every time it is built: two copies given one each mint the
 *  same first code. */
function sameDraws(): () => number {
  let x = 7;
  return () => ((x = (x * 9301 + 49297) % 233280) / 233280);
}

/** Let published nudges land and the streams they wake finish pushing. */
async function pushed(...streams: LobbyStreams[]): Promise<void> {
  await new Promise((r) => setImmediate(r));
  for (const s of streams) await s.settled();
}

function lastState(stream: FakeStream): LobbyStateEvent {
  const states = stream.named(LOBBY_EVENT.state) as LobbyStateEvent[];
  const last = states.at(-1);
  if (last === undefined) throw new Error('no state was pushed');
  return last;
}

describe('the join code', () => {
  it('is unique across copies: two creates that draw the same code hold different ones', async () => {
    const w = world();
    const a = await metaCopy(w, { rng: sameDraws() }).lobbies.create(captain('A'));
    const b = await metaCopy(w, { rng: sameDraws() }).lobbies.create(captain('B'));
    const [codeA, codeB] = [recordOf(w, a.ticket).code, recordOf(w, b.ticket).code];
    expect(codeB).not.toBe(codeA);
    expect(w.lobbyStore.holderOf(codeA)).toBe(w.lobbyStore.lobbyOf(a.ticket));
    expect(w.lobbyStore.holderOf(codeB)).toBe(w.lobbyStore.lobbyOf(b.ticket));
  });

  it('is released when the lobby ends, and can be minted again', async () => {
    const w = world();
    const first = await metaCopy(w, { rng: sameDraws() }).lobbies.create(captain('A'));
    const code = recordOf(w, first.ticket).code;
    expect(await metaCopy(w).lobbies.leave(first.ticket)).toBe(true);
    expect(w.lobbyStore.holderOf(code)).toBeUndefined();
    expect(await metaCopy(w).lobbies.join(code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.none });
    const second = await metaCopy(w, { rng: sameDraws() }).lobbies.create(captain('B'));
    expect(recordOf(w, second.ticket).code).toBe(code);
  });

  it('frees itself when everything that could release it is gone', async () => {
    const w = world();
    const host = await metaCopy(w).lobbies.create(captain('A'));
    const code = recordOf(w, host.ticket).code;
    w.clock.advance(TTL - 1);
    expect(w.lobbyStore.holderOf(code)).toBeDefined();
    w.clock.advance(1);
    expect(w.lobbyStore.holderOf(code)).toBeUndefined();
  });

  it('is kept for as long as a stream vouches for a captain aboard', async () => {
    const w = world();
    const host = await metaCopy(w).lobbies.create(captain('A'));
    const code = recordOf(w, host.ticket).code;
    for (let i = 0; i < 3; i++) {
      w.clock.advance(TTL - 1);
      await vouch(w, host.ticket);
    }
    expect(w.lobbyStore.holderOf(code)).toBe(w.lobbyStore.lobbyOf(host.ticket));
  });

  it('is read as typed: any case, spaces around it; anything else names no lobby', async () => {
    const w = world();
    const { lobbies } = metaCopy(w);
    const host = await lobbies.create(captain('A'));
    const code = recordOf(w, host.ticket).code;
    expect((await lobbies.join(` ${code.toLowerCase()} `, captain('B'))).ok).toBe(true);
    for (const bad of [`${code}X`, code.slice(1), 42, null, undefined]) {
      expect(await lobbies.join(bad, captain('C'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.none });
    }
  });
});

describe('boarding', () => {
  it('the creator is host; joiners follow in join order with their own public ids', async () => {
    const w = world();
    const { members } = await lobbyOf(w, metaCopy(w), 3);
    const record = recordOf(w, members[0].ticket);
    expect(record.policy.hostId).toBe(members[0].you);
    expect(record.policy.captains.map((c) => c.id)).toEqual(members.map((m) => m.you));
    expect(new Set(members.map((m) => m.you)).size).toBe(3);
    expect(new Set(members.map((m) => m.ticket)).size).toBe(3);
  });

  it('a blank callsign is named once, at the lobby, and that name is carried to the arena', async () => {
    const w = world();
    const { lobbies } = metaCopy(w);
    const host = await lobbies.create(captain());
    const code = recordOf(w, host.ticket).code;
    await lobbies.join(code, captain());
    const record = recordOf(w, host.ticket);
    const names = record.policy.captains.map((c) => c.name);
    expect(new Set(names).size).toBe(2);
    expect(names.every((n) => n !== '')).toBe(true);
    expect(record.seats.map((s) => s.captain.name)).toEqual(names);
  });

  it('a member re-joining with their own ticket keeps their seat, ready mark and host and takes the new options and callsign', async () => {
    const w = world();
    const copy = metaCopy(w);
    const { code, members } = await lobbyOf(w, copy, 3);
    const [, guest] = members;
    await copy.lobbies.ready(guest.ticket, true);
    const before = recordOf(w, guest.ticket);
    const other = SHIP_CLASS_IDS.find((id) => id !== DEFAULT_CLASS_ID) ?? DEFAULT_CLASS_ID;
    const refit = { ...captain('RENAMED'), cls: other };
    expect(await copy.lobbies.join(code, refit, guest.ticket)).toEqual({ ok: true, ticket: guest.ticket, you: guest.you });
    const after = recordOf(w, guest.ticket);
    const renamed = before.policy.captains.map((c) => (c.id === guest.you ? { ...c, name: 'RENAMED' } : c));
    expect(after.policy).toEqual({ ...before.policy, captains: renamed });
    expect(after.seats.map((s) => s.ticket)).toEqual(before.seats.map((s) => s.ticket));
    const mine = after.seats.find((s) => s.ticket === guest.ticket);
    expect(mine?.captain).toEqual(refit);
    expect(after.seats.filter((s) => s.ticket !== guest.ticket)).toEqual(before.seats.filter((s) => s.ticket !== guest.ticket));
  });

  it('a re-join with a blank callsign gets a fresh CAPTAIN-n, as a fresh join with no name would', async () => {
    const w = world();
    const copy = metaCopy(w);
    const { code, members } = await lobbyOf(w, copy, 2);
    await copy.lobbies.join(code, captain(), members[1].ticket);
    const refitName = recordOf(w, members[1].ticket).seats[1].captain.name;
    const fresh = await boarded(copy.lobbies.join(code, captain()));
    const record = recordOf(w, fresh.ticket);
    const freshName = record.seats[2].captain.name;
    expect(refitName).not.toBe('CAP-1');
    expect(new Set([refitName, freshName, ...record.seats.slice(0, 2).map((s) => s.captain.name)]).size).toBe(3);
    expect(record.policy.captains.map((c) => c.name)).toEqual(record.seats.map((s) => s.captain.name));
    // The fresh join's fallback is the next one after the re-join's.
    expect(freshName).toBe(refitName?.replace(/\d+$/, (n) => String(Number(n) + 1)));
  });

  it('a re-join is not refused for a full lobby; a ticket that is not a member joins as a new captain', async () => {
    const w = world();
    const copy = metaCopy(w);
    const { code, members } = await lobbyOf(w, copy, CAP);
    expect((await copy.lobbies.join(code, captain('SAME'), members[1].ticket)).ok).toBe(true);
    const outsider = await copy.lobbies.create(captain('ELSEWHERE'));
    expect(await copy.lobbies.join(code, captain('LATE'), outsider.ticket)).toEqual({ ok: false, refusal: LOBBY_REFUSAL.full });
    await copy.lobbies.leave(members[2].ticket);
    const fresh = await copy.lobbies.join(code, captain('LATE'), outsider.ticket);
    expect(fresh.ok && fresh.ticket !== outsider.ticket).toBe(true);
    expect(recordOf(w, members[0].ticket).seats).toHaveLength(CAP);
  });

  it('a re-join that loses a write race to another copy is read again and still lands', async () => {
    const w = world();
    const [a, b] = [metaCopy(w), metaCopy(w)];
    const { code, members } = await lobbyOf(w, a, 2);
    // B's whole action lands between A's read and A's write (the hook fires once).
    w.lobbyStore.beforeWrite = async () => {
      await b.lobbies.ready(members[0].ticket, true);
    };
    const other = SHIP_CLASS_IDS.find((id) => id !== DEFAULT_CLASS_ID) ?? DEFAULT_CLASS_ID;
    expect((await a.lobbies.join(code, { ...captain('X'), cls: other }, members[1].ticket)).ok).toBe(true);
    const record = recordOf(w, members[1].ticket);
    expect(record.seats[1].captain.cls).toBe(other);
    expect(record.policy.captains.find((c) => c.id === members[0].you)?.ready).toBe(true);
  });

  it('the last seat joined from two copies at the same instant seats one and tells the other the lobby is full', async () => {
    const w = world();
    const [a, b] = [metaCopy(w), metaCopy(w)];
    const { code, members } = await lobbyOf(w, a, CAP - 1);
    // B's whole join lands between A's read and A's write.
    let rival: LobbyJoinResult | undefined;
    w.lobbyStore.beforeWrite = async () => {
      rival = await b.lobbies.join(code, captain('RIVAL'));
    };
    const mine = await a.lobbies.join(code, captain('MINE'));
    expect(rival?.ok).toBe(true);
    expect(mine).toEqual({ ok: false, refusal: LOBBY_REFUSAL.full });
    expect(recordOf(w, members[0].ticket).seats).toHaveLength(CAP);
  });

  it('a rush of joins from two copies fills the lobby exactly, every seat a different captain', async () => {
    const w = world();
    const [a, b] = [metaCopy(w), metaCopy(w)];
    const host = await a.lobbies.create(captain('HOST'));
    const code = recordOf(w, host.ticket).code;
    const results = await Promise.all(
      Array.from({ length: CAP + 3 }, (_v, i) => (i % 2 === 0 ? a : b).lobbies.join(code, captain(`R-${i}`))),
    );
    const seatedOnes = results.filter((r) => r.ok);
    expect(seatedOnes).toHaveLength(CAP - 1);
    expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.refusal === LOBBY_REFUSAL.full)).toBe(true);
    const record = recordOf(w, host.ticket);
    expect(record.seats).toHaveLength(CAP);
    expect(new Set(record.policy.captains.map((c) => c.slot)).size).toBe(CAP);
  });

  it('a ticket that names nobody can do nothing', async () => {
    const w = world();
    const { lobbies } = metaCopy(w);
    const stranger = 'x'.repeat(32);
    expect(await lobbies.ready(stranger, true)).toBe('gone');
    expect(await lobbies.startNow(stranger)).toBe('gone');
    expect(await lobbies.leave(stranger)).toBe(false);
  });
});

describe('the host', () => {
  it('controls from a captain who is not the host are ignored, on whichever copy they land', async () => {
    const w = world();
    const [a, b] = [metaCopy(w), metaCopy(w)];
    const { members } = await lobbyOf(w, a, 2);
    const [host, guest] = members;
    const before = JSON.stringify(recordOf(w, host.ticket));
    expect(await b.lobbies.seed(guest.ticket, 'bananas')).toBe(false);
    expect(await b.lobbies.fillBots(guest.ticket, 'hard')).toBe(false);
    expect(await b.lobbies.addBot(guest.ticket, 5, 'hard')).toBe(false);
    expect(await b.lobbies.remove(guest.ticket, host.you)).toBe(false);
    expect(await b.lobbies.startNow(guest.ticket)).toBe(false);
    expect(JSON.stringify(recordOf(w, host.ticket))).toBe(before);

    expect(await b.lobbies.seed(host.ticket, '  bananas  ')).toBe(true);
    expect(await b.lobbies.addBot(host.ticket, 5, 'hard')).toBe(true);
    expect(await b.lobbies.startNow(host.ticket)).toBe(true);
    const after = recordOf(w, host.ticket);
    expect(after.seedText).toBe('bananas');
    expect(after.policy.bots).toEqual([expect.objectContaining({ slot: 5, tier: 'hard' })]);
    expect(after.policy.forced).toBe(true);
    expect(after.policy.countdownEndT).toBe(w.clock.now + COUNT);
  });

  it('a start that is not legal yet is not taken', async () => {
    const w = world();
    const { lobbies } = metaCopy(w);
    const host = await lobbies.create(captain('ALONE'));
    expect(await lobbies.startNow(host.ticket)).toBe(false);
    expect(recordOf(w, host.ticket).policy.countdownEndT).toBe(0);
  });

  it('passes to the longest-present captain when the host leaves', async () => {
    const w = world();
    const copy = metaCopy(w);
    const { members } = await lobbyOf(w, copy, 3);
    expect(await copy.lobbies.leave(members[0].ticket)).toBe(true);
    const record = recordOf(w, members[1].ticket);
    expect(record.policy.hostId).toBe(members[1].you);
    expect(record.seats.map((s) => s.id)).toEqual([members[1].you, members[2].you]);
    // The new host's controls are taken; the old host's ticket is nobody's.
    expect(await copy.lobbies.fillBots(members[1].ticket, 'easy')).toBe(true);
    expect(await copy.lobbies.fillBots(members[0].ticket, 'easy')).toBe('gone');
  });

  it('passes on when the host has not been seen for the grace, as if they had left', async () => {
    const w = world();
    const [a, b] = [metaCopy(w), metaCopy(w)];
    const { members } = await lobbyOf(w, a, 2);
    const [host, guest] = members;
    w.clock.advance(GRACE - 1);
    await vouch(w, guest.ticket); // the guest's stream is open; the host's is not
    await stepLobbies(b);
    expect(recordOf(w, guest.ticket).seats).toHaveLength(2); // inside the grace
    w.clock.advance(1);
    await vouch(w, guest.ticket);
    await stepLobbies(b);
    const record = recordOf(w, guest.ticket);
    expect(record.seats.map((s) => s.id)).toEqual([guest.you]);
    expect(record.policy.hostId).toBe(guest.you);
    expect(await a.lobbies.ready(host.ticket, true)).toBe('gone');
  });
});

describe('presence', () => {
  it('a captain who comes back while their drop is being decided stays aboard', async () => {
    const w = world();
    const copy = metaCopy(w);
    const { members } = await lobbyOf(w, copy, 2);
    w.clock.advance(GRACE);
    await vouch(w, members[1].ticket);
    // The host's stream re-opens between the step's read and its write.
    w.lobbyStore.beforeWrite = () => vouch(w, members[0].ticket);
    await stepLobbies(copy);
    expect(recordOf(w, members[0].ticket).seats).toHaveLength(2);
    expect(recordOf(w, members[0].ticket).policy.hostId).toBe(members[0].you);
  });

  it('a lobby whose every captain is gone ends, and its code is free', async () => {
    const w = world();
    const copy = metaCopy(w);
    const { code, members } = await lobbyOf(w, copy, 2);
    w.clock.advance(GRACE);
    await stepLobbies(copy);
    expect(w.lobbyStore.lobbyOf(members[0].ticket)).toBeUndefined();
    expect(w.lobbyStore.holderOf(code)).toBeUndefined();
    expect(await copy.lobbies.aboard()).toBe(0);
  });

  it('nobody is dropped on the step after Redis was away', async () => {
    const w = world();
    const copy = metaCopy(w);
    const { members } = await lobbyOf(w, copy, 2);
    copy.lobbies.start();
    try {
      w.lobbyStore.down = true;
      copy.lobbies.kick();
      await copy.settle();
      w.lobbyStore.down = false;
      w.clock.advance(GRACE);
      copy.lobbies.kick(); // the copies holding streams get this one tick to vouch again
      await copy.settle();
      expect(recordOf(w, members[0].ticket).seats).toHaveLength(2);
    } finally {
      await copy.stop();
    }
  });
});

describe('the start', () => {
  it('does not happen before the countdown ends, and happens when it does', async () => {
    const w = world();
    const copy = metaCopy(w);
    const { members } = await lobbyOf(w, copy, 2);
    await copy.lobbies.startNow(members[0].ticket);
    w.clock.advance(COUNT - 1);
    await vouch(w, ...members.map((m) => m.ticket));
    await stepLobbies(copy);
    expect(w.former.requests).toHaveLength(0);
    expect(recordOf(w, members[0].ticket).phase).toBe('open');
    w.clock.advance(1);
    await stepLobbies(copy);
    expect(w.former.requests).toHaveLength(1);
  });

  it('asks for a private match of the captains in join order, with the lobby’s bots and each captain’s picks', async () => {
    const w = world();
    const copy = metaCopy(w);
    const host = await copy.lobbies.create(captain('HOST'));
    const code = recordOf(w, host.ticket).code;
    const pick = SHIFT_IDS.find((id) => id !== DEFAULT_SHIFT) ?? DEFAULT_SHIFT;
    const guest = await boarded(copy.lobbies.join(code, { ...captain('GUEST'), shift: pick }));
    await copy.lobbies.addBot(host.ticket, 9, 'hard');
    await copy.lobbies.addBot(host.ticket, 4, 'easy');
    await copy.lobbies.addBot(host.ticket, CAP - 1, 'hard');
    await copy.lobbies.startNow(host.ticket);
    await runOut(w, [host, guest]);
    await stepLobbies(copy);
    const [request] = w.former.requests;
    expect(request.mode).toBe('private');
    // The host's bots ARE the bots: their tiers in berth order. `botFill`
    // rides along only for a game server from before the list.
    expect(request.botFill).toBe(true);
    expect(request.botTiers).toEqual(['easy', 'hard', 'hard']);
    expect(request.mapSeed).toBeUndefined();
    expect(request.captains).toEqual([captain('HOST'), { ...captain('GUEST'), shift: pick }]);
  });

  it('happens once when two copies step at the same instant, even with the lock gone', async () => {
    const w = world();
    const [a, b] = [metaCopy(w), metaCopy(w)];
    const { members } = await countedDown(w, a);
    w.push.broken = true; // both are told they hold the lock — the line's too
    await Promise.all([a.lobbies.step(), b.lobbies.step(), a.line.step(), b.line.step()]);
    await Promise.all([a.settle(), b.settle()]);
    expect(w.former.requests).toHaveLength(1);
    expect([...w.lobbyStore.starts.values()]).toEqual([1]);
    const stream = new FakeStream();
    await a.lobbyStreams().attach(members[1].ticket, stream);
    expect(stream.named(LOBBY_EVENT.seat)).toEqual([{ seat: seat(1), build: SEAT_BUILD, pv: SEAT_PV }]);
  });

  it('only the copy that takes the lock steps', async () => {
    const w = world();
    const [a, b] = [metaCopy(w), metaCopy(w)];
    await countedDown(w, a);
    w.lobbyStore.beforeWrite = async () => {
      expect(await b.lobbies.step()).toBe(false); // A is mid-step, holding the lock
    };
    expect(await stepLobbies(a)).toBe(true);
    expect(w.former.requests).toHaveLength(1);
  });

  it('a join that lands just before the start rides a forced count into the match', async () => {
    const w = world();
    const [a, b] = [metaCopy(w), metaCopy(w)];
    const { code } = await countedDown(w, a);
    let late: LobbyJoinResult | undefined;
    w.lobbyStore.beforeWrite = async () => {
      late = await b.lobbies.join(code, captain('LATE'));
    };
    await stepLobbies(a);
    expect(late?.ok).toBe(true);
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual(['HOST', 'CAP-1', 'LATE']);
  });

  it('a join that loses the race to the start is told the match started — never seated nowhere', async () => {
    const w = world();
    const [a, b] = [metaCopy(w), metaCopy(w)];
    const { code } = await countedDown(w, a);
    // The whole start lands between the join's read and its write.
    w.lobbyStore.beforeWrite = async () => {
      await stepLobbies(b);
    };
    expect(await a.lobbies.join(code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.started });
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual(['HOST', 'CAP-1']);
  });

  it('an all-ready count that a join cancels does not start', async () => {
    const w = world();
    const copy = metaCopy(w);
    const { code, members } = await lobbyOf(w, copy, 2);
    for (const m of members) await copy.lobbies.ready(m.ticket, true);
    expect(recordOf(w, members[0].ticket).policy.countdownEndT).toBe(w.clock.now + COUNT);
    await runOut(w, members);
    w.lobbyStore.beforeWrite = async () => {
      await copy.lobbies.join(code, captain('LATE')); // not ready: the count stops
    };
    await stepLobbies(copy);
    expect(w.former.requests).toHaveLength(0);
    expect(recordOf(w, members[0].ticket).phase).toBe('open');
    expect(w.line.order()).toEqual([]);
  });

  it('sends the host’s seed TEXT as it stands at form time — the game server names the map, not the Meta API', async () => {
    const w = world();
    const copy = metaCopy(w);
    const { members } = await lobbyOf(w, copy, 2);
    await copy.lobbies.seed(members[0].ticket, 'bananas');
    await copy.lobbies.seed(members[0].ticket, '  bananas split  ');
    await copy.lobbies.startNow(members[0].ticket);
    await runOut(w, members);
    await stepLobbies(copy);
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].seedText).toBe('bananas split');
    expect(w.former.requests[0].mapSeed).toBeUndefined();
  });

  it('a lobby with no seed text sends none', async () => {
    const w = world();
    const copy = metaCopy(w);
    const { members } = await lobbyOf(w, copy, 2);
    await copy.lobbies.seed(members[0].ticket, '   ');
    await copy.lobbies.startNow(members[0].ticket);
    await runOut(w, members);
    await stepLobbies(copy);
    expect(w.former.requests[0].seedText).toBeUndefined();
    expect(w.former.requests[0].mapSeed).toBeUndefined();
  });

  it('a started copy starts the lobby when the countdown ends, not at its next tick', async () => {
    vi.useFakeTimers();
    const w = world();
    const copy = metaCopy(w, { lobbyTiming: { tickMs: COUNT * 100 } });
    copy.lobbies.start();
    try {
      const { members } = await lobbyOf(w, copy, 2);
      await copy.lobbies.startNow(members[0].ticket);
      await copy.settle(); // the action set this copy's timer
      await runOut(w, members);
      await vi.advanceTimersByTimeAsync(COUNT + LOBBY_TIMING.deadlinePadMs);
      await copy.settle();
      expect(w.former.requests).toHaveLength(1);
    } finally {
      await copy.stop();
      vi.useRealTimers();
    }
  });
});

describe('the pushed state', () => {
  it('is pushed at once on attach and again on every change, to every member, across copies', async () => {
    const w = world();
    const [a, b] = [metaCopy(w), metaCopy(w)];
    const [onA, onB] = [a.lobbyStreams(), b.lobbyStreams()];
    await Promise.all([onA.start(), onB.start()]);
    const { code, members } = await lobbyOf(w, a, 2);
    const [hostStream, guestStream] = [new FakeStream(), new FakeStream()];
    await onA.attach(members[0].ticket, hostStream);
    await onB.attach(members[1].ticket, guestStream);

    const first = lastState(hostStream);
    expect(first.code).toBe(code);
    expect(first.you).toBe(members[0].you);
    expect(lastState(guestStream).you).toBe(members[1].you);
    expect(first.hostId).toBe(members[0].you);
    expect(first.players.map((p) => p.id)).toEqual(members.map((m) => m.you));
    expect(first.phase).toBe('open');

    // The guest readies up through the copy that does NOT hold their stream.
    await a.lobbies.ready(members[1].ticket, true);
    await pushed(onA, onB);
    for (const stream of [hostStream, guestStream]) {
      expect(lastState(stream).players.map((p) => p.ready)).toEqual([false, true]);
    }
    // The host's controls, through the other copy.
    await b.lobbies.seed(members[0].ticket, 'bananas');
    await b.lobbies.startNow(members[0].ticket);
    await pushed(onA, onB);
    const counting = lastState(guestStream);
    expect(counting.seedText).toBe('bananas');
    expect(counting.forced).toBe(true);
    expect(counting.countdownEndT).toBe(w.clock.now + COUNT);
    await Promise.all([onA.stop(), onB.stop()]);
  });

  it('carries each member’s ship, and a re-join with a new ship pushes it to every member across copies', async () => {
    const w = world();
    const [a, b] = [metaCopy(w), metaCopy(w)];
    const [onA, onB] = [a.lobbyStreams(), b.lobbyStreams()];
    await Promise.all([onA.start(), onB.start()]);
    const { code, members } = await lobbyOf(w, a, 2);
    const [hostStream, guestStream] = [new FakeStream(), new FakeStream()];
    await onA.attach(members[0].ticket, hostStream);
    await onB.attach(members[1].ticket, guestStream);
    expect(lastState(hostStream).players.map((p) => p.cls)).toEqual([DEFAULT_CLASS_ID, DEFAULT_CLASS_ID]);
    const other = SHIP_CLASS_IDS.find((id) => id !== DEFAULT_CLASS_ID) ?? DEFAULT_CLASS_ID;
    await b.lobbies.join(code, { ...captain('GUEST'), cls: other }, members[1].ticket);
    await pushed(onA, onB);
    for (const stream of [hostStream, guestStream]) {
      expect(lastState(stream).players.map((p) => p.cls)).toEqual([DEFAULT_CLASS_ID, other]);
    }
    await b.lobbies.join(code, { ...captain('NEW NAME'), cls: other }, members[1].ticket);
    await pushed(onA, onB);
    for (const stream of [hostStream, guestStream]) {
      expect(lastState(stream).players[1].name).toBe('NEW NAME');
    }
    await Promise.all([onA.stop(), onB.stop()]);
  });

  it('is not pushed again while nothing changes, and carries no ticket', async () => {
    const w = world();
    const copy = metaCopy(w);
    const streams = copy.lobbyStreams();
    const { members } = await lobbyOf(w, copy, 2);
    const stream = new FakeStream();
    await streams.attach(members[0].ticket, stream);
    for (let i = 0; i < 3; i++) {
      streams.request(); // the once-a-second re-read does the same
      await streams.settled();
    }
    expect(stream.named(LOBBY_EVENT.state)).toHaveLength(1);
    const wire = JSON.stringify(stream.events);
    for (const m of members) expect(wire).not.toContain(m.ticket);
  });

  it('a member who leaves is told `gone` and the others see them go', async () => {
    const w = world();
    const copy = metaCopy(w);
    const streams = copy.lobbyStreams();
    await streams.start();
    const { members } = await lobbyOf(w, copy, 2);
    const [hostStream, guestStream] = [new FakeStream(), new FakeStream()];
    await streams.attach(members[0].ticket, hostStream);
    await streams.attach(members[1].ticket, guestStream);
    await copy.lobbies.leave(members[1].ticket);
    await pushed(streams);
    expect(guestStream.named(LOBBY_EVENT.gone)).toHaveLength(1);
    expect(guestStream.closed).toBe(true);
    expect(lastState(hostStream).players.map((p) => p.id)).toEqual([members[0].you]);
    expect(await streams.lookup(members[1].ticket)).toBe(false);
    expect(await streams.lookup(members[0].ticket)).toBe(true);
    await streams.stop();
  });

  it('a closed stream is one last "seen": the grace runs from the close', async () => {
    const w = world();
    const copy = metaCopy(w);
    const streams = copy.lobbyStreams();
    const { members } = await lobbyOf(w, copy, 2);
    const stream = new FakeStream();
    await streams.attach(members[0].ticket, stream);
    w.clock.advance(GRACE - 1);
    await vouch(w, members[1].ticket);
    stream.close(); // the connection drops
    await new Promise((r) => setImmediate(r));
    w.clock.advance(GRACE - 1);
    await vouch(w, members[1].ticket);
    await stepLobbies(copy);
    expect(recordOf(w, members[1].ticket).seats).toHaveLength(2);
    w.clock.advance(1);
    await vouch(w, members[1].ticket);
    await stepLobbies(copy);
    expect(recordOf(w, members[1].ticket).seats).toHaveLength(1);
  });
});

describe('the host\'s bots and removals (Eric 2026-12-14)', () => {
  const HERE = 'host-browser-id-0001';
  const THERE = 'guest-browser-id-0002';
  const ELSEWHERE = 'other-browser-id-0003';

  it('a bot change is applied for the host only, and pushed to every member as bots in slot order', async () => {
    const w = world();
    const copy = metaCopy(w);
    const streams = copy.lobbyStreams();
    await streams.start();
    const { members } = await lobbyOf(w, copy, 2);
    const [host, guest] = members;
    const [hostStream, guestStream] = [new FakeStream(), new FakeStream()];
    await streams.attach(host.ticket, hostStream);
    await streams.attach(guest.ticket, guestStream);
    expect(lastState(guestStream).bots).toEqual([]);

    expect(await copy.lobbies.addBot(host.ticket, 9, 'normal')).toBe(true);
    expect(await copy.lobbies.addBot(host.ticket, 3, 'easy')).toBe(true);
    expect(await copy.lobbies.addBot(host.ticket, 3, 'hard')).toBe(false); // taken
    await pushed(streams);
    const bots = lastState(guestStream).bots;
    expect(bots.map((b) => [b.slot, b.tier])).toEqual([[3, 'easy'], [9, 'normal']]);

    expect(await copy.lobbies.setBotTier(guest.ticket, bots[1].id, 'hard')).toBe(false);
    expect(await copy.lobbies.setBotTier(host.ticket, 'nobody', 'hard')).toBe(false);
    expect(await copy.lobbies.setBotTier(host.ticket, bots[1].id, 'hard')).toBe(true);
    expect(await copy.lobbies.remove(host.ticket, bots[0].id)).toBe(true);
    await pushed(streams);
    expect(lastState(hostStream).bots).toEqual([{ id: bots[1].id, slot: 9, tier: 'hard' }]);

    expect(await copy.lobbies.fillBots(host.ticket, 'easy')).toBe(true);
    await pushed(streams);
    const filled = lastState(guestStream);
    expect(filled.players.length + filled.bots.length).toBe(LOBBY_RULES.berths);
    await streams.stop();
  });

  it('bots hold their berths: captains + bots at the berths is LOBBY FULL', async () => {
    const w = world();
    const copy = metaCopy(w);
    const { code, members } = await lobbyOf(w, copy, 2);
    await copy.lobbies.fillBots(members[0].ticket, 'normal');
    expect(await copy.lobbies.join(code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.full });
    // One berth freed: the newcomer takes exactly that one.
    const [bot] = recordOf(w, members[0].ticket).policy.bots ?? [];
    await copy.lobbies.remove(members[0].ticket, bot.id);
    await boarded(copy.lobbies.join(code, captain('LATE')));
    const record = recordOf(w, members[0].ticket);
    expect(record.policy.captains.find((c) => c.name === 'LATE')?.slot).toBe(bot.slot);
  });

  it('one captain and one bot may start; the bot change arms an all-ready count and its removal clears it', async () => {
    const w = world();
    const copy = metaCopy(w);
    const host = await copy.lobbies.create(captain('ALONE'));
    await copy.lobbies.ready(host.ticket, true);
    expect(recordOf(w, host.ticket).policy.countdownEndT).toBe(0);
    await copy.lobbies.addBot(host.ticket, 1, 'easy');
    expect(recordOf(w, host.ticket).policy.countdownEndT).toBe(w.clock.now + COUNT);
    const [bot] = recordOf(w, host.ticket).policy.bots ?? [];
    await copy.lobbies.remove(host.ticket, bot.id);
    expect(recordOf(w, host.ticket).policy.countdownEndT).toBe(0);
    await copy.lobbies.addBot(host.ticket, 1, 'easy');
    expect(await copy.lobbies.startNow(host.ticket)).toBe(true);
  });

  it('the host removes a captain: their stream hears `removed`, and neither their browser nor their ticket can join again', async () => {
    const w = world();
    const copy = metaCopy(w);
    const streams = copy.lobbyStreams();
    await streams.start();
    const host = await copy.lobbies.create(captain('HOST'), HERE);
    const { code } = recordOf(w, host.ticket);
    const guest = await boarded(copy.lobbies.join(code, captain('GUEST'), undefined, THERE));
    const [hostStream, guestStream] = [new FakeStream(), new FakeStream()];
    await streams.attach(host.ticket, hostStream);
    await streams.attach(guest.ticket, guestStream);

    expect(await copy.lobbies.remove(host.ticket, guest.you)).toBe(true);
    await pushed(streams);
    expect(guestStream.named(LOBBY_EVENT.removed)).toHaveLength(1);
    expect(guestStream.named(LOBBY_EVENT.gone)).toHaveLength(0);
    expect(lastState(hostStream).players.map((p) => p.id)).toEqual([host.you]);
    // A stream opened later for the removed ticket hears `removed` too.
    expect(await streams.lookup(guest.ticket)).toBe(true);
    const late = new FakeStream();
    await streams.attach(guest.ticket, late);
    expect(late.named(LOBBY_EVENT.removed)).toHaveLength(1);

    // The same browser, with or without the removed ticket: refused.
    expect(await copy.lobbies.join(code, captain('GUEST'), guest.ticket, THERE)).toEqual({ ok: false, refusal: LOBBY_REFUSAL.removed });
    expect(await copy.lobbies.join(code, captain('GUEST'), undefined, THERE)).toEqual({ ok: false, refusal: LOBBY_REFUSAL.removed });
    // The removed ticket from another browser (or none): refused.
    expect(await copy.lobbies.join(code, captain('GUEST'), guest.ticket, ELSEWHERE)).toEqual({ ok: false, refusal: LOBBY_REFUSAL.removed });
    expect(await copy.lobbies.join(code, captain('GUEST'), guest.ticket)).toEqual({ ok: false, refusal: LOBBY_REFUSAL.removed });
    // Another browser without the ticket boards.
    expect((await copy.lobbies.join(code, captain('OTHER'), undefined, ELSEWHERE)).ok).toBe(true);
    // No raw browser id in the record or on the wire, nor its hash on the wire.
    const stored = JSON.stringify(recordOf(w, host.ticket));
    const wire = JSON.stringify(hostStream.events);
    for (const raw of [HERE, THERE]) {
      expect(stored).not.toContain(raw);
      expect(wire).not.toContain(raw);
    }
    expect(wire).not.toContain(browserHash(THERE));
    await streams.stop();
  });

  it('the ban is the browser, never the address: a removed captain\'s address boards from another browser', async () => {
    const w = world();
    const copy = metaCopy(w);
    const host = await copy.lobbies.create(captain('HOST'), HERE);
    const { code } = recordOf(w, host.ticket);
    // The routes hand the service nothing but the body's browser id: two
    // browsers behind one address are simply two browsers here.
    const guest = await boarded(copy.lobbies.join(code, captain('GUEST'), undefined, THERE));
    expect(await copy.lobbies.remove(host.ticket, guest.you)).toBe(true);
    expect((await copy.lobbies.join(code, captain('ROOMMATE'), undefined, ELSEWHERE)).ok).toBe(true);
    // A captain with no browser id has nothing to ban but their ticket.
    const bare = await boarded(copy.lobbies.join(code, captain('BARE')));
    expect(await copy.lobbies.remove(host.ticket, bare.you)).toBe(true);
    expect(await copy.lobbies.join(code, captain('BARE'), bare.ticket)).toEqual({ ok: false, refusal: LOBBY_REFUSAL.removed });
    expect(recordOf(w, host.ticket).removed).toEqual([browserHash(THERE)]);
  });

  it('a re-join refreshes the seat\'s browser: a removal then bans the browser it came from last', async () => {
    const w = world();
    const copy = metaCopy(w);
    const host = await copy.lobbies.create(captain('HOST'), HERE);
    const { code } = recordOf(w, host.ticket);
    const guest = await boarded(copy.lobbies.join(code, captain('GUEST'), undefined, THERE));
    const again = await copy.lobbies.join(code, captain('GUEST'), guest.ticket, ELSEWHERE);
    expect(again).toEqual({ ok: true, ticket: guest.ticket, you: guest.you });
    expect(await copy.lobbies.remove(host.ticket, guest.you)).toBe(true);
    expect(await copy.lobbies.join(code, captain('GUEST'), undefined, ELSEWHERE)).toEqual({ ok: false, refusal: LOBBY_REFUSAL.removed });
    expect((await copy.lobbies.join(code, captain('GUEST'), undefined, THERE)).ok).toBe(true);
  });

  it('the removed list is deduped and keeps only the newest, capped', () => {
    const cap = LOBBY_RULES.berths * 4;
    let list: string[] | undefined;
    for (let i = 0; i < cap + 3; i++) list = banned(list, `h${i}`);
    expect(list).toHaveLength(cap);
    expect(list?.[0]).toBe('h3');
    expect(list?.at(-1)).toBe(`h${cap + 2}`);
    const again = banned(list, 'h5');
    expect(again).toHaveLength(cap);
    expect(again.filter((h) => h === 'h5')).toHaveLength(1);
    expect(again.at(-1)).toBe('h5');
  });

  it('the host can never remove themself, and nobody else can remove anyone', async () => {
    const w = world();
    const copy = metaCopy(w);
    const { members } = await lobbyOf(w, copy, 3);
    const [host, guest, third] = members;
    expect(await copy.lobbies.remove(host.ticket, host.you)).toBe(false);
    expect(await copy.lobbies.remove(guest.ticket, third.you)).toBe(false);
    expect(await copy.lobbies.remove(host.ticket, 'nobody')).toBe(false);
    expect(recordOf(w, host.ticket).seats).toHaveLength(3);
    expect(recordOf(w, host.ticket).removed).toBeUndefined();
  });

  it('the ban is checked after a started lobby and before a full one', () => {
    const hash = browserHash(THERE);
    const record = (phase: 'open' | 'started', seats: number) => ({
      v: 1,
      record: {
        id: 'L', code: 'ABCDEF', phase, seedText: '', joins: seats, removed: [hash ?? ''],
        policy: { hostId: '', countdownEndT: 0, forced: false, seq: 0, captains: [] },
        seats: Array.from({ length: seats }, (_v, i) => ({ id: `s${i}`, ticket: `t${i}`, captain: captain(`C${i}`) })),
      },
    });
    expect(joinRefusal(record('started', 1), { browserHash: hash })).toBe(LOBBY_REFUSAL.started);
    expect(joinRefusal(record('open', LOBBY_RULES.berths), { browserHash: hash })).toBe(LOBBY_REFUSAL.removed);
    expect(joinRefusal(record('open', LOBBY_RULES.berths), { removedFrom: 'L' })).toBe(LOBBY_REFUSAL.removed);
    expect(joinRefusal(record('open', LOBBY_RULES.berths), { browserHash: browserHash(HERE) })).toBe(LOBBY_REFUSAL.full);
    expect(joinRefusal(record('open', 1), { removedFrom: 'OTHER' })).toBeNull();
    expect(joinRefusal(record('open', 1))).toBeNull();
  });

  it('only a well-formed browser id is a ban key; anything else is simply absent', () => {
    expect(browserHash(HERE)).toMatch(/^[0-9a-f]{64}$/);
    expect(browserHash(HERE)).not.toBe(browserHash(THERE));
    for (const raw of [undefined, null, 7, '', 'short', 'x'.repeat(65), 'has spaces in it here', '203.0.113.7']) {
      expect(browserHash(raw)).toBeUndefined();
    }
  });
});
