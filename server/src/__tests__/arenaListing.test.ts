// THE ARENA'S LISTING (Story 6.6, kept by Story 13.3): each arena publishes
// `{ mode, humans }` on its matchmaker listing, on change. Since the queue and
// `/liveness` left the game server, the reader is the link: linkLoad.ts folds
// these listings into the counts the game server announces, and the Meta API's
// `/liveness` adds them up across the stack. Moved here from the deleted
// server liveness.test.ts.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ClientState } from 'colyseus';
import { CONFIG } from '@salvo/shared';
import { ArenaRoom } from '../rooms/ArenaRoom.js';

interface ArenaMeta {
  mode: string;
  humans: number;
}

interface FakeSocket {
  sessionId: string;
  state: ClientState;
  auth?: unknown;
  send: ReturnType<typeof vi.fn>;
  error: ReturnType<typeof vi.fn>;
  leave: ReturnType<typeof vi.fn>;
}

function socket(id: string): FakeSocket {
  return {
    sessionId: id,
    state: ClientState.JOINED,
    send: vi.fn(),
    error: vi.fn(),
    leave: vi.fn(),
  };
}

interface ArenaHarness {
  onCreate(options?: Record<string, unknown>): void;
  onJoin(client: FakeSocket, options?: unknown): void;
  onDrop(client: FakeSocket, code?: number): void;
  onLeave(client: FakeSocket, code?: number): void;
  clients: FakeSocket[];
  setMetadata: ReturnType<typeof vi.fn>;
  allowReconnection: ReturnType<typeof vi.fn>;
}

function arenaRoom(options: Record<string, unknown> = {}): {
  r: ArenaHarness;
  published: () => ArenaMeta[];
} {
  const r = new ArenaRoom() as unknown as ArenaHarness & Record<string, unknown>;
  r.lock = vi.fn(() => Promise.resolve());
  r.unlock = vi.fn(() => Promise.resolve());
  r.disconnect = vi.fn(() => Promise.resolve());
  r.broadcast = vi.fn();
  r.onMessage = vi.fn();
  r.setTimestep = vi.fn();
  r.clock = { setInterval: vi.fn(), setTimeout: vi.fn() };
  r.clients = [];
  r.setMetadata = vi.fn(() => Promise.resolve());
  r.allowReconnection = vi.fn(() => new Promise(() => undefined));
  r.onCreate(options);
  return { r, published: () => r.setMetadata.mock.calls.map((c) => c[0] as ArenaMeta) };
}

const lastArenaMeta = (h: { published: () => ArenaMeta[] }): ArenaMeta => {
  const all = h.published();
  return all[all.length - 1];
};

describe('ArenaRoom publishes its live human count (F12)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    delete process.env.HC_DEV_OPTIONS;
  });
  afterEach(() => vi.restoreAllMocks());

  it('seeds mode AND humans at create, in one object', () => {
    expect(lastArenaMeta(arenaRoom())).toEqual({ mode: 'standard', humans: 0 });
  });

  it('counts up on join', () => {
    const h = arenaRoom();
    for (const id of ['A', 'B', 'C']) {
      const c = socket(id);
      h.r.clients.push(c);
      h.r.onJoin(c, {});
    }
    expect(lastArenaMeta(h)).toEqual({ mode: 'standard', humans: 3 });
  });

  it('counts DOWN the instant a captain drops — not 60 seconds later', () => {
    // The whole finding: #_decrementClientCount() is deferred until the
    // allowReconnection() promise settles, and this room grants
    // CONFIG.net.reconnectGraceSeconds (60). Core removes the client from
    // this.clients at the TOP of _onLeave, before onDrop runs, so publishing
    // here reports the truth immediately.
    const h = arenaRoom();
    const a = socket('A');
    const b = socket('B');
    for (const c of [a, b]) {
      h.r.clients.push(c);
      h.r.onJoin(c, {});
    }
    expect(lastArenaMeta(h).humans).toBe(2);
    h.r.clients.splice(h.r.clients.indexOf(b), 1); // what core does first
    h.r.onDrop(b, 1006);
    expect(lastArenaMeta(h)).toEqual({ mode: 'standard', humans: 1 });
    expect(CONFIG.net.reconnectGraceSeconds).toBeGreaterThan(0); // the window we no longer wait out
  });

  it('counts down on a CONSENTED leave too (code 4000 routes straight to onLeave)', () => {
    const h = arenaRoom();
    const a = socket('A');
    h.r.clients.push(a);
    h.r.onJoin(a, {});
    h.r.clients.splice(0, 1);
    h.r.onLeave(a, 4000);
    expect(lastArenaMeta(h).humans).toBe(0);
  });

  it('publishes ON CHANGE only — an unchanged room never writes again', () => {
    const h = arenaRoom();
    const a = socket('A');
    h.r.clients.push(a);
    h.r.onJoin(a, {});
    const writes = h.published().length;
    h.r.clients.splice(0, 1);
    h.r.onDrop(a, 1006);
    h.r.onLeave(a, 1006); // core reaches onLeave through several routes
    expect(h.published().length).toBe(writes + 1);
  });

  it('keeps the solo mode tag alongside the count', () => {
    const h = arenaRoom({ solo: true });
    expect(lastArenaMeta(h).mode).toBe('soloVsAi');
    // Nineteen bots are afloat and NONE of them is a human.
    expect(lastArenaMeta(h).humans).toBe(0);
  });
});
