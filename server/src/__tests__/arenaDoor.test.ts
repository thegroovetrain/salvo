// THE ARENA HAS NO PUBLIC DOOR (Story 13.3, AC 15). A captain enters a match
// only with a seat this game server issued on the Meta API's request (the
// matchmaker's seat reservation never calls onAuth), or by resuming (the
// reconnect route never calls it either). Every create or join that DOES reach
// `ArenaRoom.static onAuth` — `/matchmake/create`, `joinOrCreate`, `join`,
// `joinById` alike — is refused, the old `solo: true` door included. The one
// exception is the dev-only direct door (HC_DEV_OPTIONS=1) the smokes drive.
//
// Moved here from queue.test.ts / solo.test.ts when the queue left the game
// server: the door rows outlive the queue.

import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { ErrorCode, ServerError } from 'colyseus';
import { PROTOCOL_VERSION } from '@salvo/shared';
import { ArenaRoom, ARENA_DIRECT_JOIN_ERROR } from '../rooms/ArenaRoom.js';
import { protocolVersionError } from '../rooms/roomOptions.js';

const previous = process.env.HC_DEV_OPTIONS;
beforeEach(() => {
  delete process.env.HC_DEV_OPTIONS;
});
afterEach(() => {
  if (previous === undefined) delete process.env.HC_DEV_OPTIONS;
  else process.env.HC_DEV_OPTIONS = previous;
});

async function refusalOf(options: Record<string, unknown>): Promise<unknown> {
  return ArenaRoom.onAuth('', options).then(
    () => null,
    (e: unknown) => e,
  );
}

describe('ArenaRoom.static onAuth — no public door', () => {
  it('refuses a direct create or join when HC_DEV_OPTIONS is unset', async () => {
    const err = await refusalOf({ pv: PROTOCOL_VERSION });
    expect(err).toBeInstanceOf(ServerError);
    expect((err as ServerError).code).toBe(ErrorCode.AUTH_FAILED);
    expect((err as ServerError).message).toBe(ARENA_DIRECT_JOIN_ERROR);
  });

  it('refuses the old solo door too: solo vs AI comes from the Meta API now', async () => {
    const err = await refusalOf({ solo: true, pv: PROTOCOL_VERSION });
    expect(err).toBeInstanceOf(ServerError);
    expect((err as ServerError).message).toBe(ARENA_DIRECT_JOIN_ERROR);
  });

  it('refuses whatever else the bag carries — no option opens it', async () => {
    const bags: Array<Record<string, unknown>> = [
      { solo: 'true' },
      { expectedCaptains: 2 },
      { botFill: true, mode: 'private', mapSeed: 7 },
      { linkTicket: 'guess' },
      { matchOverride: { sandbox: true } },
    ];
    for (const bag of bags) {
      await expect(ArenaRoom.onAuth('', { ...bag, pv: PROTOCOL_VERSION }), JSON.stringify(bag)).rejects.toThrow(
        ARENA_DIRECT_JOIN_ERROR,
      );
    }
  });

  it('refuses for any non-"1" HC_DEV_OPTIONS value (fail closed)', async () => {
    for (const value of ['0', 'true', '', 'yes']) {
      process.env.HC_DEV_OPTIONS = value;
      await expect(ArenaRoom.onAuth('', { pv: PROTOCOL_VERSION })).rejects.toThrow(ARENA_DIRECT_JOIN_ERROR);
      await expect(ArenaRoom.onAuth('', { solo: true, pv: PROTOCOL_VERSION })).rejects.toThrow(ARENA_DIRECT_JOIN_ERROR);
    }
  });

  it('reports a stale bundle as a version mismatch BEFORE the closed-door message', async () => {
    await expect(ArenaRoom.onAuth('', { pv: PROTOCOL_VERSION + 1 })).rejects.toThrow(
      protocolVersionError(PROTOCOL_VERSION + 1)!,
    );
  });
});

describe('ArenaRoom.static onAuth — the dev door (HC_DEV_OPTIONS=1)', () => {
  beforeEach(() => {
    process.env.HC_DEV_OPTIONS = '1';
  });

  it('lets a direct join through', async () => {
    await expect(ArenaRoom.onAuth('', { pv: PROTOCOL_VERSION })).resolves.toBe(true);
  });

  it('lets a solo create through (the smokes shrink a solo match\'s clocks this way)', async () => {
    await expect(ArenaRoom.onAuth('', { solo: true, pv: PROTOCOL_VERSION })).resolves.toBe(true);
  });

  it('still runs the PV gate first', async () => {
    await expect(ArenaRoom.onAuth('', { pv: PROTOCOL_VERSION + 1 })).rejects.toThrow(
      protocolVersionError(PROTOCOL_VERSION + 1)!,
    );
    await expect(ArenaRoom.onAuth('', {})).rejects.toThrow(protocolVersionError(undefined)!);
  });
});
