// THE MOUNT, DRIVEN (game/mount.ts; Story 13.5, R1/R3): what `mountGame` does
// to the document and to history while a match is being assembled, with the
// network and the Pixi stage stood in for. Each test loads a fresh copy of the
// mount (it runs at most once per page).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG, type LinkSeat } from '@salvo/shared';
import { BACK_GUARD_STATE } from '../game/backGuard.js';
import { RESUME_MOUNT_KEY, RESUME_PRIVATE_KEY, RESUME_TOKEN_KEY } from '../net/resumeToken.js';
import { MOUNT_ERROR, PLAY_PATH_PREFIX, PLAY_STORAGE } from '../play/mountContract.js';
import { SYNCHRONIZING_WORDS } from '../ui/phase.js';

const ROOM = 'aB3_x-9Zq';
const PLAY_PATH = `${PLAY_PATH_PREFIX}${ROOM}`;

const net = vi.hoisted(() => ({
  /** Settles the pending connection with a fake one. */
  land: (): void => undefined,
  /** Fails it, as a wait that broke does. */
  fail: (_err: Error): void => undefined,
  /** Ends the room of the connection that landed. */
  end: (_err: Error): void => undefined,
  /** The signal the mount gave the connection. */
  signal: undefined as AbortSignal | undefined,
  leave: vi.fn(() => Promise.resolve()),
}));
/** What the mount did, in order: 'build', 'loop', and each message sent. */
const steps = vi.hoisted(() => [] as string[]);
/** The running loop: draw one frame; the game's state it reads. */
const loop = vi.hoisted(() => ({ frame: (): void => undefined, state: { phase: 'connecting', spectating: false } }));
const buildGame = vi.hoisted(() => vi.fn());
/** Knobs for the failure cases: the stage refuses to build; another tab holds the lock. */
const knobs = vi.hoisted(() => ({ stageFails: false, lockBusy: false, stageWait: null as Promise<void> | null }));

/** As net/connection.ts's: the room's end, or the signal, rejects `over`. */
function pendingConnection(signal?: AbortSignal): Promise<unknown> {
  net.signal = signal;
  return new Promise((resolve, reject) => {
    net.fail = reject;
    net.land = () => {
      const over = new Promise<never>((_, end) => {
        net.end = end;
        signal?.addEventListener('abort', () => end(new Error('gave up')));
        if (signal?.aborted) end(new Error('gave up'));
      });
      over.catch(() => undefined);
      const room = { leave: net.leave, send: (type: string) => steps.push(type), onReconnect: () => undefined, reconnection: {} };
      resolve({ room, welcome: {}, map: {}, over, sink: {}, early: {} });
    };
  });
}

vi.mock('../net/connection.js', () => ({
  arenaFromSeat: (_seat: unknown, signal?: AbortSignal) => pendingConnection(signal),
  resumeConnection: (signal?: AbortSignal) => pendingConnection(signal),
}));
vi.mock('../render/stage.js', () => ({
  createStage: async () => {
    await knobs.stageWait;
    if (knobs.stageFails) throw new Error('no WebGL');
    return { app: { canvas: document.createElement('canvas'), screen: { width: 1366, height: 768 }, destroy: () => undefined } };
  },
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
    steps.push('build');
    buildGame(...args);
    return { disposers: [], state: loop.state };
  },
}));
vi.mock('../game/frameLoop.js', () => ({
  bindResize: () => () => undefined,
  bindVisibility: () => () => undefined,
  makeCallbacks: () => ({ render: () => undefined }),
  reportFrameFailure: () => undefined,
}));
vi.mock('../app/loop.js', () => ({
  startLoop: (_app: unknown, cb: { render: (alpha: number, frameDt: number) => void }) => {
    steps.push('loop');
    loop.frame = () => cb.render(0, 0);
    return () => undefined;
  },
}));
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
  knobs.stageWait = null;
  steps.length = 0;
  Object.assign(loop.state, { phase: 'connecting', spectating: false });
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
    expect(net.signal?.aborted).toBe(true); // the wait and the map build stop with it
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

describe('loaded: the server hears it once, when the captain can play', () => {
  it.each(['seat', 'resume'] as const)('%s: after the game is built and its loop runs, not before', async (kind) => {
    history.replaceState(null, '', PLAY_PATH);
    const { mountGame } = await freshMount();
    const run =
      kind === 'seat'
        ? mountGame({ kind, seat: SEAT, private: false, returnTo: '/', queues: [] })
        : mountGame({ kind, roomId: ROOM });
    await settle();
    expect(steps).toEqual([]);
    net.land();
    await run;
    expect(steps).toEqual(['build', 'loop', MSG.loaded]);
  });

  it('is never said for a game that would not build: the room is left, the token forgotten', async () => {
    history.replaceState(null, '', PLAY_PATH);
    sessionStorage.setItem(RESUME_TOKEN_KEY, `${ROOM}:s3cr3t`);
    buildGame.mockImplementationOnce(() => {
      throw new Error('no context');
    });
    const { mountGame } = await freshMount();
    const run = mountGame({ kind: 'seat', seat: SEAT, private: false, returnTo: '/', queues: [] });
    await settle();
    net.land();
    await expect(run).rejects.toThrow('no context');
    expect(steps).toEqual(['build']);
    expect(net.leave).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(RESUME_TOKEN_KEY)).toBeNull();
  });
});

describe('a room that ends before the game is built', () => {
  it('while the stage is still coming up: the mount fails and builds nothing', async () => {
    let stageUp = (): void => undefined;
    knobs.stageWait = new Promise((resolve) => (stageUp = resolve));
    history.replaceState(null, '', '/');
    const { mountGame } = await freshMount();
    const run = mountGame({ kind: 'seat', seat: SEAT, private: false, returnTo: '/', queues: [] });
    await settle();
    net.land();
    await settle();
    net.end(new Error('closed 1006'));
    stageUp();
    await expect(run).rejects.toThrow('closed 1006');
    expect(buildGame).not.toHaveBeenCalled();
  });

  it('because the match was disbanded: the queues are handed back to the site, and it is no failure', async () => {
    const { mountGame } = await freshMount();
    const { MatchDisbanded } = await import('../net/boarding.js');
    vi.spyOn(console, 'error').mockImplementation(() => undefined); // jsdom cannot navigate
    history.replaceState(null, '', '/');
    const queues = [{ kind: 'casual', size: 'solo' }] as const;
    const run = mountGame({ kind: 'seat', seat: SEAT, private: false, returnTo: '/', queues });
    await settle();
    net.fail(new MatchDisbanded());
    await expect(run).resolves.toBeUndefined();
    expect(buildGame).not.toHaveBeenCalled();
    expect(JSON.parse(sessionStorage.getItem(PLAY_STORAGE.requeue) ?? 'null')).toEqual(queues);
    vi.restoreAllMocks();
  });
});

describe('the page while the match is waited for', () => {
  const page = (): { words: string; canvas: boolean } => ({
    words: document.body.textContent ?? '',
    canvas: document.querySelector('canvas') !== null,
  });
  const WAITING = { words: SYNCHRONIZING_WORDS, canvas: false };
  const EMPTY = { words: '', canvas: false };

  /** Mount onto the bare page both documents hand over. The mount is returned
   *  in an object: a promise returned bare would be awaited. */
  async function start(kind: 'seat' | 'resume'): Promise<{ run: Promise<void> }> {
    history.replaceState(null, '', PLAY_PATH);
    document.body.innerHTML = '<div id="app"></div>';
    const { mountGame } = await freshMount();
    const run =
      kind === 'seat'
        ? mountGame({ kind, seat: SEAT, private: false, returnTo: '/', queues: [] })
        : mountGame({ kind, roomId: ROOM });
    run.catch(() => undefined);
    return { run };
  }

  it.each(['seat', 'resume'] as const)('%s: the line is there at once, and stays until the game takes its place', async (kind) => {
    const { run } = await start(kind);
    expect(page()).toEqual(WAITING);
    await settle(); // the stage is up by now, and there is still no map
    expect(page()).toEqual(WAITING);
    net.land();
    await run;
    loop.frame(); // nothing from the server to draw yet
    expect(page()).toEqual(WAITING);
    loop.state.phase = 'active'; // its first frame came
    loop.frame();
    expect(page()).toEqual({ words: '', canvas: true });
  });

  it('gives way to the match of a captain who resumes as a spectator, with no ship of their own', async () => {
    const { run } = await start('resume');
    await settle();
    net.land();
    await run;
    loop.state.spectating = true;
    loop.frame();
    expect(page()).toEqual({ words: '', canvas: true });
  });

  it('is empty again once the wait has failed', async () => {
    const { run } = await start('seat');
    await settle();
    net.fail(new Error('closed 4000'));
    await expect(run).rejects.toThrow('closed 4000');
    expect(page()).toEqual(EMPTY);
  });

  it('is empty again when the stage will not build', async () => {
    knobs.stageFails = true;
    const { run } = await start('seat');
    await settle();
    net.fail(new Error('gave up'));
    await expect(run).rejects.toThrow('no WebGL');
    expect(page()).toEqual(EMPTY);
  });

  it('is empty again when the game will not build', async () => {
    buildGame.mockImplementationOnce(() => {
      throw new Error('no context');
    });
    const { run } = await start('seat');
    await settle();
    net.land();
    await expect(run).rejects.toThrow('no context');
    expect(page()).toEqual(EMPTY);
  });

  it('is empty again when another tab is at sea', async () => {
    knobs.lockBusy = true;
    const { run } = await start('seat');
    await expect(run).rejects.toThrow(MOUNT_ERROR.sessionBusy);
    expect(page()).toEqual(EMPTY);
  });

  it('is empty again when the match was disbanded', async () => {
    const { run } = await start('seat');
    const { MatchDisbanded } = await import('../net/boarding.js');
    vi.spyOn(console, 'error').mockImplementation(() => undefined); // jsdom cannot navigate
    await settle();
    net.fail(new MatchDisbanded());
    await run;
    expect(page()).toEqual(EMPTY);
    vi.restoreAllMocks();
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

  it('a stage that will not build stops the wait for the server', async () => {
    knobs.stageFails = true;
    history.replaceState(null, '', '/');
    const { mountGame } = await freshMount();
    const run = mountGame({ kind: 'seat', seat: SEAT, private: false, returnTo: '/', queues: [] });
    await settle();
    expect(net.signal?.aborted).toBe(true);
    net.fail(new Error('gave up'));
    await expect(run).rejects.toThrow('no WebGL');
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
