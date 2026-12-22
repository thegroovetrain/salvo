// THE LINE (epic-13 amendment 15 c — "everything waits"): every ready match — a
// queue cohort, a Solo vs AI, a started private lobby — waits for a game server
// with room and is asked for in the order it became ready. Nothing fails for
// lack of room; a real failure and a timeout still do, and a timeout is never
// asked again. Any copy can carry a held match on; a match a dead copy was
// asking for is failed at its deadline. Over the in-memory stand-ins
// (harness.ts) — the "no room" and timeout cases through the real MatchFormer
// and the in-memory link, so what is counted is what crossed to a game server.

import { afterEach, describe, expect, it } from 'vitest';
import { LINK_VERSION, type HostMatchReply, type HostRefusal } from '@salvo/shared';
import { MatchFormer } from '../formMatch.js';
import { LINE_TIMING, MatchLine, type LineSource } from '../line.js';
import { LINE_KEYS, lineMember, parseLineMember } from '../linePort.js';
import { LOBBY_TIMING } from '../lobbyService.js';
import { QUEUE_TIMING } from '../queueService.js';
import { liveServers } from '../registry.js';
import { announcement, memoryLog, seatsEveryone, type Responder } from './fakeLink.js';
import { FakeLine } from './fakeLine.js';
import { FakeClock, FakePush } from './fakeQueue.js';
import {
  FAILED,
  HOLD_MS,
  NO_ROOM,
  ScriptedFormer,
  captain,
  metaCopy,
  queueState,
  seated,
  stepLine,
  stepLobbies,
  stepQueue,
  until,
  world,
  type MetaCopy,
  type World,
} from './harness.js';
import { COUNT, lobbyOf, lobbyTicket, startedLobby, vouch, type MadeLobby } from './lobbyHarness.js';

/** Let `ms` pass with every waiting captain's stream open: the pool, the held
 *  queue matches, and the given lobby members. */
async function passWatched(w: World, ms: number, lobbyTickets: string[] = []): Promise<void> {
  for (let left = ms; left > 0; left -= 1000) {
    w.clock.advance(Math.min(left, 1000));
    await w.queueStore.attend([...w.queueStore.pool, ...w.queueStore.heldSeen.keys()]);
    await vouch(w, ...lobbyTickets);
  }
}

/** `names` pooled and taken into one ready match by a step on `copy`. */
async function readyCohort(w: World, copy: MetaCopy, names: string[]): Promise<string[]> {
  const tickets: string[] = [];
  for (const name of names) tickets.push(await copy.queue.join(captain(name)));
  await copy.settle();
  await passWatched(w, HOLD_MS);
  await stepQueue(copy);
  return tickets;
}

/** A lobby of two started by a step on `copy`, with whatever else is waiting
 *  kept seen while its countdown runs. */
async function readyLobby(w: World, copy: MetaCopy): Promise<MadeLobby> {
  const made = await lobbyOf(w, copy, 2);
  await copy.lobbies.startNow(made.members[0].ticket);
  await passWatched(w, COUNT, made.members.map((m) => m.ticket));
  await stepLobbies(copy);
  return made;
}

const modes = (former: ScriptedFormer): string[] => former.requests.map((r) => r.mode);

const formers: MatchFormer[] = [];
afterEach(async () => {
  await Promise.all(formers.splice(0).map((f) => f.stop()));
});

/** A copy that asks through the REAL former and reads the REAL registry, over
 *  the world's in-memory link. The bounded wait is short: a test waits it out. */
function linkedCopy(w: World): MetaCopy {
  const former = new MatchFormer({
    port: w.link, metaId: `meta-${formers.length}`, region: 'us', log: memoryLog(),
    hostTimeoutMs: 80, hostStartByMs: 50, replyWaitSec: 0.02, retryDelayMs: 5,
  });
  former.start();
  formers.push(former);
  return metaCopy(w, { former, servers: () => liveServers(w.link) });
}

const refusing = (id: string, reason: HostRefusal): Responder =>
  (r): HostMatchReply => ({ v: LINK_VERSION, id: r.id, ok: false, serverId: id, reason });

describe('the line’s members', () => {
  it('name the store a match lives in, and nothing else is one', () => {
    expect(parseLineMember(lineMember('q', 'abc-123'))).toEqual({ kind: 'q', ref: 'abc-123' });
    expect(parseLineMember(lineMember('l', 'L0bby_id'))).toEqual({ kind: 'l', ref: 'L0bby_id' });
    for (const bad of ['', 'q:', 'l:', 'x:abc', 'abc']) expect(parseLineMember(bad)).toBeUndefined();
  });
});

describe('held, then seated when a server opens', () => {
  it('with NO live server nothing is asked of anybody, nobody fails, and the match is seated once one appears', async () => {
    const w = world();
    const a = linkedCopy(w);
    const tickets = await readyCohort(w, a, ['A', 'B']);
    for (let i = 0; i < 3; i++) await stepLine(a);
    expect(w.link.pushed).toHaveLength(0);
    expect(await Promise.all(tickets.map((t) => queueState(w, t)))).toEqual(['forming', 'forming']);
    expect(await a.line.held()).toBe(1);

    const gs = announcement({ id: 'gs1' });
    w.link.addServer(gs, seatsEveryone(gs));
    await stepLine(a);
    expect(w.link.pushed).toHaveLength(1);
    expect(await Promise.all(tickets.map((t) => queueState(w, t)))).toEqual(['seat', 'seat']);
    expect(await a.line.held()).toBe(0);
  });

  it('a server that is full, or closed, is not knocked on at all', async () => {
    const w = world();
    const a = linkedCopy(w);
    const full = announcement({ id: 'full', capacity: 2, matches: 2 });
    const closed = announcement({ id: 'closed', open: false });
    w.link.addServer(full, seatsEveryone(full));
    w.link.addServer(closed, seatsEveryone(closed));
    const [ticket] = await readyCohort(w, a, ['A']);
    for (let i = 0; i < 3; i++) await stepLine(a);
    expect(w.link.pushed).toHaveLength(0);
    expect(await queueState(w, ticket)).toBe('forming');

    // The closed server reopens: the very next step seats the match on it.
    w.link.addServer({ ...closed, open: true });
    await stepLine(a);
    expect(w.link.pushed.map((p) => p.listKey)).toHaveLength(1);
    expect(await queueState(w, ticket)).toBe('seat');
  });

  it('a started copy seats a held match by itself, soon after a server opens', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w, { lineTiming: { tickMs: 5, kickRetryMs: 2 } });
    a.line.start();
    try {
      const ticket = await a.queue.solo(captain('SOLO'));
      await new Promise((r) => setTimeout(r, 30));
      expect(await queueState(w, ticket)).toBe('forming');
      w.servers = [announcement()];
      for (let waited = 0; waited < 100 && (await queueState(w, ticket)) !== 'seat'; waited++) {
        await new Promise((r) => setTimeout(r, 5));
      }
      expect(await queueState(w, ticket)).toBe('seat');
    } finally {
      await a.stop();
    }
  });
});

describe('first come, first seated — across every kind of match', () => {
  it('a queue cohort, then a solo, then a lobby: each takes the next free room in that order', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const cohort = await readyCohort(w, a, ['Q1', 'Q2']);
    const solo = await a.queue.solo(captain('SOLO'));
    await a.settle();
    const lobby = await readyLobby(w, a);
    expect(w.line.order()).toEqual([
      lineMember('q', w.queueStore.batchOf(cohort[0]) ?? ''),
      lineMember('q', w.queueStore.batchOf(solo) ?? ''),
      lineMember('l', lobby.lobbyId),
    ]);
    expect(w.former.requests).toHaveLength(0);

    // Room for ONE: only the head is asked for, however many copies step.
    w.servers = [announcement({ capacity: 1 })];
    w.former.hold = true;
    await a.line.step();
    await until(() => w.former.requests.length === 1, 'the first ask');
    await metaCopy(w).line.step();
    await a.line.step();
    expect(modes(w.former)).toEqual(['standard']);

    // As each ask ends the next in line gets the room behind it.
    w.former.hold = false;
    w.former.release();
    await a.settle();
    expect(modes(w.former)).toEqual(['standard', 'soloVsAi', 'private']);
    expect(w.line.order()).toEqual([]);
  });

  it('a lobby, then a solo, then a queue cohort: the same rule, the other way round', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const b = metaCopy(w);
    for (const name of ['Q1', 'Q2']) await a.queue.join(captain(name));
    await a.settle();
    const lobby = await readyLobby(w, b); // started while the pool's hold still runs
    const solo = await b.queue.solo(captain('SOLO'));
    await passWatched(w, HOLD_MS, lobby.members.map((m) => m.ticket));
    await stepQueue(a);
    expect(w.line.order().map((m) => parseLineMember(m)?.kind)).toEqual(['l', 'q', 'q']);
    expect(w.line.order()[1]).toBe(lineMember('q', w.queueStore.batchOf(solo) ?? ''));

    w.servers = [announcement({ capacity: 1 })];
    await stepLine(b);
    expect(modes(w.former)).toEqual(['private', 'soloVsAi', 'standard']);
  });

  it('with room for two, the two earliest are asked for together and the third waits', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const tickets = [];
    for (const name of ['S1', 'S2', 'S3']) tickets.push(await a.queue.solo(captain(name)));
    await a.settle();
    w.servers = [announcement({ capacity: 5, matches: 3 })];
    w.former.hold = true;
    await a.line.step();
    await until(() => w.former.requests.length === 2, 'two asks');
    await a.line.step();
    expect(w.former.requests.map((r) => r.captains[0].name)).toEqual(['S1', 'S2']);
    expect(w.queueStore.held.has(w.queueStore.batchOf(tickets[2]) ?? '')).toBe(true);
    w.former.hold = false;
    w.former.release();
    await a.settle();
  });
});

describe('an ask that found no room', () => {
  it('releases the match where it stood: it is the first one asked for again', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const cohort = await readyCohort(w, a, ['Q1']);
    const solo = await a.queue.solo(captain('SOLO'));
    await a.settle();
    const before = w.line.order();

    // The registry says one room; the server asked says it has none after all.
    w.servers = [announcement({ capacity: 1 })];
    w.former.answer = () => NO_ROOM;
    await stepLine(a);
    expect(modes(w.former)).toEqual(['standard']);
    expect(w.line.order()).toEqual(before);
    expect(w.queueStore.held.has(w.queueStore.batchOf(cohort[0]) ?? '')).toBe(true);
    expect(await queueState(w, cohort[0])).toBe('forming');

    await stepLine(metaCopy(w)); // any copy
    expect(modes(w.former)).toEqual(['standard', 'standard']);
    expect(await queueState(w, cohort[0])).toBe('forming');
    expect(await queueState(w, solo)).toBe('forming');
  });

  it('through the real link: every server refusing for room leaves the match waiting, then seated', async () => {
    const w = world();
    const a = linkedCopy(w);
    const one = announcement({ id: 'one' });
    const two = announcement({ id: 'two', address: 'game-2.test', matches: 1 });
    w.link.addServer(one, refusing('one', 'full'));
    w.link.addServer(two, refusing('two', 'closed'));
    const lobby = await startedLobby(w, a);
    expect(w.link.pushed).toHaveLength(2);
    for (const m of lobby.members) expect(await lobbyTicket(w, m.ticket)).toBe('forming');
    expect(w.lobbyStore.held.has(lobby.lobbyId)).toBe(true);
    expect(w.line.order()).toEqual([lineMember('l', lobby.lobbyId)]);

    w.link.addServer(two, seatsEveryone(two));
    await stepLine(a);
    for (const m of lobby.members) expect(await lobbyTicket(w, m.ticket)).toBe('seat');
    expect(w.line.order()).toEqual([]);
  });
});

describe('a real failure', () => {
  it('settles `failed` for every captain and leaves the line; the next in line is not held up', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const cohort = await readyCohort(w, a, ['Q1', 'Q2']);
    const solo = await a.queue.solo(captain('SOLO'));
    await a.settle();
    w.servers = [announcement({ capacity: 1 })];
    w.former.answer = (request) => (request.mode === 'standard' ? FAILED : seated(request));
    await stepLine(a);
    expect(await Promise.all(cohort.map((t) => queueState(w, t)))).toEqual(['failed', 'failed']);
    expect(await queueState(w, solo)).toBe('seat');
    expect(modes(w.former)).toEqual(['standard', 'soloVsAi']);
    expect(w.line.order()).toEqual([]);
    await stepLine(a);
    expect(w.former.requests).toHaveLength(2); // never asked for again
  });
});

describe('a timeout', () => {
  it('fails the captains and is NEVER asked again, with room or without', async () => {
    const w = world();
    const a = linkedCopy(w);
    const b = linkedCopy(w);
    w.link.addServer(announcement({ id: 'silent' }), () => null);
    const tickets = await readyCohort(w, a, ['A', 'B']); // asked; the wait runs out
    expect(w.link.pushed).toHaveLength(1);
    expect(await Promise.all(tickets.map((t) => queueState(w, t)))).toEqual(['failed', 'failed']);
    expect(w.line.order()).toEqual([]);

    const roomy = announcement({ id: 'roomy', address: 'game-2.test' });
    w.link.addServer(roomy, seatsEveryone(roomy));
    for (const copy of [a, b, a]) await stepLine(copy);
    expect(w.link.pushed).toHaveLength(1);
    expect(await Promise.all(tickets.map((t) => queueState(w, t)))).toEqual(['failed', 'failed']);
  });
});

describe('a copy can die at any point', () => {
  it('a HELD match survives the copy that made it ready: another copy’s line seats it', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const cohort = await readyCohort(w, a, ['Q1', 'Q2']);
    const solo = await a.queue.solo(captain('SOLO'));
    await a.settle();
    const lobby = await readyLobby(w, a);
    await stepLine(a); // it held them: no room
    await a.stop(); // the copy is gone; nothing of the matches was in it

    const b = metaCopy(w);
    w.servers = [announcement()];
    await stepLine(b);
    expect(modes(w.former)).toEqual(['standard', 'soloVsAi', 'private']);
    for (const ticket of [...cohort, solo]) expect(await queueState(w, ticket)).toBe('seat');
    for (const m of lobby.members) expect(await lobbyTicket(w, m.ticket)).toBe('seat');
  });

  it('a match a dead copy was ASKING for is failed at its deadline by another copy’s step — and never asked again', async () => {
    const w = world();
    const dying = new ScriptedFormer();
    dying.hold = true; // its ask never comes back
    const a = metaCopy(w, { former: dying });
    const b = metaCopy(w);
    const cohort: string[] = [];
    for (const name of ['Q1', 'Q2']) cohort.push(await a.queue.join(captain(name)));
    const lobby = await lobbyOf(w, a, 2);
    await a.lobbies.startNow(lobby.members[0].ticket);
    await passWatched(w, HOLD_MS, lobby.members.map((m) => m.ticket));
    await a.queue.step();
    await until(() => dying.requests.length === 1, 'the ask for the cohort');
    await a.lobbies.step();
    await until(() => dying.requests.length === 2, 'the ask for the lobby');
    const soonest = Math.min(QUEUE_TIMING.formDeadlineMs, LOBBY_TIMING.formDeadlineMs);
    const latest = Math.max(QUEUE_TIMING.formDeadlineMs, LOBBY_TIMING.formDeadlineMs);

    w.clock.advance(soonest - 1);
    await b.queue.step();
    await b.lobbies.step();
    await b.settle();
    expect(await queueState(w, cohort[0])).toBe('forming');
    expect(await lobbyTicket(w, lobby.members[0].ticket)).toBe('forming');

    w.clock.advance(latest - soonest + 1);
    await b.queue.step();
    await b.lobbies.step();
    await b.settle();
    expect(await Promise.all(cohort.map((t) => queueState(w, t)))).toEqual(['failed', 'failed']);
    for (const m of lobby.members) expect(await lobbyTicket(w, m.ticket)).toBe('failed');
    expect(w.line.order()).toEqual([]);

    // Room everywhere, every copy stepping: nothing is asked of any server.
    for (let i = 0; i < 3; i++) await stepLine(b);
    expect(w.former.requests).toHaveLength(0);

    // The dead copy was only slow: its late seats change nothing.
    dying.release();
    await a.settle();
    expect(await Promise.all(cohort.map((t) => queueState(w, t)))).toEqual(['failed', 'failed']);
    for (const m of lobby.members) expect(await lobbyTicket(w, m.ticket)).toBe('failed');
  });

  it('while the dead copy’s ask is still inside its deadline, no other copy asks for the same match', async () => {
    const w = world();
    const dying = new ScriptedFormer();
    dying.hold = true;
    const a = metaCopy(w, { former: dying });
    const b = metaCopy(w);
    const ticket = await a.queue.solo(captain('SOLO'));
    await until(() => dying.requests.length === 1, 'the ask');
    for (let i = 0; i < 3; i++) await stepLine(b);
    expect(w.former.requests).toHaveLength(0);
    expect(await queueState(w, ticket)).toBe('forming');
    dying.release();
    await a.settle();
  });
});

describe('the step itself', () => {
  it('cleans entries that name no match out of the line', async () => {
    const w = world();
    const a = metaCopy(w);
    for (const stale of [lineMember('q', 'no-such-batch'), lineMember('l', 'no-such-lobby'), 'not-a-member']) w.line.enqueue(stale);
    const ticket = await a.queue.solo(captain('SOLO')); // behind them, and still seated
    await a.settle();
    expect(w.line.order()).toEqual([]);
    expect(w.former.requests).toHaveLength(1);
    expect(await queueState(w, ticket)).toBe('seat');
  });

  it('a match every captain left while it was held is gone from the line', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const ticket = await a.queue.solo(captain('SOLO'));
    await a.settle();
    expect(await a.line.held()).toBe(1);
    expect(await a.queue.leave(ticket)).toBe('left');
    await a.settle();
    expect(await a.line.held()).toBe(0);
  });

  it('is taken under the line’s lock: a copy that misses it answers false and asks nothing', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    await a.queue.solo(captain('SOLO'));
    await a.settle();
    w.servers = [announcement()];
    expect(await w.push.acquire(LINE_KEYS.lock, 'another-copy', LINE_TIMING.lockTtlMs)).toBe(true);
    expect(await a.line.step()).toBe(false);
    await a.settle();
    expect(w.former.requests).toHaveLength(0);

    // The other copy died holding it: the lock frees itself, and the line moves.
    w.clock.advance(LINE_TIMING.lockTtlMs);
    expect(await a.line.step()).toBe(true);
    await a.settle();
    expect(w.former.requests).toHaveLength(1);
  });

  it('a Redis outage is one log line, never a throw, and the line moves again after', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const ticket = await a.queue.solo(captain('SOLO'));
    await a.settle();
    w.servers = [announcement()];
    w.line.down = true;
    for (let i = 0; i < 3; i++) {
      a.line.kick();
      await a.settle();
    }
    expect(a.log.lines.filter((l) => l.event === 'line.step')).toHaveLength(1);
    w.line.down = false;
    a.line.kick();
    await a.settle();
    expect(await queueState(w, ticket)).toBe('seat');
  });
});

// --- one step's walk, against stub stores ----------------------------------------

describe('one step’s walk down the line', () => {
  /** A line of `refs` queue matches, a server with room for all of them, and
   *  stores whose freeze runs `onFreeze` first. What ONE step asks for is
   *  recorded: an ask never ends, so no later step runs. */
  function walk(refs: string[], onFreeze: (ref: string, clock: FakeClock) => void) {
    const clock = new FakeClock();
    const push = new FakePush(clock);
    const port = new FakeLine();
    for (const ref of refs) port.enqueue(lineMember('q', ref));
    const asked: string[] = [];
    const log = memoryLog();
    const source: LineSource = {
      async freeze(ref) {
        onFreeze(ref, clock);
        return { request: { mode: 'standard', botFill: false, captains: [captain(ref)] }, tickets: [ref], ids: { batchId: ref } };
      },
      async release() {},
      async settle() {},
    };
    const line = new MatchLine({
      port,
      push,
      former: {
        form: (request) => {
          asked.push(request.captains[0].name ?? '');
          return new Promise(() => undefined);
        },
      },
      servers: async () => [announcement({ capacity: 8, matches: 0 })],
      region: 'us',
      sources: { q: source, l: source },
      log,
    });
    return { line, asked, log };
  }

  it('a Redis error part-way keeps what was already frozen: that match is still asked for', async () => {
    const w = walk(['m1', 'm2', 'm3'], (ref) => {
      if (ref === 'm2') throw new Error('redis is down');
    });
    expect(await w.line.step()).toBe(true);
    expect(w.asked).toEqual(['m1']);
    expect(w.log.lines.filter((l) => l.event === 'line.walkError')).toHaveLength(1);
  });

  it('stops walking once its lock is lost: a step that outlived the lock freezes nothing more', async () => {
    const w = walk(['m1', 'm2', 'm3'], (ref, clock) => {
      // The first freeze stalls past the lock's whole life.
      if (ref === 'm1') clock.advance(LINE_TIMING.lockTtlMs + 1);
    });
    expect(await w.line.step()).toBe(true);
    expect(w.asked).toEqual(['m1']);
  });

  it('renews its lock as it walks: a long walk that keeps it freezes everything there is room for', async () => {
    const w = walk(['m1', 'm2', 'm3'], (_ref, clock) => clock.advance(LINE_TIMING.lockTtlMs - 1));
    expect(await w.line.step()).toBe(true);
    expect(w.asked).toEqual(['m1', 'm2', 'm3']);
  });
});
