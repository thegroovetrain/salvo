// THE SITE LETS GO OF EVERYTHING BEFORE THE GAME (Story 13.5 review fix F5):
// `site/main.ts`'s teardown runs the stop of every frame behavior it started —
// the menu and the server tooltip included — each in its own try, so one that
// throws never keeps the rest from running; and a lobby page whose chunk
// cannot be imported is handed off like a dead invite. `main.ts` boots on
// import, so the frame starters and the play flow are stand-ins here.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { PlayFlowDeps } from '../site/play/flow.js';

const h = vi.hoisted(() => ({
  deps: null as PlayFlowDeps | null,
  stopped: [] as string[],
  lobbyPageFailed: vi.fn(),
}));

vi.mock('../site/menu.js', () => ({
  menuEls: () => ({}),
  startMenu: () => () => void h.stopped.push('menu'),
  startBarScroll: () => () => {
    h.stopped.push('barScroll');
    throw new Error('a broken stop');
  },
}));
vi.mock('../site/serverTip.js', () => ({
  serverTipEls: () => ({}),
  startServerTip: () => () => void h.stopped.push('serverTip'),
}));
vi.mock('../site/live.js', () => ({
  startFront: () => () => undefined,
  startLiveCount: () => () => void h.stopped.push('liveCount'),
}));
vi.mock('../site/setup.js', () => ({
  paintSetupButton: () => undefined,
  startSetupButton: () => () => void h.stopped.push('setup'),
}));
vi.mock('../site/play/flow.js', () => ({
  startPlayFlow: (deps: PlayFlowDeps) => {
    h.deps = deps;
    return { lobbyPageFailed: h.lobbyPageFailed };
  },
}));

beforeEach(() => {
  h.deps = null;
  h.stopped = [];
  h.lobbyPageFailed.mockClear();
  document.body.innerHTML = '<header class="site-bar"></header><main id="page" data-page="privacy"></main>';
  history.replaceState(null, '', '/');
});

afterEach(() => {
  vi.restoreAllMocks();
  history.replaceState(null, '', '/');
});

async function boot(): Promise<typeof import('../site/main.js')> {
  vi.resetModules();
  return import('../site/main.js');
}

describe("the site's teardown", () => {
  it('runs every stop — the menu and the server tooltip too — and a throwing stop never skips the rest', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await boot();
    expect(h.deps).not.toBeNull();
    h.deps?.teardown();
    expect(h.stopped).toEqual(expect.arrayContaining(['menu', 'barScroll', 'liveCount', 'serverTip', 'setup']));
    expect(h.stopped.indexOf('barScroll')).toBeLessThan(h.stopped.indexOf('setup'));
  });
});

describe("the lobby page's chunk", () => {
  it("cannot be imported: handed off like a dead invite, with the address's code", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const main = await boot();
    vi.spyOn(main.lobbyChunk, 'load').mockRejectedValue(new Error('chunk 404'));
    history.replaceState(null, '', '/lobby/KRAKEN');
    main.STARTERS.lobby(document.getElementById('page') as HTMLElement);
    await vi.waitFor(() => expect(h.lobbyPageFailed).toHaveBeenCalledWith('KRAKEN'));
  });

  it('a page left before the import fails is not handed off', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const main = await boot();
    let reject: (e: unknown) => void = () => undefined;
    vi.spyOn(main.lobbyChunk, 'load').mockReturnValue(new Promise((_, r) => (reject = r)));
    const stop = main.STARTERS.lobby(document.getElementById('page') as HTMLElement);
    stop();
    reject(new Error('chunk 404'));
    await Promise.resolve();
    await Promise.resolve();
    expect(h.lobbyPageFailed).not.toHaveBeenCalled();
  });
});
