// THE SITE'S GAME LOADER (Story 13.5; R1, R2, R10): which build's mount entry a
// seat loads (the named build when the Portal lists it, current or previous;
// else the current; the dev server's own), and what loading does to the page
// (the remembered page kept, `/play/<roomId>`, a bare `#app`, the seat handed
// over; a failed mount goes to the front page).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { LinkSeat } from '@salvo/shared';
import { PLAY_STORAGE, type MountOptions } from '../play/mountContract.js';
import {
  DEV_MOUNT_URL,
  chooseMountUrl,
  forgetManifest,
  fetchManifest,
  loadGame,
  mountUrlOf,
  parseManifest,
  resetLoader,
} from '../site/play/loader.js';

const seat: LinkSeat = { name: 'arena', sessionId: 's', roomId: 'ROOM42', processId: 'p', publicAddress: 'game.example:2567' };

beforeEach(() => {
  sessionStorage.clear();
  resetLoader();
  forgetManifest();
  history.replaceState(null, '', '/guide/ships?x=1#top');
  document.body.innerHTML = '<header class="site-bar"></header><main id="page"></main>';
});

afterEach(() => vi.restoreAllMocks());

describe('which game build a seat loads', () => {
  const manifest = { current: 'cur1', previous: 'prev0' };

  it("the seat's build when the Portal lists it, current or previous", () => {
    expect(chooseMountUrl('cur1', manifest, false)).toBe(mountUrlOf('cur1'));
    expect(chooseMountUrl('prev0', manifest, false)).toBe(mountUrlOf('prev0'));
  });

  it('the current build when the seat names one the Portal no longer has, or none', () => {
    expect(chooseMountUrl('gone9', manifest, false)).toBe(mountUrlOf('cur1'));
    expect(chooseMountUrl('', manifest, false)).toBe(mountUrlOf('cur1'));
  });

  it('with no manifest, the named build, else nothing', () => {
    expect(chooseMountUrl('abc', null, false)).toBe(mountUrlOf('abc'));
    expect(chooseMountUrl('', null, false)).toBeNull();
  });

  it("the dev server's own entry in dev", () => {
    expect(chooseMountUrl('abc', manifest, true)).toBe(DEV_MOUNT_URL);
  });

  it('reads the manifest leniently and refuses a malformed one', () => {
    expect(parseManifest({ current: { commit: 'a1', files: [] } })).toEqual({ current: 'a1', previous: null });
    expect(parseManifest({ current: { commit: 'a1' }, previous: { commit: 'b2' } })).toEqual({ current: 'a1', previous: 'b2' });
    expect(parseManifest({ current: { commit: '../x' } })).toBeNull();
    expect(parseManifest(null)).toBeNull();
  });

  it('fetches builds.json once per page life; an unreadable one is null', async () => {
    const fetchImpl = vi.fn(async () => new Response('nope', { status: 404 }));
    expect(await fetchManifest(fetchImpl as unknown as typeof fetch)).toBeNull();
    await fetchManifest(fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('loading the game on a seat', () => {
  it('keeps the remembered page, moves to /play/<roomId>, empties the page to #app and hands over the seat', async () => {
    const teardown = vi.fn();
    let got: MountOptions | null = null;
    let bodyAtMount = '';
    const importMount = vi.fn(async () => ({
      mountGame: async (opts: MountOptions) => {
        got = opts;
        bodyAtMount = document.body.innerHTML;
      },
    }));
    await loadGame({ seat, build: 'abc', private: false, queues: [{ kind: 'casual', size: 'solo' }] }, { teardown, importMount });
    expect(teardown).toHaveBeenCalledTimes(1);
    expect(location.pathname).toBe('/play/ROOM42');
    expect(bodyAtMount).toBe('<div id="app"></div>');
    expect(sessionStorage.getItem(PLAY_STORAGE.returnTo)).toBe('/guide/ships?x=1#top');
    expect(got).toEqual({ kind: 'seat', seat, private: false, returnTo: '/guide/ships?x=1#top', queues: [{ kind: 'casual', size: 'solo' }] });
  });

  it('remembers the front page after a private lobby', async () => {
    let got: MountOptions | null = null;
    await loadGame({ seat, build: '', private: true, queues: [] }, {
      teardown: vi.fn(),
      importMount: async () => ({ mountGame: async (o: MountOptions) => void (got = o) }),
    });
    expect(got).toMatchObject({ private: true, returnTo: '/' });
  });

  it('a mount that cannot load, or exports no mountGame, goes to the front page', async () => {
    const fail = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await loadGame({ seat, build: 'abc', private: false, queues: [] }, { teardown: vi.fn(), fail, importMount: async () => ({}) });
    expect(fail).toHaveBeenCalledTimes(1);
    resetLoader();
    await loadGame({ seat, build: 'abc', private: false, queues: [] }, {
      teardown: vi.fn(),
      fail,
      importMount: async () => {
        throw new Error('404');
      },
    });
    expect(fail).toHaveBeenCalledTimes(2);
  });
});
