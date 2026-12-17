// A STARTED LOBBY (Story 13.3, AC 9; epic-13 amendment 15 c): it is a ready
// match — held and in the line from the step that started it — and waits there
// for a game server with room. While it waits its roster is frozen, it lives
// only as long as a member's stream is open, and nobody is told it failed. Then
// its outcomes: every member their own seat and a lingering code, or — a real
// failure — `failed` and the lobby ends at once. Over the in-memory stand-ins
// (harness.ts): no Redis, no real wait. (Its place in line relative to the
// queue's matches is line.test.ts.)

import { describe, expect, it } from 'vitest';
import { CONFIG, FORM_FAILED_ERROR, LOBBY_EVENT, LOBBY_REFUSAL, type LobbyStateEvent } from '@salvo/shared';
import { botFieldsOf, seatedCaptains } from '../lobbyForming.js';
import type { LobbyRecord } from '../lobbyPort.js';
import { lineMember } from '../linePort.js';
import { LOBBY_TIMING } from '../lobbyService.js';
import type { LobbyStreams } from '../lobbyStreams.js';
import { announcement } from './fakeLink.js';
import { FakeStream, seat } from './fakeQueue.js';
import {
  FAILED,
  NO_ROOM,
  SEAT_BUILD,
  SEAT_PV,
  ScriptedFormer,
  captain,
  metaCopy,
  seated,
  stepLine,
  stepLobbies,
  until,
  world,
  type World,
} from './harness.js';
import { countedDown, lobbyOf, lobbyTicket, recordOf, runOut, startedLobby } from './lobbyHarness.js';

const GRACE = LOBBY_TIMING.presenceGraceMs;
const HELD_TTL = LOBBY_TIMING.markTtlMs;

/** A world with no room on any game server. */
function fullWorld(): World {
  const w = world();
  w.servers = [];
  return w;
}

function room(w: World): void {
  w.servers = [announcement()];
}

/** Let published nudges land and the streams they wake finish pushing. */
async function pushed(...streams: LobbyStreams[]): Promise<void> {
  await new Promise((r) => setImmediate(r));
  for (const s of streams) await s.settled();
}

function states(stream: FakeStream): LobbyStateEvent[] {
  return stream.named(LOBBY_EVENT.state) as LobbyStateEvent[];
}

describe('a started lobby with no room', () => {
  it('stays started and in line: nothing is asked, nobody fails, and its members are shown `started`', async () => {
    const w = fullWorld();
    const [a, b] = [metaCopy(w), metaCopy(w)];
    const streams = b.lobbyStreams();
    const made = await lobbyOf(w, a, 2);
    const [hostStream, guestStream] = [new FakeStream(), new FakeStream()];
    await streams.attach(made.members[0].ticket, hostStream);
    await streams.attach(made.members[1].ticket, guestStream);
    await a.lobbies.startNow(made.members[0].ticket);
    await runOut(w, made.members);
    await stepLobbies(a);

    expect(recordOf(w, made.members[0].ticket).phase).toBe('started');
    expect(w.lobbyStore.held.has(made.lobbyId)).toBe(true);
    expect(w.line.order()).toEqual([lineMember('l', made.lobbyId)]);
    // A whole minute of waiting, the streams re-reading once a second.
    for (let second = 0; second < 60; second++) {
      w.clock.advance(1000);
      streams.request();
      await streams.settled();
      if (second % 10 === 0) await stepLine(second % 20 === 0 ? a : b);
    }
    expect(w.former.requests).toHaveLength(0);
    for (const stream of [hostStream, guestStream]) {
      expect(states(stream).at(-1)?.phase).toBe('started');
      expect(stream.named(LOBBY_EVENT.failed)).toEqual([]);
      expect(stream.named(LOBBY_EVENT.seat)).toEqual([]);
      expect(stream.closed).toBe(false);
    }
    // A member who reconnects is shown the same thing.
    const again = new FakeStream();
    expect(await streams.lookup(made.members[1].ticket)).toBe(true);
    await a.lobbyStreams().attach(made.members[1].ticket, again);
    expect(states(again).map((s) => s.phase)).toEqual(['started']);
  });

  it('is seated when a server opens: every member their own seat, on whichever copy steps the line', async () => {
    const w = fullWorld();
    const [a, b] = [metaCopy(w), metaCopy(w)];
    const streams = a.lobbyStreams();
    const made = await startedLobby(w, a);
    const [hostStream, guestStream] = [new FakeStream(), new FakeStream()];
    await streams.attach(made.members[0].ticket, hostStream);
    await streams.attach(made.members[1].ticket, guestStream);

    room(w);
    await stepLine(b);
    streams.request();
    await streams.settled();
    expect(w.former.requests).toHaveLength(1);
    expect(hostStream.named(LOBBY_EVENT.seat)).toEqual([{ seat: seat(0), build: SEAT_BUILD, pv: SEAT_PV }]);
    expect(guestStream.named(LOBBY_EVENT.seat)).toEqual([{ seat: seat(1), build: SEAT_BUILD, pv: SEAT_PV }]);
    expect(hostStream.closed && guestStream.closed).toBe(true);
    expect(w.line.order()).toEqual([]);
  });

  it('keeps its code while it waits: a late join is told the match started', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const made = await startedLobby(w, a);
    expect(await a.lobbies.join(made.code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.started });
  });
});

describe('the frozen roster', () => {
  it('a leave once the lobby has started changes nothing, and the match asked for is the whole roster', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const made = await startedLobby(w, a, 3);
    const before = JSON.stringify(recordOf(w, made.members[0].ticket));
    expect(await a.lobbies.leave(made.members[1].ticket)).toBe(false);
    expect(await a.lobbies.ready(made.members[1].ticket, false)).toBe(false);
    expect(await a.lobbies.fillBots(made.members[0].ticket, 'hard')).toBe(false);
    expect(await a.lobbies.remove(made.members[0].ticket, made.members[1].you)).toBe(false);
    expect(JSON.stringify(recordOf(w, made.members[0].ticket))).toBe(before);
    expect(await lobbyTicket(w, made.members[1].ticket)).toBe('forming');

    room(w);
    await stepLine(a);
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual(['HOST', 'CAP-1', 'CAP-2']);
    for (const m of made.members) expect(await lobbyTicket(w, m.ticket)).toBe('seat');
  });

  it('is the policy’s captains in join order, each with the seat record that carries their ticket', async () => {
    const w = world();
    const made = await lobbyOf(w, metaCopy(w), 3);
    const seatedOnes = seatedCaptains(recordOf(w, made.members[0].ticket));
    expect(seatedOnes.map((s) => s.ticket)).toEqual(made.members.map((m) => m.ticket));
    expect(seatedOnes.map((s) => s.id)).toEqual(made.members.map((m) => m.you));
  });

  it('a member is never dropped or let out while a server is being asked', async () => {
    const w = world();
    w.former.hold = true;
    // A forming deadline well past the grace, so only presence could drop them.
    const copy = metaCopy(w, { lobbyTiming: { formDeadlineMs: GRACE * 3, markTtlMs: GRACE * 4 } });
    const { members } = await countedDown(w, copy);
    await copy.lobbies.step();
    await until(() => w.former.requests.length === 1, 'the ask');
    w.clock.advance(GRACE); // no stream open for anyone
    expect(await copy.lobbies.step()).toBe(true);
    expect(await copy.lobbies.leave(members[1].ticket)).toBe(false);
    expect(await copy.lobbies.ready(members[1].ticket, false)).toBe(false); // frozen for the match
    w.former.release();
    await copy.settle();
    const stream = new FakeStream();
    await copy.lobbyStreams().attach(members[1].ticket, stream);
    expect(stream.named(LOBBY_EVENT.seat)).toEqual([{ seat: seat(1), build: SEAT_BUILD, pv: SEAT_PV }]);
  });
});

describe('a held lobby lives while a member watches', () => {
  it('nobody watching for the held life: it expires, its code is free, and no match is ever made for it', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const made = await startedLobby(w, a);
    w.clock.advance(HELD_TTL - 1);
    expect(w.lobbyStore.recordOf(made.lobbyId)?.phase).toBe('started');
    w.clock.advance(1);
    expect(w.lobbyStore.recordOf(made.lobbyId)).toBeUndefined();
    expect(w.lobbyStore.holderOf(made.code)).toBeUndefined();
    for (const m of made.members) expect(await lobbyTicket(w, m.ticket)).toBe('gone');

    room(w);
    await stepLine(a);
    expect(w.former.requests).toHaveLength(0);
    expect(w.line.order()).toEqual([]); // and its place in line is cleaned
    expect(await a.lobbies.join(made.code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.none });
  });

  it('one member’s open stream, re-read once a second, keeps it alive far longer — and it is seated', async () => {
    const w = fullWorld();
    const [a, b] = [metaCopy(w), metaCopy(w)];
    const streams = b.lobbyStreams();
    const made = await startedLobby(w, a);
    const stream = new FakeStream();
    await streams.attach(made.members[1].ticket, stream); // one member, on the other copy
    for (let waited = 0; waited < HELD_TTL * 3; waited += 1000) {
      w.clock.advance(1000);
      streams.request();
      await streams.settled();
    }
    expect(w.lobbyStore.recordOf(made.lobbyId)?.phase).toBe('started');
    expect(w.lobbyStore.holderOf(made.code)).toBe(made.lobbyId);
    // The member with NO stream open is still in the match: the roster is frozen.
    expect(await lobbyTicket(w, made.members[0].ticket)).toBe('forming');

    room(w);
    await stepLine(a);
    for (const m of made.members) expect(await lobbyTicket(w, m.ticket)).toBe('seat');
  });

  it('the life runs from the last read: the stream closing starts it over, not short', async () => {
    const w = fullWorld();
    const a = metaCopy(w);
    const streams = a.lobbyStreams();
    const made = await startedLobby(w, a);
    const stream = new FakeStream();
    await streams.attach(made.members[0].ticket, stream);
    w.clock.advance(HELD_TTL - 1);
    stream.close(); // the connection drops: one last read
    await new Promise((r) => setImmediate(r));
    w.clock.advance(HELD_TTL - 1);
    expect(w.lobbyStore.recordOf(made.lobbyId)?.phase).toBe('started');
    w.clock.advance(1);
    expect(w.lobbyStore.recordOf(made.lobbyId)).toBeUndefined();
  });

  it('an ask that found no room leaves it held with a whole new life', async () => {
    const w = world();
    const a = metaCopy(w);
    w.former.answer = () => NO_ROOM;
    w.former.hold = true;
    const made = await countedDown(w, a);
    await a.lobbies.step(); // started and asked for
    await until(() => w.former.requests.length === 1, 'the ask');
    w.clock.advance(LOBBY_TIMING.formDeadlineMs - 1); // the answer is slow
    w.former.release(); // ...and it is "no room"
    await a.settle();
    expect(w.lobbyStore.held.has(made.lobbyId)).toBe(true);
    expect(w.line.order()).toEqual([lineMember('l', made.lobbyId)]);
    for (const m of made.members) expect(await lobbyTicket(w, m.ticket)).toBe('forming');
    w.clock.advance(HELD_TTL - 1);
    expect(w.lobbyStore.recordOf(made.lobbyId)?.phase).toBe('started');
    w.clock.advance(1);
    expect(w.lobbyStore.recordOf(made.lobbyId)).toBeUndefined();
  });
});

describe('forming and its outcomes', () => {
  it('every member is pushed their own seat, whichever copy holds their stream', async () => {
    const w = world();
    const [a, b] = [metaCopy(w), metaCopy(w)];
    const [onA, onB] = [a.lobbyStreams(), b.lobbyStreams()];
    await Promise.all([onA.start(), onB.start()]);
    const { members } = await lobbyOf(w, a, 2);
    const [hostStream, guestStream] = [new FakeStream(), new FakeStream()];
    await onB.attach(members[0].ticket, hostStream);
    await onA.attach(members[1].ticket, guestStream);
    await a.lobbies.startNow(members[0].ticket);
    await runOut(w, members);
    await stepLobbies(b);
    await pushed(onA, onB);
    expect(hostStream.named(LOBBY_EVENT.seat)).toEqual([{ seat: seat(0), build: SEAT_BUILD, pv: SEAT_PV }]);
    expect(guestStream.named(LOBBY_EVENT.seat)).toEqual([{ seat: seat(1), build: SEAT_BUILD, pv: SEAT_PV }]);
    expect(hostStream.closed && guestStream.closed).toBe(true);
    await Promise.all([onA.stop(), onB.stop()]);
  });

  it('a seat formed while a member’s stream was closed is there when they come back, on any copy', async () => {
    const w = world();
    const [a, b] = [metaCopy(w), metaCopy(w)];
    const { members } = await startedLobby(w, a);
    const late = new FakeStream();
    await b.lobbyStreams().attach(members[1].ticket, late);
    expect(late.named(LOBBY_EVENT.seat)).toEqual([{ seat: seat(1), build: SEAT_BUILD, pv: SEAT_PV }]);
    expect(late.closed).toBe(true);
    // ...until the seat's own life is over.
    w.clock.advance(LOBBY_TIMING.outcomeTtlMs);
    const tooLate = new FakeStream();
    await b.lobbyStreams().attach(members[0].ticket, tooLate);
    expect(tooLate.named(LOBBY_EVENT.gone)).toHaveLength(1);
    expect(await b.lobbies.leave(members[0].ticket)).toBe(false);
  });

  it('a seated lobby keeps its code for the linger — a late join is told the match started — and then is gone', async () => {
    const w = world();
    const copy = metaCopy(w);
    const { code } = await startedLobby(w, copy);
    expect(w.former.requests).toHaveLength(1);
    expect(await copy.lobbies.join(code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.started });
    w.clock.advance(CONFIG.lobby.startedLingerMs - 1);
    expect(await copy.lobbies.join(code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.started });
    w.clock.advance(1);
    expect(await copy.lobbies.join(code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.none });
  });

  it('a real failure reaches every member as `failed`, and the lobby ends at once: its code is released', async () => {
    const w = world();
    w.former.answer = () => FAILED;
    const copy = metaCopy(w);
    const { code, lobbyId, members } = await startedLobby(w, copy);
    for (const m of members) {
      const stream = new FakeStream();
      await copy.lobbyStreams().attach(m.ticket, stream);
      expect(stream.named(LOBBY_EVENT.failed)).toEqual([{ error: FORM_FAILED_ERROR }]);
      expect(stream.closed).toBe(true);
    }
    expect(w.lobbyStore.holderOf(code)).toBeUndefined();
    expect(w.lobbyStore.recordOf(lobbyId)).toBeUndefined();
    expect(w.line.order()).toEqual([]);
    expect(await copy.lobbies.join(code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.none });
  });

  it('every seat names the build and protocol version of the game server that seated it (13.5 R2)', async () => {
    const w = world();
    w.former.answer = (request) => ({ ...seated(request), build: 'feed123', pv: 7 });
    const copy = metaCopy(w);
    const { members } = await startedLobby(w, copy);
    const streams = [new FakeStream(), new FakeStream()];
    for (const [i, stream] of streams.entries()) await copy.lobbyStreams().attach(members[i].ticket, stream);
    expect(streams.map((s) => s.named(LOBBY_EVENT.seat))).toEqual([
      [{ seat: seat(0), build: 'feed123', pv: 7 }],
      [{ seat: seat(1), build: 'feed123', pv: 7 }],
    ]);
  });

  it('one refused seat fails that captain alone', async () => {
    const w = world();
    w.former.answer = (request) => ({
      ok: true, serverId: 'gs1', address: 'game-1.test:2567', build: SEAT_BUILD, pv: SEAT_PV, roomId: 'room-1',
      seats: request.captains.map((_c, i) => (i === 0 ? null : seat(i))),
    });
    const copy = metaCopy(w);
    const { members } = await startedLobby(w, copy);
    const [refused, seatedOne] = [new FakeStream(), new FakeStream()];
    await copy.lobbyStreams().attach(members[0].ticket, refused);
    await copy.lobbyStreams().attach(members[1].ticket, seatedOne);
    expect(refused.named(LOBBY_EVENT.failed)).toHaveLength(1);
    expect(seatedOne.named(LOBBY_EVENT.seat)).toEqual([{ seat: seat(1), build: SEAT_BUILD, pv: SEAT_PV }]);
  });

  it('a copy that dies mid-ask strands nobody: at the deadline another copy fails the lobby, and the streams say so', async () => {
    const w = world();
    const dying = new ScriptedFormer();
    dying.hold = true; // never answers
    const a = metaCopy(w, { former: dying });
    const b = metaCopy(w);
    const { code, members } = await countedDown(w, a);
    await a.lobbies.step();
    await until(() => dying.requests.length === 1, 'the ask');
    w.clock.advance(LOBBY_TIMING.formDeadlineMs - 1);
    await stepLobbies(b);
    const waiting = new FakeStream();
    const streams = b.lobbyStreams();
    await streams.attach(members[0].ticket, waiting);
    expect(waiting.named(LOBBY_EVENT.failed)).toHaveLength(0);
    w.clock.advance(1);
    await stepLobbies(b);
    streams.request();
    await streams.settled();
    expect(waiting.named(LOBBY_EVENT.failed)).toEqual([{ error: FORM_FAILED_ERROR }]);
    expect(await b.lobbies.join(code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.none });
    // The dead copy's answer, arriving after all, changes nothing.
    dying.release();
    await a.settle();
    const other = new FakeStream();
    await b.lobbyStreams().attach(members[1].ticket, other);
    expect(other.named(LOBBY_EVENT.failed)).toHaveLength(1);
    expect(other.named(LOBBY_EVENT.seat)).toHaveLength(0);
  });
});

describe('the bot fields a started lobby asks for (rolling-deploy safe)', () => {
  const record = (policy: Partial<LobbyRecord['policy']>): LobbyRecord => ({
    id: 'L', code: 'ABCDEF', phase: 'started', seedText: '', joins: 1, seats: [],
    policy: { hostId: 'h', countdownEndT: 0, forced: false, seq: 1, captains: [], ...policy },
  });

  it('a lobby with bots asks for bot fill AND lists their tiers in berth order', () => {
    const bots = [{ id: 'bot.2', slot: 7, tier: 'hard' as const }, { id: 'bot.1', slot: 2, tier: 'easy' as const }];
    expect(botFieldsOf(record({ bots, botSeq: 2 }))).toEqual({ botFill: true, botTiers: ['easy', 'hard'] });
  });

  it('a lobby with no bots asks for none', () => {
    expect(botFieldsOf(record({ bots: [], botSeq: 0 }))).toEqual({ botFill: false });
  });

  it('a lobby stored before the list that started on the old Bot-fill switch still asks for bot fill, with no list', () => {
    expect(botFieldsOf(record({ botFill: true }))).toEqual({ botFill: true });
    expect(botFieldsOf(record({ botFill: false }))).toEqual({ botFill: false });
  });
});
