// The queue's open streams (Story 13.3; epic-13 amendments 13 and 15 d): what a
// waiting captain is pushed, on whichever copy holds their stream. The wait is
// one of two phases and the stream says only which — once when it opens, once
// each time the phase changes — then the seat, the failure or `gone`, and ends.
// Over the in-memory stand-ins (harness.ts): no Redis, no HTTP.

import { describe, expect, it } from 'vitest';
import { FORM_FAILED_ERROR, QUEUE_EVENT, QUEUE_PHASES, type QueueStatusMsg } from '@salvo/shared';
import { phaseOf } from '../queueStreams.js';
import { announcement } from './fakeLink.js';
import { FakeStream, seat } from './fakeQueue.js';
import {
  FAILED,
  FILL_OFF,
  HOLD_MS,
  captain,
  metaCopy,
  stepLine,
  stepQueue,
  until,
  world,
  type MetaCopy,
  type World,
} from './harness.js';

const FINDING: QueueStatusMsg = { phase: 'finding' };
const FINALIZING: QueueStatusMsg = { phase: 'finalizing' };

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

describe('the phase', () => {
  it('is one of the wire’s two, read off the ticket’s state', () => {
    expect(phaseOf({ kind: 'pooled' })).toBe('finding');
    expect(phaseOf({ kind: 'forming' })).toBe('finalizing');
    expect(phaseOf({ kind: 'gone' })).toBeUndefined();
    expect(phaseOf({ kind: 'outcome', outcome: { k: 'failed' } })).toBeUndefined();
    expect([...QUEUE_PHASES].sort()).toEqual(['finalizing', 'finding']);
  });

  it('`finding` is pushed on attach while pooled, and the status carries only the phase', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    const stream = new FakeStream();
    await held.attach(await join(a, 'ALPHA'), stream);
    expect(statuses(stream)).toEqual([FINDING]);
    expect(Object.keys(statuses(stream)[0])).toEqual(['phase']);
  });

  it('nothing else about the wait is pushed: not another join, not the clock', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    await held.start();
    try {
      const stream = new FakeStream();
      await held.attach(await join(a, 'ALPHA'), stream);
      w.clock.advance(4000);
      await join(a, 'BRAVO'); // POSTed to the OTHER copy: the pool's count moved
      await held.settled();
      held.request(); // and the once-a-second read
      await held.settled();
      expect(statuses(stream)).toEqual([FINDING]);
      expect(stream.closed).toBe(false);
    } finally {
      await held.stop();
    }
  });

  it('ONE `finalizing` when the cohort is taken — not one per tick while it waits for room', async () => {
    const w = world();
    w.servers = []; // no room anywhere: the match is held
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    const stream = new FakeStream();
    await held.attach(await join(a, 'ALPHA'), stream);
    await holdEnds(w, a);
    for (let tick = 0; tick < 5; tick++) {
      w.clock.advance(1000);
      held.request();
      await held.settled();
    }
    expect(statuses(stream)).toEqual([FINDING, FINALIZING]);
    expect(stream.named(QUEUE_EVENT.failed)).toEqual([]);
    expect(stream.closed).toBe(false);
  });

  it('goes back to `finding` when the captain is returned to the pool', async () => {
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
    held.request();
    await held.settled();
    expect(statuses(stream).at(-1)).toEqual(FINALIZING);

    // Someone else leaves the held match: under the arm minimum, it is no
    // longer one, and this captain waits for players again.
    expect(await a.queue.leave(tickets[tickets.length - 1])).toBe(true);
    held.request();
    await held.settled();
    expect(statuses(stream)).toEqual([FINDING, FINALIZING, FINDING]);
  });

  it('a re-attached stream is told its phase again', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const b = metaCopy(w);
    const onA = a.queueStreams();
    const ticket = await join(a, 'ALPHA');
    const first = new FakeStream();
    await onA.attach(ticket, first);
    await holdEnds(w, a);
    onA.request();
    await onA.settled();
    expect(statuses(first)).toEqual([FINDING, FINALIZING]);

    // The same copy again (a reconnect that beat the old socket's close)...
    const second = new FakeStream();
    await onA.attach(ticket, second);
    expect(first.closed).toBe(true);
    expect(statuses(second)).toEqual([FINALIZING]);
    // ...and another copy.
    const third = new FakeStream();
    await b.queueStreams().attach(ticket, third);
    expect(statuses(third)).toEqual([FINALIZING]);
  });
});

describe('the end of the wait', () => {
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
      held.request();
      await held.settled();
      await a.queue.step(); // taken; the game server is being asked
      await until(() => w.former.requests.length === 1, 'the ask');
      await a.queue.join(captain('NEXT')); // the next cohort is not its business
      await held.settled();
      expect(statuses(stream)).toEqual([FINDING, FINALIZING]);
      expect(stream.closed).toBe(false);

      w.former.release();
      await a.settle();
      await held.settled();
      expect(stream.named(QUEUE_EVENT.seat)).toEqual([{ seat: seat(0) }]);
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
    held.request();
    await held.settled();
    expect(stream.named(QUEUE_EVENT.seat)).toEqual([]);

    w.servers = [announcement()];
    await stepLine(a);
    held.request();
    await held.settled();
    expect(stream.events.map((e) => e.event)).toEqual([QUEUE_EVENT.status, QUEUE_EVENT.status, QUEUE_EVENT.seat]);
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
    held.request();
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
      held.request();
      await held.settled();
      await stepQueue(a);
      await held.settled();
      expect(stream.named(QUEUE_EVENT.seat)).toHaveLength(0);
      held.request(); // the holding copy's next 1 Hz read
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
    held.request();
    await held.settled();
    expect(stream.closed).toBe(false);
    expect(statuses(stream)).toEqual([FINDING]);
    w.queueStore.down = false;
    await holdEnds(w, a);
    held.request();
    await held.settled();
    expect(stream.named(QUEUE_EVENT.seat)).toHaveLength(1);
  });
});
