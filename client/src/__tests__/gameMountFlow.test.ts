// THE MOUNT, DRIVEN (game/mount.ts; Story 13.5, R1/R3): what `mountGame` does
// to the document and to history while a match is being assembled, with the
// network and the Pixi stage stood in for. Each test loads a fresh copy of the
// mount (it runs at most once per page).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LinkSeat } from '@salvo/shared';
import { BACK_GUARD_STATE } from '../game/backGuard.js';
import { RESUME_MOUNT_KEY, RESUME_PRIVATE_KEY, RESUME_TOKEN_KEY } from '../net/resumeToken.js';
import { MOUNT_ERROR, PLAY_PATH_PREFIX } from '../play/mountContract.js';

const ROOM = 'aB3_x-9Zq';
const PLAY_PATH = `${PLAY_PATH_PREFIX}${ROOM}`;

const net = vi.hoisted(() => ({
  /** Settles the pending connection with a fake one. */
  land: (): void => undefined,
  leave: vi.fn(() => Promise.resolve()),
}));
const buildGame = vi.hoisted(() => vi.fn());
/** Knobs for the failure cases: the stage refuses to build; another tab holds the lock. */
const knobs = vi.hoisted(() => ({ stageFails: false, lockBusy: false }));

function pendingConnection(): Promise<unknown> {
  return new Promise((resolve) => {
    net.land = () => resolve({ room: { leave: net.leave }, welcome: {}, sink: {}, early: {} });
  });
}

vi.mock('../net/connection.js', () => ({
  arenaFromSeat: () => pendingConnection(),
  resumeConnection: () => pendingConnection(),
  mapFromWelcome: () => ({}),
}));
vi.mock('../render/stage.js', () => ({
  createStage: () =>
    knobs.stageFails
      ? Promise.reject(new Error('no WebGL'))
      : Promise.resolve({
      app: { canvas: document.createElement('canvas'), screen: { width: 1366, height: 768 }, destroy: () => undefined },
    }),
}));
vi.mock('../audio/context.js', () => ({
  Audio: class {
    resume(): Promise<void> {
      return Promise.resolve();
    }
  },
}));
vi.mock('../game/session.js', () => ({
  buildGame: (...args: unknown[]) => {
    buildGame(...args);
    return { disposers: [] };
  },
}));
vi.mock('../game/frameLoop.js', () => ({
  bindResize: () => () => undefined,
  bindVisibility: () => () => undefined,
  makeCallbacks: () => ({}),
  reportFrameFailure: () => undefined,
}));
vi.mock('../app/loop.js', () => ({ startLoop: () => () => undefined }));
vi.mock('../app/sessionLock.js', () => ({
  acquireSessionLock: () => Promise.resolve(knobs.lockBusy ? null : { release: () => undefined }),
  releaseSessionLock: () => undefined,
}));

async function freshMount(): Promise<typeof import('../game/mount.js')> {
  vi.resetModules();
  return import('../game/mount.js');
}

/** Let every queued microtask and zero-delay timer run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await new Promise((r) => setTimeout(r, 0));
}

function gameDocumentTitle(): string {
  const html = readFileSync(join(process.cwd(), 'play', 'index.html'), 'utf8');
  const m = /<title>([^<]*)<\/title>/.exec(html);
  expect(m).not.toBeNull();
  return m![1];
}

const SEAT = { roomId: ROOM } as unknown as LinkSeat;

// The mount's module graph is large; transform it once, outside any test's
// time budget (each test then re-evaluates it from the cache).
beforeAll(async () => {
  await import('../game/mount.js');
}, 60_000);

beforeEach(() => {
  sessionStorage.clear();
  knobs.stageFails = false;
  knobs.lockBusy = false;
  vi.unstubAllEnvs();
  buildGame.mockClear();
  net.leave.mockClear();
  document.title = 'How to Play — site';
});

afterEach(async () => {
  net.land(); // release any mount still waiting
  await settle();
});

describe('the Back guard is armed at the very start of a mount', () => {
  it('seat: a Back pressed while the game loaded is undone before the connection lands', async () => {
    // The site pushed /play/<id>; the captain pressed Back during the download.
    history.replaceState(null, '', '/how-to-play/');
    const { mountGame } = await freshMount();
    void mountGame({ kind: 'seat', seat: SEAT, private: false, returnTo: '/how-to-play/', queues: [] });
    await settle();
    expect(buildGame).not.toHaveBeenCalled(); // still waiting on the connection
    expect(location.pathname).toBe(PLAY_PATH);
    expect(history.state).toEqual(BACK_GUARD_STATE);
  });

  it('resume: the same, before the rejoin lands', async () => {
    history.replaceState(null, '', '/news/');
    const { mountGame } = await freshMount();
    void mountGame({ kind: 'resume', roomId: ROOM });
    await settle();
    expect(buildGame).not.toHaveBeenCalled();
    expect(location.pathname).toBe(PLAY_PATH);
    expect(history.state).toEqual(BACK_GUARD_STATE);
  });
});

describe('a resume the page gave up on (the 10 s cap) does nothing when it lands late', () => {
  it('no session, no history push, no token: the room is left and the resume keys are cleared', async () => {
    history.replaceState(null, '', PLAY_PATH);
    sessionStorage.setItem(RESUME_TOKEN_KEY, `${ROOM}:s3cr3t`);
    const { mountGame } = await freshMount();
    const ctl = new AbortController();
    const run = mountGame({ kind: 'resume', roomId: ROOM, signal: ctl.signal });
    await settle();
    const lengthAtCap = history.length;
    ctl.abort();
    sessionStorage.setItem(RESUME_TOKEN_KEY, `${ROOM}:rotated`); // a late ack re-saved it
    net.land();
    await expect(run).rejects.toThrow();
    expect(buildGame).not.toHaveBeenCalled();
    expect(net.leave).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(RESUME_TOKEN_KEY)).toBeNull();
    expect(history.length).toBe(lengthAtCap);
  });

  it('a resume that is not cancelled launches the match', async () => {
    history.replaceState(null, '', PLAY_PATH);
    const { mountGame } = await freshMount();
    const run = mountGame({ kind: 'resume', roomId: ROOM, signal: new AbortController().signal });
    await settle();
    net.land();
    await expect(run).resolves.toBeUndefined();
    expect(buildGame).toHaveBeenCalledTimes(1);
  });
});

describe('the document title during a match', () => {
  it('is the game document\'s own title, not the site page\'s', async () => {
    history.replaceState(null, '', '/how-to-play/');
    const { mountGame } = await freshMount();
    const run = mountGame({ kind: 'seat', seat: SEAT, private: false, returnTo: '/how-to-play/', queues: [] });
    await settle();
    net.land();
    await run;
    expect(document.title).toBe(gameDocumentTitle());
  });
});

// Story 13.5 review (F4).
describe('what a seat mount keeps for a reload, before the connection is assembled', () => {
  it('the private flag is saved before the token can be, so a reload during assembly resumes as private', async () => {
    history.replaceState(null, '', '/');
    const { mountGame } = await freshMount();
    const run = mountGame({ kind: 'seat', seat: SEAT, private: true, returnTo: '/', queues: [] });
    await settle();
    expect(buildGame).not.toHaveBeenCalled(); // still assembling
    expect(sessionStorage.getItem(RESUME_PRIVATE_KEY)).toBe('1');
    net.land();
    await run;
  });

  it('the game build it runs on: this build\'s own /game/<commit>/mount.js', async () => {
    vi.stubEnv('BASE_URL', '/game/abc123/');
    history.replaceState(null, '', '/');
    const { mountGame } = await freshMount();
    const run = mountGame({ kind: 'seat', seat: SEAT, private: false, returnTo: '/', queues: [] });
    await settle();
    expect(sessionStorage.getItem(RESUME_MOUNT_KEY)).toBe('/game/abc123/mount.js');
    net.land();
    await run;
  });

  it('a build served at / (dev) keeps no build: the reload uses its own', async () => {
    sessionStorage.setItem(RESUME_MOUNT_KEY, '/game/old/mount.js'); // a stale one
    history.replaceState(null, '', '/');
    const { mountGame } = await freshMount();
    const run = mountGame({ kind: 'seat', seat: SEAT, private: false, returnTo: '/', queues: [] });
    await settle();
    expect(sessionStorage.getItem(RESUME_MOUNT_KEY)).toBeNull();
    net.land();
    await run;
  });
});

describe('a seat mount that fails', () => {
  it('another tab at sea rejects with the contract\'s session-busy code', async () => {
    knobs.lockBusy = true;
    history.replaceState(null, '', '/');
    const { mountGame } = await freshMount();
    await expect(
      mountGame({ kind: 'seat', seat: SEAT, private: false, returnTo: '/', queues: [] }),
    ).rejects.toThrow(new Error(MOUNT_ERROR.sessionBusy));
  });

  it('a stage that will not build: the room is left, and a token the leave\'s ack re-saved is forgotten', async () => {
    knobs.stageFails = true;
    net.leave.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) =>
          setTimeout(() => {
            sessionStorage.setItem(RESUME_TOKEN_KEY, `${ROOM}:acked`); // the ack persists the token
            resolve();
          }, 0),
        ),
    );
    history.replaceState(null, '', '/');
    const { mountGame } = await freshMount();
    const run = mountGame({ kind: 'seat', seat: SEAT, private: false, returnTo: '/', queues: [] });
    await settle();
    net.land();
    await expect(run).rejects.toThrow('no WebGL');
    await settle();
    expect(net.leave).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(RESUME_TOKEN_KEY)).toBeNull();
  });
});
