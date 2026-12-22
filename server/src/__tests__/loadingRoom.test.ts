// THE LOADING STAGE of a room (rooms/ArenaRoom.ts + rooms/loadingStage.ts): a
// room exists before its map. The map source here is the test's own — it
// answers when the test says so — and the room is the bare `new ArenaRoom()`
// idiom with core's methods injected (solo.test.ts), its REAL onCreate run.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientState, CloseCode } from 'colyseus';
import { CONFIG, MSG, generateMap, type GameMap } from '@salvo/shared';
import type { Match } from '../game/match.js';
import type { World } from '../game/world.js';
import { getMapSource, setMapSource, type MapHandlers, type MapSource, type MapWant } from '../mapSource.js';
import { ArenaRoom } from '../rooms/ArenaRoom.js';
import { linkTicket } from '../rooms/linkTicket.js';
import type { RoomOptions } from '../rooms/roomOptions.js';
import type { ArenaState } from '../rooms/schema/ArenaState.js';

const SEED = 77;
let MAP: GameMap;
/** A fresh map per room: suites elsewhere edit islands, and a World keeps its map. */
const freshMap = (): GameMap => structuredClone(MAP);

/** A map source that answers when told to. */
class HeldSource implements MapSource {
  want: MapWant | null = null;
  handlers: MapHandlers | null = null;
  cancelled = 0;
  request(want: MapWant, handlers: MapHandlers): () => void {
    this.want = want;
    this.handlers = handlers;
    return () => { this.cancelled += 1; };
  }
  seed(seed = SEED): void {
    this.handlers?.seed(seed);
  }
  deliver(seed = SEED): void {
    this.handlers?.seed(seed);
    this.handlers?.ready({ seed, map: freshMap() });
  }
}

interface FakeClient {
  sessionId: string;
  state: ClientState;
  auth?: unknown;
  send: ReturnType<typeof vi.fn>;
  sendBytes: ReturnType<typeof vi.fn>;
  leave: ReturnType<typeof vi.fn>;
}

type Handler = (client: FakeClient, payload?: unknown) => void;

interface LoadingRoom {
  world: World | undefined;
  match: Match | null;
  state: ArenaState;
  clients: FakeClient[];
  handlers: Map<string, Handler>;
  disconnect: ReturnType<typeof vi.fn>;
  lock: ReturnType<typeof vi.fn>;
  setTimestep: ReturnType<typeof vi.fn>;
  clock: { setInterval: ReturnType<typeof vi.fn>; setTimeout: ReturnType<typeof vi.fn> };
  metrics: unknown;
  onCreate(options?: RoomOptions): void;
  onJoin(client: FakeClient, options?: unknown): void;
  onDrop(client: FakeClient, code?: number): void;
  onLeave(client: FakeClient, code?: number): void;
  onReconnect(client: FakeClient): void;
  onDispose(): void;
  update(dtMs: number): void;
  sendPings(): void;
}

function fakeClient(id: string): FakeClient {
  return { sessionId: id, state: ClientState.JOINED, send: vi.fn(), sendBytes: vi.fn(), leave: vi.fn() };
}

let source: HeldSource;
let before: MapSource;
let logged: string[];

beforeEach(() => {
  MAP ??= generateMap(SEED);
  before = getMapSource();
  source = new HeldSource();
  setMapSource(source);
  logged = [];
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => void logged.push(String(line)));
});
afterEach(() => {
  setMapSource(before);
  vi.restoreAllMocks();
});

const lines = (prefix: string): string[] => logged.filter((l) => l.startsWith(prefix));

/** A formed two-captain room, still waiting for its map. */
function room(options: RoomOptions = { linkTicket: linkTicket(), expectedCaptains: 2 }): LoadingRoom {
  const r = new ArenaRoom() as unknown as LoadingRoom & Record<string, unknown>;
  r.handlers = new Map();
  r.lock = vi.fn(() => Promise.resolve());
  r.unlock = vi.fn(() => Promise.resolve());
  r.disconnect = vi.fn(() => Promise.resolve());
  r.broadcast = vi.fn();
  r.onMessage = vi.fn((type: string, handler: Handler) => void r.handlers.set(type, handler));
  r.onMessageBytes = vi.fn((type: string, handler: Handler) => void r.handlers.set(type, handler));
  r.setTimestep = vi.fn();
  r.clock = { setInterval: vi.fn(), setTimeout: vi.fn() };
  r.clients = [];
  r.onCreate(options);
  return r;
}

function join(r: LoadingRoom, id: string, options: Record<string, unknown> = {}): FakeClient {
  const c = fakeClient(id);
  r.clients.push(c);
  r.onJoin(c, options);
  return c;
}

function leave(r: LoadingRoom, c: FakeClient, code: number = CloseCode.CONSENTED): void {
  r.clients = r.clients.filter((x) => x !== c);
  r.onLeave(c, code);
}

const sent = (c: FakeClient, type: string): unknown[] => c.send.mock.calls.filter((call) => call[0] === type).map((call) => call[1]);
const say = (r: LoadingRoom, type: string, c: FakeClient, payload?: unknown): void => r.handlers.get(type)?.(c, payload);

describe('a room exists before its map', () => {
  it('onCreate returns with the room open — counted, locked, listening — and nothing of a match built', () => {
    const r = room();
    expect(r.world).toBeUndefined();
    expect(r.match).toBeNull();
    expect(r.setTimestep).not.toHaveBeenCalled();
    expect(r.metrics).not.toBeNull(); // it counts under the hard cap already
    expect(r.lock).toHaveBeenCalledTimes(1); // a formed cohort is sealed from birth
    expect(r.state.matchPhase).toBe('waiting');
    expect([...r.handlers.keys()].sort()).toEqual([MSG.input, MSG.loaded, MSG.ping, MSG.spend].sort());
    expect(lines('info room.create')).toHaveLength(1);
  });

  it('asks for the map the options name: a seed text under the link ticket, a pinned seed, or neither', () => {
    room({ linkTicket: linkTicket(), mode: 'private', expectedCaptains: 1, seedText: ' bananas ' });
    expect(source.want).toMatchObject({ seedText: 'bananas' });
    room({ linkTicket: linkTicket(), expectedCaptains: 1, mapSeed: 4242 });
    expect(source.want).toMatchObject({ mapSeed: 4242 });
    expect(source.want?.seedText).toBeUndefined();
    room({ seedText: 'bananas' }); // no ticket: stripped like any client's
    expect(source.want?.seedText).toBeUndefined();
    expect(lines('warn room.devOptionsRejected').some((l) => l.includes('seedText'))).toBe(true);
  });

  it('when the map arrives the match is built, the bots are in the water and the timestep starts', () => {
    const r = room({ linkTicket: linkTicket(), solo: true });
    source.deliver();
    expect(r.world?.map.radius).toBe(MAP.radius);
    expect(r.state.mapSeed).toBe(SEED);
    expect(r.state.mapRadius).toBe(MAP.radius);
    expect(r.match?.phase).toBe('waiting');
    expect(r.world?.ships.size).toBe(CONFIG.map.playerCap - 1);
    expect(r.setTimestep).toHaveBeenCalledTimes(1);
  });
});

describe('a captain who joins while the room is loading', () => {
  it('is held: no hull, no roster row, no welcome — and is told the seed once it is known', () => {
    const r = room();
    const a = join(r, 'a');
    expect(sent(a, MSG.loading)).toEqual([]); // nothing is known yet
    source.seed(1234);
    expect(sent(a, MSG.loading)).toEqual([{ mapSeed: 1234 }]);
    const b = join(r, 'b'); // joins after the seed is known: told at once
    expect(sent(b, MSG.loading)).toEqual([{ mapSeed: 1234 }]);
    source.seed(1234); // said again, the same: nobody is told twice
    expect(sent(a, MSG.loading)).toHaveLength(1);
    expect(r.state.players.size).toBe(0);
    expect(sent(a, MSG.welcome)).toEqual([]);
  });

  it('is told again when the seed turns out different, and the welcome carries the one that holds', () => {
    const r = room();
    const a = join(r, 'a');
    source.seed(1234);
    source.deliver(SEED);
    expect(sent(a, MSG.loading)).toEqual([{ mapSeed: 1234 }, { mapSeed: SEED }]);
    expect(sent(a, MSG.welcome)).toMatchObject([{ sessionId: 'a', mapSeed: SEED }]);
  });

  it('is admitted when the map arrives, in join order, through the path every join takes', () => {
    const r = room({ linkTicket: linkTicket(), expectedCaptains: 3 });
    const order = ['c', 'a', 'b'];
    const clients = order.map((id) => join(r, id, { cls: 'not-a-class', horn: 'standard' }));
    source.deliver();
    expect([...r.world!.ships.keys()]).toEqual(order);
    expect([...r.world!.ships.values()].map((s) => s.name)).toEqual(['CAPTAIN-1', 'CAPTAIN-2', 'CAPTAIN-3']);
    expect([...r.state.players.keys()]).toEqual(order);
    for (const c of clients) {
      expect(sent(c, MSG.welcome)).toHaveLength(1);
      // The seed came before the welcome.
      const types = c.send.mock.calls.map((call) => call[0]);
      expect(types.indexOf(MSG.loading)).toBeLessThan(types.indexOf(MSG.welcome));
    }
    // The join's own sanitizing and logging ran once per captain...
    expect(lines('warn join.clsCoerced')).toHaveLength(3);
    expect(lines('info client.join')).toHaveLength(3);
    // ...and so did the joining deadline, armed when the socket joined.
    expect(r.clock.setTimeout).toHaveBeenCalledTimes(3);
  });

  it('a captain who joins after the map is in takes the direct path, and is sent no `loading`', () => {
    const r = room();
    const a = join(r, 'a');
    source.deliver();
    const b = join(r, 'b');
    expect(sent(b, MSG.loading)).toEqual([]);
    expect(sent(b, MSG.welcome)).toHaveLength(1);
    expect([...r.world!.ships.keys()]).toEqual(['a', 'b']);
    expect(lines('info client.join')).toHaveLength(2);
    expect(r.clock.setTimeout).toHaveBeenCalledTimes(2);
    expect(sent(a, MSG.welcome)).toHaveLength(1);
  });

  it('the seat’s frozen shift is still the one the captain is seated with', () => {
    const r = room();
    const a = fakeClient('a');
    a.auth = { shift: 'not-a-shift' };
    r.clients.push(a);
    r.onJoin(a, {});
    source.deliver();
    expect(lines('info client.join')[0]).toContain('"shift"');
  });
});

describe('a held captain who leaves', () => {
  it('is simply taken off the list: never spawned, no roster row, the others unaffected', () => {
    const r = room({ linkTicket: linkTicket(), expectedCaptains: 3 });
    const a = join(r, 'a');
    const b = join(r, 'b');
    const c = join(r, 'c');
    leave(r, b);
    // A drop (the tab closed) earns no grace while loading: core then calls onLeave.
    r.clients = r.clients.filter((x) => x !== c);
    r.onDrop(c, CloseCode.ABNORMAL_CLOSURE);
    r.onLeave(c, CloseCode.ABNORMAL_CLOSURE);
    r.onLeave(c, CloseCode.ABNORMAL_CLOSURE); // core can route one departure twice
    source.deliver();
    expect([...r.world!.ships.keys()]).toEqual(['a']);
    expect([...r.state.players.keys()]).toEqual(['a']);
    expect(sent(b, MSG.welcome)).toEqual([]);
    expect(sent(c, MSG.welcome)).toEqual([]);
    expect(sent(a, MSG.welcome)).toHaveLength(1);
    expect(lines('info client.leave')).toHaveLength(2);
  });
});

describe('a room that ends while loading', () => {
  it('disposed (it emptied): it stops waiting, and the late map is ignored without a throw', () => {
    const r = room();
    const a = join(r, 'a');
    leave(r, a);
    r.onDispose();
    expect(source.cancelled).toBe(1);
    expect(r.metrics).toBeNull();
    expect(() => source.deliver()).not.toThrow();
    expect(r.world).toBeUndefined();
    expect(r.setTimestep).not.toHaveBeenCalled();
  });

  it('no map could be had: the room disconnects, once, and a held captain is sent nothing new', () => {
    const r = room();
    const a = join(r, 'a');
    source.handlers?.unavailable();
    expect(r.disconnect).toHaveBeenCalledTimes(1);
    expect(a.send.mock.calls.map((call) => call[0])).toEqual([]);
    // A map that turns up after all changes nothing.
    expect(() => source.deliver()).not.toThrow();
    expect(r.world).toBeUndefined();
    // The closing captains leave through the ordinary hooks.
    expect(() => { r.onDrop(a, CloseCode.NORMAL_CLOSURE); leave(r, a); r.onDispose(); }).not.toThrow();
  });
});

describe('nothing a client or core can do while loading reaches a World that is not there', () => {
  it('inputs, spends, pongs, loaded, pings, a reconnect and a stray update are all harmless', () => {
    const r = room();
    const a = join(r, 'a');
    expect(() => {
      say(r, MSG.input, a, new Uint8Array(8));
      say(r, MSG.spend, a, { choice: 0 });
      say(r, MSG.ping, a, { n: 1 });
      say(r, MSG.loaded, a);
      say(r, MSG.loaded, a, { anything: 'at all' });
      say(r, MSG.loaded, fakeClient('stranger'));
      r.sendPings();
      r.onReconnect(a);
      r.update(CONFIG.tick.simDtMs);
    }).not.toThrow();
    expect(sent(a, MSG.welcome)).toEqual([]);
    expect(lines('error')).toEqual([]);
  });
});

describe('`loaded`, before and after admission', () => {
  it('said while held, it is remembered: the countdown arms the moment the cohort is admitted', () => {
    const r = room();
    const a = join(r, 'a');
    const b = join(r, 'b');
    say(r, MSG.loaded, a);
    say(r, MSG.loaded, b, { ignored: true });
    source.deliver();
    expect(r.match?.phase).toBe('countdown');
    expect(r.match?.boardingCount()).toEqual({ boarded: 2, expected: 2 });
  });

  it('said after admission, it arms then — and one captain’s is not another’s', () => {
    const r = room();
    const a = join(r, 'a');
    const b = join(r, 'b');
    say(r, MSG.loaded, a);
    say(r, MSG.loaded, a); // a repeat
    source.deliver();
    expect(r.match?.phase).toBe('waiting');
    expect(r.match?.boardingCount()).toEqual({ boarded: 1, expected: 2 });
    say(r, MSG.loaded, b);
    expect(r.match?.phase).toBe('countdown');
  });

  it('a captain who left while held is not remembered as loaded', () => {
    const r = room();
    const a = join(r, 'a');
    say(r, MSG.loaded, a);
    leave(r, a);
    source.deliver();
    expect(r.match?.boardingCount()).toEqual({ boarded: 0, expected: 2 });
    expect(r.world?.ships.size).toBe(0);
  });
});

describe('a server with no Redis is unchanged', () => {
  it('the room is live when onCreate returns, and a join is seated at once', () => {
    setMapSource(before); // the local source
    const r = room({ linkTicket: linkTicket(), expectedCaptains: 1, mapSeed: SEED });
    expect(r.world?.map.islands.length).toBe(MAP.islands.length);
    expect(r.setTimestep).toHaveBeenCalledTimes(1);
    const a = join(r, 'a');
    expect(sent(a, MSG.loading)).toEqual([]);
    expect(sent(a, MSG.welcome)).toMatchObject([{ mapSeed: SEED }]);
    expect(lines('info map.ready')).toHaveLength(1);
  });
});
