// The queue in the Meta API (Story 13.3, AC 6 / AC 8): the lock, the once-only
// step over a shared store, presence and its grace, forming and its outcomes,
// and the open streams. Everything runs over the in-memory stand-ins
// (fakeQueue.ts) with a clock the test moves by hand: no Redis, no HTTP, no
// real wait. Two QueueService objects over ONE store are two Meta API copies.

import { describe, expect, it, vi } from 'vitest';
import {
  CONFIG,
  DEFAULT_CLASS_ID,
  DEFAULT_HORN_ID,
  DEFAULT_SHIFT,
  FORM_FAILED_ERROR,
  QUEUE_EVENT,
  type HostCaptain,
  type QueueStatusMsg,
} from '@salvo/shared';
import type { FormRequest, FormResult } from '../formMatch.js';
import type { Former } from '../play.js';
import { withLock } from '../pushPort.js';
import { queueFillSettings } from '../queueFill.js';
import { QUEUE_KEYS } from '../queuePort.js';
import { QUEUE_TIMING, QueueService } from '../queueService.js';
import { QueueStreams } from '../queueStreams.js';
import { memoryLog } from './fakeLink.js';
import { FakeClock, FakePush, FakeQueueStore, FakeStream, seat } from './fakeQueue.js';

const HOLD_S = 30;
const HOLD_MS = HOLD_S * 1000;
const FILL_ON = queueFillSettings({ HC_QUEUE_BOT_FILL: String(HOLD_S) });
const FILL_OFF = queueFillSettings({});
const CAP = CONFIG.map.playerCap;
const GRACE = QUEUE_TIMING.presenceGraceMs;

function captain(name: string): HostCaptain {
  return { name, cls: DEFAULT_CLASS_ID, horn: DEFAULT_HORN_ID, shift: DEFAULT_SHIFT };
}

/** A game server, scripted: it seats everyone, fails, or holds its answer back
 *  until the test lets it go. */
class ScriptedFormer implements Former {
  readonly requests: FormRequest[] = [];
  answer: (request: FormRequest) => FormResult = (request) => ({
    ok: true,
    serverId: 'gs1',
    address: 'game-1.test:2567',
    roomId: 'room-1',
    seats: request.captains.map((_c, i) => seat(i)),
  });
  /** When set, `form` waits for `release()`. */
  hold = false;
  private readonly waiting: Array<() => void> = [];

  async form(request: FormRequest): Promise<FormResult> {
    this.requests.push(request);
    if (this.hold) await new Promise<void>((resolve) => this.waiting.push(resolve));
    return this.answer(request);
  }

  release(): void {
    for (const go of this.waiting.splice(0)) go();
  }
}

const FAILED: FormResult = { ok: false, error: FORM_FAILED_ERROR, reason: 'no-server' };

interface World {
  clock: FakeClock;
  store: FakeQueueStore;
  push: FakePush;
  former: ScriptedFormer;
  /** Another Meta API copy over the same Redis. */
  copy(former?: ScriptedFormer): QueueService;
  streams(service: QueueService): QueueStreams;
}

function world(fill = FILL_ON): World {
  const clock = new FakeClock();
  const store = new FakeQueueStore(clock);
  const push = new FakePush(clock);
  const former = new ScriptedFormer();
  const log = memoryLog();
  return {
    clock,
    store,
    push,
    former,
    copy: (f = former) => new QueueService({ store, push, former: f, fill, log }),
    streams: (service) => new QueueStreams({ store, push, cfg: service.cfg, log }),
  };
}

/** Join and let the step the join kicked off finish. */
async function join(service: QueueService, name: string): Promise<string> {
  const ticket = await service.join(captain(name));
  await service.idle();
  return ticket;
}

async function step(service: QueueService): Promise<boolean> {
  const stepped = await service.step();
  await service.idle();
  return stepped;
}

async function stateOf(w: World, ticket: string): Promise<string> {
  const state = (await w.store.attend([ticket])).states[0];
  return state.kind === 'outcome' ? state.outcome.k : state.kind;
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
    const a = w.copy();
    const ticket = await join(a, 'ALPHA');
    expect(w.store.armedAtMs).toBe(w.clock.now);
    expect(await stateOf(w, ticket)).toBe('pooled');

    w.clock.advance(HOLD_MS - 1);
    await w.store.attend([ticket]); // a stream is open: the captain is seen
    await step(a);
    expect(w.former.requests).toHaveLength(0);

    w.clock.advance(1);
    await step(a);
    expect(w.former.requests).toEqual([{ mode: 'standard', botFill: true, captains: [captain('ALPHA')] }]);
    expect(await stateOf(w, ticket)).toBe('seat');
    expect(w.store.pool).toEqual([]);
  });

  it('bot fill OFF: a lone captain never forms; the arm minimum forms with no bots', async () => {
    const w = world(FILL_OFF);
    const a = w.copy();
    const first = await join(a, 'ALPHA');
    w.clock.advance(FILL_OFF.queueTimerMs * 3);
    await a.leave('not-a-pooled-ticket-0000'); // a no-op leave changes nothing
    await w.store.attend([first]);
    await step(a);
    expect(w.former.requests).toHaveLength(0);
    expect(w.store.armedAtMs).toBeNull();

    for (let i = 1; i < FILL_OFF.armMinimum; i++) {
      await w.store.attend([first]);
      await join(a, `C${i}`);
    }
    expect(w.store.armedAtMs).toBe(w.clock.now);
    for (let waited = 0; waited < FILL_OFF.queueTimerMs; waited += GRACE / 2) {
      w.clock.advance(GRACE / 2);
      await w.store.attend(w.store.pool); // streams are open: everyone is seen
    }
    await step(a);
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].botFill).toBe(false);
    expect(w.former.requests[0].mode).toBe('standard');
    expect(w.former.requests[0].captains).toHaveLength(FILL_OFF.armMinimum);
  });

  it('a full pool forms at once, in join order, and the surplus waits its own full hold', async () => {
    const w = world();
    const a = w.copy();
    const b = w.copy();
    const names = Array.from({ length: CAP + 2 }, (_v, i) => `C${i}`);
    // Joins alternate between the two copies.
    for (const [i, name] of names.entries()) await join(i % 2 === 0 ? a : b, name);
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual(names.slice(0, CAP));
    expect(w.store.pool).toHaveLength(2);

    // The surplus armed fresh when the form took the cohort ahead of it.
    await step(a);
    expect(w.store.armedAtMs).toBe(w.clock.now);
    w.clock.advance(HOLD_MS - 1);
    await w.store.attend(w.store.pool);
    await step(b);
    expect(w.former.requests).toHaveLength(1);
    w.clock.advance(1);
    await step(b);
    expect(w.former.requests).toHaveLength(2);
    expect(w.former.requests[1].captains.map((c) => c.name)).toEqual(names.slice(CAP));
  });

  it('a pool emptied by a leave drops its deadline: the next captain serves a full hold', async () => {
    const w = world();
    const a = w.copy();
    const first = await join(a, 'ALPHA');
    w.clock.advance(HOLD_MS - 1000);
    expect(await a.leave(first)).toBe(true);
    await a.idle();
    expect(w.store.armedAtMs).toBeNull();
    const second = await join(a, 'BRAVO');
    w.clock.advance(1000);
    await w.store.attend([second]);
    await step(a);
    expect(w.former.requests).toHaveLength(0);
  });

  it('a captain who leaves is not seated; leaving twice is not an error', async () => {
    const w = world();
    const a = w.copy();
    const b = w.copy();
    const stay = await join(a, 'STAY');
    const go = await join(a, 'GO');
    expect(await b.leave(go)).toBe(true);
    expect(await b.leave(go)).toBe(false);
    w.clock.advance(HOLD_MS);
    await w.store.attend([stay]);
    await step(a);
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual(['STAY']);
    expect(await stateOf(w, go)).toBe('gone');
  });
});

describe('once-only forming across copies', () => {
  it('two copies stepping at the same instant form ONE match', async () => {
    const w = world();
    const a = w.copy();
    const b = w.copy();
    for (let i = 0; i < 3; i++) await join(i % 2 === 0 ? a : b, `C${i}`);
    w.clock.advance(HOLD_MS);
    await w.store.attend(w.store.pool);
    const stepped = await Promise.all([a.step(), b.step()]);
    await Promise.all([a.idle(), b.idle()]);
    expect(stepped.filter(Boolean)).toHaveLength(1);
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].captains).toHaveLength(3);
  });

  it('even with the lock LOST, no captain is taken into two matches', async () => {
    const w = world();
    const copies = [w.copy(), w.copy(), w.copy()];
    const tickets: string[] = [];
    for (let i = 0; i < CAP - 1; i++) tickets.push(await join(copies[i % 3], `C${i}`));
    w.clock.advance(HOLD_MS);
    await w.store.attend(w.store.pool);
    w.push.broken = true; // every copy believes it holds the lock
    await Promise.all(copies.flatMap((c) => [c.step(), c.step()]));
    await Promise.all(copies.map((c) => c.idle()));

    const taken = w.store.taken.flat();
    expect(new Set(taken).size).toBe(taken.length); // nobody twice
    expect([...taken].sort()).toEqual([...tickets].sort()); // nobody stranded
    expect(w.store.taken).toHaveLength(1); // one match
    expect(w.former.requests).toHaveLength(1);
    for (const ticket of tickets) expect(await stateOf(w, ticket)).toBe('seat');
  });

  it('a join landing between the read and the write is not lost: the step re-reads', async () => {
    const w = world();
    const a = w.copy();
    for (let i = 0; i < CAP - 1; i++) await join(a, `C${i}`);
    // The last captain's join lands while a step is between its read and write.
    const realApply = w.store.apply.bind(w.store);
    let raced = false;
    w.store.apply = async (change) => {
      if (!raced) {
        raced = true;
        await w.store.join('late-ticket-000000000', JSON.stringify(captain('LATE')));
      }
      return realApply(change);
    };
    w.clock.advance(HOLD_MS);
    await w.store.attend(w.store.pool);
    await step(a);
    expect(raced).toBe(true);
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].captains).toHaveLength(CAP);
    expect(w.former.requests[0].captains.at(-1)?.name).toBe('LATE');
  });
});

describe('presence and its grace', () => {
  it('a captain nobody has seen is dropped after the grace, not before', async () => {
    const w = world();
    const a = w.copy();
    const b = w.copy();
    const ticket = await join(a, 'ALPHA'); // joined, never streamed
    w.clock.advance(GRACE - 1);
    await step(b);
    expect(w.store.pool).toEqual([ticket]);
    w.clock.advance(1);
    await step(b);
    expect(w.store.pool).toEqual([]);
    expect(await stateOf(w, ticket)).toBe('gone');
    // Nobody is pooled, so no deadline is left behind for the next arrival.
    await step(b);
    expect(w.store.armedAtMs).toBeNull();
  });

  it('a captain with an open stream on ANY copy stays, however long', async () => {
    const w = world(FILL_OFF);
    const a = w.copy();
    const b = w.copy();
    const held = w.streams(b);
    const ticket = await join(a, 'ALPHA');
    await held.attach(ticket, new FakeStream());
    for (let i = 0; i < 12; i++) {
      w.clock.advance(GRACE / 2);
      held.request(false); // copy B's 1 Hz read
      await held.settled();
      await step(a);
    }
    expect(w.store.pool).toEqual([ticket]);
  });

  it('the grace runs from the moment the stream closes', async () => {
    const w = world(FILL_OFF);
    const a = w.copy();
    const held = w.streams(a);
    const ticket = await join(a, 'ALPHA');
    const stream = new FakeStream();
    await held.attach(ticket, stream);
    w.clock.advance(GRACE * 3);
    held.request(false);
    await held.settled();
    stream.close(); // the connection drops
    await Promise.resolve();
    w.clock.advance(GRACE - 1);
    await step(a);
    expect(w.store.pool).toEqual([ticket]);

    // ...and a reconnect inside the grace lands in the same place in the pool.
    const again = new FakeStream();
    await held.attach(ticket, again);
    w.clock.advance(GRACE - 1);
    await step(a);
    expect(w.store.pool).toEqual([ticket]);
    expect(again.named(QUEUE_EVENT.status)).toHaveLength(1);
  });

  it('a captain whose match is forming is NEVER dropped by a missing stream', async () => {
    const w = world();
    const a = w.copy();
    const b = w.copy();
    const ticket = await join(a, 'ALPHA');
    w.former.hold = true;
    w.clock.advance(HOLD_MS);
    await w.store.attend([ticket]);
    await a.step(); // takes the captain; the game server has not answered yet
    expect(await stateOf(w, ticket)).toBe('forming');

    // No stream, well past the grace, with the other copy stepping throughout.
    w.clock.advance(QUEUE_TIMING.formDeadlineMs - 1);
    await step(b);
    expect(await stateOf(w, ticket)).toBe('forming');
    w.former.release();
    await a.idle();
    expect(await stateOf(w, ticket)).toBe('seat');
  });

  it('after a Redis outage the first step drops nobody', async () => {
    const w = world(FILL_OFF);
    const a = w.copy();
    const ticket = await join(a, 'ALPHA');
    w.store.down = true;
    a.kick();
    await a.idle();
    w.clock.advance(GRACE * 2); // the outage outlasts the grace
    w.store.down = false;
    a.kick();
    await a.idle();
    expect(w.store.pool).toEqual([ticket]);
    // The copy holding the stream vouches again; the captain stays.
    await w.store.attend([ticket]);
    a.kick();
    await a.idle();
    expect(w.store.pool).toEqual([ticket]);
  });
});

describe('outcomes', () => {
  it('a match that cannot be formed fails every captain in it', async () => {
    const w = world();
    const a = w.copy();
    w.former.answer = () => FAILED;
    const tickets = [await join(a, 'A'), await join(a, 'B')];
    w.clock.advance(HOLD_MS);
    await w.store.attend(tickets);
    await step(a);
    for (const ticket of tickets) expect(await stateOf(w, ticket)).toBe('failed');
  });

  it('a seat the game server refused fails that captain only', async () => {
    const w = world();
    const a = w.copy();
    w.former.answer = (request) => ({
      ok: true, serverId: 'gs1', address: 'game-1.test:2567', roomId: 'room-1',
      seats: request.captains.map((_c, i) => (i === 1 ? null : seat(i))),
    });
    const tickets = [await join(a, 'A'), await join(a, 'B'), await join(a, 'C')];
    w.clock.advance(HOLD_MS);
    await w.store.attend(tickets);
    await step(a);
    expect(await Promise.all(tickets.map((t) => stateOf(w, t)))).toEqual(['seat', 'failed', 'seat']);
  });

  it('each captain gets THEIR seat: the outcomes line up with the join order', async () => {
    const w = world();
    const a = w.copy();
    const tickets = [await join(a, 'A'), await join(a, 'B'), await join(a, 'C')];
    w.clock.advance(HOLD_MS);
    await w.store.attend(tickets);
    await step(a);
    const states = (await w.store.attend(tickets)).states;
    const sessions = states.map((s) => (s.kind === 'outcome' && s.outcome.k === 'seat' ? s.outcome.seat.sessionId : null));
    expect(sessions).toEqual(['s0', 's1', 's2']);
  });

  it('an outcome waits under the ticket for a stream that connects late — then expires', async () => {
    const w = world();
    const a = w.copy();
    const b = w.copy();
    const ticket = await join(a, 'ALPHA');
    w.clock.advance(HOLD_MS);
    await w.store.attend([ticket]);
    w.push.lossy = true; // and the nudge is lost
    await step(a);

    w.clock.advance(QUEUE_TIMING.outcomeTtlMs - 1);
    const late = new FakeStream();
    await w.streams(b).attach(ticket, late);
    expect(late.named(QUEUE_EVENT.seat)).toEqual([{ seat: seat(0) }]);
    expect(late.closed).toBe(true);

    w.clock.advance(1);
    expect(await stateOf(w, ticket)).toBe('gone');
  });

  it('a copy that dies mid-form strands nobody: at the deadline the captains hear `failed`', async () => {
    const w = world();
    const dying = new ScriptedFormer();
    dying.hold = true; // its form never comes back
    const a = w.copy(dying);
    const b = w.copy();
    const tickets = [await join(a, 'A'), await join(a, 'B')];
    w.clock.advance(HOLD_MS);
    await w.store.attend(tickets);
    await a.step();
    expect(dying.requests).toHaveLength(1);

    w.clock.advance(QUEUE_TIMING.formDeadlineMs - 1);
    await step(b);
    expect(await stateOf(w, tickets[0])).toBe('forming');
    w.clock.advance(1);
    await step(b);
    expect(await Promise.all(tickets.map((t) => stateOf(w, t)))).toEqual(['failed', 'failed']);
    expect(w.former.requests).toHaveLength(0); // never formed a second time

    // The first copy was only slow: its late seats change nothing.
    dying.release();
    await a.idle();
    expect(await Promise.all(tickets.map((t) => stateOf(w, t)))).toEqual(['failed', 'failed']);
  });
});

describe('the live counts seam', () => {
  it('reports the pool, the policy bounds and an absolute deadline while one can fire', async () => {
    const w = world(FILL_OFF);
    const a = w.copy();
    const b = w.copy();
    expect(await b.liveCounts()).toEqual({ pooled: 0, min: FILL_OFF.armMinimum, cap: CAP, deadlineAt: null });
    const tickets = [await join(a, 'A')];
    expect((await b.liveCounts()).deadlineAt).toBeNull();
    for (let i = 1; i < FILL_OFF.armMinimum; i++) tickets.push(await join(a, `C${i}`));
    const armedAt = w.clock.now;
    w.clock.advance(5000);
    expect(await b.liveCounts()).toEqual({
      pooled: FILL_OFF.armMinimum,
      min: FILL_OFF.armMinimum,
      cap: CAP,
      deadlineAt: armedAt + FILL_OFF.queueTimerMs,
    });
    // Armed, then drained below the minimum: a countdown that cannot fire is
    // not published.
    await a.leave(tickets[0]);
    expect((await b.liveCounts()).deadlineAt).toBeNull();
  });
});

describe('the open streams', () => {
  function statuses(stream: FakeStream): QueueStatusMsg[] {
    return stream.named(QUEUE_EVENT.status) as QueueStatusMsg[];
  }

  it('a join on one copy reaches a stream held by another', async () => {
    const w = world();
    const a = w.copy();
    const b = w.copy();
    const held = w.streams(b);
    await held.start();
    try {
      const ticket = await join(a, 'ALPHA');
      const stream = new FakeStream();
      await held.attach(ticket, stream);
      expect(statuses(stream)).toEqual([{ n: 1, min: 1, cap: CAP, startsInMs: HOLD_MS }]);

      w.clock.advance(4000);
      await join(a, 'BRAVO'); // POSTed to the OTHER copy
      await held.settled();
      expect(statuses(stream).at(-1)).toEqual({ n: 2, min: 1, cap: CAP, startsInMs: HOLD_MS - 4000 });
    } finally {
      await held.stop();
    }
  });

  it('the tick pushes only while the countdown runs; a change is always pushed', async () => {
    const w = world(FILL_OFF);
    const a = w.copy();
    const held = w.streams(a);
    const ticket = await join(a, 'ALPHA');
    const stream = new FakeStream();
    await held.attach(ticket, stream);
    expect(statuses(stream)).toEqual([{ n: 1, min: FILL_OFF.armMinimum, cap: CAP, startsInMs: null }]);
    held.request(false); // a tick over an unarmed pool
    await held.settled();
    expect(statuses(stream)).toHaveLength(1);

    for (let i = 1; i < FILL_OFF.armMinimum; i++) await join(a, `C${i}`);
    held.request(true);
    await held.settled();
    const armed = statuses(stream).length;
    expect(statuses(stream).at(-1)?.startsInMs).toBe(FILL_OFF.queueTimerMs);
    w.clock.advance(1000);
    held.request(false); // a tick over an armed pool
    await held.settled();
    expect(statuses(stream)).toHaveLength(armed + 1);
    expect(statuses(stream).at(-1)?.startsInMs).toBe(FILL_OFF.queueTimerMs - 1000);
  });

  it('pushes the seat the moment it exists and ends the stream; the next cohort is not its business', async () => {
    const w = world();
    const a = w.copy();
    const b = w.copy();
    const held = w.streams(b);
    await held.start();
    try {
      w.former.hold = true;
      const ticket = await join(a, 'ALPHA');
      const stream = new FakeStream();
      await held.attach(ticket, stream);
      w.clock.advance(HOLD_MS);
      held.request(false);
      await held.settled();
      await a.step(); // taken; forming
      const before = statuses(stream).length;
      await a.join(captain('NEXT')); // the next cohort's count moves
      await held.settled();
      expect(statuses(stream)).toHaveLength(before); // ...and the forming captain is not told
      expect(stream.closed).toBe(false);

      w.former.release();
      await a.idle();
      await held.settled();
      expect(stream.named(QUEUE_EVENT.seat)).toEqual([{ seat: seat(0) }]);
      expect(stream.closed).toBe(true);
      expect(held.size).toBe(0);
    } finally {
      await held.stop();
    }
  });

  it('a failed form reaches the stream as `failed` with the old door’s sentence', async () => {
    const w = world();
    const a = w.copy();
    const held = w.streams(a);
    w.former.answer = () => FAILED;
    const ticket = await join(a, 'ALPHA');
    const stream = new FakeStream();
    await held.attach(ticket, stream);
    w.clock.advance(HOLD_MS);
    held.request(false);
    await held.settled();
    await step(a);
    held.request(true);
    await held.settled();
    expect(stream.named(QUEUE_EVENT.failed)).toEqual([{ error: FORM_FAILED_ERROR }]);
    expect(stream.closed).toBe(true);
  });

  it('a leave POSTed to another copy ends the stream with `gone`', async () => {
    const w = world();
    const a = w.copy();
    const b = w.copy();
    const held = w.streams(b);
    await held.start();
    try {
      const ticket = await join(a, 'ALPHA');
      const stream = new FakeStream();
      await held.attach(ticket, stream);
      await a.leave(ticket);
      await held.settled();
      expect(stream.named(QUEUE_EVENT.gone)).toHaveLength(1);
      expect(stream.closed).toBe(true);
    } finally {
      await held.stop();
    }
  });

  it('a lost nudge costs a tick, never the push', async () => {
    const w = world();
    const a = w.copy();
    const b = w.copy();
    const held = w.streams(b);
    await held.start();
    try {
      const ticket = await join(a, 'ALPHA');
      const stream = new FakeStream();
      await held.attach(ticket, stream);
      w.push.lossy = true;
      w.clock.advance(HOLD_MS);
      held.request(false);
      await held.settled();
      await step(a);
      await held.settled();
      expect(stream.named(QUEUE_EVENT.seat)).toHaveLength(0);
      held.request(false); // copy B's next 1 Hz read
      await held.settled();
      expect(stream.named(QUEUE_EVENT.seat)).toHaveLength(1);
    } finally {
      await held.stop();
    }
  });

  it('a reconnect replaces the old stream for the same ticket', async () => {
    const w = world();
    const a = w.copy();
    const held = w.streams(a);
    const ticket = await join(a, 'ALPHA');
    const first = new FakeStream();
    const second = new FakeStream();
    await held.attach(ticket, first);
    await held.attach(ticket, second);
    expect(first.closed).toBe(true);
    expect(second.closed).toBe(false);
    expect(held.size).toBe(1);
    expect(statuses(second)).toHaveLength(1);
  });

  it('keeps every stream warm with a heartbeat and ends them all on stop', async () => {
    const w = world();
    const a = w.copy();
    const held = new QueueStreams({ store: w.store, push: w.push, cfg: a.cfg, log: memoryLog(), tickMs: 5, heartbeatMs: 5 });
    await held.start();
    const stream = new FakeStream();
    await held.attach(await join(a, 'ALPHA'), stream);
    await new Promise((r) => setTimeout(r, 40));
    expect(stream.comments).toBeGreaterThan(0);
    await held.stop();
    expect(stream.closed).toBe(true);
  });

  it('a Redis outage leaves the streams open and resumes pushing after', async () => {
    const w = world();
    const a = w.copy();
    const held = w.streams(a);
    const stream = new FakeStream();
    await held.attach(await join(a, 'ALPHA'), stream);
    w.store.down = true;
    held.request(true);
    await held.settled();
    expect(stream.closed).toBe(false);
    w.store.down = false;
    const before = statuses(stream).length;
    held.request(true);
    await held.settled();
    expect(statuses(stream)).toHaveLength(before + 1);
  });

  it('nudges on the queue’s own channel', async () => {
    const w = world();
    const heard: string[] = [];
    await w.push.subscribe(QUEUE_KEYS.channel, (m) => heard.push(m));
    await join(w.copy(), 'ALPHA');
    await Promise.resolve();
    expect(heard.length).toBeGreaterThan(0);
  });
});

describe('the deadline', () => {
  it('a started copy forms when the hold ends, not at its next tick', async () => {
    vi.useFakeTimers();
    const w = world();
    // A tick far longer than the hold: only the deadline's own timer can fire.
    const service = new QueueService({
      store: w.store, push: w.push, former: w.former, fill: FILL_ON, log: memoryLog(),
      timing: { tickMs: HOLD_MS * 100 },
    });
    service.start();
    try {
      await service.join(captain('ALPHA'));
      await service.idle(); // the join's step armed the pool and set the timer
      w.clock.advance(HOLD_MS);
      await w.store.attend(w.store.pool); // the captain's stream is open
      await vi.advanceTimersByTimeAsync(HOLD_MS + QUEUE_TIMING.deadlinePadMs);
      await service.idle();
      expect(w.former.requests).toHaveLength(1);
    } finally {
      await service.stop();
      vi.useRealTimers();
    }
  });

  it('a pool that empties before the hold ends leaves no match behind', async () => {
    vi.useFakeTimers();
    const w = world();
    const service = new QueueService({
      store: w.store, push: w.push, former: w.former, fill: FILL_ON, log: memoryLog(),
      timing: { tickMs: HOLD_MS * 100 },
    });
    service.start();
    try {
      const ticket = await service.join(captain('ALPHA'));
      await service.idle();
      await service.leave(ticket);
      await service.idle();
      w.clock.advance(HOLD_MS);
      await vi.advanceTimersByTimeAsync(HOLD_MS + QUEUE_TIMING.deadlinePadMs);
      await service.idle();
      expect(w.former.requests).toHaveLength(0);
    } finally {
      await service.stop();
      vi.useRealTimers();
    }
  });
});
