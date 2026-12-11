// ANOTHER TAB AT SEA (Story 13.5, ruling 4; site/play/seaLock.ts): the site
// reads the game's session lock by name, and a missing or failing lock API is
// "no" (the game's own lock still guards the deploy).

import { describe, it, expect } from 'vitest';
import { SESSION_LOCK_NAME as GAME_LOCK } from '../app/sessionLock.js';
import { SESSION_LOCK_NAME, atSeaElsewhere, type LockQuery } from '../site/play/seaLock.js';

const holding = (...names: string[]): LockQuery => ({ query: async () => ({ held: names.map((name) => ({ name })) }) });

describe('another tab at sea', () => {
  it("reads the game's own lock (the duplicated name is the game's)", () => {
    expect(SESSION_LOCK_NAME).toBe(GAME_LOCK);
  });

  it('is at sea only when the game lock is held', async () => {
    expect(await atSeaElsewhere(holding(SESSION_LOCK_NAME))).toBe(true);
    expect(await atSeaElsewhere(holding('something-else'))).toBe(false);
    expect(await atSeaElsewhere(holding())).toBe(false);
  });

  it('without the lock API, or when it fails, the answer is no', async () => {
    expect(await atSeaElsewhere(null)).toBe(false);
    expect(await atSeaElsewhere({ query: () => Promise.reject(new Error('no')) })).toBe(false);
    expect(await atSeaElsewhere({ query: async () => ({}) })).toBe(false);
  });
});
