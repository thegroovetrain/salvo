// EVERY WAY OUT REPLACES THE GAME'S HISTORY ENTRY (Story 13.5, R10/R11). The
// game lives at `/play/<id>`, an address that means nothing once the match is
// over: a way out that PUSHED the remembered page would leave that dead URL one
// Back press behind it. So the way out navigates with `location.replace`.
//
// jsdom performs a fragment navigation for real (assign pushes a history entry,
// replace does not), so the destination is stubbed to a fragment and the
// history length is the observable.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const DEST = '#the-remembered-page';

vi.mock('../app/marbleBag.js', () => ({ drawMarble: () => 'white' }));
vi.mock('../analytics/index.js', () => ({ analytics: { matchEnd: () => undefined, requeue: () => undefined } }));
vi.mock('../game/zoom.js', () => ({ cancelZoomFogRebake: () => undefined }));
vi.mock('../game/matchAudio.js', () => ({ haltShipAudio: () => undefined }));
const saveLastReturnTo = vi.hoisted(() => vi.fn());
vi.mock('../game/matchContext.js', async (orig) => ({
  ...(await orig<typeof import('../game/matchContext.js')>()),
  wayOutDestination: () => DEST,
  saveLastReturnTo,
}));

const { handleRoomLeave, makeGameRequeue, makeGameReturnToPort } = await import('../game/wayOut.js');
const { showWaitingLine } = await import('../game/waitingLine.js');
import type { Game } from '../game/gameTypes.js';

function fakeGame(): Game {
  const noop = (): void => undefined;
  const hide = { hide: noop };
  return {
    room: { leave: () => Promise.resolve() },
    portal: { requestAdBreak: noop },
    smoke: { clear: noop },
    fire: { clear: noop },
    foghorn: { clear: noop },
    effects: { clearWake: noop },
    keyboard: { detach: noop },
    mouse: { detach: noop },
    disposers: [],
    offerGroup: hide,
    flyout: hide,
    settingsOverlay: { close: noop },
    state: { matchOver: true },
    analyticsEndSent: false,
    returning: false,
    reconnecting: false,
  } as unknown as Game;
}

let lengthBefore = 0;

beforeEach(() => {
  saveLastReturnTo.mockClear();
  history.replaceState(null, '', '/play/someRoom');
  lengthBefore = history.length;
});

afterEach(() => {
  vi.useRealTimers();
});

function leftWithoutAPush(): void {
  expect(location.hash).toBe(DEST);
  expect(history.length).toBe(lengthBefore);
  // ...and the destination is kept as the tab's last way out (Story 13.5
  // review, F4): a dead `/play/<id>` reached later goes there (main.ts).
  expect(saveLastReturnTo).toHaveBeenCalledWith(DEST);
}

describe('every way out replaces /play/<id> instead of pushing past it', () => {
  it('a connection that ended on its own (handleRoomLeave)', () => {
    handleRoomLeave(fakeGame());
    leftWithoutAPush();
  });

  it('RETURN TO PORT / ABANDON MATCH', async () => {
    makeGameReturnToPort(() => fakeGame())();
    await vi.waitFor(() => expect(location.hash).toBe(DEST));
    leftWithoutAPush();
  });

  it('the collapse hand-back', async () => {
    makeGameRequeue(() => fakeGame())();
    await vi.waitFor(() => expect(location.hash).toBe(DEST));
    leftWithoutAPush();
  });
});

describe('a match that ends before its first frame', () => {
  it('takes the waiting line with it', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const app = document.getElementById('app')!;
    showWaitingLine(app);
    handleRoomLeave(fakeGame());
    expect(app.textContent).toBe('');
    showWaitingLine(app);
    makeGameRequeue(() => fakeGame())();
    await vi.waitFor(() => expect(location.hash).toBe(DEST));
    expect(app.textContent).toBe('');
  });
});
