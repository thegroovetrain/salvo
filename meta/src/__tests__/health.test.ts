import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { buildId, readBuildInfo } from '../buildInfo.js';

describe('GET /health', () => {
  let server: Server;
  let base: string;
  const build = { version: '9.9.9-test', build: 'abc123' };

  beforeAll(async () => {
    server = createApp({ build }).listen(0, '127.0.0.1');
    await new Promise<void>((r) => server.once('listening', () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('answers ok with the build it was given — no Redis needed', async () => {
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, version: build.version, build: build.build });
  });
});

describe('build info', () => {
  it('prefers HC_BUILD, then RENDER_GIT_COMMIT, else a non-empty fallback', () => {
    expect(buildId({ HC_BUILD: 'x1', RENDER_GIT_COMMIT: 'r1' })).toBe('x1');
    expect(buildId({ HC_BUILD: ' ', RENDER_GIT_COMMIT: 'r1' })).toBe('r1');
    expect(buildId({}).length).toBeGreaterThan(0);
  });

  it('reads the repo version', () => {
    expect(readBuildInfo({}).version).toMatch(/^\d+\.\d+\.\d+/);
  });
});
