// THE LOCK (epic-13 amendment 39 a). A captain can cancel while they are
// SEARCHING and while their cohort is being padded (FINALIZING_LOBBY). From the
// step that takes the cohort — MATCH_FOUND — the match is LOCKED: a leave is
// refused and the ticket stays in it, whether the match waits for room (epic-13
// amendment 15 c — "everything waits") or is being asked for; and a stream that
// stays closed drops nobody, because the captain may come back for the seat.
// Over the in-memory stand-ins (harness.ts): no Redis, no real wait.

import { describe, expect, it, vi } from 'vitest';
import { lineMember } from '../linePort.js';
import type { QueueFillSettings } from '../queueFill.js';
import { QUEUE_TIMING } from '../queueService.js';
import { announcement } from './fakeLink.js';
import {
  FILL_OFF,
  FILL_ON,
  captain,
  metaCopy,
  notFormed,
  queueState,
  stepLine,
  stepQueue,
  until,
  world,
  type MetaCopy,
  type World,
} from './harness.js';

const GRACE = QUEUE_TIMING.presenceGraceMs;

/** A world with no room on any game server. */
function fullWorld(): World {
  const w = world();
  w.servers = [];
  return w;
}

function room(w: World): void {
  w.servers = [announcement()];
}

async function join(copy: MetaCopy, name: string): Promise<string> {
  const ticket = await copy.queue.join(captain(name));
  await copy.settle();
  return ticket;
}

/** Every pooled captain has a stream open. */
async function seeEveryone(w: World): Promise<void> {
  await w.queueStore.attend(w.queueStore.pool);
}

/** The pool's hold runs out with every pooled captain seen throughout. */
async function holdRunsOut(w: World, fill: QueueFillSettings): Promise<void> {
  for (let waited = 0; waited < fill.queueTimerMs; waited += GRACE / 2) {
    w.clock.advance(GRACE / 2);
    await seeEveryone(w);
  }
}

/** The hold runs out and `copy` steps: the cohort becomes a ready match. */
async function holdEnds(w: World, copy: MetaCopy, fill: QueueFillSettings): Promise<void> {
  await holdRunsOut(w, fill);
  await stepQueue(copy);
}

/** `names` joined in order and taken into ONE held match. */
async function heldMatch(w: World, copy: MetaCopy, fill: QueueFillSettings, names: string[]): Promise<{ tickets: string[]; batchId: string }> {
  const tickets: string[] = [];
  for (const name of names) tickets.push(await join(copy, name));
  await holdEnds(w, copy, fill);
  const batchId = w.queueStore.batchOf(tickets[0]);
  if (batchId === undefined) throw new Error('the cohort was not taken');
  return { tickets, batchId };
}

/** `names` joined, the hold run out, and ONE step taken by `copy`: the pool is
 *  FINALIZING and the step that takes the cohort has not run. */
async function finalizing(w: World, copy: MetaCopy, names: string[]): Promise<string[]> {
  const tickets: string[] = [];
  for (const name of names) tickets.push(await join(copy, name));
  await holdRunsOut(w, FILL_ON);
  vi.spyOn(copy.queue, 'kick').mockImplementationOnce(() => undefined);
  await copy.queue.step();
  expect((await w.queueStore.attend([])).snapshot.finalizing).toBe(true);
  expect(w.queueStore.pool).toEqual(tickets);
  return tickets;
}

function seatedTickets(w: World, tickets: string[]): Promise<string[]> {
  return Promise.all(tickets.map((t) => queueState(w, t)));
}

describe('before the match is found, a captain can leave', () => {
  it('while searching', async () => {
    const w = world();
    const a = metaCopy(w);
    const ticket = await join(a, 'A');
    expect(await metaCopy(w).queue.leave(ticket)).toBe('left');
    expect(await queueState(w, ticket)).toBe('gone');
  });

  it('while the cohort is being padded: they are out, the rest are taken without them, and the ask is for who is left', async () => {
    const w = world();
    const a = metaCopy(w);
    const b = metaCopy(w);
    const tickets = await finalizing(w, a, ['A', 'B', 'C']);
    expect(await b.queue.leave(tickets[1])).toBe('left');
    await b.settle();
    await a.settle();
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual(['A', 'C']); // the bots fill one more seat
    expect(w.former.requests[0].botFill).toBe(true);
    expect(await seatedTickets(w, tickets)).toEqual(['seat', 'gone', 'seat']);
    expect(w.queueStore.taken.flat()).not.toContain(tickets[1]);
  });

  it('while the cohort is being padded, the only captain: nothing forms, and the next captain serves a full hold', async () => {
    const w = world();
    const a = metaCopy(w);
    const [only] = await finalizing(w, a, ['A']);
    expect(await a.queue.leave(only)).toBe('left');
    await a.settle();
    expect(w.former.requests).toHaveLength(0);
    expect((await w.queueStore.attend([])).snapshot.finalizing).toBe(false);

    const next = await join(a, 'NEXT');
    expect((await w.queueStore.attend([])).snapshot.finalizing).toBe(false);
    await stepQueue(a);
    expect(await queueState(w, next)).toBe('pooled');
    await holdEnds(w, a, FILL_ON);
    expect(await queueState(w, next)).toBe('seat');
  });

  it('a leave racing the step that takes the cohort is one or the other: out and never seated, or locked and seated', async () => {
    for (const leaveFirst of [true, false]) {
      const w = world();
      const a = metaCopy(w);
      const b = metaCopy(w);
      const tickets = await finalizing(w, a, ['A', 'B']);
      const racing = leaveFirst
        ? [b.queue.leave(tickets[0]), a.queue.step()] as const
        : [a.queue.step(), b.queue.leave(tickets[0])] as const;
      const results = await Promise.all(racing);
      const left = results.find((r) => typeof r === 'string');
      await a.settle();
      await b.settle();
      const seated = w.former.requests.flatMap((r) => r.captains.map((c) => c.name));
      if (left === 'left') {
        expect(seated).toEqual(['B']);
        expect(await queueState(w, tickets[0])).toBe('gone');
      } else {
        expect(left).toBe('locked');
        expect(seated).toEqual(['A', 'B']);
        expect(await queueState(w, tickets[0])).toBe('seat');
      }
    }
  });
});

describe('a found match waiting for room', () => {
  it('asks nothing of any server and tells nobody it failed', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const { tickets, batchId } = await heldMatch(w, a, FILL_ON, ['A', 'B']);
    expect(w.former.requests).toHaveLength(0);
    expect(w.line.order()).toEqual([lineMember('q', batchId)]);
    expect(w.queueStore.held.has(batchId)).toBe(true);
    for (const ticket of tickets) expect(await queueState(w, ticket)).toBe('forming');
    // However often the line steps, on whichever copy.
    for (const copy of [a, metaCopy(w)]) await stepLine(copy);
    expect(w.former.requests).toHaveLength(0);
    for (const ticket of tickets) expect(await queueState(w, ticket)).toBe('forming');
  });

  it('is LOCKED: a leave is refused on any copy, and the captain is seated with the rest', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const b = metaCopy(w);
    const { tickets, batchId } = await heldMatch(w, a, FILL_ON, ['A', 'B', 'C']);
    expect(await b.queue.leave(tickets[1])).toBe('locked');
    expect(await a.queue.leave(tickets[1])).toBe('locked');
    await b.settle();
    expect(w.queueStore.membersOf(batchId)).toEqual(tickets);

    room(w);
    await stepLine(a);
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual(['A', 'B', 'C']);
    expect(await seatedTickets(w, tickets)).toEqual(['seat', 'seat', 'seat']);
  });

  it('a captain whose stream stays closed past the grace is NOT dropped: their seat is there when they come back', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const { tickets, batchId } = await heldMatch(w, a, FILL_ON, ['SEEN', 'ABSENT']);
    for (let i = 0; i < 4; i++) {
      w.clock.advance(GRACE);
      await w.queueStore.attend([tickets[0]]);
      await stepQueue(a);
    }
    expect(w.queueStore.membersOf(batchId)).toEqual(tickets);

    room(w);
    await stepLine(a);
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual(['SEEN', 'ABSENT']);
    expect(await seatedTickets(w, tickets)).toEqual(['seat', 'seat']);
  });

  it('bot fill OFF: the same lock — nobody goes back to the pool', async () => {
    const w = fullWorld();
    const a = metaCopy(w, { fill: FILL_OFF });
    const names = Array.from({ length: FILL_OFF.armMinimum }, (_v, i) => `C${i}`);
    const { tickets, batchId } = await heldMatch(w, a, FILL_OFF, names);
    expect(await a.queue.leave(tickets[0])).toBe('locked');
    await a.settle();
    expect(w.queueStore.pool).toEqual([]);
    expect(w.queueStore.membersOf(batchId)).toEqual(tickets);
    room(w);
    await stepLine(a);
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual(names);
    expect(w.former.requests[0].botFill).toBe(false);
  });
});

describe('a match that is BEING ASKED FOR', () => {
  it('lets nobody out: `leave` is refused and the captain is seated with the rest', async () => {
    const w = world();
    const a = metaCopy(w);
    const b = metaCopy(w);
    w.former.hold = true;
    const tickets = [await join(a, 'A'), await join(a, 'B')];
    w.clock.advance(FILL_ON.queueTimerMs);
    await w.queueStore.attend(tickets);
    await a.queue.step();
    await until(() => w.former.requests.length === 1, 'the ask');

    expect(await b.queue.leave(tickets[1])).toBe('locked');
    expect(await queueState(w, tickets[1])).toBe('forming');
    w.former.release();
    await a.settle();
    expect(await seatedTickets(w, tickets)).toEqual(['seat', 'seat']);
  });

  it('is still locked once the ask found no room and it is held once more', async () => {
    const w = world();
    const a = metaCopy(w);
    w.former.answer = () => notFormed('no-room', ['full']);
    const tickets = [await join(a, 'A'), await join(a, 'B')];
    w.clock.advance(FILL_ON.queueTimerMs);
    await w.queueStore.attend(tickets);
    await stepQueue(a); // asked, no room, released
    expect(w.former.requests).toHaveLength(1);
    expect(await a.queue.leave(tickets[0])).toBe('locked');
    expect(await seatedTickets(w, tickets)).toEqual(['forming', 'forming']);
  });

  it('once seated, a leave is the old no-op: the seat stands', async () => {
    const w = world();
    const a = metaCopy(w);
    const ticket = await join(a, 'A');
    await holdEnds(w, a, FILL_ON);
    expect(await a.queue.leave(ticket)).toBe('gone');
    expect(await queueState(w, ticket)).toBe('seat');
  });
});
