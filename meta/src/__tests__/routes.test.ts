// The Meta API's routes over the in-memory link (Story 13.3): CORS and the
// dev-only routes — where the operator's numbers live (epic-13 amendment 14 a:
// no public `/metrics`). No Redis, no game server. (Solo vs AI's join is
// solo.test.ts.)
import { afterEach, describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, QUEUE_KIND, type GameServerAnnouncement } from '@salvo/shared';
import { corsHeaders } from '../cors.js';
import { serverTotals, type ServerTotals } from '../devRoutes.js';
import { MatchFormer } from '../formMatch.js';
import { liveServers } from '../registry.js';
import { parseSettings } from '../settings.js';
import { announcement, memoryLog, seatsEveryone } from './fakeLink.js';
import { captain, world, type World } from './harness.js';
import { PORTAL, bootHttp, closeAll, post, type HttpCopy } from './httpHarness.js';

const formers: MatchFormer[] = [];
afterEach(async () => {
  await closeAll();
  await Promise.all(formers.splice(0).map((f) => f.stop()));
});

/** One copy asking through the REAL former and reading the REAL registry. */
function stack(w: World, opts: { dev?: boolean } = {}): Promise<HttpCopy> {
  const former = new MatchFormer({
    port: w.link, metaId: 'meta-a', region: 'us', log: memoryLog(),
    hostTimeoutMs: 300, hostStartByMs: 200, replyWaitSec: 0.05, retryDelayMs: 10,
  });
  former.start();
  formers.push(former);
  return bootHttp(w, { former, servers: () => liveServers(w.link), dev: opts.dev });
}

function liveWorld(): World {
  const w = world();
  const gs = announcement({ id: 'gs1' });
  w.link.addServer(gs, seatsEveryone(gs));
  return w;
}

describe('CORS — exact origins only', () => {
  it('decides by exact match', () => {
    expect(corsHeaders(PORTAL, [PORTAL])['Access-Control-Allow-Origin']).toBe(PORTAL);
    expect(corsHeaders('http://evil.test', [PORTAL])).toEqual({});
    expect(corsHeaders(`${PORTAL}.evil.test`, [PORTAL])).toEqual({});
    expect(corsHeaders(`${PORTAL}:8080`, [PORTAL])).toEqual({});
    expect(corsHeaders(undefined, [PORTAL])).toEqual({});
    expect(corsHeaders(PORTAL, [])).toEqual({});
  });

  it("answers the Portal's preflight and names it on the real answer", async () => {
    const s = await stack(liveWorld());
    const pre = await fetch(`${s.base}/queue/join`, {
      method: 'OPTIONS',
      headers: { Origin: PORTAL, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
    });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe(PORTAL);
    expect(pre.headers.get('access-control-allow-headers')?.toLowerCase()).toContain('content-type');
    const res = await post(s.base, '/queue/join', { pv: PROTOCOL_VERSION, kind: QUEUE_KIND.vsai });
    expect(res.headers.get('access-control-allow-origin')).toBe(PORTAL);
  });

  it('gives a foreign origin no allow header — on the preflight, the answer, or a refusal', async () => {
    const s = await stack(liveWorld());
    const foreign = { Origin: 'http://evil.test' };
    const pre = await fetch(`${s.base}/queue/join`, { method: 'OPTIONS', headers: { ...foreign, 'Access-Control-Request-Method': 'POST' } });
    expect(pre.headers.get('access-control-allow-origin')).toBeNull();
    expect((await post(s.base, '/queue/join', { pv: PROTOCOL_VERSION, kind: QUEUE_KIND.vsai }, foreign)).headers.get('access-control-allow-origin')).toBeNull();
    expect((await post(s.base, '/queue/join', { pv: -1, kind: QUEUE_KIND.vsai }, foreign)).headers.get('access-control-allow-origin')).toBeNull();
    expect((await fetch(`${s.base}/health`, { headers: foreign })).headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('serverTotals — the registry added up', () => {
  it('is all zeros with no server', () => {
    const totals = serverTotals([]);
    expect(totals.servers).toBe(0);
    expect([totals.open, totals.capacity, totals.matches, totals.players]).toEqual([0, 0, 0, 0]);
    expect(totals.tick).toEqual({ p95: 0, max: 0 });
    expect(totals.load).toEqual({ p95: 0, max: 0 });
  });

  it('sums the counts, counts only OPEN servers as open, and reports the worst server’s timings', () => {
    const one = announcement({ id: 'gs1', capacity: 4, matches: 1, players: 2, tick: { p50: 1, p95: 5, max: 30 }, load: { p50: 1, p95: 3, max: 9 } });
    const two = announcement({ id: 'gs2', capacity: 8, matches: 2, players: 4, open: false, tick: { p50: 2, p95: 9, max: 12 }, load: { p50: 2, p95: 7, max: 8 } });
    expect(serverTotals([one, two])).toEqual({
      servers: 2, open: 1, capacity: 12, matches: 3, players: 6,
      tick: { p95: 9, max: 30 }, load: { p95: 7, max: 9 },
    } satisfies ServerTotals);
  });
});

describe('the dev-only routes', () => {
  it('answer 503 when Redis cannot be read — never an unhandled rejection', async () => {
    const w = liveWorld();
    const s = await bootHttp(w, {
      dev: true,
      servers: () => Promise.reject(new Error('redis is down')),
      former: { form: () => Promise.reject(new Error('redis is down')) },
    });
    expect((await fetch(`${s.base}/dev/servers`)).status).toBe(503);
    expect((await post(s.base, '/dev/host', { captains: 2 })).status).toBe(503);
  });

  it('do not exist unless the Meta API was started with them', async () => {
    const w = liveWorld();
    const s = await stack(w);
    for (const path of ['/dev/servers', '/dev/line', '/dev/queue', '/dev/lobbies']) {
      expect((await fetch(`${s.base}${path}`)).status, path).toBe(404);
    }
    expect((await post(s.base, '/dev/host', { captains: 2 })).status).toBe(404);
    expect(w.link.pushed).toHaveLength(0);
  });

  it('are switched on by HC_DEV_OPTIONS=1 and by nothing else', () => {
    const base = { REDIS_URL: 'redis://localhost:6379' };
    const on = parseSettings({ ...base, HC_DEV_OPTIONS: '1' });
    expect(on.ok && on.settings.devOptions).toBe(true);
    for (const v of [undefined, '', '0', 'true', 'yes']) {
      const off = parseSettings({ ...base, HC_DEV_OPTIONS: v });
      expect(off.ok && off.settings.devOptions).toBe(false);
    }
  });

  it('GET /dev/servers shows every live server’s WHOLE announcement — open or closed, capacity, matches, players, tick and load — and the totals', async () => {
    const w = liveWorld();
    const gs2 = announcement({ id: 'gs2', address: 'game-2.test', capacity: 7, matches: 5, players: 11, open: false });
    w.link.addServer(gs2, seatsEveryone(gs2));
    const s = await stack(w, { dev: true });
    const res = await fetch(`${s.base}/dev/servers`);
    expect(res.status).toBe(200);
    const seen = (await res.json()) as { metaId: string; servers: GameServerAnnouncement[]; totals: ServerTotals };
    const live = await liveServers(w.link);
    expect(seen.metaId).toBe('meta-test');
    expect(seen.servers.map((x) => x.id).sort()).toEqual(['gs1', 'gs2']);
    // What the route shows IS the registry: nothing dropped, nothing reshaped.
    expect(seen.servers).toEqual(JSON.parse(JSON.stringify(live)));
    const closed = seen.servers.find((x) => x.id === 'gs2');
    expect(closed).toMatchObject({ open: false, capacity: 7, matches: 5, players: 11, tick: gs2.tick, load: gs2.load });
    expect(seen.totals).toEqual(serverTotals(live));
    expect(seen.totals.open).toBe(1);
  });

  it('GET /dev/line shows how many ready matches wait in the line', async () => {
    const w = world(); // no live server: everything ready waits
    const s = await stack(w, { dev: true });
    const lineOf = async (): Promise<unknown> => (await fetch(`${s.base}/dev/line`)).json();
    expect(await lineOf()).toEqual({ metaId: 'meta-test', held: 0 });
    const tickets = [await s.copy.queue.solo(captain('ONE')), await s.copy.queue.solo(captain('TWO'))];
    await s.copy.settle();
    expect(await lineOf()).toEqual({ metaId: 'meta-test', held: 2 });
    expect(await s.copy.queue.leave(tickets[0])).toBe('left');
    await s.copy.settle();
    expect(await lineOf()).toEqual({ metaId: 'meta-test', held: 1 });
  });

  it('POST /dev/host hosts a match on a named server and never waits in the line', async () => {
    const w = liveWorld();
    const gs2 = announcement({ id: 'gs2', address: 'game-2.test', matches: 5 });
    w.link.addServer(gs2, seatsEveryone(gs2));
    const s = await stack(w, { dev: true });
    // Named: the busier server, which server choice alone would not pick.
    const res = await post(s.base, '/dev/host', { captains: 2, server: 'gs2' });
    const body = (await res.json()) as { ok: boolean; serverId: string; seats: unknown[] };
    expect(body).toMatchObject({ ok: true, serverId: 'gs2' });
    expect(body.seats).toHaveLength(2);
    expect((await post(s.base, '/dev/host', { captains: 0 })).status).toBe(400);
    // A refusal is the answer: nothing is left behind to be asked for later.
    expect((await post(s.base, '/dev/host', { captains: 2, server: 'gone' })).status).toBe(503);
    expect(w.line.order()).toEqual([]);
  });
});
