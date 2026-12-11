// THE `/play/<id>` PAGE'S DECISION (game/resumeOrFront.ts; Story 13.5, R3):
// resume this tab's match or go to the front page, and the cap on the resume.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  importMount,
  ownMountPath,
  playPathRoomId,
  resumeOrFront,
  runPlayPage,
  tokenRoomId,
  type MountModule,
  type PlayPageDeps,
} from '../game/resumeOrFront.js';
import {
  RESUME_MOUNT_KEY,
  RESUME_TOKEN_KEY,
  clearResumeToken,
  isGameMountPath,
  loadResumeMount,
  saveResumeMount,
} from '../net/resumeToken.js';
import { CLIENT_CONFIG } from '../config.js';
import { PLAY_PATH_PREFIX } from '../play/mountContract.js';

const ROOM = 'aB3_x-9Zq';
const TOKEN = `${ROOM}:s3cr3t`;
const playPath = (id: string): string => `${PLAY_PATH_PREFIX}${id}`;
const CAP_MS = CLIENT_CONFIG.boot.resumeCapMs;

describe('resumeOrFront: pathname + stored token', () => {
  it('resumes when the address names the very room the token addresses', () => {
    expect(resumeOrFront(playPath(ROOM), TOKEN)).toEqual({ kind: 'resume', roomId: ROOM });
    expect(resumeOrFront(`${playPath(ROOM)}/`, TOKEN)).toEqual({ kind: 'resume', roomId: ROOM });
  });

  it('goes to the front page with no token', () => {
    expect(resumeOrFront(playPath(ROOM), null)).toEqual({ kind: 'front' });
  });

  it('goes to the front page for another match\'s id', () => {
    expect(resumeOrFront(playPath('someOtherRoom'), TOKEN)).toEqual({ kind: 'front' });
    expect(resumeOrFront(playPath(ROOM.toLowerCase()), TOKEN)).toEqual({ kind: 'front' });
    expect(resumeOrFront(playPath(`${ROOM}x`), TOKEN)).toEqual({ kind: 'front' });
  });

  it('goes to the front page for the bare game path, with or without a token', () => {
    for (const bare of [PLAY_PATH_PREFIX, PLAY_PATH_PREFIX.slice(0, -1), `${PLAY_PATH_PREFIX}index.html`]) {
      expect(resumeOrFront(bare, TOKEN), bare).toEqual({ kind: 'front' });
      expect(resumeOrFront(bare, null), bare).toEqual({ kind: 'front' });
    }
  });

  it('goes to the front page for a deeper path or a path outside the game', () => {
    for (const path of [`${playPath(ROOM)}/extra`, `/lobby/${ROOM}`, `/${ROOM}`, '/', '']) {
      expect(resumeOrFront(path, TOKEN), path).toEqual({ kind: 'front' });
    }
  });

  it('goes to the front page for a token that is not `roomId:token`', () => {
    for (const bad of ['', ROOM, `${ROOM}:`, `:${ROOM}`, ':']) {
      expect(resumeOrFront(playPath(ROOM), bad), bad).toEqual({ kind: 'front' });
    }
  });
});

describe('playPathRoomId / tokenRoomId', () => {
  it('reads the last path segment under the game prefix, decoded', () => {
    expect(playPathRoomId(playPath(ROOM))).toBe(ROOM);
    expect(playPathRoomId(playPath(encodeURIComponent('a b')))).toBe('a b');
    expect(playPathRoomId(playPath('%E0%A4%A'))).toBeNull(); // not decodable
    expect(playPathRoomId(PLAY_PATH_PREFIX)).toBeNull();
  });

  it('reads the room a token addresses', () => {
    expect(tokenRoomId(TOKEN)).toBe(ROOM);
    expect(tokenRoomId(null)).toBeNull();
    expect(tokenRoomId('no-colon')).toBeNull();
  });
});

interface Page {
  deps: PlayPageDeps;
  calls: string[];
  land: () => void;
  fail: () => void;
}

function page(over: Partial<PlayPageDeps> = {}): Page {
  const calls: string[] = [];
  let land: () => void = () => undefined;
  let fail: () => void = () => undefined;
  const p: Page = {
    calls,
    land: () => land(),
    fail: () => fail(),
    deps: {
      resume: (roomId) => {
        calls.push(`resume:${roomId}`);
        return new Promise<void>((resolve, reject) => {
          land = resolve;
          fail = () => reject(new Error('could not rejoin'));
        });
      },
      clearResume: () => calls.push('clear'),
      toFront: () => calls.push('front'),
      capMs: CAP_MS,
      ...over,
    },
  };
  return p;
}

describe('runPlayPage', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('front: goes to the front page and never touches the game or the token', async () => {
    const p = page();
    await expect(runPlayPage({ kind: 'front' }, p.deps)).resolves.toBe('front');
    expect(p.calls).toEqual(['front']);
  });

  it('resume that lands: stays, with the token kept', async () => {
    const p = page();
    const run = runPlayPage({ kind: 'resume', roomId: ROOM }, p.deps);
    p.land();
    await expect(run).resolves.toBe('resumed');
    await vi.advanceTimersByTimeAsync(CAP_MS * 2); // the cap is disarmed
    expect(p.calls).toEqual([`resume:${ROOM}`]);
  });

  it('resume that fails: the token is cleared, then the front page', async () => {
    const p = page();
    const run = runPlayPage({ kind: 'resume', roomId: ROOM }, p.deps);
    p.fail();
    await expect(run).resolves.toBe('front');
    expect(p.calls).toEqual([`resume:${ROOM}`, 'clear', 'front']);
  });

  it('resume that throws before it starts: the same', async () => {
    const p = page({
      resume: () => {
        throw new Error('import exploded');
      },
    });
    await expect(runPlayPage({ kind: 'resume', roomId: ROOM }, p.deps)).resolves.toBe('front');
    expect(p.calls).toEqual(['clear', 'front']);
  });

  it('resume that hangs: the cap sends the page to the front, not before it', async () => {
    const p = page();
    const run = runPlayPage({ kind: 'resume', roomId: ROOM }, p.deps);
    await vi.advanceTimersByTimeAsync(CAP_MS - 1);
    expect(p.calls).toEqual([`resume:${ROOM}`]);
    await vi.advanceTimersByTimeAsync(1);
    await expect(run).resolves.toBe('front');
    expect(p.calls).toEqual([`resume:${ROOM}`, 'clear', 'front']);
  });

  it('the cap ABORTS the resume it gave up on, so a late rejoin cannot launch the match', async () => {
    let seen: AbortSignal | undefined;
    const p = page({
      resume: (_roomId, signal) => {
        seen = signal;
        return new Promise<void>(() => undefined);
      },
    });
    const run = runPlayPage({ kind: 'resume', roomId: ROOM }, p.deps);
    expect(seen?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(CAP_MS);
    await expect(run).resolves.toBe('front');
    expect(seen?.aborted).toBe(true);
  });

  it('a resume that lands in time is never aborted', async () => {
    let seen: AbortSignal | undefined;
    const p = page({
      resume: (_roomId, signal) => {
        seen = signal;
        return Promise.resolve();
      },
    });
    await expect(runPlayPage({ kind: 'resume', roomId: ROOM }, p.deps)).resolves.toBe('resumed');
    await vi.advanceTimersByTimeAsync(CAP_MS * 2);
    expect(seen?.aborted).toBe(false);
  });

  it('a resume that lands or fails AFTER the cap changes nothing', async () => {
    for (const late of ['land', 'fail'] as const) {
      const p = page();
      const run = runPlayPage({ kind: 'resume', roomId: ROOM }, p.deps);
      await vi.advanceTimersByTimeAsync(CAP_MS);
      p[late]();
      await vi.advanceTimersByTimeAsync(0);
      await expect(run).resolves.toBe('front');
      expect(p.calls, late).toEqual([`resume:${ROOM}`, 'clear', 'front']);
    }
  });
});

// Story 13.5 review (F4): a reload resumes on the build the match was mounted
// from, which the seat may have chosen by protocol (the previous build).
describe('the build a reload resumes on', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => vi.unstubAllEnvs());

  const bundled: MountModule = { mountGame: () => Promise.resolve() };
  const foreignMod: MountModule = { mountGame: () => Promise.resolve() };

  function loaders() {
    return { bundled: vi.fn(() => Promise.resolve(bundled)), foreign: vi.fn((_p: string) => Promise.resolve(foreignMod)) };
  }

  it('a kept mount of another build is imported instead of the page\'s own', async () => {
    const l = loaders();
    await expect(importMount('/game/prev1/mount.js', '/game/cur2/mount.js', l)).resolves.toBe(foreignMod);
    expect(l.foreign).toHaveBeenCalledWith('/game/prev1/mount.js');
    expect(l.bundled).not.toHaveBeenCalled();
  });

  it('none kept, or the page\'s own build: the bundled mount', async () => {
    for (const kept of [null, '/game/cur2/mount.js']) {
      const l = loaders();
      await expect(importMount(kept, '/game/cur2/mount.js', l)).resolves.toBe(bundled);
      expect(l.foreign).not.toHaveBeenCalled();
    }
  });

  it('a game build names itself /game/<commit>/mount.js (its base)', () => {
    vi.stubEnv('BASE_URL', '/game/cur2/');
    expect(ownMountPath()).toBe('/game/cur2/mount.js');
  });

  it('only a same-origin /game/<commit>/mount.js path is ever kept or read back', () => {
    for (const ok of ['/game/abc123/mount.js', '/game/dev/mount.js', '/game/a.b_c-d/mount.js']) {
      expect(isGameMountPath(ok)).toBe(true);
    }
    for (const bad of [
      '/mount.js',
      '//evil.example/game/x/mount.js',
      'https://evil.example/game/x/mount.js',
      '/game/../mount.js',
      '/game/./mount.js',
      '/game/x/y/mount.js',
      '/game/x/mount.js?x=1',
      '/game/x/other.js',
      'javascript:alert(1)',
    ]) {
      expect(isGameMountPath(bad)).toBe(false);
    }
    sessionStorage.setItem(RESUME_MOUNT_KEY, 'https://evil.example/game/x/mount.js');
    expect(loadResumeMount()).toBeNull();
    saveResumeMount('/game/abc/mount.js');
    expect(loadResumeMount()).toBe('/game/abc/mount.js');
  });

  it('is forgotten with the token', () => {
    sessionStorage.setItem(RESUME_TOKEN_KEY, TOKEN);
    saveResumeMount('/game/abc/mount.js');
    clearResumeToken();
    expect(loadResumeMount()).toBeNull();
  });
});
