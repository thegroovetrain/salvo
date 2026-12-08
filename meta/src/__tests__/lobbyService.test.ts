// Private lobbies in the Meta API (Story 13.3, AC 6 / AC 9): the code's
// reservation, the compare-and-set actions, host rules, presence and its
// grace, the once-only start, forming and its outcomes, and the open streams.
// Everything runs over the in-memory stand-ins (fakeLobby.ts / fakeQueue.ts)
// with a clock the test moves by hand: no Redis, no HTTP, no real wait. Two
// LobbyService objects over ONE store are two Meta API copies.

import { describe, expect, it, vi } from 'vitest';
import {
  CONFIG,
  DEFAULT_CLASS_ID,
  DEFAULT_HORN_ID,
  DEFAULT_SHIFT,
  FORM_FAILED_ERROR,
  LOBBY_EVENT,
  LOBBY_REFUSAL,
  SHIFT_IDS,
  type HostCaptain,
  type LobbyStateEvent,
} from '@salvo/shared';
import type { FormRequest, FormResult } from '../formMatch.js';
import type { LobbyRecord } from '../lobbyPort.js';
import { LOBBY_TIMING, LobbyService, type LobbyJoinResult } from '../lobbyService.js';
import { LobbyStreams } from '../lobbyStreams.js';
import type { Former } from '../play.js';
import { memoryLog } from './fakeLink.js';
import { FakeLobbyStore } from './fakeLobby.js';
import { FakeClock, FakePush, FakeStream, seat } from './fakeQueue.js';

const CAP = CONFIG.map.playerCap;
const COUNT = CONFIG.lobby.countdownMs;
const GRACE = LOBBY_TIMING.presenceGraceMs;
const TTL = LOBBY_TIMING.recordTtlMs;

function captain(name?: string): HostCaptain {
  return { name, cls: DEFAULT_CLASS_ID, horn: DEFAULT_HORN_ID, shift: DEFAULT_SHIFT };
}

/** A game server, scripted: it seats everyone, fails, or holds its answer back
 *  until the test lets it go. */
class ScriptedFormer implements Former {
  readonly requests: FormRequest[] = [];
  answer: (request: FormRequest) => FormResult = (request) => ({
    ok: true, serverId: 'gs1', address: 'game-1.test:2567', roomId: 'room-1',
    seats: request.captains.map((_c, i) => seat(i)),
  });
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

/** The same draws every time it is built: two copies given one each mint the
 *  same first code. */
function sameDraws(): () => number {
  let x = 7;
  return () => ((x = (x * 9301 + 49297) % 233280) / 233280);
}

interface World {
  clock: FakeClock;
  store: FakeLobbyStore;
  push: FakePush;
  former: ScriptedFormer;
  /** The seed texts the resolver was asked for. */
  seedAsks: string[];
  resolveSeed: (text: string) => number | null;
  /** Another Meta API copy over the same Redis. */
  copy(rng?: () => number): LobbyService;
  streams(): LobbyStreams;
}

function world(): World {
  const clock = new FakeClock();
  const store = new FakeLobbyStore(clock);
  const push = new FakePush(clock);
  const former = new ScriptedFormer();
  const log = memoryLog();
  const w: World = {
    clock, store, push, former,
    seedAsks: [],
    resolveSeed: (text) => (text === '' ? null : 4242),
    copy: (rng) =>
      new LobbyService({
        store, push, former, log, rng,
        resolveSeed: (text) => {
          w.seedAsks.push(text);
          return w.resolveSeed(text);
        },
      }),
    streams: () => new LobbyStreams({ store, push, log, recordTtlMs: TTL }),
  };
  return w;
}

function recordOf(w: World, ticket: string): LobbyRecord {
  const record = w.store.recordOf(w.store.lobbyOf(ticket) ?? '');
  if (record === undefined) throw new Error('the ticket is aboard no lobby');
  return record;
}

async function boarded(joining: Promise<LobbyJoinResult>): Promise<{ ticket: string; you: string }> {
  const joined = await joining;
  if (!joined.ok) throw new Error(`the join was refused: ${joined.refusal}`);
  return joined;
}

/** A lobby with a host and `n - 1` more captains aboard, in join order. */
async function lobbyOf(w: World, service: LobbyService, n: number): Promise<{ code: string; members: Array<{ ticket: string; you: string }> }> {
  const host = await service.create(captain('HOST'));
  const code = recordOf(w, host.ticket).code;
  const members = [host];
  for (let i = 1; i < n; i++) members.push(await boarded(service.join(code, captain(`CAP-${i}`))));
  return { code, members };
}

async function step(service: LobbyService): Promise<boolean> {
  const stepped = await service.step();
  await service.idle();
  return stepped;
}

/** Let published nudges land and the streams they wake finish pushing. */
async function pushed(...streams: LobbyStreams[]): Promise<void> {
  await new Promise((r) => setImmediate(r));
  for (const s of streams) await s.settled();
}

function lastState(stream: FakeStream): LobbyStateEvent {
  const states = stream.named(LOBBY_EVENT.state) as LobbyStateEvent[];
  const last = states.at(-1);
  if (last === undefined) throw new Error('no state was pushed');
  return last;
}

/** Every captain's stream "open": a read that vouches for them, as a copy's
 *  once-a-second re-read does. */
async function vouch(w: World, ...tickets: string[]): Promise<void> {
  await w.store.attend(tickets, TTL);
}

type Member = { ticket: string; you: string };

/** The countdown runs out, every member's stream open the whole time. */
async function runOut(w: World, members: Member[]): Promise<void> {
  w.clock.advance(COUNT);
  await vouch(w, ...members.map((m) => m.ticket));
}

describe('the join code', () => {
  it('is unique across copies: two creates that draw the same code hold different ones', async () => {
    const w = world();
    const a = await w.copy(sameDraws()).create(captain('A'));
    const b = await w.copy(sameDraws()).create(captain('B'));
    const [codeA, codeB] = [recordOf(w, a.ticket).code, recordOf(w, b.ticket).code];
    expect(codeB).not.toBe(codeA);
    expect(w.store.holderOf(codeA)).toBe(w.store.lobbyOf(a.ticket));
    expect(w.store.holderOf(codeB)).toBe(w.store.lobbyOf(b.ticket));
  });

  it('is released when the lobby ends, and can be minted again', async () => {
    const w = world();
    const first = await w.copy(sameDraws()).create(captain('A'));
    const code = recordOf(w, first.ticket).code;
    expect(await w.copy().leave(first.ticket)).toBe(true);
    expect(w.store.holderOf(code)).toBeUndefined();
    expect(await w.copy().join(code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.none });
    const second = await w.copy(sameDraws()).create(captain('B'));
    expect(recordOf(w, second.ticket).code).toBe(code);
  });

  it('frees itself when everything that could release it is gone', async () => {
    const w = world();
    const host = await w.copy().create(captain('A'));
    const code = recordOf(w, host.ticket).code;
    w.clock.advance(TTL - 1);
    expect(w.store.holderOf(code)).toBeDefined();
    w.clock.advance(1);
    expect(w.store.holderOf(code)).toBeUndefined();
  });

  it('is kept for as long as a stream vouches for a captain aboard', async () => {
    const w = world();
    const host = await w.copy().create(captain('A'));
    const code = recordOf(w, host.ticket).code;
    for (let i = 0; i < 3; i++) {
      w.clock.advance(TTL - 1);
      await vouch(w, host.ticket);
    }
    expect(w.store.holderOf(code)).toBe(w.store.lobbyOf(host.ticket));
  });

  it('is read as typed: any case, spaces around it; anything else names no lobby', async () => {
    const w = world();
    const service = w.copy();
    const host = await service.create(captain('A'));
    const code = recordOf(w, host.ticket).code;
    expect((await service.join(` ${code.toLowerCase()} `, captain('B'))).ok).toBe(true);
    for (const bad of [`${code}X`, code.slice(1), 42, null, undefined]) {
      expect(await service.join(bad, captain('C'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.none });
    }
  });
});

describe('boarding', () => {
  it('the creator is host; joiners follow in join order with their own public ids', async () => {
    const w = world();
    const { members } = await lobbyOf(w, w.copy(), 3);
    const record = recordOf(w, members[0].ticket);
    expect(record.policy.hostId).toBe(members[0].you);
    expect(record.policy.captains.map((c) => c.id)).toEqual(members.map((m) => m.you));
    expect(new Set(members.map((m) => m.you)).size).toBe(3);
    expect(new Set(members.map((m) => m.ticket)).size).toBe(3);
  });

  it('a blank callsign is named once, at the lobby, and that name is carried to the arena', async () => {
    const w = world();
    const service = w.copy();
    const host = await service.create(captain());
    const code = recordOf(w, host.ticket).code;
    await service.join(code, captain());
    const record = recordOf(w, host.ticket);
    const names = record.policy.captains.map((c) => c.name);
    expect(new Set(names).size).toBe(2);
    expect(names.every((n) => n !== '')).toBe(true);
    expect(record.seats.map((s) => s.captain.name)).toEqual(names);
  });

  it('the last seat joined from two copies at the same instant seats one and tells the other the lobby is full', async () => {
    const w = world();
    const [a, b] = [w.copy(), w.copy()];
    const { code, members } = await lobbyOf(w, a, CAP - 1);
    // B's whole join lands between A's read and A's write.
    let rival: LobbyJoinResult | undefined;
    w.store.beforeWrite = async () => {
      rival = await b.join(code, captain('RIVAL'));
    };
    const mine = await a.join(code, captain('MINE'));
    expect(rival?.ok).toBe(true);
    expect(mine).toEqual({ ok: false, refusal: LOBBY_REFUSAL.full });
    expect(recordOf(w, members[0].ticket).seats).toHaveLength(CAP);
  });

  it('a rush of joins from two copies fills the lobby exactly, every seat a different captain', async () => {
    const w = world();
    const [a, b] = [w.copy(), w.copy()];
    const host = await a.create(captain('HOST'));
    const code = recordOf(w, host.ticket).code;
    const results = await Promise.all(Array.from({ length: CAP + 3 }, (_v, i) => (i % 2 === 0 ? a : b).join(code, captain(`R-${i}`))));
    const seated = results.filter((r) => r.ok);
    expect(seated).toHaveLength(CAP - 1);
    expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.refusal === LOBBY_REFUSAL.full)).toBe(true);
    const record = recordOf(w, host.ticket);
    expect(record.seats).toHaveLength(CAP);
    expect(new Set(record.policy.captains.map((c) => c.slot)).size).toBe(CAP);
  });

  it('a ticket that names nobody can do nothing', async () => {
    const w = world();
    const service = w.copy();
    const stranger = 'x'.repeat(32);
    expect(await service.ready(stranger, true)).toBe('gone');
    expect(await service.startNow(stranger)).toBe('gone');
    expect(await service.leave(stranger)).toBe(false);
  });
});

describe('the host', () => {
  it('controls from a captain who is not the host are ignored, on whichever copy they land', async () => {
    const w = world();
    const [a, b] = [w.copy(), w.copy()];
    const { members } = await lobbyOf(w, a, 2);
    const [host, guest] = members;
    const before = JSON.stringify(recordOf(w, host.ticket));
    expect(await b.seed(guest.ticket, 'bananas')).toBe(false);
    expect(await b.botFill(guest.ticket, true)).toBe(false);
    expect(await b.startNow(guest.ticket)).toBe(false);
    expect(JSON.stringify(recordOf(w, host.ticket))).toBe(before);

    expect(await b.seed(host.ticket, '  bananas  ')).toBe(true);
    expect(await b.botFill(host.ticket, true)).toBe(true);
    expect(await b.startNow(host.ticket)).toBe(true);
    const after = recordOf(w, host.ticket);
    expect(after.seedText).toBe('bananas');
    expect(after.policy.botFill).toBe(true);
    expect(after.policy.forced).toBe(true);
    expect(after.policy.countdownEndT).toBe(w.clock.now + COUNT);
  });

  it('a start that is not legal yet is not taken', async () => {
    const w = world();
    const service = w.copy();
    const host = await service.create(captain('ALONE'));
    expect(await service.startNow(host.ticket)).toBe(false);
    expect(recordOf(w, host.ticket).policy.countdownEndT).toBe(0);
  });

  it('passes to the longest-present captain when the host leaves', async () => {
    const w = world();
    const service = w.copy();
    const { members } = await lobbyOf(w, service, 3);
    expect(await service.leave(members[0].ticket)).toBe(true);
    const record = recordOf(w, members[1].ticket);
    expect(record.policy.hostId).toBe(members[1].you);
    expect(record.seats.map((s) => s.id)).toEqual([members[1].you, members[2].you]);
    // The new host's controls are taken; the old host's ticket is nobody's.
    expect(await service.botFill(members[1].ticket, true)).toBe(true);
    expect(await service.botFill(members[0].ticket, false)).toBe('gone');
  });

  it('passes on when the host has not been seen for the grace, as if they had left', async () => {
    const w = world();
    const [a, b] = [w.copy(), w.copy()];
    const { members } = await lobbyOf(w, a, 2);
    const [host, guest] = members;
    w.clock.advance(GRACE - 1);
    await vouch(w, guest.ticket); // the guest's stream is open; the host's is not
    await step(b);
    expect(recordOf(w, guest.ticket).seats).toHaveLength(2); // inside the grace
    w.clock.advance(1);
    await vouch(w, guest.ticket);
    await step(b);
    const record = recordOf(w, guest.ticket);
    expect(record.seats.map((s) => s.id)).toEqual([guest.you]);
    expect(record.policy.hostId).toBe(guest.you);
    expect(await a.ready(host.ticket, true)).toBe('gone');
  });
});

describe('presence', () => {
  it('a captain who comes back while their drop is being decided stays aboard', async () => {
    const w = world();
    const service = w.copy();
    const { members } = await lobbyOf(w, service, 2);
    w.clock.advance(GRACE);
    await vouch(w, members[1].ticket);
    // The host's stream re-opens between the step's read and its write.
    w.store.beforeWrite = () => vouch(w, members[0].ticket);
    await step(service);
    expect(recordOf(w, members[0].ticket).seats).toHaveLength(2);
    expect(recordOf(w, members[0].ticket).policy.hostId).toBe(members[0].you);
  });

  it('a lobby whose every captain is gone ends, and its code is free', async () => {
    const w = world();
    const service = w.copy();
    const { code, members } = await lobbyOf(w, service, 2);
    w.clock.advance(GRACE);
    await step(service);
    expect(w.store.lobbyOf(members[0].ticket)).toBeUndefined();
    expect(w.store.holderOf(code)).toBeUndefined();
    expect(await service.aboard()).toBe(0);
  });

  it('nobody is dropped on the step after Redis was away', async () => {
    const w = world();
    const service = w.copy();
    const { members } = await lobbyOf(w, service, 2);
    service.start();
    try {
      w.store.down = true;
      service.kick();
      await service.idle();
      w.store.down = false;
      w.clock.advance(GRACE);
      service.kick(); // the copies holding streams get this one tick to vouch again
      await service.idle();
      expect(recordOf(w, members[0].ticket).seats).toHaveLength(2);
    } finally {
      await service.stop();
    }
  });
});

describe('the start', () => {
  /** A two-captain lobby whose host pressed start, with the countdown run out. */
  async function countedDown(w: World, service: LobbyService, n = 2) {
    const made = await lobbyOf(w, service, n);
    expect(await service.startNow(made.members[0].ticket)).toBe(true);
    await runOut(w, made.members);
    return made;
  }

  it('does not happen before the countdown ends, and happens when it does', async () => {
    const w = world();
    const service = w.copy();
    const { members } = await lobbyOf(w, service, 2);
    await service.startNow(members[0].ticket);
    w.clock.advance(COUNT - 1);
    await vouch(w, ...members.map((m) => m.ticket));
    await step(service);
    expect(w.former.requests).toHaveLength(0);
    w.clock.advance(1);
    await step(service);
    expect(w.former.requests).toHaveLength(1);
  });

  it('asks for a private match of the captains in join order, with the lobby’s bot fill and each captain’s picks', async () => {
    const w = world();
    const service = w.copy();
    const host = await service.create(captain('HOST'));
    const code = recordOf(w, host.ticket).code;
    const pick = SHIFT_IDS.find((id) => id !== DEFAULT_SHIFT) ?? DEFAULT_SHIFT;
    const guest = await boarded(service.join(code, { ...captain('GUEST'), shift: pick }));
    await service.botFill(host.ticket, true);
    await service.startNow(host.ticket);
    await runOut(w, [host, guest]);
    await step(service);
    const [request] = w.former.requests;
    expect(request.mode).toBe('private');
    expect(request.botFill).toBe(true);
    expect(request.mapSeed).toBeUndefined();
    expect(request.captains).toEqual([captain('HOST'), { ...captain('GUEST'), shift: pick }]);
  });

  it('forms once when two copies step at the same instant, even with the lock gone', async () => {
    const w = world();
    const [a, b] = [w.copy(), w.copy()];
    const { members } = await countedDown(w, a);
    w.push.broken = true; // both are told they hold the lock
    await Promise.all([a.step(), b.step()]);
    await Promise.all([a.idle(), b.idle()]);
    expect(w.former.requests).toHaveLength(1);
    expect([...w.store.starts.values()]).toEqual([1]);
    const streams = w.streams();
    const stream = new FakeStream();
    await streams.attach(members[1].ticket, stream);
    expect(stream.named(LOBBY_EVENT.seat)).toEqual([{ seat: seat(1) }]);
  });

  it('only the copy that takes the lock steps', async () => {
    const w = world();
    const [a, b] = [w.copy(), w.copy()];
    await countedDown(w, a);
    w.store.beforeWrite = async () => {
      expect(await b.step()).toBe(false); // A is mid-step, holding the lock
    };
    expect(await step(a)).toBe(true);
    expect(w.former.requests).toHaveLength(1);
  });

  it('a join that lands just before the start rides a forced count into the match', async () => {
    const w = world();
    const [a, b] = [w.copy(), w.copy()];
    const { code } = await countedDown(w, a);
    let late: LobbyJoinResult | undefined;
    w.store.beforeWrite = async () => {
      late = await b.join(code, captain('LATE'));
    };
    await step(a);
    expect(late?.ok).toBe(true);
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual(['HOST', 'CAP-1', 'LATE']);
  });

  it('a join that loses the race to the start is told the match started — never seated nowhere', async () => {
    const w = world();
    const [a, b] = [w.copy(), w.copy()];
    const { code } = await countedDown(w, a);
    // The whole start lands between the join's read and its write.
    w.store.beforeWrite = async () => {
      await step(b);
    };
    expect(await a.join(code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.started });
    expect(w.former.requests[0].captains.map((c) => c.name)).toEqual(['HOST', 'CAP-1']);
  });

  it('an all-ready count that a join cancels does not start', async () => {
    const w = world();
    const service = w.copy();
    const { code, members } = await lobbyOf(w, service, 2);
    for (const m of members) await service.ready(m.ticket, true);
    expect(recordOf(w, members[0].ticket).policy.countdownEndT).toBe(w.clock.now + COUNT);
    await runOut(w, members);
    w.store.beforeWrite = async () => {
      await service.join(code, captain('LATE')); // not ready: the count stops
    };
    await step(service);
    expect(w.former.requests).toHaveLength(0);
    expect(recordOf(w, members[0].ticket).phase).toBe('open');
  });

  it('resolves the host’s seed text once, at form time, and sends the map seed', async () => {
    const w = world();
    const service = w.copy();
    const { members } = await lobbyOf(w, service, 2);
    await service.seed(members[0].ticket, 'bananas');
    await service.seed(members[0].ticket, 'bananas split');
    expect(w.seedAsks).toEqual([]);
    await service.startNow(members[0].ticket);
    await runOut(w, members);
    await step(service);
    expect(w.seedAsks).toEqual(['bananas split']);
    expect(w.former.requests[0].mapSeed).toBe(w.resolveSeed('bananas split'));
  });

  it('a seed that cannot be resolved falls back to a random map rather than wedging the lobby', async () => {
    const w = world();
    w.resolveSeed = () => {
      throw new Error('no generating seed');
    };
    const service = w.copy();
    const { members } = await lobbyOf(w, service, 2);
    await service.seed(members[0].ticket, 'bananas');
    await service.startNow(members[0].ticket);
    await runOut(w, members);
    await step(service);
    expect(w.former.requests).toHaveLength(1);
    expect(w.former.requests[0].mapSeed).toBeUndefined();
  });

  it('a started copy starts the lobby when the countdown ends, not at its next tick', async () => {
    vi.useFakeTimers();
    const w = world();
    const log = memoryLog();
    const service = new LobbyService({
      store: w.store, push: w.push, former: w.former, log, resolveSeed: () => null,
      timing: { tickMs: COUNT * 100 },
    });
    service.start();
    try {
      const { members } = await lobbyOf(w, service, 2);
      await service.startNow(members[0].ticket);
      await service.idle(); // the action set this copy's timer
      await runOut(w, members);
      await vi.advanceTimersByTimeAsync(COUNT + LOBBY_TIMING.deadlinePadMs);
      await service.idle();
      expect(w.former.requests).toHaveLength(1);
    } finally {
      await service.stop();
      vi.useRealTimers();
    }
  });
});

describe('forming and its outcomes', () => {
  async function started(w: World, service: LobbyService) {
    const made = await lobbyOf(w, service, 2);
    await service.startNow(made.members[0].ticket);
    await runOut(w, made.members);
    return made;
  }

  it('every member is pushed their own seat, whichever copy holds their stream', async () => {
    const w = world();
    const [a, b] = [w.copy(), w.copy()];
    const [onA, onB] = [w.streams(), w.streams()];
    await Promise.all([onA.start(), onB.start()]);
    const { members } = await lobbyOf(w, a, 2);
    const [hostStream, guestStream] = [new FakeStream(), new FakeStream()];
    await onB.attach(members[0].ticket, hostStream);
    await onA.attach(members[1].ticket, guestStream);
    await a.startNow(members[0].ticket);
    await runOut(w, members);
    await step(b);
    await pushed(onA, onB);
    expect(hostStream.named(LOBBY_EVENT.seat)).toEqual([{ seat: seat(0) }]);
    expect(guestStream.named(LOBBY_EVENT.seat)).toEqual([{ seat: seat(1) }]);
    expect(hostStream.closed && guestStream.closed).toBe(true);
    // The last state before the seat says the match formed.
    expect(lastState(hostStream).phase).toBe('started');
    await Promise.all([onA.stop(), onB.stop()]);
  });

  it('a seat formed while a member’s stream was closed is there when they come back, on any copy', async () => {
    const w = world();
    const [a, b] = [w.copy(), w.copy()];
    const { members } = await started(w, a);
    await step(a);
    const late = new FakeStream();
    await w.streams().attach(members[1].ticket, late);
    expect(late.named(LOBBY_EVENT.seat)).toEqual([{ seat: seat(1) }]);
    expect(late.closed).toBe(true);
    // ...until the seat's own life is over.
    w.clock.advance(LOBBY_TIMING.outcomeTtlMs);
    const tooLate = new FakeStream();
    await w.streams().attach(members[0].ticket, tooLate);
    expect(tooLate.named(LOBBY_EVENT.gone)).toHaveLength(1);
    expect(await b.leave(members[0].ticket)).toBe(false);
  });

  it('a started lobby keeps its code for the linger — a late join is told the match started — and then is gone', async () => {
    const w = world();
    const service = w.copy();
    const { code } = await started(w, service);
    await step(service);
    expect(await service.join(code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.started });
    w.clock.advance(CONFIG.lobby.startedLingerMs - 1);
    expect(await service.join(code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.started });
    w.clock.advance(1);
    expect(await service.join(code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.none });
  });

  it('a form that fails reaches every member as `failed`, and the lobby ends at once', async () => {
    const w = world();
    w.former.answer = () => FAILED;
    const service = w.copy();
    const { code, members } = await started(w, service);
    await step(service);
    for (const m of members) {
      const stream = new FakeStream();
      await w.streams().attach(m.ticket, stream);
      expect(stream.named(LOBBY_EVENT.failed)).toEqual([{ error: FORM_FAILED_ERROR }]);
    }
    expect(await service.join(code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.none });
  });

  it('one refused seat fails that captain alone', async () => {
    const w = world();
    w.former.answer = (request) => ({
      ok: true, serverId: 'gs1', address: 'game-1.test:2567', roomId: 'room-1',
      seats: request.captains.map((_c, i) => (i === 0 ? null : seat(i))),
    });
    const service = w.copy();
    const { members } = await started(w, service);
    await step(service);
    const [refused, seated] = [new FakeStream(), new FakeStream()];
    await w.streams().attach(members[0].ticket, refused);
    await w.streams().attach(members[1].ticket, seated);
    expect(refused.named(LOBBY_EVENT.failed)).toHaveLength(1);
    expect(seated.named(LOBBY_EVENT.seat)).toEqual([{ seat: seat(1) }]);
  });

  it('a member is never dropped or let out once their match is forming', async () => {
    const w = world();
    w.former.hold = true;
    // A forming deadline well past the grace, so only presence could drop them.
    const service = new LobbyService({
      store: w.store, push: w.push, former: w.former, log: memoryLog(), resolveSeed: () => null,
      timing: { formDeadlineMs: GRACE * 3, markTtlMs: GRACE * 4 },
    });
    const { members } = await started(w, service);
    await service.step(); // the form is out, unanswered
    w.clock.advance(GRACE); // no stream open for anyone
    expect(await service.step()).toBe(true);
    expect(await service.leave(members[1].ticket)).toBe(false);
    expect(await service.ready(members[1].ticket, false)).toBe(false); // frozen for the match
    w.former.release();
    await service.idle();
    const stream = new FakeStream();
    await w.streams().attach(members[1].ticket, stream);
    expect(stream.named(LOBBY_EVENT.seat)).toEqual([{ seat: seat(1) }]);
  });

  it('a copy that dies mid-form strands nobody: at the deadline another copy fails the lobby', async () => {
    const w = world();
    const dying = new ScriptedFormer();
    dying.hold = true; // never answers
    const log = memoryLog();
    const a = new LobbyService({ store: w.store, push: w.push, former: dying, log, resolveSeed: () => null });
    const b = w.copy();
    const { code, members } = await started(w, a);
    await a.step();
    w.clock.advance(LOBBY_TIMING.formDeadlineMs - 1);
    await step(b);
    const waiting = new FakeStream();
    const streams = w.streams();
    await streams.attach(members[0].ticket, waiting);
    expect(waiting.named(LOBBY_EVENT.failed)).toHaveLength(0);
    w.clock.advance(1);
    await step(b);
    streams.request();
    await streams.settled();
    expect(waiting.named(LOBBY_EVENT.failed)).toEqual([{ error: FORM_FAILED_ERROR }]);
    expect(await b.join(code, captain('LATE'))).toEqual({ ok: false, refusal: LOBBY_REFUSAL.none });
    // The dead copy's answer, arriving after all, changes nothing.
    dying.release();
    await a.idle();
    const other = new FakeStream();
    await w.streams().attach(members[1].ticket, other);
    expect(other.named(LOBBY_EVENT.failed)).toHaveLength(1);
    expect(other.named(LOBBY_EVENT.seat)).toHaveLength(0);
  });
});

describe('the pushed state', () => {
  it('is pushed at once on attach and again on every change, to every member, across copies', async () => {
    const w = world();
    const [a, b] = [w.copy(), w.copy()];
    const [onA, onB] = [w.streams(), w.streams()];
    await Promise.all([onA.start(), onB.start()]);
    const { code, members } = await lobbyOf(w, a, 2);
    const [hostStream, guestStream] = [new FakeStream(), new FakeStream()];
    await onA.attach(members[0].ticket, hostStream);
    await onB.attach(members[1].ticket, guestStream);

    const first = lastState(hostStream);
    expect(first.code).toBe(code);
    expect(first.you).toBe(members[0].you);
    expect(lastState(guestStream).you).toBe(members[1].you);
    expect(first.hostId).toBe(members[0].you);
    expect(first.players.map((p) => p.id)).toEqual(members.map((m) => m.you));
    expect(first.phase).toBe('open');

    // The guest readies up through the copy that does NOT hold their stream.
    await a.ready(members[1].ticket, true);
    await pushed(onA, onB);
    for (const stream of [hostStream, guestStream]) {
      expect(lastState(stream).players.map((p) => p.ready)).toEqual([false, true]);
    }
    // The host's controls, through the other copy.
    await b.seed(members[0].ticket, 'bananas');
    await b.startNow(members[0].ticket);
    await pushed(onA, onB);
    const counting = lastState(guestStream);
    expect(counting.seedText).toBe('bananas');
    expect(counting.forced).toBe(true);
    expect(counting.countdownEndT).toBe(w.clock.now + COUNT);
    await Promise.all([onA.stop(), onB.stop()]);
  });

  it('is not pushed again while nothing changes, and carries no ticket', async () => {
    const w = world();
    const service = w.copy();
    const streams = w.streams();
    const { members } = await lobbyOf(w, service, 2);
    const stream = new FakeStream();
    await streams.attach(members[0].ticket, stream);
    for (let i = 0; i < 3; i++) {
      streams.request(); // the once-a-second re-read does the same
      await streams.settled();
    }
    expect(stream.named(LOBBY_EVENT.state)).toHaveLength(1);
    const wire = JSON.stringify(stream.events);
    for (const m of members) expect(wire).not.toContain(m.ticket);
  });

  it('a member who leaves is told `gone` and the others see them go', async () => {
    const w = world();
    const service = w.copy();
    const streams = w.streams();
    await streams.start();
    const { members } = await lobbyOf(w, service, 2);
    const [hostStream, guestStream] = [new FakeStream(), new FakeStream()];
    await streams.attach(members[0].ticket, hostStream);
    await streams.attach(members[1].ticket, guestStream);
    await service.leave(members[1].ticket);
    await pushed(streams);
    expect(guestStream.named(LOBBY_EVENT.gone)).toHaveLength(1);
    expect(guestStream.closed).toBe(true);
    expect(lastState(hostStream).players.map((p) => p.id)).toEqual([members[0].you]);
    expect(await streams.lookup(members[1].ticket)).toBe(false);
    expect(await streams.lookup(members[0].ticket)).toBe(true);
    await streams.stop();
  });

  it('a closed stream is one last "seen": the grace runs from the close', async () => {
    const w = world();
    const service = w.copy();
    const streams = w.streams();
    const { members } = await lobbyOf(w, service, 2);
    const stream = new FakeStream();
    await streams.attach(members[0].ticket, stream);
    w.clock.advance(GRACE - 1);
    await vouch(w, members[1].ticket);
    stream.close(); // the connection drops
    await new Promise((r) => setImmediate(r));
    w.clock.advance(GRACE - 1);
    await vouch(w, members[1].ticket);
    await step(service);
    expect(recordOf(w, members[1].ticket).seats).toHaveLength(2);
    w.clock.advance(1);
    await vouch(w, members[1].ticket);
    await step(service);
    expect(recordOf(w, members[1].ticket).seats).toHaveLength(1);
  });
});
