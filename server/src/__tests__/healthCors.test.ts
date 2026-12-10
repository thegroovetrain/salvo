// THE SITE'S PING READS `/health` CROSS-ORIGIN (Story 13.4, AC 6): the Portal's
// server tooltip times a browser round-trip from the Portal origin, so the
// game server's own Express route has to answer the allow-list CORS — which it
// gets from the Colyseus transport, not from anything on the route. Booted on
// a real Colyseus server so a transport upgrade that stops stamping Express
// answers is caught here, not by a tooltip that silently reads "—".
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Server } from 'colyseus';
import { installCors } from '../cors.js';
import { mountHealth } from '../health.js';

const PORTAL = 'https://portal.test';

let server: Server;
let base: string;

beforeAll(async () => {
  // The matchmaker lazily loads `@pm2/io`, which writes raw objects onto any
  // IPC channel it finds — and a forked vitest worker's channel is vitest's
  // own. `@pm2/io` reuses whatever is filed under this global symbol instead
  // of starting itself, so an inert one keeps it off the channel.
  (globalThis as Record<symbol, unknown>)[Symbol.for('@pm2/io')] ??= { metric: () => undefined };
  installCors([PORTAL]);
  server = new Server({
    greet: false,
    gracefullyShutdown: false,
    express: (app) => mountHealth(app, { version: '9.9.9-test', region: 'test', build: 'abc123' }),
  });
  await server.listen(0, '127.0.0.1');
  const http = (server.transport as unknown as { server: import('node:http').Server }).server;
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await server.transport.shutdown();
});

describe("the game server's /health, read from the Portal", () => {
  it('names an allowed Portal origin back on the answer', async () => {
    const res = await fetch(`${base}/health`, { headers: { Origin: PORTAL } });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe(PORTAL);
    expect(((await res.json()) as { ok: unknown }).ok).toBe(true);
  });

  it('gives a foreign origin no allow-origin header at all', async () => {
    const res = await fetch(`${base}/health`, { headers: { Origin: 'https://evil.test' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('carries labels only: no ops figure is public', async () => {
    const body = (await (await fetch(`${base}/health`)).json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['build', 'ok', 'region', 'version']);
  });
});
