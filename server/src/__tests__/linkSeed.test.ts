// The game server's two additions to the link in Story 13.3's door task:
//   THE SEED — a private lobby's seed TEXT arrives in "host this match" and
//   travels on to the arena as text, admitted through sanitizeRoomOptions under
//   the link ticket like every other trusted option (the map maker turns it
//   into the map: mapSource.test.ts);
//   THE CENSUS — who is aboard this server's matches and the per-mode split,
//   folded from the arenas' own listings, for the Meta API's live counts.
// No Redis and no Colyseus process.
import { describe, expect, it } from 'vitest';
import {
  CONFIG,
  DEFAULT_SHIFT,
  LINK_KEYS,
  LINK_VERSION,
  MapGenerationError,
  hashSeedText,
  resolveSeedText,
  type GameServerAnnouncement,
  type HostMatchRequest,
} from '@salvo/shared';
import { startLink } from '../link.js';
import { createOptionsFor, hostMatch, sanitizeHostRequest, type ArenaMaker, type HostRequest } from '../linkHost.js';
import { emptyCensus, foldArenaLoad } from '../linkLoad.js';
import type { LinkPort } from '../linkRedis.js';
import { linkSeedText } from '../linkSeed.js';
import type { Logger } from '../log.js';
import { sanitizeRoomOptions, type RoomOptions } from '../rooms/roomOptions.js';

const WHO = { serverId: 'gs1', address: 'game-1.test:2567' };
const quiet: Logger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

function request(over: Partial<HostMatchRequest> = {}): HostMatchRequest {
  return {
    v: LINK_VERSION,
    id: 'req-1',
    metaId: 'meta-a',
    expectedCaptains: 2,
    botFill: false,
    mode: 'private',
    captains: [
      { name: 'ADA', cls: 'bismarck', horn: 'standard', shift: DEFAULT_SHIFT },
      { name: 'BOB', cls: 'bismarck', horn: 'standard', shift: DEFAULT_SHIFT },
    ],
    ...over,
  };
}

function okRequest(over: Partial<HostMatchRequest> = {}): HostRequest {
  const read = sanitizeHostRequest(request(over));
  if (read.kind !== 'ok') throw new Error(`expected an ok request, got ${read.kind}`);
  return read.request;
}

class RecordingMaker implements ArenaMaker {
  created: RoomOptions[] = [];
  async create(options: RoomOptions): Promise<{ roomId: string }> {
    this.created.push(options);
    return { roomId: `room-${this.created.length}` };
  }
  async reserve(_arena: { roomId: string }, seats: unknown[]): Promise<boolean[]> {
    return seats.map(() => true);
  }
  seat(arena: { roomId: string }, sessionId: string) {
    return { name: 'arena', sessionId, roomId: arena.roomId, processId: 'gs1' };
  }
  newSessionId(): string {
    return `session-${Math.random()}`;
  }
  async dispose(): Promise<void> {}
}

/** A generator that refuses the listed seeds the way the real one does. */
function refusing(...seeds: number[]): (seed: number) => unknown {
  return (seed) => {
    if (seeds.includes(seed)) throw new MapGenerationError(seed, 1);
    return {};
  };
}

describe('the seed text off the link', () => {
  it('is cleaned again on arrival: control characters stripped, trimmed, capped', () => {
    expect(okRequest({ seedText: '  bananas  ' }).seedText).toBe('bananas');
    expect(okRequest({ seedText: 'ba\u0000na​nas' }).seedText).toBe('bananas');
    expect(Array.from(okRequest({ seedText: 'x'.repeat(500) }).seedText)).toHaveLength(CONFIG.lobby.seedTextMax);
  });

  it('absent, blank or not text at all is no seed', () => {
    expect(okRequest().seedText).toBe('');
    expect(okRequest({ seedText: '   ' }).seedText).toBe('');
    for (const raw of [42, null, ['bananas'], { text: 'bananas' }]) expect(linkSeedText(raw)).toBe('');
  });
});

describe('hosting a seeded private match', () => {
  it('the text travels to the arena as text, admitted through sanitizeRoomOptions under the link ticket', async () => {
    const maker = new RecordingMaker();
    const reply = await hostMatch(okRequest({ seedText: '  bananas ' }), maker, WHO);
    expect(reply.ok).toBe(true);
    expect(maker.created).toHaveLength(1);
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(maker.created[0], false);
    expect(sanitized).toMatchObject({ seedText: 'bananas', mode: 'private', expectedCaptains: 2 });
    expect(rejectedKeys).toEqual([]);
  });

  it('without the ticket the text is stripped like any client\u2019s', async () => {
    const maker = new RecordingMaker();
    await hostMatch(okRequest({ seedText: 'bananas' }), maker, WHO);
    const { linkTicket: _ticket, ...bag } = maker.created[0];
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(bag, false);
    expect(sanitized.seedText).toBeUndefined();
    expect(rejectedKeys).toContain('seedText');
  });

  it('a request with no seed text carries none, and keeps a pinned seed', () => {
    expect(createOptionsFor(okRequest()).seedText).toBeUndefined();
    expect(createOptionsFor(okRequest()).mapSeed).toBeUndefined();
    expect(createOptionsFor(okRequest({ mapSeed: 99 })).mapSeed).toBe(99);
  });
});

describe('foldArenaLoad — who is aboard this server', () => {
  const arena = (mode: string | undefined, humans: number | undefined, clients = 0) => ({
    clients,
    metadata: mode === undefined && humans === undefined ? undefined : { mode, humans },
  });

  it('is all zeros with no match', () => {
    expect(foldArenaLoad([])).toEqual(emptyCensus());
  });

  it('counts humans in every match and splits standard from solo vs AI', () => {
    const census = foldArenaLoad([arena('standard', 5), arena('soloVsAi', 1), arena('soloVsAi', 1), arena('standard', 0)]);
    expect(census.players).toBe(7);
    expect(census.modes).toEqual({ standard: { players: 5, games: 2 }, soloVsAi: { players: 2, games: 2 } });
  });

  it('a private match’s captains are players, in neither bucket', () => {
    const census = foldArenaLoad([arena('private', 4), arena('standard', 2)]);
    expect(census.players).toBe(6);
    expect(census.modes).toEqual({ standard: { players: 2, games: 1 }, soloVsAi: { players: 0, games: 0 } });
  });

  it('prefers the published humans over the seat ledger, and falls back to it when none is published', () => {
    // A captain who left is still in the ledger for the reconnect grace.
    expect(foldArenaLoad([arena('standard', 1, 2)]).players).toBe(1);
    expect(foldArenaLoad([arena(undefined, undefined, 3)]).players).toBe(3);
    expect(foldArenaLoad([{ clients: 3, metadata: { mode: 'standard', humans: 'lots' } }]).players).toBe(3);
  });

  it('an untagged or unrecognized match counts as standard rather than vanishing from the split', () => {
    const census = foldArenaLoad([arena(undefined, undefined, 2), arena('something-new', 1)]);
    expect(census.modes.standard).toEqual({ players: 3, games: 2 });
  });

  it('one bad listing never poisons the totals, and nothing is negative', () => {
    const census = foldArenaLoad([
      { clients: Number.NaN, metadata: { humans: Number.NaN } },
      { clients: -4, metadata: { humans: -2 } },
      arena('standard', 3),
    ]);
    expect(census.players).toBe(3);
    expect(census.modes.standard.players).toBe(3);
  });

  it('is pure: the same listings twice give equal counts and a fresh object', () => {
    const listings = [arena('standard', 2)];
    expect(foldArenaLoad(listings)).toEqual(foldArenaLoad(listings));
    expect(foldArenaLoad(listings)).not.toBe(foldArenaLoad(listings));
  });
});

describe('the announcement carries the census', () => {
  class AnnouncePort implements LinkPort {
    announced: GameServerAnnouncement[] = [];
    async announce(_key: string, _index: string, _id: string, json: string): Promise<void> {
      this.announced.push(JSON.parse(json) as GameServerAnnouncement);
    }
    async withdraw(): Promise<void> {}
    nextRequest(): Promise<string | null> {
      return new Promise((resolve) => setTimeout(() => resolve(null), 5));
    }
    async isOpen(): Promise<boolean> {
      return false;
    }
    async openForMs(): Promise<number> {
      return 0;
    }
    async reply(): Promise<void> {}
    async addResult(): Promise<void> {}
    async ready(): Promise<void> {}
    close(): void {}
  }

  async function announced(census?: () => Promise<ReturnType<typeof foldArenaLoad>>): Promise<GameServerAnnouncement> {
    const port = new AnnouncePort();
    const link = startLink({
      port,
      maker: new RecordingMaker(),
      log: quiet,
      ...WHO,
      region: 'us',
      build: 'abc123',
      version: '9.9.9',
      capacity: 8,
      load: () => ({ matches: 3, players: 11, load: { p50: 3, p95: 4, max: 5, samples: 60 } }),
      roomTick: () => ({ p50: 1, p95: 2, max: 3 }),
      census,
      announceEveryMs: 10_000,
      retryDelayMs: 5,
    });
    await link.announceOnce();
    await link.stop();
    expect(LINK_KEYS.server(WHO.serverId)).toBeTruthy();
    return port.announced[port.announced.length - 1];
  }

  it('announces the humans aboard and the split — counts only', async () => {
    const census = foldArenaLoad([
      { clients: 9, metadata: { mode: 'standard', humans: 4 } },
      { clients: 1, metadata: { mode: 'soloVsAi', humans: 1 } },
      { clients: 2, metadata: { mode: 'private', humans: 2 } },
    ]);
    const a = await announced(async () => census);
    expect(a.matches).toBe(3);
    expect(a.players).toBe(7);
    expect(a.modes).toEqual({ standard: { players: 4, games: 1 }, soloVsAi: { players: 1, games: 1 } });
  });

  it('a census that cannot be read never costs the beat: the server still announces', async () => {
    const a = await announced(async () => {
      throw new Error('the listing could not be read');
    });
    expect(a.matches).toBe(3);
    expect(a.players).toBe(11);
    expect(a.modes).toEqual(emptyCensus().modes);
  });
});
