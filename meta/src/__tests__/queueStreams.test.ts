// The queue's open streams (Story 13.3; epic-13 amendments 13, 15 c, 16, 37
// and 39): what a waiting captain is pushed, on whichever copy holds their
// stream — the ticket's STATE as the queue's state machine has it, then the
// seat, the failure or `gone`, and ends. Over the in-memory stand-ins
// (harness.ts): no Redis, no HTTP.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { FORM_FAILED_ERROR, QUEUE_EVENT, QUEUE_STATE, type QueueStateEvent } from '@salvo/shared';
import { parseTicketMark, type FormingState } from '../queuePort.js';
import { beforeSeat, formingEvents, pooledEvent } from '../queueStreams.js';
import { announcement } from './fakeLink.js';
import { FakeStream, seat } from './fakeQueue.js';
import {
  FAILED,
  FILL_OFF,
  HOLD_MS,
  NO_ROOM,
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

const S = QUEUE_STATE;

/** Every stream a test opened, so one check can run over all of them. */
const opened: FakeStream[] = [];

function open(): FakeStream {
  const stream = new FakeStream();
  opened.push(stream);
  return stream;
}

afterEach(() => {
  // Whatever the scenario: the old `status` is never sent, and neither is the
  // search widening that does not exist (amendment 39 d).
  for (const stream of opened.splice(0)) {
    expect(stream.named(QUEUE_EVENT.status)).toEqual([]);
    expect(states(stream).filter((e) => e.state === S.expanding)).toEqual([]);
  }
});

function states(stream: FakeStream): QueueStateEvent[] {
  return stream.named(QUEUE_EVENT.state) as QueueStateEvent[];
}

/** The stream as a list of words: each `state` event's state, any other
 *  event's own name. */
function heard(stream: FakeStream): string[] {
  return stream.events.map((e) => (e.event === QUEUE_EVENT.state ? (e.data as QueueStateEvent).state : e.event));
}

async function join(copy: MetaCopy, name: string): Promise<string> {
  const ticket = await copy.queue.join(captain(name));
  await copy.settle();
  return ticket;
}

/** The hold runs out with every pooled captain seen, and `copy` steps. */
async function holdEnds(w: World, copy: MetaCopy, holdMs = HOLD_MS): Promise<void> {
  w.clock.advance(holdMs);
  await w.queueStore.attend(w.queueStore.pool);
  await stepQueue(copy);
}

type Held = ReturnType<MetaCopy['queueStreams']>;

/** `held` re-reads its streams once (the 1 Hz tick). */
async function tick(held: Held): Promise<void> {
  held.request(false);
  await held.settled();
}

/** `held` hears that something changed. */
async function nudged(held: Held): Promise<void> {
  held.request(true);
  await held.settled();
}

function forming(over: Partial<FormingState> = {}): FormingState {
  return { kind: 'forming', matchId: 'm1', phase: 'found', solo: false, padded: false, ...over };
}

describe('the words, as pure functions', () => {
  const snapshot = { nowMs: 100_000, pooled: 3, armedAtMs: null, finalizing: false };

  it('a pooled captain is SEARCHING: whole seconds since they joined, the humans pooled, the cap', () => {
    expect(pooledEvent(snapshot, 100_000 - 7_900, 16)).toEqual({ state: S.searching, elapsedSeconds: 7, humanCount: 3, maxPlayers: 16 });
    expect(pooledEvent(snapshot, 100_500, 16)).toMatchObject({ elapsedSeconds: 0 }); // never negative
  });

  it('a finalizing pool is FINALIZING_LOBBY, with nothing else in it', () => {
    expect(pooledEvent({ ...snapshot, finalizing: true }, 0, 16)).toEqual({ state: S.finalizing });
  });

  it('a stream that opens onto a ready match is told only where it stands', () => {
    const fresh = new Set<never>();
    expect(formingEvents(fresh, forming())).toEqual([{ state: S.matchFound, matchId: 'm1' }]);
    expect(formingEvents(fresh, forming({ phase: 'waiting', position: 2 }))).toEqual([{ state: S.waitingForServer, queuePosition: 2 }]);
    expect(formingEvents(fresh, forming({ phase: 'waiting' }))).toEqual([{ state: S.waitingForServer }]);
    expect(formingEvents(fresh, forming({ phase: 'asking', padded: true }))).toEqual([{ state: S.allocating }]);
    expect(beforeSeat(fresh, { matchId: 'm1', padded: true })).toEqual([]);
  });

  it('a stream that watched the search is told the steps it missed, in order', () => {
    const searched = new Set([S.searching]);
    expect(formingEvents(searched, forming({ phase: 'asking', padded: true })).map((e) => e.state)).toEqual([
      S.finalizing, S.matchFound, S.allocating,
    ]);
    expect(formingEvents(searched, forming({ phase: 'asking' })).map((e) => e.state)).toEqual([S.matchFound, S.allocating]);
    expect(beforeSeat(searched, { matchId: 'm1', padded: false })).toEqual([{ state: S.matchFound, matchId: 'm1' }, { state: S.allocating }]);
    expect(beforeSeat(new Set([S.searching, S.finalizing, S.matchFound, S.allocating]), { matchId: 'm1', padded: true })).toEqual([]);
  });

  it('a Solo vs AI is never told a search step', () => {
    expect(formingEvents(new Set(), forming({ solo: true }))).toEqual([]);
    expect(formingEvents(new Set(), forming({ solo: true, phase: 'asking' }))).toEqual([{ state: S.allocating }]);
    expect(beforeSeat(new Set([S.waitingForServer]), undefined)).toEqual([{ state: S.allocating }]);
  });
});

describe('SEARCHING', () => {
  it('is pushed at once on attach: the humans pooled and the cap', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    const stream = open();
    await held.attach(await join(a, 'ALPHA'), stream);
    expect(states(stream)).toEqual([{ state: S.searching, elapsedSeconds: 0, humanCount: 1, maxPlayers: a.queue.cfg.cap }]);
  });

  it('a change of the pool on ANOTHER copy is pushed, with the seconds this captain has waited', async () => {
    const w = world();
    const a = metaCopy(w, { fill: FILL_OFF });
    const held = metaCopy(w, { fill: FILL_OFF }).queueStreams();
    await held.start();
    try {
      const stream = open();
      const ticket = await join(a, 'ALPHA');
      await held.attach(ticket, stream);
      w.clock.advance(4_300);
      await tick(held);
      const second = await join(a, 'BRAVO');
      await held.settled();
      expect(states(stream).at(-1)).toMatchObject({ state: S.searching, elapsedSeconds: 4, humanCount: 2 });
      await a.queue.leave(second);
      await held.settled();
      expect(states(stream).map((e) => 'humanCount' in e && e.humanCount)).toEqual([1, 2, 1]);
    } finally {
      await held.stop();
    }
  });

  it('is NOT pushed on a timer: a minute of searching with no pool change is one event', async () => {
    vi.useFakeTimers();
    const w = world();
    const a = metaCopy(w, { fill: FILL_OFF });
    const held = metaCopy(w, { fill: FILL_OFF }).queueStreams();
    try {
      const stream = open();
      const ticket = await a.queue.join(captain('ALPHA'));
      await held.start();
      await held.attach(ticket, stream);
      for (let second = 0; second < 60; second++) {
        w.clock.advance(1000);
        await vi.advanceTimersByTimeAsync(1000);
      }
      await held.settled();
      expect(stream.events).toHaveLength(1);
      expect(stream.comments).toBeGreaterThan(0); // the stream was alive: its heartbeat ran
      expect(w.queueStore.pool).toEqual([ticket]); // and the re-reads kept the captain seen
    } finally {
      await held.stop();
      vi.useRealTimers();
    }
  });

  it('a stream that comes back is told how long the ticket has waited, not zero', async () => {
    const w = world();
    const a = metaCopy(w, { fill: FILL_OFF });
    const held = a.queueStreams();
    const other = metaCopy(w, { fill: FILL_OFF }).queueStreams();
    const ticket = await join(a, 'ALPHA');
    const first = open();
    await held.attach(ticket, first);
    w.clock.advance(5_000);
    first.close();
    const again = open();
    await other.attach(ticket, again);
    expect(states(again)).toEqual([{ state: S.searching, elapsedSeconds: 5, humanCount: 1, maxPlayers: a.queue.cfg.cap }]);
  });
});

describe('the whole wait, in order', () => {
  it('bot fill ON: SEARCHING → FINALIZING_LOBBY → MATCH_FOUND → ALLOCATING_SERVER → seat', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    await held.start();
    try {
      w.former.hold = true;
      const stream = open();
      const ticket = await join(a, 'ALPHA');
      await held.attach(ticket, stream);
      w.clock.advance(HOLD_MS);
      await tick(held);
      await a.queue.step();
      await until(() => w.former.requests.length === 1, 'the ask');
      await held.settled();
      expect(heard(stream)).toEqual([S.searching, S.finalizing, S.matchFound, S.allocating]);
      expect(states(stream)[2]).toEqual({ state: S.matchFound, matchId: w.queueStore.batchOf(ticket) });
      expect(stream.closed).toBe(false);

      w.former.release();
      await a.settle();
      await held.settled();
      expect(heard(stream)).toEqual([S.searching, S.finalizing, S.matchFound, S.allocating, QUEUE_EVENT.seat]);
      expect(stream.named(QUEUE_EVENT.seat)).toEqual([{ seat: seat(0), build: SEAT_BUILD, pv: SEAT_PV }]);
      expect(stream.closed).toBe(true);
      expect(held.size).toBe(0);
    } finally {
      await held.stop();
    }
  });

  it('bot fill ON, a full lobby of humans: nothing is padded, so no FINALIZING_LOBBY', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    const stream = open();
    await held.attach(await join(a, 'C0'), stream);
    for (let i = 1; i < a.queue.cfg.cap; i++) await join(a, `C${i}`);
    await stepQueue(a);
    await nudged(held);
    expect(heard(stream)).toEqual([S.searching, S.matchFound, S.allocating, QUEUE_EVENT.seat]);
  });

  it('bot fill OFF: SEARCHING → MATCH_FOUND → ALLOCATING_SERVER → seat, and never FINALIZING_LOBBY', async () => {
    const w = world();
    const a = metaCopy(w, { fill: FILL_OFF });
    const held = metaCopy(w, { fill: FILL_OFF }).queueStreams();
    await held.start();
    try {
      w.former.hold = true;
      const stream = open();
      await held.attach(await join(a, 'C0'), stream);
      for (let i = 1; i < FILL_OFF.armMinimum; i++) await join(a, `C${i}`);
      await held.settled();
      w.clock.advance(FILL_OFF.queueTimerMs);
      await w.queueStore.attend(w.queueStore.pool);
      await tick(held);
      await a.queue.step();
      await until(() => w.former.requests.length === 1, 'the ask');
      await held.settled();
      w.former.release();
      await a.settle();
      await held.settled();
      expect(heard(stream).filter((word) => word !== S.searching)).toEqual([S.matchFound, S.allocating, QUEUE_EVENT.seat]);
      expect(heard(stream)[0]).toBe(S.searching);
      expect(w.former.requests[0].botFill).toBe(false);
    } finally {
      await held.stop();
    }
  });

  it('a stream whose reads land late still hears every step: one read after the seat says them all', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams(); // never started: it hears no nudge
    const stream = open();
    await held.attach(await join(a, 'ALPHA'), stream);
    await holdEnds(w, a); // finalized, taken, asked for and seated before this copy reads again
    await tick(held);
    expect(heard(stream)).toEqual([S.searching, S.finalizing, S.matchFound, S.allocating, QUEUE_EVENT.seat]);
  });

  it('no room: … MATCH_FOUND → WAITING_FOR_SERVER (its place in line) → ALLOCATING_SERVER → seat', async () => {
    const w = world();
    w.servers = []; // no room anywhere: the match is held
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    const stream = open();
    await held.attach(await join(a, 'ALPHA'), stream);
    await holdEnds(w, a);
    await nudged(held);
    expect(heard(stream)).toEqual([S.searching, S.finalizing, S.matchFound, S.waitingForServer]);
    expect(states(stream).at(-1)).toEqual({ state: S.waitingForServer, queuePosition: 1 });
    for (let t = 0; t < 5; t++) {
      w.clock.advance(1000);
      await stepLine(a); // still no room
      await tick(held);
    }
    expect(heard(stream)).toHaveLength(4); // waiting is said once, not once a second
    expect(stream.closed).toBe(false);

    w.servers = [announcement()];
    w.former.hold = true;
    await a.line.step();
    await until(() => w.former.requests.length === 1, 'the ask');
    await nudged(held);
    expect(heard(stream).at(-1)).toBe(S.allocating);
    w.former.release();
    await a.settle();
    await nudged(held);
    expect(heard(stream)).toEqual([S.searching, S.finalizing, S.matchFound, S.waitingForServer, S.allocating, QUEUE_EVENT.seat]);
    expect(stream.named(QUEUE_EVENT.failed)).toEqual([]);
  });

  it('a server that announced room and had none: ALLOCATING_SERVER → WAITING_FOR_SERVER → ALLOCATING_SERVER → seat', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    await held.start();
    try {
      w.former.answer = () => NO_ROOM;
      w.former.hold = true;
      const stream = open();
      await held.attach(await join(a, 'ALPHA'), stream);
      w.clock.advance(HOLD_MS);
      await tick(held);
      await a.queue.step();
      await until(() => w.former.requests.length === 1, 'the ask');
      await held.settled();
      w.former.hold = false;
      w.former.release(); // no room after all: the match is held again
      await a.settle();
      await held.settled();
      w.former.answer = seated;
      await stepLine(a);
      await held.settled();
      const after = heard(stream).slice(heard(stream).indexOf(S.matchFound));
      expect(after.slice(0, 3)).toEqual([S.matchFound, S.allocating, S.waitingForServer]);
      expect(after.at(-1)).toBe(QUEUE_EVENT.seat);
      expect(after.at(-2)).toBe(S.allocating);
    } finally {
      await held.stop();
    }
  });

  it('a place in line moves up when the match ahead is gone', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const held = a.queueStreams();
    const ahead = await a.queue.solo(captain('SOLO'));
    await a.settle();
    const stream = open();
    await held.attach(await join(a, 'ALPHA'), stream);
    w.clock.advance(HOLD_MS);
    await w.queueStore.attend([...w.queueStore.pool, ahead]);
    await stepQueue(a);
    await nudged(held);
    expect(states(stream).at(-1)).toEqual({ state: S.waitingForServer, queuePosition: 2 });
    expect(await a.queue.leave(ahead)).toBe('left');
    await a.settle();
    await tick(held);
    expect(states(stream).at(-1)).toEqual({ state: S.waitingForServer, queuePosition: 1 });
  });

  it('the next cohort’s count is never pushed to a captain whose match is found', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    await held.start();
    try {
      const stream = open();
      await held.attach(await join(a, 'ALPHA'), stream);
      await holdEnds(w, a);
      await nudged(held);
      const told = stream.events.length;
      await join(a, 'NEXT');
      await join(a, 'AFTER');
      await held.settled();
      await tick(held);
      expect(stream.events).toHaveLength(told);
    } finally {
      await held.stop();
    }
  });
});

describe('Solo vs AI', () => {
  it('ALLOCATING_SERVER → seat', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    w.former.hold = true;
    const ticket = await a.queue.solo(captain('SOLO'));
    await until(() => w.former.requests.length === 1, 'the ask');
    const stream = open();
    await held.attach(ticket, stream);
    expect(heard(stream)).toEqual([S.allocating]);
    w.former.release();
    await a.settle();
    await nudged(held);
    expect(heard(stream)).toEqual([S.allocating, QUEUE_EVENT.seat]);
    expect(stream.closed).toBe(true);
  });

  it('no room: WAITING_FOR_SERVER → ALLOCATING_SERVER → seat', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const held = a.queueStreams();
    const ticket = await a.queue.solo(captain('SOLO'));
    await a.settle();
    const stream = open();
    await held.attach(ticket, stream);
    await tick(held);
    expect(states(stream)).toEqual([{ state: S.waitingForServer, queuePosition: 1 }]);
    w.servers = [announcement()];
    await stepLine(a);
    await tick(held);
    expect(heard(stream)).toEqual([S.waitingForServer, S.allocating, QUEUE_EVENT.seat]);
  });

  it('a seat that was there before the stream opened is the only thing said', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = a.queueStreams();
    const ticket = await a.queue.solo(captain('SOLO'));
    await a.settle();
    const stream = open();
    await held.attach(ticket, stream);
    expect(heard(stream)).toEqual([QUEUE_EVENT.seat]);
  });
});

describe('a stream that opens late is told the ticket’s CURRENT state at once — on any copy', () => {
  /** One captain joined on `a`, their first stream closed after it heard SEARCHING. */
  async function searched(w: World, a: MetaCopy): Promise<string> {
    const ticket = await join(a, 'ALPHA');
    const first = open();
    await a.queueStreams().attach(ticket, first);
    first.close();
    return ticket;
  }

  async function reattached(w: World, ticket: string): Promise<FakeStream> {
    const stream = open();
    await metaCopy(w).queueStreams().attach(ticket, stream);
    return stream;
  }

  it('FINALIZING_LOBBY', async () => {
    const w = world();
    const a = metaCopy(w);
    const ticket = await searched(w, a);
    w.clock.advance(HOLD_MS);
    await w.queueStore.attend([ticket]);
    vi.spyOn(a.queue, 'kick').mockImplementationOnce(() => undefined); // the step that takes the cohort has not run yet
    await a.queue.step();
    expect(states(await reattached(w, ticket))).toEqual([{ state: S.finalizing }]);
  });

  it('MATCH_FOUND', async () => {
    const w = world();
    const a = metaCopy(w);
    const ticket = await searched(w, a);
    w.line.down = true; // the line has not looked at the match yet
    await holdEnds(w, a);
    expect(states(await reattached(w, ticket))).toEqual([{ state: S.matchFound, matchId: w.queueStore.batchOf(ticket) }]);
  });

  it('WAITING_FOR_SERVER', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const ticket = await searched(w, a);
    await holdEnds(w, a);
    expect(states(await reattached(w, ticket))).toEqual([{ state: S.waitingForServer, queuePosition: 1 }]);
  });

  it('ALLOCATING_SERVER', async () => {
    const w = world();
    const a = metaCopy(w);
    const ticket = await searched(w, a);
    w.former.hold = true;
    w.clock.advance(HOLD_MS);
    await w.queueStore.attend([ticket]);
    await a.queue.step();
    await until(() => w.former.requests.length === 1, 'the ask');
    expect(states(await reattached(w, ticket))).toEqual([{ state: S.allocating }]);
    w.former.release();
    await a.settle();
  });

  it('the seat', async () => {
    const w = world();
    const a = metaCopy(w);
    const ticket = await searched(w, a);
    await holdEnds(w, a);
    const stream = await reattached(w, ticket);
    expect(heard(stream)).toEqual([QUEUE_EVENT.seat]);
    expect(stream.closed).toBe(true);
  });
});

describe('the end of the wait', () => {
  it('the seat names the build and protocol version of the game server that seated it (13.5 R2)', async () => {
    const w = world();
    w.former.answer = (request) => ({ ...seated(request), build: 'feed123', pv: 7 });
    const a = metaCopy(w);
    const held = a.queueStreams();
    const ticket = await a.queue.solo(captain('SOLO'));
    const stream = open();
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

  it('a queue seat’s event is the seat, the build and the pv — nothing about the match it came from', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = a.queueStreams();
    const stream = open();
    await held.attach(await join(a, 'ALPHA'), stream);
    await holdEnds(w, a);
    await tick(held);
    expect(stream.named(QUEUE_EVENT.seat)).toEqual([{ seat: seat(0), build: SEAT_BUILD, pv: SEAT_PV }]);
  });

  it('a real failure reaches the stream as `failed` with the old door’s sentence', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = a.queueStreams();
    w.former.answer = () => FAILED;
    const stream = open();
    await held.attach(await join(a, 'ALPHA'), stream);
    await holdEnds(w, a);
    await nudged(held);
    expect(stream.named(QUEUE_EVENT.failed)).toEqual([{ error: FORM_FAILED_ERROR }]);
    expect(heard(stream).at(-1)).toBe(QUEUE_EVENT.failed);
    expect(stream.closed).toBe(true);
  });

  it('a leave POSTed to another copy ends the stream with `gone`', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    await held.start();
    try {
      const ticket = await join(a, 'ALPHA');
      const stream = open();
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
      const stream = open();
      await held.attach(ticket, stream);
      w.push.lossy = true;
      w.clock.advance(HOLD_MS);
      await nudged(held);
      await stepQueue(a);
      await held.settled();
      expect(stream.named(QUEUE_EVENT.seat)).toHaveLength(0);
      await tick(held); // the holding copy's next 1 Hz read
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
    const first = open();
    const second = open();
    await held.attach(ticket, first);
    await held.attach(ticket, second);
    expect(first.closed).toBe(true);
    expect(second.closed).toBe(false);
    expect(held.size).toBe(1);
    expect(heard(second)).toEqual([S.searching]);
  });

  it('keeps every stream warm with a heartbeat and ends them all on stop', async () => {
    const w = world();
    const a = metaCopy(w);
    const held = a.queueStreams({ tickMs: 5, heartbeatMs: 5 });
    await held.start();
    const stream = open();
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
    const stream = open();
    await held.attach(await join(a, 'ALPHA'), stream);
    w.queueStore.down = true;
    await nudged(held);
    expect(stream.closed).toBe(false);
    expect(heard(stream)).toEqual([S.searching]);
    w.queueStore.down = false;
    await holdEnds(w, a);
    await nudged(held);
    expect(stream.named(QUEUE_EVENT.seat)).toHaveLength(1);
  });
});
