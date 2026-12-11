// WHO CAN LEAVE, AND WHEN (epic-13 amendment 39 i and j): ANYONE, UNTIL THE
// GAME STARTS — a leave is never refused. What becomes of the match depends on
// where it stands:
//   searching / being padded   a plain leave out of the pool
//   found, or waiting for a    the leaver is out and THE REST OF THE COHORT
//   server (HELD)              GOES BACK TO THE POOL — where they were, with
//                              the join times they had — to be matched again.
//                              A captain with no stream open through the grace
//                              leaves the same way.
//   a server is being asked    the leaver is out and is never given a seat; the
//   (ASKING)                   match goes ahead for the rest. Nobody is dropped
//                              for a closed stream.
// Over the in-memory stand-ins (harness.ts): no Redis, no real wait.

import { describe, expect, it, vi } from 'vitest';
import { QUEUE_EVENT, QUEUE_STATE, type QueueStateEvent } from '@salvo/shared';
import { lineMember } from '../linePort.js';
import type { QueueFillSettings } from '../queueFill.js';
import { QUEUE_TIMING } from '../queueService.js';
import { announcement } from './fakeLink.js';
import { FakeStream } from './fakeQueue.js';
import {
  FILL_OFF,
  FILL_ON,
  captain,
  metaCopy,
  notFormed,
  seated,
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

/** `names` joined and taken into ONE match that is FOUND and nothing more:
 *  the line has not looked at it yet. */
async function foundMatch(w: World, copy: MetaCopy, names: string[]): Promise<{ tickets: string[]; batchId: string }> {
  const tickets: string[] = [];
  for (const name of names) tickets.push(await join(copy, name));
  await holdRunsOut(w, FILL_ON);
  const kick = vi.spyOn(copy.line, 'kick').mockImplementation(() => undefined);
  await stepQueue(copy);
  kick.mockRestore();
  const batchId = w.queueStore.batchOf(tickets[0]);
  if (batchId === undefined) throw new Error('the cohort was not taken');
  expect(w.queueStore.waiting.has(batchId)).toBe(false);
  return { tickets, batchId };
}

function joinTimes(w: World, tickets: string[]): Array<number | undefined> {
  return tickets.map((t) => w.queueStore.joined.get(t));
}

/** Nothing of the match is left anywhere. */
function expectEnded(w: World, batchId: string): void {
  expect(w.queueStore.membersOf(batchId)).toEqual([]);
  expect(w.queueStore.held.has(batchId)).toBe(false);
  expect(w.queueStore.waiting.has(batchId)).toBe(false);
  expect(w.line.order()).not.toContain(lineMember('q', batchId));
}

describe('a match that is just FOUND (the line has not looked at it yet)', () => {
  it('a leave on any copy: the leaver is out, the rest are back in the pool with their join times, and nobody is asked for', async () => {
    for (const via of ['a', 'b'] as const) {
      const w = world();
      const copies = { a: metaCopy(w), b: metaCopy(w) };
      const tickets = [await join(copies.a, 'A'), await join(copies.a, 'B'), await join(copies.a, 'C')];
      const joinedAt = joinTimes(w, tickets);
      await holdRunsOut(w, FILL_ON);
      const kick = vi.spyOn(copies.a.line, 'kick').mockImplementation(() => undefined);
      await stepQueue(copies.a);
      kick.mockRestore();
      const batchId = w.queueStore.batchOf(tickets[0]);
      if (batchId === undefined) throw new Error('the cohort was not taken');
      expect(w.queueStore.waiting.has(batchId)).toBe(false);

      expect(await copies[via].queue.leave(tickets[1])).toBe('left');
      expect(await seatedTickets(w, tickets)).toEqual(['pooled', 'gone', 'pooled']);
      expect(joinTimes(w, [tickets[0], tickets[2]])).toEqual([joinedAt[0], joinedAt[2]]);
      expectEnded(w, batchId);
      await stepLine(copies.a);
      expect(w.former.requests).toHaveLength(0);
    }
  });

  it('a captain whose stream stays closed past the grace is dropped the same way', async () => {
    const w = world();
    const a = metaCopy(w);
    const { tickets, batchId } = await foundMatch(w, a, ['SEEN', 'ABSENT']);
    const kick = vi.spyOn(a.line, 'kick').mockImplementation(() => undefined);
    w.clock.advance(GRACE + 1);
    await w.queueStore.attend([tickets[0]]);
    await stepQueue(a);
    kick.mockRestore();
    expect(await seatedTickets(w, tickets)).toEqual(['pooled', 'gone']);
    expectEnded(w, batchId);
  });
});

describe('a found match WAITING for a server (39 i)', () => {
  it('asks nothing of any server and tells nobody it failed', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const { tickets, batchId } = await heldMatch(w, a, FILL_ON, ['A', 'B']);
    expect(w.former.requests).toHaveLength(0);
    expect(w.line.order()).toEqual([lineMember('q', batchId)]);
    expect(w.queueStore.held.has(batchId)).toBe(true);
    expect(w.queueStore.waiting.has(batchId)).toBe(true);
    for (const ticket of tickets) expect(await queueState(w, ticket)).toBe('forming');
    // However often the line steps, on whichever copy.
    for (const copy of [a, metaCopy(w)]) await stepLine(copy);
    expect(w.former.requests).toHaveLength(0);
    for (const ticket of tickets) expect(await queueState(w, ticket)).toBe('forming');
  });

  for (const via of ['the copy that formed it', 'the other copy'] as const) {
    it(`a leave on ${via}: the leaver is out, the rest are back in the pool where they were, and the match is gone`, async () => {
      const w = fullWorld();
      const a = metaCopy(w);
      const b = metaCopy(w);
      const tickets = [await join(a, 'A'), await join(a, 'B'), await join(a, 'C')];
      const joinedAt = joinTimes(w, tickets);
      await holdEnds(w, a, FILL_ON);
      const batchId = w.queueStore.batchOf(tickets[0]);
      if (batchId === undefined) throw new Error('the cohort was not taken');
      const late = await join(a, 'LATE'); // pooled behind the match while it waits

      expect(await (via === 'the other copy' ? b : a).queue.leave(tickets[1])).toBe('left');
      expect(await queueState(w, tickets[1])).toBe('gone');
      expect(w.queueStore.pool).toEqual([tickets[0], tickets[2], late]); // join order, ahead of who came after
      expect(joinTimes(w, [tickets[0], tickets[2]])).toEqual([joinedAt[0], joinedAt[2]]);
      expectEnded(w, batchId);
      // Leaving twice is the old no-op, and nobody else can be "left" out of a match that is gone.
      expect(await b.queue.leave(tickets[1])).toBe('gone');
    });
  }

  it('the captains sent back are told SEARCHING again — the seconds they have really waited — on whichever copy holds their stream', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const b = metaCopy(w);
    const tickets = [await join(a, 'A'), await join(a, 'B')];
    const streams = b.queueStreams();
    const stream = new FakeStream();
    await streams.attach(tickets[0], stream);
    await holdEnds(w, a, FILL_ON);
    streams.request(true);
    await streams.settled();
    const words = (): string[] => (stream.named(QUEUE_EVENT.state) as QueueStateEvent[]).map((e) => e.state);
    expect(words().at(-1)).toBe(QUEUE_STATE.waitingForServer);

    expect(await a.queue.leave(tickets[1])).toBe('left');
    streams.request(true);
    await streams.settled();
    const last = (stream.named(QUEUE_EVENT.state) as QueueStateEvent[]).at(-1);
    expect(last).toEqual({
      state: QUEUE_STATE.searching,
      elapsedSeconds: FILL_ON.queueTimerMs / 1000,
      humanCount: 1,
      maxPlayers: a.queue.cfg.cap,
    });
    expect(stream.closed).toBe(false);
    await streams.stop();
  });

  it('the cohort sent back forms again under the ordinary rules: one match, without the leaver, and the cue-worthy MATCH_FOUND is said again', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const tickets = [await join(a, 'A'), await join(a, 'B'), await join(a, 'C')];
    const streams = a.queueStreams();
    const stream = new FakeStream();
    await streams.attach(tickets[0], stream);
    await holdEnds(w, a, FILL_ON);
    streams.request(true);
    await streams.settled();
    const first = w.queueStore.batchOf(tickets[0]);
    expect(await a.queue.leave(tickets[1])).toBe('left');
    await a.settle();
    streams.request(true);
    await streams.settled();

    room(w);
    await holdEnds(w, a, FILL_ON); // a fresh hold, then the step that pads, then the one that takes
    streams.request(true);
    await streams.settled();
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual(['A', 'C']);
    expect(w.former.requests[0].botFill).toBe(true);
    expect(await seatedTickets(w, tickets)).toEqual(['seat', 'gone', 'seat']);
    const found = (stream.named(QUEUE_EVENT.state) as QueueStateEvent[]).filter((e) => e.state === QUEUE_STATE.matchFound);
    expect(found).toHaveLength(2);
    expect(found.map((e) => 'matchId' in e && e.matchId)[0]).toBe(first);
    expect(new Set(found.map((e) => 'matchId' in e && e.matchId)).size).toBe(2);
    await streams.stop();
  });

  it('a stream that reads late after the second match still hears its MATCH_FOUND', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const tickets = [await join(a, 'A'), await join(a, 'B')];
    const streams = a.queueStreams();
    const stream = new FakeStream();
    await streams.attach(tickets[0], stream);
    await holdEnds(w, a, FILL_ON);
    streams.request(true);
    await streams.settled();
    await a.queue.leave(tickets[1]);
    streams.request(true);
    await streams.settled(); // SEARCHING again
    room(w);
    await holdEnds(w, a, FILL_ON); // found, asked and seated before the stream reads once
    streams.request(true);
    await streams.settled();
    const words = stream.events.map((e) => (e.event === QUEUE_EVENT.state ? (e.data as QueueStateEvent).state : e.event));
    const S = QUEUE_STATE;
    expect(words).toEqual([
      S.searching, S.finalizing, S.matchFound, S.waitingForServer,
      S.searching, S.finalizing, S.matchFound, S.allocating, QUEUE_EVENT.seat,
    ]);
    await streams.stop();
  });

  it('a captain with no stream open through the grace is dropped the same way — by whichever copy steps — and the rest search again', async () => {
    for (const stepper of ['a', 'b'] as const) {
      const w = fullWorld();
      const copies = { a: metaCopy(w), b: metaCopy(w) };
      const tickets = [await join(copies.a, 'SEEN'), await join(copies.a, 'ABSENT')];
      const joinedAt = joinTimes(w, tickets);
      await holdEnds(w, copies.a, FILL_ON);
      const batchId = w.queueStore.batchOf(tickets[0]);
      if (batchId === undefined) throw new Error('the cohort was not taken');

      // Inside the grace nobody is dropped, stream or no stream.
      w.clock.advance(GRACE / 2);
      await w.queueStore.attend([tickets[0]]);
      await stepQueue(copies[stepper]);
      expect(w.queueStore.membersOf(batchId)).toEqual(tickets);

      w.clock.advance(GRACE);
      await w.queueStore.attend([tickets[0]]);
      await stepQueue(copies[stepper]);
      expect(await seatedTickets(w, tickets)).toEqual(['pooled', 'gone']);
      expect(w.queueStore.joined.get(tickets[0])).toBe(joinedAt[0]);
      expectEnded(w, batchId);
      expect(w.former.requests).toHaveLength(0);
    }
  });

  it('two captains absent at once: both are dropped, nobody is left in a match of ghosts', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const { tickets, batchId } = await heldMatch(w, a, FILL_ON, ['SEEN', 'GHOST1', 'GHOST2']);
    for (let i = 0; i < 3; i++) {
      w.clock.advance(GRACE);
      await w.queueStore.attend([tickets[0]]);
      await stepQueue(a);
    }
    expectEnded(w, batchId);
    expect((await seatedTickets(w, tickets)).slice(1)).toEqual(['gone', 'gone']);
    expect(w.queueStore.pool.filter((t) => t !== tickets[0])).toEqual([]);
  });

  it('the only captain of a padded match leaves: the match ends and nobody is pooled', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const { tickets, batchId } = await heldMatch(w, a, FILL_ON, ['ONLY']);
    expect(await a.queue.leave(tickets[0])).toBe('left');
    await a.settle();
    expectEnded(w, batchId);
    expect(w.queueStore.pool).toEqual([]);
    room(w);
    await stepLine(a);
    expect(w.former.requests).toHaveLength(0);
  });

  it('bot fill OFF: the rest go back to the pool and wait for captains, as any pool under the minimum does', async () => {
    const w = fullWorld();
    const a = metaCopy(w, { fill: FILL_OFF });
    const names = Array.from({ length: FILL_OFF.armMinimum }, (_v, i) => `C${i}`);
    const { tickets, batchId } = await heldMatch(w, a, FILL_OFF, names);
    expect(await a.queue.leave(tickets[0])).toBe('left');
    await a.settle();
    expectEnded(w, batchId);
    expect(w.queueStore.pool).toEqual(tickets.slice(1));
    room(w);
    await holdEnds(w, a, FILL_OFF);
    expect(w.former.requests).toHaveLength(0); // under the minimum: nothing forms
    expect(await seatedTickets(w, tickets.slice(1))).toEqual(tickets.slice(1).map(() => 'pooled'));
  });

  it('once the ask found no room and it is held once more, it can be left again', async () => {
    const w = world();
    const a = metaCopy(w);
    w.former.answer = () => notFormed('no-room', ['full']);
    const tickets = [await join(a, 'A'), await join(a, 'B')];
    w.clock.advance(FILL_ON.queueTimerMs);
    await w.queueStore.attend(tickets);
    await stepQueue(a); // asked, no room, released
    expect(w.former.requests).toHaveLength(1);
    expect(await seatedTickets(w, tickets)).toEqual(['forming', 'forming']);
    expect(await a.queue.leave(tickets[0])).toBe('left');
    expect(await seatedTickets(w, tickets)).toEqual(['gone', 'pooled']);
  });

  it('a leave racing the ask is one or the other — and a captain told they left is never given a seat', async () => {
    for (const leaveFirst of [true, false]) {
      const w = fullWorld();
      const a = metaCopy(w);
      const b = metaCopy(w);
      const { tickets, batchId } = await heldMatch(w, a, FILL_ON, ['A', 'B']);
      room(w);
      w.former.hold = true;
      if (leaveFirst) {
        expect(await b.queue.leave(tickets[0])).toBe('left');
        await a.line.step(); // the ask finds no such match
      } else {
        await a.line.step();
        await until(() => w.queueStore.forming.has(batchId), 'the freeze');
        expect(await b.queue.leave(tickets[0])).toBe('left');
      }
      w.former.release();
      await a.settle();
      await b.settle();
      const asked = w.former.requests.flatMap((r) => r.captains.map((c) => c.name));
      if (leaveFirst) {
        // Before the ask: the match came apart and nothing was asked of any server.
        expect(asked).toEqual([]);
        expect(await seatedTickets(w, tickets)).toEqual(['gone', 'pooled']);
        expectEnded(w, batchId);
      } else {
        // The ask was out: it goes ahead for the other captain.
        expect(asked).toEqual(['A', 'B']);
        expect(await seatedTickets(w, tickets)).toEqual(['gone', 'seat']);
      }
      expect(w.former.requests.length).toBeLessThanOrEqual(1);
    }
  });

  it('the same race with both started at once never seats a captain who was told they left', async () => {
    for (const order of [0, 1]) {
      const w = fullWorld();
      const a = metaCopy(w);
      const b = metaCopy(w);
      const { tickets } = await heldMatch(w, a, FILL_ON, ['A', 'B']);
      room(w);
      const racing = [() => b.queue.leave(tickets[0]), () => a.line.step()];
      const results = await Promise.all((order === 0 ? racing : [...racing].reverse()).map((run) => run()));
      expect(results.find((r) => typeof r === 'string')).toBe('left');
      await a.settle();
      await b.settle();
      expect(await queueState(w, tickets[0])).toBe('gone');
      expect(['pooled', 'seat']).toContain(await queueState(w, tickets[1]));
    }
  });
});

describe('a match that is BEING ASKED FOR', () => {
  /** A, B (and more) taken and frozen for an ask that stays out. */
  async function asking(w: World, a: MetaCopy, names: string[]): Promise<{ tickets: string[]; batchId: string }> {
    w.former.hold = true;
    const tickets: string[] = [];
    for (const name of names) tickets.push(await join(a, name));
    w.clock.advance(FILL_ON.queueTimerMs);
    await w.queueStore.attend(tickets);
    await a.queue.step();
    await until(() => w.former.requests.length === 1, 'the ask');
    const batchId = w.queueStore.batchOf(tickets[0]);
    if (batchId === undefined) throw new Error('the cohort was not taken');
    return { tickets, batchId };
  }

  it('a leave on another copy is never refused: the leaver is out and gets NO seat; the match goes ahead for the rest', async () => {
    const w = world();
    const a = metaCopy(w);
    const b = metaCopy(w);
    const { tickets } = await asking(w, a, ['A', 'B', 'C']);

    expect(await b.queue.leave(tickets[1])).toBe('left');
    expect(await seatedTickets(w, tickets)).toEqual(['forming', 'gone', 'forming']);
    expect(w.queueStore.pool).toEqual([]); // nobody goes back: the server is already being asked
    w.former.release();
    await a.settle();
    expect(await seatedTickets(w, tickets)).toEqual(['seat', 'gone', 'seat']);
    expect(w.former.requests).toHaveLength(1);
    expect(await b.queue.leave(tickets[1])).toBe('gone'); // twice is the old no-op
  });

  it('the leaver’s stream hears `gone` and never a seat', async () => {
    const w = world();
    const a = metaCopy(w);
    const { tickets } = await asking(w, a, ['A', 'B']);
    const streams = a.queueStreams();
    const stream = new FakeStream();
    await streams.attach(tickets[0], stream);
    await a.queue.leave(tickets[0]);
    streams.request(true);
    await streams.settled();
    w.former.release();
    await a.settle();
    streams.request(true);
    await streams.settled();
    expect(stream.named(QUEUE_EVENT.seat)).toEqual([]);
    expect(stream.events.at(-1)?.event).toBe(QUEUE_EVENT.gone);
    await streams.stop();
  });

  it('an ask that then finds no room: the match is held again WITHOUT the leaver, and the next ask is for who is left', async () => {
    const w = world();
    const a = metaCopy(w);
    const { tickets, batchId } = await asking(w, a, ['A', 'B', 'C']);
    expect(await a.queue.leave(tickets[1])).toBe('left');
    w.former.answer = () => notFormed('no-room', ['full']);
    w.servers = [];
    w.former.release();
    await a.settle();
    expect(w.queueStore.held.has(batchId)).toBe(true);
    expect(w.queueStore.membersOf(batchId)).toEqual([tickets[0], tickets[2]]);

    w.former.answer = seated;
    w.former.hold = false;
    room(w);
    await stepLine(a);
    expect(w.former.requests.at(-1)?.captains.map((c) => c.name)).toEqual(['A', 'C']);
    expect(await seatedTickets(w, tickets)).toEqual(['seat', 'gone', 'seat']);
  });

  it('every captain left during an ask that finds no room: the match ends, nothing is asked again', async () => {
    const w = world();
    const a = metaCopy(w);
    const { tickets, batchId } = await asking(w, a, ['A', 'B']);
    for (const ticket of tickets) expect(await a.queue.leave(ticket)).toBe('left');
    w.former.answer = () => notFormed('no-room', ['full']);
    w.former.release();
    await a.settle();
    expectEnded(w, batchId);
    w.former.answer = seated;
    w.former.hold = false;
    await stepLine(a);
    expect(w.former.requests).toHaveLength(1);
  });

  it('a captain whose stream stays closed is not dropped while the server is asked', async () => {
    const w = fullWorld();
    // An ask that may run longer than the presence grace, so only the grace is in play.
    const a = metaCopy(w, { queueTiming: { formDeadlineMs: GRACE * 6, markTtlMs: GRACE * 7 } });
    const { tickets, batchId } = await heldMatch(w, a, FILL_ON, ['SEEN', 'ABSENT']);
    room(w);
    w.former.hold = true;
    await a.line.step();
    await until(() => w.queueStore.forming.has(batchId), 'the freeze');
    w.clock.advance(GRACE * 2);
    await w.queueStore.attend([tickets[0]]);
    await a.queue.step();
    expect(w.queueStore.membersOf(batchId)).toEqual(tickets);
    w.former.release();
    await a.settle();
    expect(await seatedTickets(w, tickets)).toEqual(['seat', 'seat']);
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
