// The queue in the Meta API (Story 13.3, AC 6 / AC 8): the lock, the once-only
// step over a shared store, presence and its grace, the ready match and its
// outcomes. Everything runs over the in-memory stand-ins (harness.ts) with a
// clock the test moves by hand: no Redis, no HTTP, no real wait. Two copies
// over ONE world are two Meta API copies. (A match waiting for room is
// queueHeld.test.ts and line.test.ts; the open streams are queueStreams.test.ts.)

import { describe, expect, it, vi } from 'vitest';
import { CONFIG, QUEUE_EVENT } from '@salvo/shared';
import { withLock } from '../pushPort.js';
import { QUEUE_KEYS } from '../queuePort.js';
import { QUEUE_TIMING } from '../queueService.js';
import { FakeStream, seat } from './fakeQueue.js';
import {
  FAILED,
  FILL_OFF,
  FILL_ON,
  HOLD_MS,
  captain,
  metaCopy,
  queueState,
  stepQueue,
  until,
  world,
  type MetaCopy,
  type World,
} from './harness.js';

const CAP = CONFIG.map.playerCap;
const GRACE = QUEUE_TIMING.presenceGraceMs;

/** Join and let everything the join kicked off finish. */
async function join(copy: MetaCopy, name: string): Promise<string> {
  const ticket = await copy.queue.join(captain(name));
  await copy.settle();
  return ticket;
}

/** Every pooled captain's stream "open": a read that vouches for them. */
async function seePool(w: World): Promise<void> {
  await w.queueStore.attend(w.queueStore.pool);
}

describe('the lock', () => {
  it('is held by one taker at a time', async () => {
    const { push } = world();
    expect(await push.acquire('k', 'a', 1000)).toBe(true);
    expect(await push.acquire('k', 'b', 1000)).toBe(false);
  });

  it('frees itself when its holder never lets go', async () => {
    const { push, clock } = world();
    await push.acquire('k', 'a', 1000);
    clock.advance(999);
    expect(await push.acquire('k', 'b', 1000)).toBe(false);
    clock.advance(1);
    expect(await push.acquire('k', 'b', 1000)).toBe(true);
  });

  it('is released and renewed only by its owner', async () => {
    const { push, clock } = world();
    await push.acquire('k', 'a', 1000);
    expect(await push.release('k', 'b')).toBe(false);
    expect(await push.renew('k', 'b', 5000)).toBe(false);
    expect(await push.acquire('k', 'b', 1000)).toBe(false);
    expect(await push.renew('k', 'a', 5000)).toBe(true);
    clock.advance(1000); // past the first expiry, inside the renewed one
    expect(await push.acquire('k', 'b', 1000)).toBe(false);
    expect(await push.release('k', 'a')).toBe(true);
    expect(await push.acquire('k', 'b', 1000)).toBe(true);
  });

  it('withLock runs the work once across two takers and frees the lock after', async () => {
    const { push } = world();
    let inside = 0;
    let ran = 0;
    const work = async (): Promise<void> => {
      inside++;
      ran++;
      expect(inside).toBe(1);
      await Promise.resolve();
      inside--;
    };
    const both = await Promise.all([withLock(push, 'k', 1000, work), withLock(push, 'k', 1000, work)]);
    expect(both.filter((r) => r.held)).toHaveLength(1);
    expect(ran).toBe(1);
    expect((await withLock(push, 'k', 1000, work)).held).toBe(true);
  });

  it('withLock frees the lock when the work throws', async () => {
    const { push } = world();
    await expect(withLock(push, 'k', 1000, () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(await push.acquire('k', 'next', 1000)).toBe(true);
  });
});

describe('arming and forming — the policy drives, the adapter only writes', () => {
  it('bot fill ON: a lone captain arms at the join and is seated when the hold ends', async () => {
    const w = world();
    const a = metaCopy(w);
    const ticket = await join(a, 'ALPHA');
    expect(w.queueStore.armedAtMs).toBe(w.clock.now);
    expect(await queueState(w, ticket)).toBe('pooled');

    w.clock.advance(HOLD_MS - 1);
    await w.queueStore.attend([ticket]); // a stream is open: the captain is seen
    await stepQueue(a);
    expect(w.former.requests).toHaveLength(0);

    w.clock.advance(1);
    await stepQueue(a);
    expect(w.former.requests).toEqual([{ mode: 'standard', botFill: true, captains: [captain('ALPHA')] }]);
    expect(await queueState(w, ticket)).toBe('seat');
    expect(w.queueStore.pool).toEqual([]);
    expect(w.line.order()).toEqual([]);
  });

  it('bot fill OFF: a lone captain never forms; the arm minimum forms with no bots', async () => {
    const w = world();
    const a = metaCopy(w, { fill: FILL_OFF });
    const first = await join(a, 'ALPHA');
    w.clock.advance(FILL_OFF.queueTimerMs * 3);
    await a.queue.leave('not-a-pooled-ticket-0000'); // a no-op leave changes nothing
    await w.queueStore.attend([first]);
    await stepQueue(a);
    expect(w.former.requests).toHaveLength(0);
    expect(w.queueStore.armedAtMs).toBeNull();

    for (let i = 1; i < FILL_OFF.armMinimum; i++) {
      await w.queueStore.attend([first]);
      await join(a, `C${i}`);
    }
    expect(w.queueStore.armedAtMs).toBe(w.clock.now);
    for (let waited = 0; waited < FILL_OFF.queueTimerMs; waited += GRACE / 2) {
      w.clock.advance(GRACE / 2);
      await seePool(w); // streams are open: everyone is seen
    }
    await stepQueue(a);
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].botFill).toBe(false);
    expect(w.former.requests[0].mode).toBe('standard');
    expect(w.former.requests[0].captains).toHaveLength(FILL_OFF.armMinimum);
  });

  it('a full pool forms at once, in join order, and the surplus waits its own full hold', async () => {
    const w = world();
    const a = metaCopy(w);
    const b = metaCopy(w);
    const names = Array.from({ length: CAP + 2 }, (_v, i) => `C${i}`);
    // Joins alternate between the two copies.
    for (const [i, name] of names.entries()) await join(i % 2 === 0 ? a : b, name);
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual(names.slice(0, CAP));
    expect(w.queueStore.pool).toHaveLength(2);

    // The surplus armed fresh when the form took the cohort ahead of it.
    await stepQueue(a);
    expect(w.queueStore.armedAtMs).toBe(w.clock.now);
    w.clock.advance(HOLD_MS - 1);
    await seePool(w);
    await stepQueue(b);
    expect(w.former.requests).toHaveLength(1);
    w.clock.advance(1);
    await stepQueue(b);
    expect(w.former.requests).toHaveLength(2);
    expect(w.former.requests[1].captains.map((c) => c.name)).toEqual(names.slice(CAP));
  });

  it('a pool emptied by a leave drops its deadline: the next captain serves a full hold', async () => {
    const w = world();
    const a = metaCopy(w);
    const first = await join(a, 'ALPHA');
    w.clock.advance(HOLD_MS - 1000);
    expect(await a.queue.leave(first)).toBe(true);
    await a.settle();
    expect(w.queueStore.armedAtMs).toBeNull();
    const second = await join(a, 'BRAVO');
    w.clock.advance(1000);
    await w.queueStore.attend([second]);
    await stepQueue(a);
    expect(w.former.requests).toHaveLength(0);
  });

  it('a captain who leaves is not seated; leaving twice is not an error', async () => {
    const w = world();
    const a = metaCopy(w);
    const b = metaCopy(w);
    const stay = await join(a, 'STAY');
    const go = await join(a, 'GO');
    expect(await b.queue.leave(go)).toBe(true);
    expect(await b.queue.leave(go)).toBe(false);
    w.clock.advance(HOLD_MS);
    await w.queueStore.attend([stay]);
    await stepQueue(a);
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual(['STAY']);
    expect(await queueState(w, go)).toBe('gone');
  });
});

describe('once-only forming across copies', () => {
  it('two copies stepping at the same instant form ONE match', async () => {
    const w = world();
    const a = metaCopy(w);
    const b = metaCopy(w);
    for (let i = 0; i < 3; i++) await join(i % 2 === 0 ? a : b, `C${i}`);
    w.clock.advance(HOLD_MS);
    await seePool(w);
    const stepped = await Promise.all([a.queue.step(), b.queue.step()]);
    await Promise.all([a.settle(), b.settle()]);
    expect(stepped.filter(Boolean)).toHaveLength(1);
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].captains).toHaveLength(3);
  });

  it('even with the lock LOST, no captain is taken into two matches', async () => {
    const w = world();
    const copies = [metaCopy(w), metaCopy(w), metaCopy(w)];
    const tickets: string[] = [];
    for (let i = 0; i < CAP - 1; i++) tickets.push(await join(copies[i % 3], `C${i}`));
    w.clock.advance(HOLD_MS);
    await seePool(w);
    w.push.broken = true; // every copy believes it holds the lock — the line's too
    await Promise.all(copies.flatMap((c) => [c.queue.step(), c.queue.step(), c.line.step()]));
    await Promise.all(copies.map((c) => c.settle()));

    const taken = w.queueStore.taken.flat();
    expect(new Set(taken).size).toBe(taken.length); // nobody twice
    expect([...taken].sort()).toEqual([...tickets].sort()); // nobody stranded
    expect(w.queueStore.taken).toHaveLength(1); // one match
    expect(w.former.requests).toHaveLength(1); // asked for once
    for (const ticket of tickets) expect(await queueState(w, ticket)).toBe('seat');
  });

  it('a join landing between the read and the write is not lost: the step re-reads', async () => {
    const w = world();
    const a = metaCopy(w);
    for (let i = 0; i < CAP - 1; i++) await join(a, `C${i}`);
    // The last captain's join lands while a step is between its read and write.
    const realApply = w.queueStore.apply.bind(w.queueStore);
    let raced = false;
    w.queueStore.apply = async (change) => {
      if (!raced) {
        raced = true;
        await w.queueStore.join('late-ticket-000000000', JSON.stringify(captain('LATE')));
      }
      return realApply(change);
    };
    w.clock.advance(HOLD_MS);
    await seePool(w);
    await stepQueue(a);
    expect(raced).toBe(true);
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].captains).toHaveLength(CAP);
    expect(w.former.requests[0].captains.at(-1)?.name).toBe('LATE');
  });
});

describe('presence and its grace', () => {
  it('a captain nobody has seen is dropped after the grace, not before', async () => {
    const w = world();
    const a = metaCopy(w);
    const b = metaCopy(w);
    const ticket = await join(a, 'ALPHA'); // joined, never streamed
    w.clock.advance(GRACE - 1);
    await stepQueue(b);
    expect(w.queueStore.pool).toEqual([ticket]);
    w.clock.advance(1);
    await stepQueue(b);
    expect(w.queueStore.pool).toEqual([]);
    expect(await queueState(w, ticket)).toBe('gone');
    // Nobody is pooled, so no deadline is left behind for the next arrival.
    await stepQueue(b);
    expect(w.queueStore.armedAtMs).toBeNull();
  });

  it('a captain with an open stream on ANY copy stays, however long', async () => {
    const w = world();
    const a = metaCopy(w, { fill: FILL_OFF });
    const b = metaCopy(w, { fill: FILL_OFF });
    const held = b.queueStreams();
    const ticket = await join(a, 'ALPHA');
    await held.attach(ticket, new FakeStream());
    for (let i = 0; i < 12; i++) {
      w.clock.advance(GRACE / 2);
      held.request(); // copy B's 1 Hz read
      await held.settled();
      await stepQueue(a);
    }
    expect(w.queueStore.pool).toEqual([ticket]);
  });

  it('the grace runs from the moment the stream closes', async () => {
    const w = world();
    const a = metaCopy(w, { fill: FILL_OFF });
    const held = a.queueStreams();
    const ticket = await join(a, 'ALPHA');
    const stream = new FakeStream();
    await held.attach(ticket, stream);
    w.clock.advance(GRACE * 3);
    held.request();
    await held.settled();
    stream.close(); // the connection drops
    await Promise.resolve();
    w.clock.advance(GRACE - 1);
    await stepQueue(a);
    expect(w.queueStore.pool).toEqual([ticket]);

    // ...and a reconnect inside the grace lands in the same place in the pool.
    const again = new FakeStream();
    await held.attach(ticket, again);
    w.clock.advance(GRACE - 1);
    await stepQueue(a);
    expect(w.queueStore.pool).toEqual([ticket]);
    expect(again.named(QUEUE_EVENT.status)).toHaveLength(1);
  });

  it('a captain whose match is BEING ASKED FOR is never dropped by a missing stream', async () => {
    const w = world();
    const a = metaCopy(w);
    const b = metaCopy(w);
    const ticket = await join(a, 'ALPHA');
    w.former.hold = true;
    w.clock.advance(HOLD_MS);
    await w.queueStore.attend([ticket]);
    await a.queue.step(); // takes the captain; the line asks; the game server has not answered yet
    await until(() => w.former.requests.length === 1, 'the ask');
    expect(await queueState(w, ticket)).toBe('forming');

    // No stream, well past the grace, with the other copy stepping throughout.
    w.clock.advance(QUEUE_TIMING.formDeadlineMs - 1);
    await stepQueue(b);
    expect(await queueState(w, ticket)).toBe('forming');
    w.former.release();
    await a.settle();
    expect(await queueState(w, ticket)).toBe('seat');
  });

  it('after a Redis outage the first step drops nobody', async () => {
    const w = world();
    const a = metaCopy(w, { fill: FILL_OFF });
    const ticket = await join(a, 'ALPHA');
    w.queueStore.down = true;
    a.queue.kick();
    await a.settle();
    w.clock.advance(GRACE * 2); // the outage outlasts the grace
    w.queueStore.down = false;
    a.queue.kick();
    await a.settle();
    expect(w.queueStore.pool).toEqual([ticket]);
    // The copy holding the stream vouches again; the captain stays.
    await w.queueStore.attend([ticket]);
    a.queue.kick();
    await a.settle();
    expect(w.queueStore.pool).toEqual([ticket]);
  });
});

describe('outcomes', () => {
  it('a match that really fails fails every captain in it, and leaves the line', async () => {
    const w = world();
    const a = metaCopy(w);
    w.former.answer = () => FAILED;
    const tickets = [await join(a, 'A'), await join(a, 'B')];
    w.clock.advance(HOLD_MS);
    await w.queueStore.attend(tickets);
    await stepQueue(a);
    for (const ticket of tickets) expect(await queueState(w, ticket)).toBe('failed');
    expect(w.line.order()).toEqual([]);
  });

  it('a seat the game server refused fails that captain only', async () => {
    const w = world();
    const a = metaCopy(w);
    w.former.answer = (request) => ({
      ok: true, serverId: 'gs1', address: 'game-1.test:2567', roomId: 'room-1',
      seats: request.captains.map((_c, i) => (i === 1 ? null : seat(i))),
    });
    const tickets = [await join(a, 'A'), await join(a, 'B'), await join(a, 'C')];
    w.clock.advance(HOLD_MS);
    await w.queueStore.attend(tickets);
    await stepQueue(a);
    expect(await Promise.all(tickets.map((t) => queueState(w, t)))).toEqual(['seat', 'failed', 'seat']);
  });

  it('each captain gets THEIR seat: the outcomes line up with the join order', async () => {
    const w = world();
    const a = metaCopy(w);
    const tickets = [await join(a, 'A'), await join(a, 'B'), await join(a, 'C')];
    w.clock.advance(HOLD_MS);
    await w.queueStore.attend(tickets);
    await stepQueue(a);
    const states = (await w.queueStore.attend(tickets)).states;
    const sessions = states.map((s) => (s.kind === 'outcome' && s.outcome.k === 'seat' ? s.outcome.seat.sessionId : null));
    expect(sessions).toEqual(['s0', 's1', 's2']);
  });

  it('an outcome waits under the ticket for a stream that connects late — then expires', async () => {
    const w = world();
    const a = metaCopy(w);
    const b = metaCopy(w);
    const ticket = await join(a, 'ALPHA');
    w.clock.advance(HOLD_MS);
    await w.queueStore.attend([ticket]);
    w.push.lossy = true; // and the nudge is lost
    await stepQueue(a);

    w.clock.advance(QUEUE_TIMING.outcomeTtlMs - 1);
    const late = new FakeStream();
    await b.queueStreams().attach(ticket, late);
    expect(late.named(QUEUE_EVENT.seat)).toEqual([{ seat: seat(0) }]);
    expect(late.closed).toBe(true);

    w.clock.advance(1);
    expect(await queueState(w, ticket)).toBe('gone');
  });
});

describe('the live counts seam', () => {
  it('reports the pool, the policy bounds and an absolute deadline while one can fire', async () => {
    const w = world();
    const a = metaCopy(w, { fill: FILL_OFF });
    const b = metaCopy(w, { fill: FILL_OFF });
    expect(await b.queue.liveCounts()).toEqual({ pooled: 0, min: FILL_OFF.armMinimum, cap: CAP, deadlineAt: null });
    const tickets = [await join(a, 'A')];
    expect((await b.queue.liveCounts()).deadlineAt).toBeNull();
    for (let i = 1; i < FILL_OFF.armMinimum; i++) tickets.push(await join(a, `C${i}`));
    const armedAt = w.clock.now;
    w.clock.advance(5000);
    expect(await b.queue.liveCounts()).toEqual({
      pooled: FILL_OFF.armMinimum,
      min: FILL_OFF.armMinimum,
      cap: CAP,
      deadlineAt: armedAt + FILL_OFF.queueTimerMs,
    });
    // Armed, then drained below the minimum: a countdown that cannot fire is
    // not published.
    await a.queue.leave(tickets[0]);
    expect((await b.queue.liveCounts()).deadlineAt).toBeNull();
  });

  it('counts the POOL only: captains in a ready match are no longer waiting for players', async () => {
    const w = world();
    w.servers = []; // no room: the match is held
    const a = metaCopy(w);
    await join(a, 'ALPHA');
    w.clock.advance(HOLD_MS);
    await seePool(w);
    await stepQueue(a);
    expect((await a.queue.liveCounts()).pooled).toBe(0);
  });
});

describe('the nudge', () => {
  it('goes out on the queue’s own channel', async () => {
    const w = world();
    const heard: string[] = [];
    await w.push.subscribe(QUEUE_KEYS.channel, (m) => heard.push(m));
    await join(metaCopy(w), 'ALPHA');
    await Promise.resolve();
    expect(heard.length).toBeGreaterThan(0);
  });
});

describe('the deadline', () => {
  /** A copy whose tick is far longer than the hold: only the deadline's own
   *  timer can fire. */
  function slowTicking(w: World): MetaCopy {
    return metaCopy(w, { queueTiming: { tickMs: HOLD_MS * 100 } });
  }

  it('a started copy forms when the hold ends, not at its next tick', async () => {
    vi.useFakeTimers();
    const w = world();
    const copy = slowTicking(w);
    copy.queue.start();
    try {
      await copy.queue.join(captain('ALPHA'));
      await copy.settle(); // the join's step armed the pool and set the timer
      w.clock.advance(HOLD_MS);
      await seePool(w); // the captain's stream is open
      await vi.advanceTimersByTimeAsync(HOLD_MS + QUEUE_TIMING.deadlinePadMs);
      await copy.settle();
      expect(w.former.requests).toHaveLength(1);
    } finally {
      await copy.stop();
      vi.useRealTimers();
    }
  });

  it('a pool that empties before the hold ends leaves no match behind', async () => {
    vi.useFakeTimers();
    const w = world();
    const copy = slowTicking(w);
    copy.queue.start();
    try {
      const ticket = await copy.queue.join(captain('ALPHA'));
      await copy.settle();
      await copy.queue.leave(ticket);
      await copy.settle();
      w.clock.advance(HOLD_MS);
      await vi.advanceTimersByTimeAsync(HOLD_MS + QUEUE_TIMING.deadlinePadMs);
      await copy.settle();
      expect(w.former.requests).toHaveLength(0);
      expect(w.line.order()).toEqual([]);
    } finally {
      await copy.stop();
      vi.useRealTimers();
    }
  });
});
