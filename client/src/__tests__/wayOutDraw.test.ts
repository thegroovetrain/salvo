// WHERE THE MARBLE IS DRAWN (Story 13.5 AC: "Return to Port or Abandon match
// draws one marble"). The draw belongs to the way out, never to the score
// screen opening: a captain who closes the tab on the results spends nothing.
// The marble rides the `requeue` event as `break`; `match_end` carries nothing.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const drawMarble = vi.fn((): 'black' | 'white' => 'white');
const analyticsSpy = { matchEnd: vi.fn(), requeue: vi.fn() };

vi.mock('../app/marbleBag.js', () => ({ drawMarble: () => drawMarble() }));
vi.mock('../analytics/index.js', () => ({ analytics: analyticsSpy }));
vi.mock('../game/zoom.js', () => ({ cancelZoomFogRebake: () => undefined }));
vi.mock('../game/matchAudio.js', () => ({ haltShipAudio: () => undefined }));
vi.mock('../game/matchContext.js', async (orig) => ({
  ...(await orig<typeof import('../game/matchContext.js')>()),
  wayOutDestination: () => '#',
}));

const { makeGameReturnToPort, sendMatchEndOnce } = await import('../game/wayOut.js');
const { matchContext } = await import('../game/matchContext.js');
import type { Game } from '../game/gameTypes.js';

function fakeGame(): Game {
  const noop = (): void => undefined;
  return {
    room: { leave: () => Promise.resolve() },
    portal: { requestAdBreak: noop },
    smoke: { clear: noop },
    fire: { clear: noop },
    foghorn: { clear: noop },
    effects: { clearWake: noop },
    analyticsEndSent: false,
    returning: false,
  } as unknown as Game;
}

beforeEach(() => {
  vi.useFakeTimers();
  drawMarble.mockClear();
  analyticsSpy.matchEnd.mockClear();
  analyticsSpy.requeue.mockClear();
  matchContext.funnelStartSent = true;
});

afterEach(() => {
  vi.useRealTimers();
  matchContext.funnelStartSent = false;
});

describe('the marble is drawn at the way out', () => {
  it('opening the score screen (match_end) draws nothing and sends no params', () => {
    const g = fakeGame();
    sendMatchEndOnce(g);
    expect(drawMarble).not.toHaveBeenCalled();
    expect(analyticsSpy.matchEnd).toHaveBeenCalledTimes(1);
    expect(analyticsSpy.matchEnd).toHaveBeenCalledWith();
  });

  it('the way out draws exactly one marble, however often it is pressed, and requeue carries it', () => {
    drawMarble.mockReturnValueOnce('black');
    const g = fakeGame();
    const leave = makeGameReturnToPort(() => g);
    leave();
    leave();
    expect(drawMarble).toHaveBeenCalledTimes(1);
    expect(analyticsSpy.requeue).toHaveBeenCalledTimes(1);
    expect(analyticsSpy.requeue).toHaveBeenCalledWith('black');
  });

  it('a resumed match (no match_start on this page) still draws and still sends requeue', () => {
    matchContext.funnelStartSent = false;
    const g = fakeGame();
    makeGameReturnToPort(() => g)();
    expect(drawMarble).toHaveBeenCalledTimes(1);
    expect(analyticsSpy.matchEnd).not.toHaveBeenCalled();
    expect(analyticsSpy.requeue).toHaveBeenCalledWith('white');
  });
});
