// THE SITE-SAFE NET PIECES (Story 13.5, R2/R7): the join options the site
// sends (the same body the game's doors send), the seat event with its build,
// and the lobby stream's ends. Structure only; no ruled number is pinned.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DEFAULT_CLASS_ID, DEFAULT_HORN_ID, DEFAULT_SHIFT, PROTOCOL_VERSION } from '@salvo/shared';
import { HORN_KEY, SHIFT_KEY, joinOptions, savedJoinOptions } from '../net/joinOptions.js';
import { QUEUE_JOIN_PATH, joinQueueTicket, queueStateEventOf, seatEventOf } from '../net/queue.js';
import { makeDeadlineAnchor, clampSeedText, LOBBY_RULES } from '../net/lobbyApi.js';
import { CLASS_KEY, NAME_KEY } from '../util/savedSetup.js';

const SEAT = { name: 'arena', sessionId: 's', roomId: 'r', processId: 'p', publicAddress: 'game.example:2567' };

beforeEach(() => localStorage.clear());

describe('the join options', () => {
  it('carry the protocol version, the deploy and the horn, as every door expects', () => {
    expect(joinOptions('SASHA', 'iowa', 'hunker')).toEqual({ pv: PROTOCOL_VERSION, name: 'SASHA', cls: 'iowa', shift: 'hunker', horn: DEFAULT_HORN_ID });
    expect(joinOptions()).toEqual({ pv: PROTOCOL_VERSION, shift: DEFAULT_SHIFT, horn: DEFAULT_HORN_ID });
  });

  it("read the saved deploy with the game's fail-open rules (an unknown value is today's default)", () => {
    localStorage.setItem(NAME_KEY, '  Rory ');
    localStorage.setItem(CLASS_KEY, 'not-a-ship');
    localStorage.setItem(SHIFT_KEY, 'warp');
    localStorage.setItem(HORN_KEY, 'kazoo');
    expect(savedJoinOptions()).toEqual({ pv: PROTOCOL_VERSION, name: 'Rory', cls: DEFAULT_CLASS_ID, shift: DEFAULT_SHIFT, horn: DEFAULT_HORN_ID });
  });

  it('send no name for an empty callsign (the server names the captain, 38 c)', () => {
    expect('name' in savedJoinOptions()).toBe(false);
  });
});

describe('the one queue join (Eric 2026-12-11: the kind rides the request)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends Casual and Vs AI to the same route, each with its kind beside the join options', async () => {
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return Promise.resolve(new Response(JSON.stringify({ ticket: 't'.repeat(32) })));
    });
    const opts = joinOptions('SASHA', 'iowa', 'hunker');
    expect(await joinQueueTicket('casual', opts)).toBe('t'.repeat(32));
    expect(await joinQueueTicket('vsai', opts)).toBe('t'.repeat(32));
    expect(sent.map((c) => new URL(c.url).pathname)).toEqual([QUEUE_JOIN_PATH, QUEUE_JOIN_PATH]);
    expect(sent.map((c) => c.body)).toEqual([{ ...opts, kind: 'casual' }, { ...opts, kind: 'vsai' }]);
  });

  it("carries the bots' tier on a Vs AI join only (Casual never sends one)", async () => {
    const sent: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Promise.resolve(new Response(JSON.stringify({ ticket: 't'.repeat(32) })));
    });
    const opts = joinOptions('SASHA', 'iowa', 'hunker');
    await joinQueueTicket('vsai', opts, 'hard');
    await joinQueueTicket('casual', opts, 'hard');
    expect(sent[0]).toEqual({ ...opts, kind: 'vsai', difficulty: 'hard' });
    expect('difficulty' in sent[1]).toBe(false);
  });
});

describe('the seat event', () => {
  it('reads the seat and the build that named its server; a missing build is empty', () => {
    expect(seatEventOf(JSON.stringify({ seat: SEAT, build: 'abc' }))).toEqual({ seat: SEAT, build: 'abc', pv: 0 });
    expect(seatEventOf(JSON.stringify({ seat: SEAT }))).toEqual({ seat: SEAT, build: '', pv: 0 });
    expect(seatEventOf(JSON.stringify({ seat: SEAT, build: 'abc', pv: 7 }))?.pv).toBe(7);
    expect(seatEventOf(JSON.stringify({ seat: SEAT, build: 'abc', pv: 1.5 }))?.pv).toBe(0);
  });

  it('refuses a seat that is not one', () => {
    expect(seatEventOf(JSON.stringify({ seat: { ...SEAT, publicAddress: 'https://evil.example/' }, build: 'x' }))).toBeNull();
    expect(seatEventOf('{nope')).toBeNull();
  });
});

describe('the queue state event (amendment 39)', () => {
  it('reads every state the Meta API sends, with its numbers', () => {
    const searching = { state: 'SEARCHING', elapsedSeconds: 4, humanCount: 3, maxPlayers: 16 };
    expect(queueStateEventOf(JSON.stringify(searching))).toEqual(searching);
    expect(queueStateEventOf(JSON.stringify({ ...searching, state: 'EXPANDING_SEARCH' }))?.state).toBe('EXPANDING_SEARCH');
    expect(queueStateEventOf(JSON.stringify({ state: 'FINALIZING_LOBBY' }))).toEqual({ state: 'FINALIZING_LOBBY' });
    expect(queueStateEventOf(JSON.stringify({ state: 'MATCH_FOUND', matchId: 'm' }))).toEqual({ state: 'MATCH_FOUND', matchId: 'm' });
    expect(queueStateEventOf(JSON.stringify({ state: 'WAITING_FOR_SERVER', queuePosition: 2 }))).toEqual({ state: 'WAITING_FOR_SERVER', queuePosition: 2 });
    expect(queueStateEventOf(JSON.stringify({ state: 'WAITING_FOR_SERVER' }))).toEqual({ state: 'WAITING_FOR_SERVER' });
    expect(queueStateEventOf(JSON.stringify({ state: 'ALLOCATING_SERVER' }))).toEqual({ state: 'ALLOCATING_SERVER' });
  });

  it('ignores a searching state without its numbers, an unknown or client-only state, and junk', () => {
    expect(queueStateEventOf(JSON.stringify({ state: 'SEARCHING', elapsedSeconds: 4 }))).toBeNull();
    expect(queueStateEventOf(JSON.stringify({ state: 'SEARCHING', elapsedSeconds: -1, humanCount: 1, maxPlayers: 16 }))).toBeNull();
    for (const state of ['QUEUE_JOINING', 'CONNECTING', 'SYNCHRONIZING', 'QUEUE_ERROR', 'NOPE']) {
      expect(queueStateEventOf(JSON.stringify({ state }))).toBeNull();
    }
    expect(queueStateEventOf('{nope')).toBeNull();
  });
});

describe("the lobby's pure rules", () => {
  it('anchors a countdown at arrival, never past its full length', () => {
    let now = 1000;
    const anchor = makeDeadlineAnchor(() => now);
    expect(anchor(0)).toBeNull();
    expect(anchor(now + LOBBY_RULES.countdownMs * 5)).toBe(now + LOBBY_RULES.countdownMs);
    now += 500;
    expect(anchor(now + LOBBY_RULES.countdownMs * 5)).toBe(now + LOBBY_RULES.countdownMs);
  });

  it('trims and caps the seed text', () => {
    expect(clampSeedText(`  ${'x'.repeat(LOBBY_RULES.seedTextMax + 5)}  `)).toHaveLength(LOBBY_RULES.seedTextMax);
  });
});
