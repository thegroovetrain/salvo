// Building the map in the worker, and without one (net/mapBuild.ts). The worker
// is a stand-in; the real one is checked in a browser.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const generateMap = vi.hoisted(() => vi.fn((seed: number) => ({ onMainThread: seed })));
vi.mock('@salvo/shared', () => ({ generateMap }));

import { startMapBuild } from '../net/mapBuild';

class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string; preventDefault: () => void }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  asked: unknown[] = [];
  terminated = false;
  constructor(readonly url: URL, readonly options: WorkerOptions) {
    FakeWorker.made.push(this);
  }
  postMessage(m: unknown): void {
    this.asked.push(m);
  }
  terminate(): void {
    this.terminated = true;
  }
}

beforeEach(() => {
  FakeWorker.made = [];
  generateMap.mockClear();
  vi.stubGlobal('Worker', FakeWorker);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('startMapBuild', () => {
  it("resolves with the worker's map, builds none itself, and lets the worker go", async () => {
    const build = startMapBuild(7);
    const [w] = FakeWorker.made;
    expect(w.asked).toEqual([7]);
    const map = { fromWorker: true };
    w.onmessage?.({ data: map });
    expect(await build.map).toBe(map);
    expect(w.terminated).toBe(true);
    expect(generateMap).not.toHaveBeenCalled();
  });

  it.each([
    ['the worker cannot be made', () => vi.stubGlobal('Worker', class { constructor() { throw new Error('blocked'); } }), () => undefined],
    ['there is no Worker at all', () => vi.stubGlobal('Worker', undefined), () => undefined],
    ['the worker fails', () => undefined, () => FakeWorker.made[0].onerror?.({ message: '', preventDefault: () => undefined })],
    ['its answer cannot be read', () => undefined, () => FakeWorker.made[0].onmessageerror?.()],
  ])('%s: the same map is built on the main thread', async (_what, before, after) => {
    before();
    const build = startMapBuild(7);
    after();
    expect(await build.map).toEqual({ onMainThread: 7 });
    expect(FakeWorker.made.every((w) => w.terminated)).toBe(true);
  });

  it('a map that cannot be made at all rejects', async () => {
    vi.stubGlobal('Worker', undefined);
    generateMap.mockImplementationOnce(() => {
      throw new Error('no valid map');
    });
    await expect(startMapBuild(7).map).rejects.toThrow('no valid map');
  });

  it('cancel ends the worker', () => {
    const build = startMapBuild(7);
    build.cancel();
    expect(FakeWorker.made[0].terminated).toBe(true);
  });
});
