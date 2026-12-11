// THE TESTS' STACK: one in-memory "Redis" (the queue's store, the lobbies'
// store, the line they share, the lock and fan-out, the counters, the link) and
// as many Meta API COPIES over it as a test wants. A copy is what index.ts
// builds — its own QueueService, LobbyService + LobbyMatches and MatchLine —
// wired the same way: a match that becomes ready kicks the line.
//
// A test drives a copy by hand (the tickers are not started unless it says so):
// `queue.step()` / `lobbies.step()` make a match ready, the line asks for it,
// and `settle()` waits until nothing this copy started is still in flight.

import {
  DEFAULT_CLASS_ID,
  DEFAULT_HORN_ID,
  DEFAULT_SHIFT,
  FORM_FAILED_ERROR,
  type GameServerAnnouncement,
  type HostCaptain,
  type HostRefusal,
} from '@salvo/shared';
import type { FormFailure, FormRequest, FormResult } from '../formMatch.js';
import { MatchLine, type LineTiming } from '../line.js';
import { LobbyMatches } from '../lobbyForming.js';
import { LOBBY_TIMING, LobbyService, type LobbyTiming } from '../lobbyService.js';
import { LobbyStreams } from '../lobbyStreams.js';
import type { Former } from '../play.js';
import { queueFillSettings, type QueueFillSettings } from '../queueFill.js';
import { QueueService, type QueueTiming } from '../queueService.js';
import { QueueStreams } from '../queueStreams.js';
import { FakeCounters } from './fakeCounters.js';
import { FakeLine } from './fakeLine.js';
import { FakeLink, announcement, memoryLog } from './fakeLink.js';
import { FakeLobbyStore } from './fakeLobby.js';
import { FakeClock, FakePush, FakeQueueStore, seat } from './fakeQueue.js';

/** The queue's bot-fill hold the tests run with, in seconds. */
export const HOLD_S = 30;
export const HOLD_MS = HOLD_S * 1000;
export const FILL_ON = queueFillSettings({ HC_QUEUE_BOT_FILL: String(HOLD_S) });
export const FILL_OFF = queueFillSettings({});

export function captain(name?: string): HostCaptain {
  return { name, cls: DEFAULT_CLASS_ID, horn: DEFAULT_HORN_ID, shift: DEFAULT_SHIFT };
}

/** The build the scripted game server announces (fakeLink's announcement). */
export const SEAT_BUILD = announcement().build;
/** The protocol version it announces. */
export const SEAT_PV = announcement().pv;

/** Every captain seated, as a game server with room answers. */
export function seated(request: FormRequest): FormResult {
  return {
    ok: true, serverId: 'gs1', address: 'game-1.test:2567', build: SEAT_BUILD, pv: SEAT_PV, roomId: 'room-1',
    seats: request.captains.map((_c, i) => seat(i)),
  };
}

/** A match that was not formed, as formMatch.ts reports it. */
export function notFormed(reason: FormFailure, refusals: HostRefusal[] = []): FormResult {
  return { ok: false, error: FORM_FAILED_ERROR, reason, refusals };
}

/** A real failure: a server took the request and its create went wrong. */
export const FAILED = notFormed('refused', ['failed']);
/** Nothing was created anywhere, for lack of room. */
export const NO_ROOM = notFormed('no-room');

/** The game servers, scripted: they seat everyone, answer what the test says,
 *  or hold their answer back until the test lets it go. */
export class ScriptedFormer implements Former {
  readonly requests: FormRequest[] = [];
  answer: (request: FormRequest) => FormResult = seated;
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

/** What every copy of one stack shares. */
export interface World {
  clock: FakeClock;
  line: FakeLine;
  queueStore: FakeQueueStore;
  lobbyStore: FakeLobbyStore;
  push: FakePush;
  counters: FakeCounters;
  link: FakeLink;
  /** The game servers every copy asks unless it is given its own. */
  former: ScriptedFormer;
  /** The registry as every copy reads it: swap the array to open or close room. */
  servers: GameServerAnnouncement[];
}

export function world(): World {
  const clock = new FakeClock();
  const line = new FakeLine();
  return {
    clock,
    line,
    queueStore: new FakeQueueStore(clock, line),
    lobbyStore: new FakeLobbyStore(clock, line),
    push: new FakePush(clock),
    counters: new FakeCounters(clock),
    link: new FakeLink(),
    former: new ScriptedFormer(),
    servers: [announcement()],
  };
}

export interface CopyOptions {
  fill?: QueueFillSettings;
  /** This copy's own game servers; the default is the world's. */
  former?: Former;
  /** This copy's own registry read; the default is the world's `servers`. */
  servers?: () => Promise<GameServerAnnouncement[]>;
  queueTiming?: Partial<QueueTiming>;
  lobbyTiming?: Partial<LobbyTiming>;
  lineTiming?: Partial<LineTiming>;
  /** The lobby codes' [0, 1) source. */
  rng?: () => number;
}

export interface StreamOptions {
  tickMs?: number;
  heartbeatMs?: number;
}

export interface MetaCopy {
  log: ReturnType<typeof memoryLog>;
  queue: QueueService;
  lobbies: LobbyService;
  matches: LobbyMatches;
  line: MatchLine;
  queueStreams(o?: StreamOptions): QueueStreams;
  lobbyStreams(o?: StreamOptions): LobbyStreams;
  /** Start the three tickers / stop them and wait out what is in flight. */
  start(): void;
  stop(): Promise<void>;
  /** Resolves once nothing this copy started is still in flight. */
  settle(): Promise<void>;
}

/** One Meta API copy over `w`, wired as index.ts wires the real one. */
export function metaCopy(w: World, o: CopyOptions = {}): MetaCopy {
  const log = memoryLog();
  const kickLine = (): void => line.kick();
  const queue = new QueueService({
    store: w.queueStore, push: w.push, fill: o.fill ?? FILL_ON, log, onReady: kickLine, timing: o.queueTiming,
  });
  const lobbies = new LobbyService({ store: w.lobbyStore, push: w.push, log, onReady: kickLine, timing: o.lobbyTiming, rng: o.rng });
  const matches = new LobbyMatches({ store: w.lobbyStore, push: w.push, log, timing: o.lobbyTiming });
  const line = new MatchLine({
    port: w.line,
    push: w.push,
    former: o.former ?? w.former,
    servers: o.servers ?? (() => Promise.resolve(w.servers)),
    region: 'us',
    sources: { q: queue, l: matches },
    log,
    timing: o.lineTiming,
  });
  return {
    log, queue, lobbies, matches, line,
    queueStreams: (s = {}) => new QueueStreams({ store: w.queueStore, push: w.push, cfg: queue.cfg, log, ...s }),
    lobbyStreams: (s = {}) =>
      new LobbyStreams({
        store: w.lobbyStore, push: w.push, log,
        recordTtlMs: LOBBY_TIMING.recordTtlMs,
        heldTtlMs: o.lobbyTiming?.markTtlMs ?? LOBBY_TIMING.markTtlMs,
        ...s,
      }),
    start: () => {
      queue.start();
      lobbies.start();
      line.start();
    },
    stop: async () => {
      await Promise.all([queue.stop(), lobbies.stop(), line.stop()]);
    },
    settle: async () => {
      // A step that made a match ready kicked the line before it returned, so
      // one pass sees everything; the second is for an ask that kicked again.
      for (let pass = 0; pass < 2; pass++) {
        await queue.idle();
        await lobbies.idle();
        await line.idle();
      }
    },
  };
}

/** One queue step on `copy`, and everything it set off. */
export async function stepQueue(copy: MetaCopy): Promise<boolean> {
  const stepped = await copy.queue.step();
  await copy.settle();
  return stepped;
}

/** One lobby step on `copy`, and everything it set off. */
export async function stepLobbies(copy: MetaCopy): Promise<boolean> {
  const stepped = await copy.lobbies.step();
  await copy.settle();
  return stepped;
}

/** One step of the line on `copy`, and every ask it started. */
export async function stepLine(copy: MetaCopy): Promise<boolean> {
  const stepped = await copy.line.step();
  await copy.settle();
  return stepped;
}

/**
 * Let work that is in flight run until `done()` — for a test that must look
 * while an ask is still out (a held `ScriptedFormer`), where `settle()` would
 * wait for the answer. Everything here is in-memory promises, so turns of the
 * microtask queue are all it takes; no timer is involved.
 */
export async function until(done: () => boolean, label = 'the condition'): Promise<void> {
  for (let turn = 0; turn < 5000; turn++) {
    if (done()) return;
    await Promise.resolve();
  }
  throw new Error(`gave up waiting for ${label}`);
}

/** A ticket's state as a stream would read it: `pooled`, `forming`, `gone`, or
 *  the outcome's own `seat` / `failed`. Reading it vouches for the ticket. */
export async function queueState(w: World, ticket: string): Promise<string> {
  const state = (await w.queueStore.attend([ticket])).states[0];
  return state.kind === 'outcome' ? state.outcome.k : state.kind;
}
