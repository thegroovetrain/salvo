// A queue cohort WAITING FOR ROOM (epic-13 amendment 15 c — "everything
// waits"). While its match is HELD nothing is being asked of any game server,
// so a captain can still leave — by CANCEL, or by not being seen for the grace
// — and what that does to the match is queuePort.ts's "A TICKET'S LIFE". Once a
// server is BEING ASKED nothing drops a captain. Over the in-memory stand-ins
// (harness.ts): no Redis, no real wait.

import { describe, expect, it } from 'vitest';
import { CONFIG } from '@salvo/shared';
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

/** Everyone waiting — pooled or in a held match — has a stream open. */
async function seeEveryone(w: World): Promise<void> {
  await w.queueStore.attend([...w.queueStore.pool, ...w.queueStore.heldSeen.keys()]);
}

/** The pool's hold runs out with every waiting captain seen throughout, and
 *  `copy` steps: the cohort becomes a ready match. */
async function holdEnds(w: World, copy: MetaCopy, fill: QueueFillSettings): Promise<void> {
  for (let waited = 0; waited < fill.queueTimerMs; waited += GRACE / 2) {
    w.clock.advance(GRACE / 2);
    await seeEveryone(w);
  }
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

describe('a held match', () => {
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

  it('a captain who leaves it gets no seat when the rest are seated later', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const b = metaCopy(w);
    const { tickets } = await heldMatch(w, a, FILL_ON, ['A', 'B', 'C']);
    expect(await b.queue.leave(tickets[1])).toBe(true);
    await b.settle();
    expect(await queueState(w, tickets[1])).toBe('gone');
    expect(await b.queue.leave(tickets[1])).toBe(false);

    room(w);
    await stepLine(a);
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual(['A', 'C']);
    expect(await Promise.all(tickets.map((t) => queueState(w, t)))).toEqual(['seat', 'gone', 'seat']);
    // The seats line up with the captains who were still there.
    const states = (await w.queueStore.attend([tickets[0], tickets[2]])).states;
    expect(states.map((s) => (s.kind === 'outcome' && s.outcome.k === 'seat' ? s.outcome.seat.sessionId : null))).toEqual(['s0', 's1']);
  });

  it('a held captain nobody has seen for the grace is dropped — and one who is seen stays', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const { tickets } = await heldMatch(w, a, FILL_ON, ['SEEN', 'ABSENT']);
    w.clock.advance(GRACE - 1);
    await w.queueStore.attend([tickets[0]]);
    await stepQueue(a);
    expect(await queueState(w, tickets[0])).toBe('forming');
    expect(w.queueStore.batchOf(tickets[1])).toBeDefined(); // inside the grace

    w.clock.advance(1);
    await w.queueStore.attend([tickets[0]]);
    await stepQueue(a);
    expect(w.queueStore.batchOf(tickets[1])).toBeUndefined();
    expect(await queueState(w, tickets[1])).toBe('gone');

    room(w);
    await stepLine(a);
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual(['SEEN']);
    expect(await queueState(w, tickets[0])).toBe('seat');
  });

  it('is seen through the same read a pooled captain is: an attended match outlives the grace', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const { tickets, batchId } = await heldMatch(w, a, FILL_ON, ['A', 'B']);
    for (let i = 0; i < 6; i++) {
      w.clock.advance(GRACE / 2);
      await w.queueStore.attend(tickets);
      await stepQueue(a);
    }
    expect(w.queueStore.membersOf(batchId)).toEqual(tickets);
  });
});

describe('a held match with bot fill ON (one captain is a match)', () => {
  it('just shrinks as captains leave, and the last one out ends it', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const { tickets, batchId } = await heldMatch(w, a, FILL_ON, ['A', 'B']);
    expect(await a.queue.leave(tickets[0])).toBe(true);
    await a.settle();
    expect(w.queueStore.membersOf(batchId)).toEqual([tickets[1]]);
    expect(w.queueStore.pool).toEqual([]); // nobody went back to the pool
    expect(w.line.order()).toEqual([lineMember('q', batchId)]); // and it kept its place

    expect(await a.queue.leave(tickets[1])).toBe(true);
    await a.settle();
    expect(w.queueStore.membersOf(batchId)).toEqual([]);
    expect(w.line.order()).toEqual([]);

    room(w);
    await stepLine(a);
    expect(w.former.requests).toHaveLength(0); // never hosted
  });
});

describe('a held match with bot fill OFF (the arm minimum is CONFIG’s)', () => {
  it('falling under the minimum, it is no longer a match: the rest read `pooled` again, at the FRONT', async () => {
    const w = fullWorld();
    const a = metaCopy(w, { fill: FILL_OFF });
    expect(FILL_OFF.armMinimum).toBe(CONFIG.match.minHumans);
    const names = Array.from({ length: FILL_OFF.armMinimum }, (_v, i) => `C${i}`);
    const { tickets, batchId } = await heldMatch(w, a, FILL_OFF, names);
    const late = await join(a, 'LATE'); // joined while the match was held
    await seeEveryone(w);

    const [leaver, ...rest] = tickets;
    expect(await a.queue.leave(leaver)).toBe(true);
    await a.settle();
    expect(await queueState(w, leaver)).toBe('gone');
    for (const ticket of rest) expect(await queueState(w, ticket)).toBe('pooled');
    expect(w.queueStore.pool).toEqual([...rest, late]);
    expect(w.queueStore.membersOf(batchId)).toEqual([]);
    expect(w.line.order()).toEqual([]);

    // ...and nothing is ever hosted for the match that was.
    room(w);
    await stepLine(a);
    expect(w.former.requests).toHaveLength(0);
  });

  it('the returned captains form again with later joiners, by the pool’s normal policy', async () => {
    const w = fullWorld();
    const a = metaCopy(w, { fill: FILL_OFF });
    const names = Array.from({ length: FILL_OFF.armMinimum }, (_v, i) => `C${i}`);
    const { tickets } = await heldMatch(w, a, FILL_OFF, names);
    expect(await a.queue.leave(tickets[0])).toBe(true);
    await a.settle();
    room(w);

    // Under the minimum again: nothing forms, however long they wait.
    await holdEnds(w, a, FILL_OFF);
    expect(w.former.requests).toHaveLength(0);

    // A later joiner brings the pool back to the minimum: a full hold, then a match.
    await join(a, 'LATE');
    await seeEveryone(w);
    w.clock.advance(FILL_OFF.queueTimerMs - GRACE);
    await seeEveryone(w);
    await stepQueue(a);
    expect(w.former.requests).toHaveLength(0);
    await holdEnds(w, a, FILL_OFF);
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual([...names.slice(1), 'LATE']);
    expect(w.former.requests[0].botFill).toBe(false);
  });

  it('several returned captains keep their old order, ahead of everyone who joined since', async () => {
    // A bigger arm minimum than CONFIG's, so more than one captain goes back.
    const fill: QueueFillSettings = { ...FILL_OFF, armMinimum: FILL_OFF.armMinimum + 2 };
    const w = fullWorld();
    const a = metaCopy(w, { fill });
    const names = Array.from({ length: fill.armMinimum }, (_v, i) => `C${i}`);
    const { tickets } = await heldMatch(w, a, fill, names);
    const late = [await join(a, 'LATE-1'), await join(a, 'LATE-2')];
    await seeEveryone(w);

    const leaver = tickets[1];
    expect(await a.queue.leave(leaver)).toBe(true);
    await a.settle();
    expect(w.queueStore.pool).toEqual([...tickets.filter((t) => t !== leaver), ...late]);
  });

  it('a captain DROPPED for absence takes the match under the minimum the same way', async () => {
    const w = fullWorld();
    const a = metaCopy(w, { fill: FILL_OFF });
    const names = Array.from({ length: FILL_OFF.armMinimum }, (_v, i) => `C${i}`);
    const { tickets } = await heldMatch(w, a, FILL_OFF, names);
    const [absent, ...present] = tickets;
    w.clock.advance(GRACE);
    await w.queueStore.attend(present);
    await stepQueue(a);
    expect(await queueState(w, absent)).toBe('gone');
    expect(w.queueStore.pool).toEqual(present);
    expect(w.line.order()).toEqual([]);
  });
});

describe('a match that is BEING ASKED FOR', () => {
  it('lets nobody out: `leave` answers false and the captain is seated with the rest', async () => {
    const w = world();
    const a = metaCopy(w);
    const b = metaCopy(w);
    w.former.hold = true;
    const tickets = [await join(a, 'A'), await join(a, 'B')];
    w.clock.advance(FILL_ON.queueTimerMs);
    await w.queueStore.attend(tickets);
    await a.queue.step();
    await until(() => w.former.requests.length === 1, 'the ask');

    expect(await b.queue.leave(tickets[1])).toBe(false);
    expect(await queueState(w, tickets[1])).toBe('forming');
    w.former.release();
    await a.settle();
    expect(await Promise.all(tickets.map((t) => queueState(w, t)))).toEqual(['seat', 'seat']);
  });

  it('can be left again once the ask found no room and it is held once more', async () => {
    const w = world();
    const a = metaCopy(w);
    w.former.answer = () => notFormed('no-room', ['full']);
    const tickets = [await join(a, 'A'), await join(a, 'B')];
    w.clock.advance(FILL_ON.queueTimerMs);
    await w.queueStore.attend(tickets);
    await stepQueue(a); // asked, no room, released
    expect(w.former.requests).toHaveLength(1);
    expect(await a.queue.leave(tickets[0])).toBe(true);
    expect(await queueState(w, tickets[1])).toBe('forming');
  });
});
