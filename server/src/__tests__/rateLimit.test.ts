// Transport-level flood guard (story 0.1): the room must carry the
// CONFIG-declared limit. (Its sizing for burst delivery is a ruled dial, not
// pinned here.)
import { describe, expect, it } from 'vitest';
import { CONFIG } from '@salvo/shared';
import { ArenaRoom } from '../rooms/ArenaRoom.js';

describe('transport rate limit', () => {
  it('CONFIG.net.maxMessagesPerSecond is a finite limit', () => {
    expect(Number.isFinite(CONFIG.net.maxMessagesPerSecond)).toBe(true);
  });

  it('wires the CONFIG limit onto the room property Colyseus enforces', () => {
    const room = new ArenaRoom();
    expect(room.maxMessagesPerSecond).toBe(CONFIG.net.maxMessagesPerSecond);
  });
});
