// THE QUEUE JOIN'S OWN LIMIT (epic-13 amendment 14 b): `POST /queue/join` (kind
// casual) is metered per address in a bucket of its own — separate from the match-start
// bucket (a Vs AI join + lobby create), counted once for every copy, rolling, and off
// at 0. Over the in-memory stand-ins: two apps share one set of fakes exactly
// as two copies share one Redis. Every limit here is the TEST's own small
// number; the shipped default is only ever read from its export.

import { afterEach, describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, QUEUE_KIND, type PlayErrorResponse } from '@salvo/shared';
import { COUNTER_KEYS } from '../countersPort.js';
import { QUEUE_JOIN_DEFAULT_LIMIT, resolveQueueJoinLimit } from '../createThrottle.js';
import { world, type World } from './harness.js';
import { askStream, bootHttp, closeAll, post, type HttpCopy, type HttpOptions } from './httpHarness.js';

const LIMIT = 3;
const ADDRESS = '203.0.113.7';
/** The one trusted proxy's header: the address the bucket is keyed on. */
const from = (address: string) => ({ 'X-Forwarded-For': address });

afterEach(closeAll);

const boot = (w: World, o: HttpOptions = {}): Promise<HttpCopy> => bootHttp(w, { proxyHops: 1, ...o });
const body = (extra: Record<string, unknown> = {}) => ({ pv: PROTOCOL_VERSION, name: 'ADA', ...extra });
const join = (copy: HttpCopy, address = ADDRESS): Promise<Response> =>
  post(copy.base, '/queue/join', body({ kind: QUEUE_KIND.casual }), from(address));
const solo = (copy: HttpCopy, address = ADDRESS): Promise<Response> =>
  post(copy.base, '/queue/join', body({ kind: QUEUE_KIND.vsai }), from(address));
const create = (copy: HttpCopy, address = ADDRESS): Promise<Response> => post(copy.base, '/lobby/create', body(), from(address));

async function statuses(n: number, ask: (i: number) => Promise<Response>): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push((await ask(i)).status);
  return out;
}

const all = (n: number, status: number): number[] => Array.from({ length: n }, () => status);

describe('reading the limit', () => {
  it('a non-negative integer is honored, 0 turns it off, anything else is the default', () => {
    expect(QUEUE_JOIN_DEFAULT_LIMIT).toBeGreaterThan(0);
    expect(resolveQueueJoinLimit(undefined)).toBe(QUEUE_JOIN_DEFAULT_LIMIT);
    for (const blank of ['', '   ']) expect(resolveQueueJoinLimit(blank)).toBe(QUEUE_JOIN_DEFAULT_LIMIT);
    expect(resolveQueueJoinLimit('0')).toBe(0);
    expect(resolveQueueJoinLimit(String(QUEUE_JOIN_DEFAULT_LIMIT + 5))).toBe(QUEUE_JOIN_DEFAULT_LIMIT + 5);
    for (const junk of ['-1', '2.5', 'six', 'NaN', '1e999']) expect(resolveQueueJoinLimit(junk)).toBe(QUEUE_JOIN_DEFAULT_LIMIT);
  });
});

describe('the queue join limit', () => {
  it('admits the limit from one address, then answers 429 `throttled` — and pools nobody past it', async () => {
    const w = world();
    const copy = await boot(w, { joinLimit: LIMIT });
    expect(await statuses(LIMIT, () => join(copy))).toEqual(all(LIMIT, 200));
    const refused = await join(copy);
    expect(refused.status).toBe(429);
    expect(((await refused.json()) as PlayErrorResponse).kind).toBe('throttled');
    expect(w.queueStore.pool).toHaveLength(LIMIT);
  });

  it('is counted ONCE across two copies', async () => {
    const w = world();
    const [a, b] = [await boot(w, { joinLimit: LIMIT }), await boot(w, { joinLimit: LIMIT })];
    expect(await statuses(LIMIT, (i) => join(i % 2 === 0 ? a : b))).toEqual(all(LIMIT, 200));
    for (const copy of [a, b]) expect((await join(copy)).status).toBe(429);
    expect(w.counters.size(COUNTER_KEYS.joinThrottle(ADDRESS))).toBe(LIMIT);
  });

  it('runs AFTER the protocol gate: a stale bundle is told to refresh and spends nothing', async () => {
    const w = world();
    const copy = await boot(w, { joinLimit: 1 });
    for (const pv of [PROTOCOL_VERSION + 1, undefined]) {
      const stale = await post(copy.base, '/queue/join', body({ pv, kind: QUEUE_KIND.casual }), from(ADDRESS));
      expect(stale.status).toBe(409);
      expect(((await stale.json()) as PlayErrorResponse).kind).toBe('version');
    }
    expect(w.counters.admits).toBe(0);
    expect((await join(copy)).status).toBe(200);
  });

  it('keeps addresses independent: a throttled neighbor never blocks you', async () => {
    const w = world();
    const copy = await boot(w, { joinLimit: 1 });
    expect((await join(copy)).status).toBe(200);
    expect((await join(copy)).status).toBe(429);
    expect((await join(copy, '203.0.113.8')).status).toBe(200);
  });

  it('meters the join alone: a leave and a stream are never counted', async () => {
    const w = world();
    const copy = await boot(w, { joinLimit: 1 });
    const res = await join(copy);
    const { ticket } = (await res.json()) as { ticket: string };
    expect((await join(copy)).status).toBe(429);
    const before = w.counters.admits;
    expect((await post(copy.base, '/queue/leave', { ticket }, from(ADDRESS))).status).toBe(200);
    expect((await askStream(copy.base, '/queue/stream', ticket, { headers: from(ADDRESS) })).status).toBe(404);
    expect(w.counters.admits).toBe(before);
  });

  it('a limit of 0 turns it off and asks Redis nothing', async () => {
    const w = world();
    const copy = await boot(w, { joinLimit: 0 });
    expect(await statuses(LIMIT * 4, () => join(copy))).toEqual(all(LIMIT * 4, 200));
    expect(w.counters.admits).toBe(0);
  });

  it('with Redis away a join is refused as unavailable — never a pass, never a crash', async () => {
    const w = world();
    const copy = await boot(w, { joinLimit: LIMIT });
    w.counters.down = true;
    const res = await join(copy);
    expect(res.status).toBe(503);
    expect(((await res.json()) as PlayErrorResponse).kind).toBe('unavailable');
    expect(w.queueStore.pool).toEqual([]);
  });
});

describe('two buckets, never one', () => {
  it('an address out of match starts can still join the queue', async () => {
    const w = world();
    const copy = await boot(w, { createLimit: 2, joinLimit: LIMIT });
    expect((await solo(copy)).status).toBe(200);
    expect((await create(copy)).status).toBe(200);
    expect((await solo(copy)).status).toBe(429);
    expect((await create(copy)).status).toBe(429);
    expect(await statuses(LIMIT, () => join(copy))).toEqual(all(LIMIT, 200));
  });

  it('an address out of queue joins can still start a solo match and open a lobby', async () => {
    const w = world();
    const copy = await boot(w, { createLimit: 2, joinLimit: 1 });
    expect((await join(copy)).status).toBe(200);
    expect((await join(copy)).status).toBe(429);
    expect((await solo(copy)).status).toBe(200);
    expect((await create(copy)).status).toBe(200);
  });

  it('each is kept under its own key, shared by every copy', async () => {
    const w = world();
    const [a, b] = [await boot(w, { createLimit: LIMIT, joinLimit: LIMIT }), await boot(w, { createLimit: LIMIT, joinLimit: LIMIT })];
    await join(a);
    await join(b);
    await solo(b);
    expect(COUNTER_KEYS.joinThrottle(ADDRESS)).not.toBe(COUNTER_KEYS.createThrottle(ADDRESS));
    expect(w.counters.size(COUNTER_KEYS.joinThrottle(ADDRESS))).toBe(2);
    expect(w.counters.size(COUNTER_KEYS.createThrottle(ADDRESS))).toBe(1);
  });

  it('one bucket turned off leaves the other on', async () => {
    const w = world();
    const copy = await boot(w, { createLimit: 0, joinLimit: 1 });
    expect((await join(copy)).status).toBe(200);
    expect((await join(copy)).status).toBe(429);
    expect(await statuses(LIMIT, () => solo(copy))).toEqual(all(LIMIT, 200));
  });
});
