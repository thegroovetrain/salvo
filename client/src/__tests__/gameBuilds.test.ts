// @vitest-environment node
//
// THE PREVIOUS GAME BUILD (Story 13.4, spec R6): the post-build step's
// decisions, driven through an injected fetch — no network, no disk.

import { describe, it, expect } from 'vitest';
import { adsTxtProblem, bringPrevious, parseManifest, preloadClosure, type BuildsManifest, type FetchLike } from '../../scripts/gameBuildsLib.mjs';

const ORIGIN = 'https://portal.test';

/** A fake Portal: a map of URL → body (string) or status (number). A throw
 *  value rejects like a network error. */
function portal(routes: Record<string, string | number | Error>): { fetchImpl: FetchLike; asked: string[] } {
  const asked: string[] = [];
  const fetchImpl: FetchLike = async (url) => {
    asked.push(url);
    const r = routes[url];
    if (r instanceof Error) throw r;
    const status = typeof r === 'number' ? r : r === undefined ? 404 : 200;
    const body = typeof r === 'string' ? r : '';
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => body,
      arrayBuffer: async () => new TextEncoder().encode(body).buffer as ArrayBuffer,
    };
  };
  return { fetchImpl, asked };
}

function run(routes: Record<string, string | number | Error>, origin: string | undefined, ours = 'new1') {
  const { fetchImpl, asked } = portal(routes);
  const written: Record<string, string> = {};
  const log: string[] = [];
  const result = bringPrevious({
    origin,
    ours,
    fetchImpl,
    writeFile: (path, bytes) => {
      written[path] = new TextDecoder().decode(bytes);
    },
    log: (l) => log.push(l),
  });
  return { result, written, asked, log };
}

const manifest = (m: BuildsManifest): string => JSON.stringify(m);

describe('bringPrevious', () => {
  it('origin unset: current only, nothing fetched', async () => {
    const r = run({}, undefined);
    await expect(r.result).resolves.toBeUndefined();
    expect(r.asked).toEqual([]);
  });

  it('live manifest 404 (first versioned deploy): current only, one log line', async () => {
    const r = run({ [`${ORIGIN}/game/builds.json`]: 404 }, ORIGIN);
    await expect(r.result).resolves.toBeUndefined();
    expect(r.written).toEqual({});
    expect(r.log).toHaveLength(1);
  });

  it('live current differs from ours: its files are copied and it becomes previous', async () => {
    const r = run(
      {
        [`${ORIGIN}/game/builds.json`]: manifest({ current: { commit: 'old1', files: ['assets/a.js', 'assets/b.css'] } }),
        [`${ORIGIN}/game/old1/assets/a.js`]: 'A',
        [`${ORIGIN}/game/old1/assets/b.css`]: 'B',
      },
      ORIGIN,
    );
    await expect(r.result).resolves.toEqual({ commit: 'old1', files: ['assets/a.js', 'assets/b.css'] });
    expect(r.written).toEqual({ 'old1/assets/a.js': 'A', 'old1/assets/b.css': 'B' });
  });

  it('live current is ours (a rebuild): its previous is kept, ours is not duplicated', async () => {
    const r = run(
      {
        [`${ORIGIN}/game/builds.json`]: manifest({
          current: { commit: 'new1', files: ['assets/n.js'] },
          previous: { commit: 'old1', files: ['assets/a.js'] },
        }),
        [`${ORIGIN}/game/old1/assets/a.js`]: 'A',
      },
      ORIGIN,
    );
    await expect(r.result).resolves.toEqual({ commit: 'old1', files: ['assets/a.js'] });
    expect(Object.keys(r.written)).toEqual(['old1/assets/a.js']);
    expect(r.asked).not.toContain(`${ORIGIN}/game/new1/assets/n.js`);
  });

  it('live current is ours with no previous: nothing to keep', async () => {
    const r = run({ [`${ORIGIN}/game/builds.json`]: manifest({ current: { commit: 'new1', files: [] } }) }, ORIGIN);
    await expect(r.result).resolves.toBeUndefined();
    expect(r.written).toEqual({});
  });

  it('a network error fails the build', async () => {
    const r = run({ [`${ORIGIN}/game/builds.json`]: new Error('ECONNRESET') }, ORIGIN);
    await expect(r.result).rejects.toThrow();
  });

  it('any other status fails the build', async () => {
    const r = run({ [`${ORIGIN}/game/builds.json`]: 503 }, ORIGIN);
    await expect(r.result).rejects.toThrow();
  });

  it('a manifest that is not JSON, or not the shape, fails the build', async () => {
    await expect(run({ [`${ORIGIN}/game/builds.json`]: '<html>' }, ORIGIN).result).rejects.toThrow();
    await expect(run({ [`${ORIGIN}/game/builds.json`]: '{"current":{"commit":"../x","files":[]}}' }, ORIGIN).result).rejects.toThrow();
    await expect(run({ [`${ORIGIN}/game/builds.json`]: '{"current":{"commit":"old1","files":["../etc"]}}' }, ORIGIN).result).rejects.toThrow();
  });

  it('a listed file the live Portal does not have fails the build', async () => {
    const r = run(
      {
        [`${ORIGIN}/game/builds.json`]: manifest({ current: { commit: 'old1', files: ['assets/a.js', 'assets/gone.js'] } }),
        [`${ORIGIN}/game/old1/assets/a.js`]: 'A',
        [`${ORIGIN}/game/old1/assets/gone.js`]: 404,
      },
      ORIGIN,
    );
    await expect(r.result).rejects.toThrow();
  });
});

// The site build emits ads.txt at the root (the ad head belongs to the website,
// Eric 2026-12-10); the post-build step only checks the iff.
describe('the previous build keeps its pv and preload', () => {
  it('a live entry with pv and preload is carried as it is; one without either still parses', async () => {
    const entry = { commit: 'old1', pv: 3, files: ['mount.js', 'assets/a.js'], preload: ['mount.js', 'assets/a.js'] };
    const r = run(
      {
        [`${ORIGIN}/game/builds.json`]: manifest({ current: entry }),
        [`${ORIGIN}/game/old1/mount.js`]: 'M',
        [`${ORIGIN}/game/old1/assets/a.js`]: 'A',
      },
      ORIGIN,
    );
    await expect(r.result).resolves.toEqual(entry);
    expect(parseManifest({ current: { commit: 'old1', files: [] } })).toEqual({ current: { commit: 'old1', files: [] } });
  });

  it('a pv that is not a protocol version, or a preload path that climbs out, fails the build', () => {
    expect(() => parseManifest({ current: { commit: 'a', files: [], pv: '3' } })).toThrow(/pv/);
    expect(() => parseManifest({ current: { commit: 'a', files: [], preload: ['../x.js'] } })).toThrow(/preload/);
  });
});

describe('preloadClosure', () => {
  /** A fake emitted build: path → text, shaped like Vite's minified output. */
  const emitted: Record<string, string> = {
    'mount.js': 'import{a as t}from"./assets/mount-1.js";import"./assets/shared-2.js";export{t as mountGame};',
    'assets/mount-1.js':
      'import{x}from"./shared-2.js";import{y}from "@colyseus/schema";const w=new Worker(new URL("/game/abc123/assets/mapWorker-0.js",import.meta.url),{type:"module"}),r=()=>import("./WebGLRenderer-3.js"),s=()=>import( "./stagedScene-9.js" );',
    'assets/shared-2.js': 'export const x=1;',
    'assets/WebGLRenderer-3.js': 'import{z}from"./Buffer-4.js";export{};',
    'assets/Buffer-4.js': 'export const z=1;',
    'assets/stagedScene-9.js': 'import"./stageOnly-5.js";',
    'assets/stageOnly-5.js': '',
    'assets/play-6.js': 'import("../mount.js");import"./playOnly-7.js";',
    'assets/playOnly-7.js': '',
    'assets/style-8.css': '',
    'assets/mapWorker-0.js': 'self.onmessage=()=>{};',
  };
  const files = Object.keys(emitted);

  it("is mount.js plus every file its static and dynamic imports reach and the workers they start, never the staged scene's, never a bare package", () => {
    expect(preloadClosure('mount.js', files, (f) => emitted[f])).toEqual([
      'assets/Buffer-4.js',
      'assets/WebGLRenderer-3.js',
      'assets/mapWorker-0.js',
      'assets/mount-1.js',
      'assets/shared-2.js',
      'mount.js',
    ]);
  });
});

describe('adsTxtProblem', () => {
  it('passes when ads.txt is at the root exactly when a publisher id is set', () => {
    expect(adsTxtProblem({ configured: true, atRoot: true, inGameDir: false })).toBeNull();
    expect(adsTxtProblem({ configured: false, atRoot: false, inGameDir: false })).toBeNull();
  });

  it('fails a configured build with no ads.txt, and an unconfigured build with one', () => {
    expect(adsTxtProblem({ configured: true, atRoot: false, inGameDir: false })).not.toBeNull();
    expect(adsTxtProblem({ configured: false, atRoot: true, inGameDir: false })).not.toBeNull();
  });

  it('fails when the game build wrote an ads.txt beside the game', () => {
    expect(adsTxtProblem({ configured: true, atRoot: true, inGameDir: true })).not.toBeNull();
    expect(adsTxtProblem({ configured: false, atRoot: false, inGameDir: true })).not.toBeNull();
  });
});
