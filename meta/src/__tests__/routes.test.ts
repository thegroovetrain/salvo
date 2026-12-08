// The Meta API's routes over the in-memory link (Story 13.3): CORS, the solo
// play route and the dev-only routes. No Redis, no game server.
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { FORM_FAILED_ERROR, NAME_MAX, PROTOCOL_VERSION, type PlayErrorResponse, type PlaySeatResponse } from '@salvo/shared';
import { createApp } from '../app.js';
import { corsHeaders } from '../cors.js';
import { MatchFormer } from '../formMatch.js';
import { openGate } from '../createThrottle.js';
import { openDoor } from '../door.js';
import { liveServers } from '../registry.js';
import { parseSettings } from '../settings.js';
import { FakeLink, announcement, memoryLog, seatsEveryone } from './fakeLink.js';

const PORTAL = 'http://portal.test';
const BUILD = { version: '9.9.9-test', build: 'abc123' };

interface Stack {
  base: string;
  link: FakeLink;
  close(): Promise<void>;
}

async function boot(opts: { dev?: boolean; link?: FakeLink } = {}): Promise<Stack> {
  const link = opts.link ?? new FakeLink();
  const former = new MatchFormer({
    port: link, metaId: 'meta-a', region: 'us', log: memoryLog(),
    hostTimeoutMs: 300, hostStartByMs: 200, replyWaitSec: 0.05, retryDelayMs: 10,
  });
  former.start();
  const app = createApp({
    build: BUILD,
    portalOrigins: [PORTAL],
    play: { former, door: openDoor, admitCreate: openGate },
    dev: opts.dev ? { former, door: openDoor, servers: () => liveServers(link), metaId: 'meta-a' } : undefined,
  });
  const server: Server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', () => r()));
  return {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    link,
    close: async () => {
      await new Promise<void>((r) => server.close(() => r()));
      await former.stop();
    },
  };
}

function post(base: string, path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const stacks: Stack[] = [];
async function stack(opts?: { dev?: boolean; link?: FakeLink }): Promise<Stack> {
  const s = await boot(opts);
  stacks.push(s);
  return s;
}
afterEach(async () => {
  await Promise.all(stacks.splice(0).map((s) => s.close()));
});

function liveLink(): FakeLink {
  const link = new FakeLink();
  const gs = announcement({ id: 'gs1' });
  link.addServer(gs, seatsEveryone(gs));
  return link;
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
    const s = await stack({ link: liveLink() });
    const pre = await fetch(`${s.base}/play/solo`, {
      method: 'OPTIONS',
      headers: { Origin: PORTAL, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
    });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe(PORTAL);
    expect(pre.headers.get('access-control-allow-headers')?.toLowerCase()).toContain('content-type');
    const res = await post(s.base, '/play/solo', { pv: PROTOCOL_VERSION }, { Origin: PORTAL });
    expect(res.headers.get('access-control-allow-origin')).toBe(PORTAL);
  });

  it('gives a foreign origin no allow header — on the preflight, the answer, or a refusal', async () => {
    const s = await stack({ link: liveLink() });
    const foreign = { Origin: 'http://evil.test' };
    const pre = await fetch(`${s.base}/play/solo`, { method: 'OPTIONS', headers: { ...foreign, 'Access-Control-Request-Method': 'POST' } });
    expect(pre.headers.get('access-control-allow-origin')).toBeNull();
    expect((await post(s.base, '/play/solo', { pv: PROTOCOL_VERSION }, foreign)).headers.get('access-control-allow-origin')).toBeNull();
    expect((await post(s.base, '/play/solo', { pv: -1 }, foreign)).headers.get('access-control-allow-origin')).toBeNull();
    expect((await fetch(`${s.base}/health`, { headers: foreign })).headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('POST /play/solo', () => {
  it('hands back one seat that names the game server', async () => {
    const s = await stack({ link: liveLink() });
    const res = await post(s.base, '/play/solo', { pv: PROTOCOL_VERSION, name: 'ADA', cls: 'bismarck' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as PlaySeatResponse;
    expect(body.seat.publicAddress).toBe('game-1.test:2567');
    expect(body.seat.sessionId).toBeTruthy();
    // One captain, bot-filled, in the solo mode: the same path with one captain.
    expect(s.link.pushed[0].request).toMatchObject({ mode: 'soloVsAi', expectedCaptains: 1, botFill: true });
  });

  it('refuses a stale or missing protocol version before anything is asked of a game server', async () => {
    const s = await stack({ link: liveLink() });
    for (const body of [{ pv: PROTOCOL_VERSION - 1 }, { name: 'ADA' }]) {
      const res = await post(s.base, '/play/solo', body);
      expect(res.ok).toBe(false);
      expect(((await res.json()) as PlayErrorResponse).kind).toBe('version');
    }
    expect(s.link.pushed).toHaveLength(0);
  });

  it('says the form-failed sentence when no game server is live', async () => {
    const s = await stack();
    const res = await post(s.base, '/play/solo', { pv: PROTOCOL_VERSION });
    expect(res.ok).toBe(false);
    expect(await res.json()).toEqual({ error: FORM_FAILED_ERROR, kind: 'unavailable' });
  });

  it('lets nothing a browser sent reach the link unsanitized', async () => {
    const s = await stack({ link: liveLink() });
    await post(s.base, '/play/solo', {
      pv: PROTOCOL_VERSION,
      name: '  ‮EVIL​ NAME THAT IS FAR TOO LONG  ',
      cls: { $ne: null },
      horn: 42,
      shift: 'not-a-shift',
      botFill: false,
      mode: 'private',
      mapSeed: 7,
      matchOverride: { sandbox: true },
      expectedCaptains: 99,
      metaId: 'someone-else',
      captains: [{}, {}, {}],
    });
    const { request } = s.link.pushed[0];
    expect(request.captains).toHaveLength(1);
    const captain = request.captains[0];
    expect(Object.keys(captain).sort()).toEqual(['cls', 'horn', 'name', 'shift']);
    expect(captain.name).not.toMatch(/\p{C}/u);
    expect(Array.from(captain.name ?? '').length).toBeLessThanOrEqual(NAME_MAX);
    for (const field of [captain.cls, captain.horn, captain.shift]) expect(typeof field).toBe('string');
    // The match's own shape is the route's, never the body's.
    expect(request).toMatchObject({ mode: 'soloVsAi', botFill: true, expectedCaptains: 1, metaId: 'meta-a' });
    expect(request.mapSeed).toBeUndefined();
    expect(request).not.toHaveProperty('matchOverride');
  });

  it('answers a body that is not JSON, or not an object, as a bad request', async () => {
    const s = await stack({ link: liveLink() });
    for (const body of ['{not json', '[1,2,3]']) {
      const res = await post(s.base, '/play/solo', body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as PlayErrorResponse).kind).toBe('bad-request');
    }
    expect(s.link.pushed).toHaveLength(0);
  });
});

describe('the dev-only routes', () => {
  it('do not exist unless the Meta API was started with them', async () => {
    const s = await stack({ link: liveLink() });
    expect((await fetch(`${s.base}/dev/servers`)).status).toBe(404);
    expect((await post(s.base, '/dev/host', { captains: 2 })).status).toBe(404);
    expect(s.link.pushed).toHaveLength(0);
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

  it('show the registry and host a match on a named server', async () => {
    const link = liveLink();
    const gs2 = announcement({ id: 'gs2', address: 'game-2.test', matches: 5 });
    link.addServer(gs2, seatsEveryone(gs2));
    const s = await stack({ dev: true, link });
    const seen = (await (await fetch(`${s.base}/dev/servers`)).json()) as { servers: Array<{ id: string }> };
    expect(seen.servers.map((x) => x.id).sort()).toEqual(['gs1', 'gs2']);
    // Named: the busier server, which server choice alone would not pick.
    const res = await post(s.base, '/dev/host', { captains: 2, server: 'gs2' });
    const body = (await res.json()) as { ok: boolean; serverId: string; seats: unknown[] };
    expect(body).toMatchObject({ ok: true, serverId: 'gs2' });
    expect(body.seats).toHaveLength(2);
    expect((await post(s.base, '/dev/host', { captains: 0 })).status).toBe(400);
    expect((await post(s.base, '/dev/host', { captains: 2, server: 'gone' })).status).toBe(503);
  });
});
