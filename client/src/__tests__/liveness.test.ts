// Story 6.6 — the home screen's `/liveness` client: the strict shape guard,
// the clock-skew correction, and the fail-safe live stream (pushed, never
// polled: epic-13 amendment 37).
//
// Everything here is about ONE property: the home screen must never be broken,
// blocked, or lied to by this module. Every failure mode — an outage, a 500, a
// timeout, a proxy's HTML error page, an old server missing a field, a NaN —
// has to arrive at the UI as the SAME thing: `null`, meaning "unavailable, show
// nothing". So most of these tests are shaped as "feed it garbage, assert
// null", deliberately.

import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  LIVENESS_EVENT,
  LIVENESS_HEARTBEAT_MS,
  LIVENESS_STREAM_PATH,
  LIVENESS_UNAVAILABLE_EVENT,
  SSE_HEARTBEAT,
  encodeSseEvent,
  type LivenessPayload,
} from '@salvo/shared';
import {
  LIVENESS_STREAM,
  livenessPath,
  localizeDeadline,
  parseLiveness,
  presenceId,
  skewOffsetMs,
  startLivenessStream,
  type LivenessStream,
  type PageVisibility,
} from '../net/liveness.js';
import { metaUrl } from '../net/meta.js';

/** The URL the stream is opened at: the Meta API's, with the route's path. */
function livenessUrl(countMe = true): string {
  return `${metaUrl()}${livenessPath(countMe)}`;
}

/** A well-formed payload; spread over it to build the malformed variants. */
function payload(over: Partial<LivenessPayload> = {}): LivenessPayload {
  return {
    playersOnline: 23,
    liveGames: 2,
    queue: { pooled: 3, min: 2, cap: 20, deadlineAt: 1_000_000 },
    modes: { standard: { players: 20, games: 1 }, soloVsAi: { players: 3, games: 1 } },
    serverNow: 900_000,
    servers: [{ name: 'US', status: 'online', address: 'game-1.test:2567' }],
    ...over,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the liveness stream — asked of the Meta API', () => {
  it('is the Meta API\'s own origin with the route appended once', () => {
    const url = livenessUrl();
    expect(url.startsWith(metaUrl())).toBe(true);
    expect(url.match(/\/liveness/g)).toHaveLength(1);
    expect(url).not.toContain('//liveness'); // a trailing-slash origin must not double up
    expect(new URL(url).pathname).toBe(LIVENESS_STREAM_PATH);
  });
});

// --- the presence id (Eric ruling 2026-08-18) --------------------------------
//
// `playersOnline` now counts home-screen viewers, who hold no room and no socket
// — so their open stream is their presence, and `?c=` is the tab it is for.

describe('the presence id — the open stream IS the presence', () => {
  it('rides the stream as the `c` query parameter', () => {
    const url = new URL(livenessUrl());
    expect(url.searchParams.get('c')).toBe(presenceId());
    expect(url.searchParams.get('c')).toBeTruthy();
  });

  it('is STABLE for the tab — a fresh id per poll would count one viewer as six', () => {
    const a = new URL(livenessUrl()).searchParams.get('c');
    const b = new URL(livenessUrl()).searchParams.get('c');
    expect(a).toBe(b);
    expect(presenceId()).toBe(a);
  });

  it('is OMITTED by a reader — the pooled wait reads the register without claiming a place in it', () => {
    // Eric ruling 2026-08-18. A queued player keeps a live register, but the
    // server already counts them through their queue-room socket, so beaconing
    // as a home-screen viewer too would count ONE person TWICE and read `2` to
    // somebody sitting alone in the pool.
    const url = new URL(livenessUrl(false));
    expect(url.searchParams.has('c')).toBe(false);
    expect(url.pathname).toBe(LIVENESS_STREAM_PATH);
    expect(url.search).toBe(''); // no stray `?`, so no empty-parameter edge
    // ...and the default is still to COUNT: a poll from the port is a viewer.
    expect(new URL(livenessUrl()).searchParams.get('c')).toBe(presenceId());
  });

  it('carries NO identity: not the callsign, not the colour, nothing persisted', () => {
    localStorage.setItem('hullcracker.name', 'ADMIRAL');
    localStorage.setItem('hullcracker.color', '7');
    localStorage.setItem('hullcracker.class', 'battleship');
    const id = presenceId();
    expect(id).not.toMatch(/ADMIRAL/i);
    expect(id).not.toMatch(/battleship/i);
    // ...and it is not itself persisted — a stored id would be a DEVICE
    // identifier, and per-tab is also the right granularity (two tabs, two
    // viewers).
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) as string;
      expect(localStorage.getItem(key)).not.toBe(id);
    }
    localStorage.clear();
  });

  it('is URL-safe as emitted, so the server reads back exactly what was minted', () => {
    const url = livenessUrl();
    expect(url).toBe(`${url.split('?')[0]}?c=${encodeURIComponent(presenceId())}`);
    expect(new URL(url).searchParams.get('c')).toBe(presenceId());
  });
});

describe('parseLiveness — the strict shape guard', () => {
  it('accepts a well-formed payload and returns it unchanged', () => {
    const p = payload();
    expect(parseLiveness(p)).toBe(p);
  });

  it('keeps a well-formed apiName, and drops a malformed one without failing the read', () => {
    expect(parseLiveness(payload({ apiName: 'meta-name' }))?.apiName).toBe('meta-name');
    for (const bad of [42, '', '   ', 'x'.repeat(10_000), null, {}]) {
      const parsed = parseLiveness(payload({ apiName: bad as unknown as string }));
      expect(parsed, String(bad)).not.toBeNull();
      expect(parsed && 'apiName' in parsed, String(bad)).toBe(false);
    }
  });

  it('accepts `queue: null` — no queue room is the NORMAL empty state, not an error', () => {
    expect(parseLiveness(payload({ queue: null }))).not.toBeNull();
  });

  it('accepts an UNARMED pool (deadlineAt null) — null is load-bearing, not missing', () => {
    const p = payload({ queue: { pooled: 1, min: 2, cap: 20, deadlineAt: null } });
    expect(parseLiveness(p)).not.toBeNull();
  });

  it('accepts an honest ZERO everywhere (a dead server is a valid answer)', () => {
    const p = payload({
      playersOnline: 0,
      liveGames: 0,
      queue: { pooled: 0, min: 2, cap: 20, deadlineAt: null },
      modes: { standard: { players: 0, games: 0 }, soloVsAi: { players: 0, games: 0 } },
    });
    expect(parseLiveness(p)).not.toBeNull();
  });

  it.each([
    ['not an object', 'hello'],
    ['null', null],
    ['an array-ish nothing', undefined],
  ])('rejects %s', (_label, raw) => {
    expect(parseLiveness(raw)).toBeNull();
  });

  it('rejects NON-NUMERIC top-level counts — a NaN on screen is worse than nothing', () => {
    expect(parseLiveness(payload({ playersOnline: '23' as unknown as number }))).toBeNull();
    expect(parseLiveness(payload({ liveGames: NaN }))).toBeNull();
    expect(parseLiveness(payload({ serverNow: null as unknown as number }))).toBeNull();
    expect(parseLiveness(payload({ playersOnline: Infinity }))).toBeNull();
  });

  it('rejects a MISSING field (an older server, a partial response)', () => {
    const p = payload() as unknown as Record<string, unknown>;
    delete p.liveGames;
    expect(parseLiveness(p)).toBeNull();
    const q = payload() as unknown as Record<string, unknown>;
    delete q.queue; // absent is NOT the same as an explicit null
    expect(parseLiveness(q)).toBeNull();
  });

  it('rejects a malformed QUEUE (any non-numeric member)', () => {
    expect(parseLiveness(payload({ queue: { pooled: 'x', min: 2, cap: 20, deadlineAt: null } as never }))).toBeNull();
    expect(parseLiveness(payload({ queue: { pooled: 1, min: 2, cap: 20 } as never }))).toBeNull();
    expect(parseLiveness(payload({ queue: { pooled: 1, min: 2, cap: 20, deadlineAt: 'soon' } as never }))).toBeNull();
  });

  it('rejects malformed MODES, including a missing sub-object', () => {
    expect(parseLiveness(payload({ modes: null as never }))).toBeNull();
    expect(parseLiveness(payload({ modes: { standard: { players: 1, games: 1 } } as never }))).toBeNull();
    expect(
      parseLiveness(payload({ modes: { standard: { players: 1, games: 'x' }, soloVsAi: { players: 0, games: 0 } } as never })),
    ).toBeNull();
  });

  it('accepts the server list in every status, and an EMPTY list (no game server is up)', () => {
    const servers: LivenessPayload['servers'] = [
      { name: 'US 1', status: 'online', address: 'a.test:2567' },
      { name: 'US 2', status: 'down', address: 'b.test' },
      { name: 'EU', status: 'maintenance', address: 'c.test/eu' },
    ];
    expect(parseLiveness(payload({ servers }))).not.toBeNull();
    expect(parseLiveness(payload({ servers: [] }))).not.toBeNull();
  });

  it('rejects the WHOLE payload for a missing list or any malformed row — all or nothing, like every block', () => {
    const p = payload() as unknown as Record<string, unknown>;
    delete p.servers;
    expect(parseLiveness(p)).toBeNull();
    const good = { name: 'US', status: 'online', address: 'a.test' };
    for (const row of [
      null,
      'US',
      { ...good, name: '' },
      { ...good, name: 7 },
      { ...good, status: 'busy' },
      { ...good, address: undefined },
      { ...good, address: 'https://a.test' },
      { ...good, address: 'user@a.test' },
      { ...good, address: 'a.test?x=1' },
    ]) {
      expect(parseLiveness(payload({ servers: [good, row] as never })), JSON.stringify(row)).toBeNull();
    }
    expect(parseLiveness(payload({ servers: { 0: good } as never }))).toBeNull();
  });
});

describe('clock skew — the countdown is correct on a wrong client clock', () => {
  it('measures how far AHEAD the server clock runs', () => {
    expect(skewOffsetMs(payload({ serverNow: 1000 }), 1000)).toBe(0);
    expect(skewOffsetMs(payload({ serverNow: 31_000 }), 1000)).toBe(30_000); // client 30s slow
    expect(skewOffsetMs(payload({ serverNow: 1000 }), 31_000)).toBe(-30_000); // client 30s fast
  });

  it('rewrites deadlineAt into the CLIENT epoch so `deadline - Date.now()` is right', () => {
    // Server says: it is 900_000, and the pool forms at 1_000_000 → 100s away.
    // This client's clock reads 5_000_000 (wildly wrong). The localized deadline
    // must therefore be 5_100_000 — still exactly 100s away by the LOCAL clock.
    const local = localizeDeadline(payload(), 5_000_000);
    expect(local.queue?.deadlineAt).toBe(5_100_000);
    expect((local.queue?.deadlineAt ?? 0) - 5_000_000).toBe(100_000);
  });

  it('never mutates the payload it was handed', () => {
    const p = payload();
    localizeDeadline(p, 5_000_000);
    expect(p.queue?.deadlineAt).toBe(1_000_000);
  });

  it('passes an unarmed pool / absent queue straight through — nothing to move', () => {
    const unarmed = payload({ queue: { pooled: 1, min: 2, cap: 20, deadlineAt: null } });
    expect(localizeDeadline(unarmed, 5_000_000)).toBe(unarmed);
    const none = payload({ queue: null });
    expect(localizeDeadline(none, 5_000_000)).toBe(none);
  });
});

// --- the stream (epic-13 amendment 37: pushed, never polled) ----------------------

const enc = new TextEncoder();

/** A `/liveness/stream` answer: these chunks, then — when `open` — a stream
 *  that stays open, sending the Meta API's heartbeat every few seconds. */
function sseResponse(chunks: string[], open = false): Response {
  let beat: ReturnType<typeof setInterval> | undefined;
  const body = new ReadableStream<Uint8Array>({
    start(ctrl) {
      for (const c of chunks) ctrl.enqueue(enc.encode(c));
      if (!open) ctrl.close();
      else beat = setInterval(() => ctrl.enqueue(enc.encode(SSE_HEARTBEAT)), 5000);
    },
    cancel() {
      clearInterval(beat);
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

const pushed = (p: unknown): string => encodeSseEvent(LIVENESS_EVENT, p);

describe('startLivenessStream — pushed, never polled', () => {
  const streams: LivenessStream[] = [];
  afterEach(() => {
    for (const s of streams.splice(0)) s.stop();
  });
  function follow(seen: Array<LivenessPayload | null>, opts: Parameters<typeof startLivenessStream>[1] = {}): LivenessStream {
    const s = startLivenessStream((p) => seen.push(p), { now: () => 900_000, ...opts });
    streams.push(s);
    return s;
  }

  it('opens the Meta API’s stream with this tab’s presence id, and publishes each pushed payload', async () => {
    const fetchMock = vi.fn(async (_url: string) => sseResponse([pushed(payload()), pushed(payload({ playersOnline: 24 }))], true));
    vi.stubGlobal('fetch', fetchMock);
    const seen: Array<LivenessPayload | null> = [];
    follow(seen);
    await vi.waitFor(() => expect(seen).toHaveLength(2));
    expect(seen.map((p) => p?.playersOnline)).toEqual([23, 24]);
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.origin).toBe(new URL(metaUrl()).origin);
    expect(url.pathname).toBe(LIVENESS_STREAM_PATH);
    expect(url.searchParams.get('c')).toBe(presenceId());
  });

  it('a reader (countMe false) is not present: no `c` on the stream', async () => {
    const fetchMock = vi.fn(async (_url: string) => sseResponse([pushed(payload())], true));
    vi.stubGlobal('fetch', fetchMock);
    const seen: Array<LivenessPayload | null> = [];
    follow(seen, { countMe: false });
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.has('c')).toBe(false);
  });

  it('localizes the deadline against the injected clock before publishing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([pushed(payload())], true)));
    const seen: Array<LivenessPayload | null> = [];
    follow(seen, { now: () => 5_000_000 });
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    expect(seen[0]?.queue?.deadlineAt).toBe(5_100_000);
  });

  it('makes NO further request while the stream is open, however long it stays open', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (_url: string) => sseResponse([pushed(payload())], true));
    vi.stubGlobal('fetch', fetchMock);
    const seen: Array<LivenessPayload | null> = [];
    follow(seen);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(seen).toHaveLength(1);
  });

  it('publishes NULL when the stream drops, then reconnects with backoff and picks the pushes back up', async () => {
    vi.useFakeTimers();
    let attempt = 0;
    const fetchMock = vi.fn(async () => (++attempt === 1 ? sseResponse([pushed(payload())]) : sseResponse([pushed(payload({ playersOnline: 7 }))], true)));
    vi.stubGlobal('fetch', fetchMock);
    const seen: Array<LivenessPayload | null> = [];
    follow(seen);
    await vi.advanceTimersByTimeAsync(0);
    expect(seen.map((p) => p?.playersOnline ?? null)).toEqual([23, null]);
    expect(fetchMock).toHaveBeenCalledTimes(1); // the reconnect waits its backoff
    await vi.advanceTimersByTimeAsync(LIVENESS_STREAM.retryFirst);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(seen.at(-1)?.playersOnline).toBe(7);
  });

  /** The times (ms from the first request, to 100 ms) of every request the
   *  stream makes over `spanMs`, answered by `answer`. */
  async function requestTimes(answer: () => Promise<Response>, spanMs: number): Promise<number[]> {
    vi.useFakeTimers();
    const fetchMock = vi.fn(answer);
    vi.stubGlobal('fetch', fetchMock);
    follow([]);
    await vi.advanceTimersByTimeAsync(0);
    const times: number[] = [0];
    let last = fetchMock.mock.calls.length;
    for (let t = 100; t <= spanMs; t += 100) {
      await vi.advanceTimersByTimeAsync(100);
      if (fetchMock.mock.calls.length !== last) {
        last = fetchMock.mock.calls.length;
        times.push(t);
      }
    }
    return times;
  }

  const gapsOf = (times: number[]): number[] => times.slice(1).map((t, i) => t - times[i]);

  it('backs off: failed reconnects wait longer and longer, never a fixed poll', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    const gaps = gapsOf(await requestTimes(async () => new Response('', { status: 503 }), 10 * 60_000));
    expect(gaps.length).toBeGreaterThan(2);
    expect(gaps[1]).toBeGreaterThan(gaps[0]);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(LIVENESS_STREAM.retryMax + 100);
  });

  it('jitters every reconnect: each wait is drawn from [0, the backoff delay]', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const gaps = gapsOf(await requestTimes(async () => new Response('', { status: 503 }), 5 * 60_000));
    expect(gaps[0]).toBeLessThan(LIVENESS_STREAM.retryFirst);
    expect(gaps[1]).toBeLessThan(LIVENESS_STREAM.retryFirst * 2);
    expect(Math.max(...gaps)).toBeLessThan(LIVENESS_STREAM.retryMax);
  });

  it('a 200 that ENDS without a payload is a failure: the delay keeps growing, no reconnect storm', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // the average draw
    const span = 5 * 60_000;
    const times = await requestTimes(async () => sseResponse([SSE_HEARTBEAT]), span);
    const gaps = gapsOf(times);
    expect(gaps[1]).toBeGreaterThan(gaps[0]);
    // At most: the doublings up to the cap, then one per half-cap wait.
    const doublings = Math.ceil(Math.log2(LIVENESS_STREAM.retryMax / LIVENESS_STREAM.retryFirst));
    expect(times.length).toBeLessThanOrEqual(doublings + span / (LIVENESS_STREAM.retryMax / 2) + 2);
  });

  it('a 200 that STALLS without a payload is a failure too: the delay keeps growing', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    const silent = (): Response => new Response(new ReadableStream<Uint8Array>(), { status: 200, headers: { 'content-type': 'text/event-stream' } });
    const gaps = gapsOf(await requestTimes(async () => silent(), 5 * 60_000));
    expect(gaps.length).toBeGreaterThan(2);
    expect(gaps[2]).toBeGreaterThan(gaps[1]);
    expect(gaps[1]).toBeGreaterThan(gaps[0]);
  });

  it('waits out several of the Meta API’s heartbeats before calling a quiet stream stalled', () => {
    expect(LIVENESS_STREAM.stallTimeout).toBeGreaterThanOrEqual(LIVENESS_HEARTBEAT_MS * 3);
  });

  it('an `unavailable` event publishes NULL and keeps the stream: the next push is picked up with no new request', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () =>
      sseResponse([pushed(payload()), encodeSseEvent(LIVENESS_UNAVAILABLE_EVENT, null), pushed(payload({ playersOnline: 24 }))], true),
    );
    vi.stubGlobal('fetch', fetchMock);
    const seen: Array<LivenessPayload | null> = [];
    follow(seen);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(seen.map((p) => p?.playersOnline ?? null)).toEqual([23, null, 24]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fails SAFE: a network error, a non-2xx and a malformed event are all just "unavailable"', async () => {
    for (const answer of [
      async () => {
        throw new Error('offline');
      },
      async () => new Response('', { status: 500 }),
      async () => sseResponse([encodeSseEvent(LIVENESS_EVENT, { playersOnline: 'lots' })], true),
      async () => sseResponse([`event: ${LIVENESS_EVENT}\ndata: <html>\n\n`], true),
    ]) {
      vi.stubGlobal('fetch', vi.fn(answer));
      const seen: Array<LivenessPayload | null> = [];
      const s = follow(seen);
      await vi.waitFor(() => expect(seen.length).toBeGreaterThan(0));
      expect(seen[0]).toBeNull();
      s.stop();
    }
  });

  it('a THROWING consumer does not kill the stream', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([pushed(payload()), pushed(payload())], true)));
    let calls = 0;
    streams.push(
      startLivenessStream(() => {
        calls++;
        throw new Error('the home blew up');
      }),
    );
    await vi.waitFor(() => expect(calls).toBe(2));
  });

  it('stop() aborts the request in the air, publishes nothing more and never reconnects', async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const fetchMock = vi.fn((_url: string, init: { signal: AbortSignal }) => {
      signals.push(init.signal);
      return new Promise<Response>(() => undefined); // a server that never answers
    });
    vi.stubGlobal('fetch', fetchMock);
    const seen: Array<LivenessPayload | null> = [];
    const s = follow(seen);
    await vi.advanceTimersByTimeAsync(0);
    expect(signals[0].aborted).toBe(false);
    s.stop();
    s.stop(); // idempotent
    expect(signals[0].aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([]);
  });
});

// --- a hidden tab lets go (Eric 2026-12-20) ---------------------------------------

/** A tab whose visibility the test flips. */
function fakeVisibility(hidden = false): PageVisibility & { set(hidden: boolean): void; setQuietly(hidden: boolean): void; listeners: number } {
  const listeners = new Set<() => void>();
  return {
    isHidden: () => hidden,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next) {
      hidden = next;
      for (const l of listeners) l();
    },
    /** The state changes but its event has not arrived yet (a page waking from sleep). */
    setQuietly(next) {
      hidden = next;
    },
    get listeners() {
      return listeners.size;
    },
  };
}

describe('startLivenessStream — a hidden tab lets go of the stream', () => {
  const streams: LivenessStream[] = [];
  afterEach(() => {
    for (const s of streams.splice(0)) s.stop();
  });

  /** A stream with an injected tab, answered by an open stream that pushes
   *  `playersOnline` = the request's number; every request's signal is kept. */
  function setup(tab: ReturnType<typeof fakeVisibility>, answer?: (n: number) => Promise<Response>) {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const fetchMock = vi.fn((_url: string, init: { signal: AbortSignal }) => {
      signals.push(init.signal);
      return answer ? answer(signals.length) : Promise.resolve(sseResponse([pushed(payload({ playersOnline: signals.length }))], true));
    });
    vi.stubGlobal('fetch', fetchMock);
    const seen: Array<LivenessPayload | null> = [];
    const s = startLivenessStream((p) => seen.push(p), { now: () => 900_000, visibility: tab });
    streams.push(s);
    return { s, seen, signals, fetchMock };
  }

  it('a brief hide changes nothing: the stream stays open and nothing is re-asked', async () => {
    const tab = fakeVisibility();
    const { seen, signals, fetchMock } = setup(tab);
    await vi.advanceTimersByTimeAsync(0);
    tab.set(true);
    await vi.advanceTimersByTimeAsync(LIVENESS_STREAM.hiddenGrace - 1000);
    tab.set(false);
    await vi.advanceTimersByTimeAsync(LIVENESS_STREAM.hiddenGrace * 2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(signals[0].aborted).toBe(false);
    expect(seen.map((p) => p?.playersOnline ?? null)).toEqual([1]);
  });

  it('a long hide closes the stream, publishes null once and re-asks nothing while hidden', async () => {
    const tab = fakeVisibility();
    const { seen, signals, fetchMock } = setup(tab);
    await vi.advanceTimersByTimeAsync(0);
    tab.set(true);
    await vi.advanceTimersByTimeAsync(LIVENESS_STREAM.hiddenGrace);
    expect(signals[0].aborted).toBe(true);
    expect(seen.map((p) => p?.playersOnline ?? null)).toEqual([1, null]);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(seen).toHaveLength(2);
  });

  it('an overdue timer on a tab already visible again (its event not yet in) does not park', async () => {
    const tab = fakeVisibility();
    const { seen, signals, fetchMock } = setup(tab);
    await vi.advanceTimersByTimeAsync(0);
    tab.set(true);
    tab.setQuietly(false);
    await vi.advanceTimersByTimeAsync(LIVENESS_STREAM.hiddenGrace);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(signals[0].aborted).toBe(false);
    expect(seen.map((p) => p?.playersOnline ?? null)).toEqual([1]);
  });

  it('coming back reopens the stream at once, with no backoff wait', async () => {
    const tab = fakeVisibility();
    const { seen, fetchMock } = setup(tab);
    await vi.advanceTimersByTimeAsync(0);
    tab.set(true);
    await vi.advanceTimersByTimeAsync(LIVENESS_STREAM.hiddenGrace + 60_000);
    tab.set(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(seen.map((p) => p?.playersOnline ?? null)).toEqual([1, null, 2]);
  });

  it('a tab that opens hidden connects, then lets go once the grace has passed', async () => {
    const tab = fakeVisibility(true);
    const { seen, signals, fetchMock } = setup(tab);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(seen).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(LIVENESS_STREAM.hiddenGrace);
    expect(signals[0].aborted).toBe(true);
    expect(seen.at(-1)).toBeNull();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('hidden while waiting out a backoff: it parks, and retries nothing until visible', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    const tab = fakeVisibility(true);
    const { fetchMock } = setup(tab, async () => new Response('', { status: 503 }));
    await vi.advanceTimersByTimeAsync(LIVENESS_STREAM.hiddenGrace);
    const atPark = fetchMock.mock.calls.length;
    expect(atPark).toBeGreaterThan(1); // it was retrying until the grace ran out
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(atPark);
    tab.set(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(atPark + 1);
  });

  it('stop() while parked: nothing published, no request ever, the listener removed', async () => {
    const tab = fakeVisibility();
    const { s, seen, fetchMock } = setup(tab);
    await vi.advanceTimersByTimeAsync(0);
    expect(tab.listeners).toBe(1);
    tab.set(true);
    await vi.advanceTimersByTimeAsync(LIVENESS_STREAM.hiddenGrace);
    const published = seen.length;
    s.stop();
    expect(tab.listeners).toBe(0);
    tab.set(false); // a listener left behind would reconnect here
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(seen).toHaveLength(published);
  });
});
