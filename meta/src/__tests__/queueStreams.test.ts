// The queue's open streams (Story 13.3; epic-13 amendments 13, 15 c and 16):
// what a waiting captain is pushed, on whichever copy holds their stream — the
// pool's status as the old queue room pushed it, once more (countdown cleared)
// when their match is ready, then the seat, the failure or `gone`, and ends.
// Over the in-memory stand-ins (harness.ts): no Redis, no HTTP.

import { describe, expect, it } from 'vitest';
import { FORM_FAILED_ERROR, QUEUE_EVENT, type QueueStatusMsg } from '@salvo/shared';
import { parseTicketMark } from '../queuePort.js';
import { readyStatus } from '../queueStreams.js';
import { announcement } from './fakeLink.js';
import { FakeStream, seat } from './fakeQueue.js';
import {
  FAILED,
  FILL_OFF,
  HOLD_MS,
  SEAT_BUILD,
  SEAT_PV,
  captain,
  seated,
  metaCopy,
  stepLine,
  stepQueue,
  until,
  world,
  type MetaCopy,
  type World,
} from './harness.js';

function statuses(stream: FakeStream): QueueStatusMsg[] {
  return stream.named(QUEUE_EVENT.status) as QueueStatusMsg[];
}

async function join(copy: MetaCopy, name: string): Promise<string> {
  const ticket = await copy.queue.join(captain(name));
  await copy.settle();
  return ticket;
}

/** The hold runs out with every pooled captain seen, and `copy` steps. */
async function holdEnds(w: World, copy: MetaCopy): Promise<void> {
  w.clock.advance(HOLD_MS);
  await w.queueStore.attend(w.queueStore.pool);
  await stepQueue(copy);
}

/** `held` re-reads its streams once (the 1 Hz tick). */
async function tick(held: ReturnType<MetaCopy['queueStreams']>): Promise<void> {
  held.request(false);
  await held.settled();
}

describe('the status', () => {
  it('a ready match is told the count it was last shown, with no countdown; an unarmed status is left alone', () => {
    expect(readyStatus({ n: 7, min: 2, cap: 16, startsInMs: 4000 })).toEqual({ n: 7, min: 2, cap: 16, startsInMs: null });
    expect(readyStatus({ n: 1, min: 2, cap: 16, startsInMs: null })).toBeUndefined();
    expect(readyStatus(undefined)).toBeUndefined();
  });

  it('is pushed on attach while pooled: the pool’s count, the queue’s bounds and the countdown', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    const stream = new FakeStream();
    await held.attach(await join(a, 'ALPHA'), stream);
    const [first] = statuses(stream);
    expect(statuses(stream)).toHaveLength(1);
    expect(first.n).toBe(1);
    expect(first.min).toBe(a.queue.cfg.minHumans);
    expect(first.cap).toBe(a.queue.cfg.cap);
    expect(typeof first.startsInMs).toBe('number'); // bot fill on: one captain arms the pool
  });

  it('a change of the pool on ANOTHER copy is pushed; the tick pushes only while the countdown runs', async () => {
    const w = world();
    const a = metaCopy(w, { fill: FILL_OFF });
    const held = metaCopy(w, { fill: FILL_OFF }).queueStreams();
    await held.start();
    try {
      const stream = new FakeStream();
      await held.attach(await join(a, 'ALPHA'), stream);
      expect(statuses(stream).map((x) => x.startsInMs)).toEqual([null]); // below the arm minimum
      await tick(held);
      await tick(held);
      expect(statuses(stream)).toHaveLength(1); // an unarmed pool is not repeated
      for (let i = 1; i < FILL_OFF.armMinimum; i++) await join(a, `C${i}`);
      await held.settled();
      const armed = statuses(stream).at(-1);
      expect(armed?.n).toBe(FILL_OFF.armMinimum);
      expect(typeof armed?.startsInMs).toBe('number');
      const before = statuses(stream).length;
      w.clock.advance(1000);
      await tick(held);
      expect(statuses(stream)).toHaveLength(before + 1); // the countdown moves once a second
      expect(stream.closed).toBe(false);
    } finally {
      await held.stop();
    }
  });

  it('ONE status when the cohort is taken: the same count, the countdown cleared — not one per tick while it waits for room', async () => {
    const w = world();
    w.servers = []; // no room anywhere: the match is held
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    const stream = new FakeStream();
    await held.attach(await join(a, 'ALPHA'), stream);
    const shown = statuses(stream).at(-1);
    await holdEnds(w, a);
    for (let t = 0; t < 5; t++) {
      w.clock.advance(1000);
      await tick(held);
    }
    const after = statuses(stream).slice(1);
    expect(after).toHaveLength(1);
    expect(after[0]).toEqual({ ...shown, startsInMs: null });
    expect(stream.named(QUEUE_EVENT.failed)).toEqual([]);
    expect(stream.closed).toBe(false);
  });

  it('the next cohort’s count is never pushed to a captain whose match is ready', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    await held.start();
    try {
      const stream = new FakeStream();
      await held.attach(await join(a, 'ALPHA'), stream);
      await holdEnds(w, a);
      await tick(held);
      const told = statuses(stream).length;
      await join(a, 'NEXT');
      await join(a, 'AFTER');
      await held.settled();
      await tick(held);
      expect(statuses(stream)).toHaveLength(told);
    } finally {
      await held.stop();
    }
  });

  it('is pushed again when the captain is returned to the pool', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w, { fill: FILL_OFF });
    const held = a.queueStreams();
    const tickets: string[] = [];
    for (let i = 0; i < FILL_OFF.armMinimum; i++) tickets.push(await join(a, `C${i}`));
    const stream = new FakeStream();
    await held.attach(tickets[0], stream);
    for (let waited = 0; waited < FILL_OFF.queueTimerMs; waited += 1000) {
      w.clock.advance(1000);
      await w.queueStore.attend(w.queueStore.pool);
    }
    await stepQueue(a);
    await tick(held);
    expect(statuses(stream).at(-1)?.startsInMs).toBeNull();
    const told = statuses(stream).length;

    // Someone else leaves the held match: under the arm minimum, it is no
    // longer one, and this captain waits for players again.
    expect(await a.queue.leave(tickets[tickets.length - 1])).toBe(true);
    held.request(true);
    await held.settled();
    expect(statuses(stream)).toHaveLength(told + 1);
    expect(statuses(stream).at(-1)?.n).toBe(FILL_OFF.armMinimum - 1);
  });

  it('a Solo vs AI ticket is told no status at all — only its seat', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const held = a.queueStreams();
    const ticket = await a.queue.solo(captain('SOLO'));
    await a.settle();
    const stream = new FakeStream();
    await held.attach(ticket, stream);
    await tick(held);
    expect(statuses(stream)).toEqual([]);
    w.servers = [announcement()];
    await stepLine(a);
    await tick(held);
    expect(stream.events.map((e) => e.event)).toEqual([QUEUE_EVENT.seat]);
  });
});

describe('the end of the wait', () => {
  it('the seat names the build and protocol version of the game server that seated it (13.5 R2)', async () => {
    const w = world();
    w.former.answer = (request) => ({ ...seated(request), build: 'feed123', pv: 7 });
    const a = metaCopy(w);
    const held = a.queueStreams();
    const ticket = await a.queue.solo(captain('SOLO'));
    const stream = new FakeStream();
    await held.attach(ticket, stream);
    await stepLine(a);
    await tick(held);
    expect(stream.named(QUEUE_EVENT.seat)).toEqual([{ seat: seat(0), build: 'feed123', pv: 7 }]);
  });

  it('a stored seat with no build or pv reads as build \'\' and pv 0 (the site then loads its current build)', () => {
    expect(parseTicketMark(JSON.stringify({ k: 'seat', seat: seat(0) }))).toEqual({
      kind: 'outcome',
      outcome: { k: 'seat', seat: seat(0), build: '', pv: 0 },
    });
  });

  it('pushes the seat the moment it exists and ends the stream', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    await held.start();
    try {
      w.former.hold = true;
      const ticket = await join(a, 'ALPHA');
      const stream = new FakeStream();
      await held.attach(ticket, stream);
      w.clock.advance(HOLD_MS);
      held.request(true);
      await held.settled();
      await a.queue.step(); // taken; the game server is being asked
      await until(() => w.former.requests.length === 1, 'the ask');
      await a.queue.join(captain('NEXT')); // the next cohort is not its business
      await held.settled();
      expect(statuses(stream).at(-1)?.startsInMs).toBeNull(); // ready: no countdown
      expect(statuses(stream).every((x) => x.n === 1)).toBe(true); // never the next cohort's count
      expect(stream.closed).toBe(false);

      w.former.release();
      await a.settle();
      await held.settled();
      expect(stream.named(QUEUE_EVENT.seat)).toEqual([{ seat: seat(0), build: SEAT_BUILD, pv: SEAT_PV }]);
      expect(stream.closed).toBe(true);
      expect(held.size).toBe(0);
    } finally {
      await held.stop();
    }
  });

  it('a match held for room seats its captain’s open stream when a server opens', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    const stream = new FakeStream();
    await held.attach(await join(a, 'ALPHA'), stream);
    await holdEnds(w, a);
    held.request(true);
    await held.settled();
    expect(stream.named(QUEUE_EVENT.seat)).toEqual([]);

    w.servers = [announcement()];
    await stepLine(a);
    held.request(true);
    await held.settled();
    expect(stream.events.at(-1)?.event).toBe(QUEUE_EVENT.seat);
    expect(stream.named(QUEUE_EVENT.failed)).toEqual([]);
    expect(stream.closed).toBe(true);
  });

  it('a real failure reaches the stream as `failed` with the old door’s sentence', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = a.queueStreams();
    w.former.answer = () => FAILED;
    const stream = new FakeStream();
    await held.attach(await join(a, 'ALPHA'), stream);
    await holdEnds(w, a);
    held.request(true);
    await held.settled();
    expect(stream.named(QUEUE_EVENT.failed)).toEqual([{ error: FORM_FAILED_ERROR }]);
    expect(stream.closed).toBe(true);
  });

  it('a leave POSTed to another copy ends the stream with `gone`', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    await held.start();
    try {
      const ticket = await join(a, 'ALPHA');
      const stream = new FakeStream();
      await held.attach(ticket, stream);
      await a.queue.leave(ticket);
      await held.settled();
      expect(stream.named(QUEUE_EVENT.gone)).toHaveLength(1);
      expect(stream.closed).toBe(true);
    } finally {
      await held.stop();
    }
  });

  it('a lost nudge costs a tick, never the push', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    await held.start();
    try {
      const ticket = await join(a, 'ALPHA');
      const stream = new FakeStream();
      await held.attach(ticket, stream);
      w.push.lossy = true;
      w.clock.advance(HOLD_MS);
      held.request(true);
      await held.settled();
      await stepQueue(a);
      await held.settled();
      expect(stream.named(QUEUE_EVENT.seat)).toHaveLength(0);
      held.request(true); // the holding copy's next 1 Hz read
      await held.settled();
      expect(stream.named(QUEUE_EVENT.seat)).toHaveLength(1);
    } finally {
      await held.stop();
    }
  });
});

describe('the streams themselves', () => {
  it('a reconnect replaces the old stream for the same ticket', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = a.queueStreams();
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
    const a = metaCopy(w);
    const held = a.queueStreams({ tickMs: 5, heartbeatMs: 5 });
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
    const a = metaCopy(w);
    const held = a.queueStreams();
    const stream = new FakeStream();
    await held.attach(await join(a, 'ALPHA'), stream);
    w.queueStore.down = true;
    held.request(true);
    await held.settled();
    expect(stream.closed).toBe(false);
    expect(statuses(stream)).toHaveLength(1);
    w.queueStore.down = false;
    await holdEnds(w, a);
    held.request(true);
    await held.settled();
    expect(stream.named(QUEUE_EVENT.seat)).toHaveLength(1);
  });
});
