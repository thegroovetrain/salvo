// THE SITE'S GAME LOADER (Story 13.5; R1, R2 revised, R10): which build's mount
// entry a seat loads (by protocol version first, then the named build when the
// Portal lists it, else the current; the dev server's own), what preloading
// adds, and what loading does to the page (the entry imported BEFORE the site
// lets go; then the remembered page kept, `/play/<roomId>`, a bare `#app`, the
// seat handed over; a failed import or mount leaves for the remembered page
// with the failure words stored).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { LinkSeat } from '@salvo/shared';
import { GAME_FIRST_FACE, MOUNT_ERROR, PLAY_STORAGE, type MountOptions } from '../play/mountContract.js';
import { PLAY_DIALOG, QUEUE_WORDS } from '../site/copy.js';
import {
  DEV_MOUNT_URL,
  IMPORT_TIMEOUT_MS,
  MANIFEST_TIMEOUT_MS,
  chooseMountUrl,
  forgetManifest,
  fetchManifest,
  loadGame,
  mountUrlOf,
  parseManifest,
  prefetchGame,
  resetLoader,
  safeReturnTo,
  type BuildsManifest,
} from '../site/play/loader.js';

const seat: LinkSeat = { name: 'arena', sessionId: 's', roomId: 'ROOM42', processId: 'p', publicAddress: 'game.example:2567' };

beforeEach(() => {
  vi.stubEnv('DEV', false); // the built site's path; the dev server's is chooseMountUrl's `dev`
  sessionStorage.clear();
  resetLoader();
  forgetManifest();
  history.replaceState(null, '', '/guide/ships?x=1#top');
  document.head.querySelectorAll('link[rel="modulepreload"]').forEach((l) => l.remove());
  document.body.innerHTML = '<header class="site-bar"></header><main id="page"></main>';
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const json = (body: unknown) => async () => new Response(JSON.stringify(body), { status: 200 });

describe('which game build a seat loads', () => {
  const manifest: BuildsManifest = {
    current: { commit: 'cur1', pv: 5, preload: [] },
    previous: { commit: 'prev0', pv: 4, preload: [] },
  };

  it('the build whose protocol version is the seat\'s, current first, then previous', () => {
    expect(chooseMountUrl({ build: 'old-server', pv: 5 }, manifest, false)).toBe(mountUrlOf('cur1'));
    expect(chooseMountUrl({ build: 'old-server', pv: 4 }, manifest, false)).toBe(mountUrlOf('prev0'));
  });

  it('with no protocol match, the seat\'s build when listed; else the current build only when the pv is unknown', () => {
    expect(chooseMountUrl({ build: 'prev0', pv: 9 }, manifest, false)).toBe(mountUrlOf('prev0'));
    expect(chooseMountUrl({ build: '', pv: 0 }, manifest, false)).toBe(mountUrlOf('cur1'));
    expect(chooseMountUrl({ build: 'gone9', pv: 0 }, manifest, false)).toBe(mountUrlOf('cur1'));
  });

  it('a known pv that no listed build speaks loads nothing (never a client on another protocol)', () => {
    expect(chooseMountUrl({ build: 'gone9', pv: 9 }, manifest, false)).toBeNull();
    expect(chooseMountUrl({ build: '', pv: 9 }, manifest, false)).toBeNull();
  });

  it("a seat's build that is not commit-shaped never goes into a URL", () => {
    for (const build of ['..', '.', '../evil', 'a/b', 'x'.repeat(65), 'a b', '%2e%2e']) {
      expect(chooseMountUrl({ build, pv: 0 }, null, false), build).toBeNull();
      expect(chooseMountUrl({ build, pv: 0 }, manifest, false), build).toBe(mountUrlOf('cur1'));
    }
    expect(chooseMountUrl({ build: 'abc.def_1-2', pv: 0 }, null, false)).toBe(mountUrlOf('abc.def_1-2'));
    expect(parseManifest({ current: { commit: '..' } })).toBeNull();
  });

  it('an unknown pv (0) never matches a build with no pv', () => {
    const old: BuildsManifest = { current: { commit: 'cur1', pv: 5, preload: [] }, previous: { commit: 'prev0', pv: null, preload: [] } };
    expect(chooseMountUrl({ build: 'gone9', pv: 0 }, old, false)).toBe(mountUrlOf('cur1'));
  });

  it('with no manifest, the named build, else nothing', () => {
    expect(chooseMountUrl({ build: 'abc', pv: 5 }, null, false)).toBe(mountUrlOf('abc'));
    expect(chooseMountUrl({ build: '', pv: 5 }, null, false)).toBeNull();
  });

  it("the dev server's own entry in dev", () => {
    expect(chooseMountUrl({ build: 'abc', pv: 5 }, manifest, true)).toBe(DEV_MOUNT_URL);
  });

  it('reads the manifest leniently: a build without pv or preload still loads; a malformed one is refused', () => {
    expect(parseManifest({ current: { commit: 'a1', files: [] } })).toEqual({ current: { commit: 'a1', pv: null, preload: [] }, previous: null });
    expect(parseManifest({ current: { commit: 'a1', pv: 3, preload: ['mount.js', '../x.js', '/y.js'] }, previous: { commit: 'b2' } })).toEqual({
      current: { commit: 'a1', pv: 3, preload: ['mount.js'] },
      previous: { commit: 'b2', pv: null, preload: [] },
    });
    expect(parseManifest({ current: { commit: '../x' } })).toBeNull();
    expect(parseManifest(null)).toBeNull();
  });

  it('keeps a read manifest for the page life; an unreadable one is null and asked again', async () => {
    const fetchImpl = vi.fn(async () => new Response('nope', { status: 404 }));
    expect(await fetchManifest(fetchImpl as unknown as typeof fetch)).toBeNull();
    await fetchManifest(fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    forgetManifest();
    const ok = vi.fn(json({ current: { commit: 'a1', pv: 3 } }));
    await fetchManifest(ok as unknown as typeof fetch);
    await fetchManifest(ok as unknown as typeof fetch);
    expect(ok).toHaveBeenCalledTimes(1);
  });

  it('a manifest that does not answer in time is null, and the request is aborted', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const hang = vi.fn((_u: unknown, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => undefined);
    });
    const got = fetchManifest(hang as unknown as typeof fetch);
    await vi.advanceTimersByTimeAsync(MANIFEST_TIMEOUT_MS);
    expect(await got).toBeNull();
    expect(signal?.aborted).toBe(true);
  });
});

describe('the manifest at seat time', () => {
  it('is always read again (the page may have outlived a deploy), even with a copy in hand', async () => {
    const first = vi.fn(json({ current: { commit: 'old1', pv: 5 } }));
    await prefetchGame(first as unknown as typeof fetch);
    const now = vi.fn(json({ current: { commit: 'new2', pv: 6 } }));
    let imported = '';
    await loadGame({ seat, build: '', pv: 6, private: false, queues: [] }, {
      teardown: vi.fn(),
      fetchImpl: now as unknown as typeof fetch,
      importMount: async (url) => ((imported = url), { mountGame: async () => undefined }),
    });
    expect(now).toHaveBeenCalledTimes(1);
    expect(imported).toBe(mountUrlOf('new2'));
  });

  it('falls back to the copy read earlier only when the re-read fails', async () => {
    await prefetchGame(json({ current: { commit: 'old1', pv: 5 } }) as unknown as typeof fetch);
    let imported = '';
    await loadGame({ seat, build: '', pv: 5, private: false, queues: [] }, {
      teardown: vi.fn(),
      fetchImpl: (async () => new Response('x', { status: 503 })) as unknown as typeof fetch,
      importMount: async (url) => ((imported = url), { mountGame: async () => undefined }),
    });
    expect(imported).toBe(mountUrlOf('old1'));
  });

  it('a seat whose pv no listed build speaks fails fast into the way out, nothing imported', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const importMount = vi.fn();
    const fail = vi.fn();
    const teardown = vi.fn();
    await loadGame({ seat, build: 'gone9', pv: 9, private: false, queues: [] }, { teardown, fail, importMount, fetchImpl: json({ current: { commit: 'cur1', pv: 5 } }) as unknown as typeof fetch });
    expect(importMount).not.toHaveBeenCalled();
    expect(teardown).not.toHaveBeenCalled();
    expect(fail).toHaveBeenCalledWith('/guide/ships?x=1#top');
    expect(sessionStorage.getItem(PLAY_STORAGE.playFailed)).toBe(QUEUE_WORDS.QUEUE_ERROR);
  });
});

describe('preloading while the captain waits', () => {
  it("adds one modulepreload per file of the current build's preload list, once", async () => {
    const fetchImpl = json({ current: { commit: 'cur1', pv: 5, preload: ['assets/a.js', 'mount.js'] }, previous: { commit: 'prev0', pv: 4, preload: ['mount.js'] } });
    await prefetchGame(fetchImpl as unknown as typeof fetch);
    await prefetchGame(fetchImpl as unknown as typeof fetch);
    const hrefs = [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]')].map((l) => l.getAttribute('href'));
    expect(hrefs).toEqual(['/game/cur1/assets/a.js', '/game/cur1/mount.js']);
  });

  it("asks for the face of the game's first words", async () => {
    const load = vi.fn(() => Promise.resolve([]));
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load } });
    await prefetchGame(json({ current: { commit: 'cur1' } }) as unknown as typeof fetch);
    expect(load).toHaveBeenCalledWith(GAME_FIRST_FACE);
    Reflect.deleteProperty(document, 'fonts');
  });

  it('a build that lists no preload preloads its entry alone', async () => {
    await prefetchGame(json({ current: { commit: 'cur1' } }) as unknown as typeof fetch);
    const hrefs = [...document.head.querySelectorAll('link[rel="modulepreload"]')].map((l) => l.getAttribute('href'));
    expect(hrefs).toEqual(['/game/cur1/mount.js']);
  });
});

describe('loading the game on a seat', () => {
  const manifestFetch = json({ current: { commit: 'cur1', pv: 5 } }) as unknown as typeof fetch;

  it('imports the entry while the site is still up, then keeps the remembered page, moves to /play/<roomId>, empties to #app and hands over the seat', async () => {
    const teardown = vi.fn();
    let got: MountOptions | null = null;
    let bodyAtMount = '';
    let atImport: { torn: boolean; path: string } | null = null;
    const importMount = vi.fn(async (url: string) => {
      atImport = { torn: teardown.mock.calls.length > 0, path: location.pathname };
      expect(url).toBe(mountUrlOf('cur1'));
      return {
        mountGame: async (opts: MountOptions) => {
          got = opts;
          bodyAtMount = document.body.innerHTML;
        },
      };
    });
    await loadGame({ seat, build: 'srv', pv: 5, private: false, queues: [{ kind: 'casual', size: 'solo' }] }, { teardown, importMount, fetchImpl: manifestFetch });
    expect(atImport).toEqual({ torn: false, path: '/guide/ships' });
    expect(teardown).toHaveBeenCalledTimes(1);
    expect(location.pathname).toBe('/play/ROOM42');
    expect(bodyAtMount).toBe('<div id="app"></div>');
    expect(sessionStorage.getItem(PLAY_STORAGE.returnTo)).toBe('/guide/ships?x=1#top');
    expect(got).toEqual({ kind: 'seat', seat, private: false, returnTo: '/guide/ships?x=1#top', queues: [{ kind: 'casual', size: 'solo' }] });
  });

  it('remembers the front page after a private lobby', async () => {
    let got: MountOptions | null = null;
    await loadGame({ seat, build: '', pv: 5, private: true, queues: [] }, {
      teardown: vi.fn(),
      fetchImpl: manifestFetch,
      importMount: async () => ({ mountGame: async (o: MountOptions) => void (got = o) }),
    });
    expect(got).toMatchObject({ private: true, returnTo: '/' });
  });

  it('an entry that cannot be imported, or exports no mountGame: the site is never torn down; the failure words are stored and the remembered page replaces', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const importMount of [async () => Promise.reject(new Error('404')), async () => ({})]) {
      resetLoader();
      sessionStorage.clear();
      const teardown = vi.fn();
      const fail = vi.fn();
      await loadGame({ seat, build: 'abc', pv: 5, private: false, queues: [] }, { teardown, fail, importMount, fetchImpl: manifestFetch });
      expect(teardown).not.toHaveBeenCalled();
      expect(location.pathname).toBe('/guide/ships');
      expect(fail).toHaveBeenCalledWith('/guide/ships?x=1#top');
      expect(sessionStorage.getItem(PLAY_STORAGE.playFailed)).toBe(QUEUE_WORDS.QUEUE_ERROR);
    }
  });

  it('an import that does not finish in time takes the same way out', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const teardown = vi.fn();
    const fail = vi.fn();
    const done = loadGame({ seat, build: 'abc', pv: 5, private: true, queues: [] }, {
      teardown,
      fail,
      fetchImpl: manifestFetch,
      importMount: () => new Promise(() => undefined),
    });
    await vi.advanceTimersByTimeAsync(IMPORT_TIMEOUT_MS);
    await done;
    expect(teardown).not.toHaveBeenCalled();
    expect(fail).toHaveBeenCalledWith('/');
    expect(sessionStorage.getItem(PLAY_STORAGE.playFailed)).toBe(PLAY_DIALOG.unreachable);
  });

  it('a mountGame that rejects leaves for the remembered page with the failure words', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fail = vi.fn();
    await loadGame({ seat, build: 'abc', pv: 5, private: false, queues: [] }, {
      teardown: vi.fn(),
      fail,
      fetchImpl: manifestFetch,
      importMount: async () => ({ mountGame: async () => Promise.reject(new Error('no stage')) }),
    });
    expect(fail).toHaveBeenCalledWith('/guide/ships?x=1#top');
    expect(sessionStorage.getItem(PLAY_STORAGE.playFailed)).toBe(QUEUE_WORDS.QUEUE_ERROR);
  });

  it("a mount refused because another tab holds the session hands over today's at-sea words", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fail = vi.fn();
    await loadGame({ seat, build: 'abc', pv: 5, private: false, queues: [] }, {
      teardown: vi.fn(),
      fail,
      fetchImpl: manifestFetch,
      importMount: async () => ({ mountGame: async () => Promise.reject(new Error(MOUNT_ERROR.sessionBusy)) }),
    });
    expect(fail).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(PLAY_STORAGE.playFailed)).toBe(PLAY_DIALOG.atSea);
  });

  it("the way out also records the tab's last way out, so a later Back into a dead /play/<id> lands there", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fail = vi.fn();
    await loadGame({ seat, build: 'abc', pv: 5, private: false, queues: [] }, { teardown: vi.fn(), fail, fetchImpl: manifestFetch, importMount: async () => ({}) });
    expect(sessionStorage.getItem(PLAY_STORAGE.lastReturnTo)).toBe('/guide/ships?x=1#top');
    expect(fail).toHaveBeenCalledWith('/guide/ships?x=1#top');
  });

  it('a remembered page that is a game URL (or not a site path) is never the way out', () => {
    expect(safeReturnTo('/play/ROOM1')).toBe('/');
    expect(safeReturnTo('/play')).toBe('/');
    expect(safeReturnTo('//evil.example/x')).toBe('/');
    expect(safeReturnTo('/guide?x=1')).toBe('/guide?x=1');
  });

  it('with no fail hook the way out is location.replace', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const replace = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, pathname: '/guide', search: '', hash: '', replace } as unknown as Location);
    await loadGame({ seat, build: 'abc', pv: 5, private: false, queues: [] }, { teardown: vi.fn(), fetchImpl: manifestFetch, importMount: async () => ({}) });
    expect(replace).toHaveBeenCalledWith('/guide');
  });
});
