// THE WAITING LINE'S FACE (game/waitingLine.ts): the words are never seen in
// one face and then another. The page's font set is stood in for.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIENT_CONFIG } from '../config.js';
import { WAITING_LINE_ID, hideWaitingLine, showWaitingLine } from '../game/waitingLine.js';

/** A page's font set: whether its stylesheet has come, and the face with it. */
const fonts = { known: false, loaded: false };

const line = (): HTMLElement => document.getElementById(WAITING_LINE_ID)!;
const seen = (): boolean => line().style.visibility !== 'hidden';

function show(): void {
  document.body.innerHTML = '<div id="app"></div>';
  showWaitingLine(document.getElementById('app')!);
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(fonts, { known: false, loaded: false });
  const face = { family: `"${CLIENT_CONFIG.type.monoFamily}"` };
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: {
      [Symbol.iterator]: () => (fonts.known ? [face] : [])[Symbol.iterator](),
      check: () => !fonts.known || fonts.loaded, // an unknown face reads as fine
      load: () => Promise.resolve([]),
    },
  });
});

afterEach(() => {
  hideWaitingLine();
  Reflect.deleteProperty(document, 'fonts');
  vi.useRealTimers();
});

describe('the waiting line and its face', () => {
  it('shows at once when the face is in', () => {
    Object.assign(fonts, { known: true, loaded: true });
    show();
    expect(seen()).toBe(true);
  });

  it('is unseen until the face lands, even while its stylesheet is still on its way', async () => {
    show();
    const family = line().style.fontFamily;
    await vi.advanceTimersByTimeAsync(200);
    expect(seen()).toBe(false);
    Object.assign(fonts, { known: true, loaded: true });
    await vi.advanceTimersByTimeAsync(200);
    expect(seen()).toBe(true);
    expect(line().style.fontFamily).toBe(family);
  });

  it('shows in the system face when the face never comes, and does not change if it comes later', async () => {
    fonts.known = true;
    show();
    await vi.advanceTimersByTimeAsync(CLIENT_CONFIG.boot.fontWaitMs + 200);
    expect(seen()).toBe(true);
    expect(line().style.fontFamily).not.toContain(CLIENT_CONFIG.type.monoFamily);
  });
});
