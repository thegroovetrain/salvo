// The game server's two additions to the link in Story 13.3's door task:
//   THE SEED — a private lobby's seed TEXT arrives in "host this match" and is
//   turned into the map seed HERE (hash, test-generate, suffix retry), exactly
//   as the old LobbyRoom did, then admitted through sanitizeRoomOptions under
//   the link ticket like every other trusted option;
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
import { linkSeedText, mapSeedFromText, seedResolver } from '../linkSeed.js';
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
    if (seeds.includes(seed)) throw new MapGenerationError(seed, CONFIG.map.playerCap, 1);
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

describe('seed text → map seed', () => {
  it('is the text’s hash when that seed generates — the same function the lobby always used', () => {
    const resolve = seedResolver(() => ({}));
    expect(resolve('bananas')).toBe(hashSeedText('bananas'));
    expect(resolve('bananas')).toBe(resolveSeedText('bananas', () => true)?.seed);
    // The same text, the same seed, every time.
    expect(resolve('bananas')).toBe(resolve('bananas'));
    expect(resolve('  bananas  ')).toBe(resolve('bananas'));
  });

  it('retries text0, text1, … past seeds whose map does not generate', () => {
    const resolve = seedResolver(refusing(hashSeedText('bananas'), hashSeedText('bananas0')));
    expect(resolve('bananas')).toBe(hashSeedText('bananas1'));
  });

  it('blank text is no seed', () => {
    expect(seedResolver(() => ({}))('')).toBeNull();
    expect(mapSeedFromText('', () => 7, () => undefined)).toBeUndefined();
  });

  it('with the REAL generator, a seed it names is one the arena can build', () => {
    const seed = seedResolver()('bananas');
    const candidates = ['bananas', 'bananas0', 'bananas1', 'bananas2'].map(hashSeedText);
    expect(candidates).toContain(seed);
  });

  it('any other failure falls back to NO seed (a random map) and is reported — a started lobby still gets its match', () => {
    const errors: unknown[] = [];
    const broken = seedResolver(() => {
      throw new Error('the generator broke');
    });
    expect(mapSeedFromText('bananas', broken, (err) => errors.push(err))).toBeUndefined();
    expect(errors).toHaveLength(1);
    const never = seedResolver(() => {
      throw new MapGenerationError(1, CONFIG.map.playerCap, 1);
    });
    expect(mapSeedFromText('bananas', never, (err) => errors.push(err))).toBeUndefined();
    expect(errors).toHaveLength(2);
  });
});

describe('hosting a seeded private match', () => {
  it('creates the arena on the map the text names, admitted through sanitizeRoomOptions under the link ticket', async () => {
    const maker = new RecordingMaker();
    const asked: string[] = [];
    const reply = await hostMatch(okRequest({ seedText: 'bananas' }), maker, WHO, undefined, (text) => {
      asked.push(text);
      return 4242;
    });
    expect(reply.ok).toBe(true);
    expect(asked).toEqual(['bananas']);
    expect(maker.created).toHaveLength(1);
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(maker.created[0], false);
    expect(sanitized).toMatchObject({ mapSeed: 4242, mode: 'private', expectedCaptains: 2 });
    expect(rejectedKeys).toEqual([]);
  });

  it('the seed text itself never reaches the arena’s options', async () => {
    const maker = new RecordingMaker();
    await hostMatch(okRequest({ seedText: 'bananas' }), maker, WHO, undefined, () => 4242);
    expect(JSON.stringify(maker.created[0])).not.toContain('bananas');
    expect(createOptionsFor(okRequest({ seedText: 'bananas' }))).not.toHaveProperty('seedText');
  });

  it('without the ticket the resolved seed is stripped like any client’s', async () => {
    const maker = new RecordingMaker();
    await hostMatch(okRequest({ seedText: 'bananas' }), maker, WHO, undefined, () => 4242);
    const { linkTicket: _ticket, ...bag } = maker.created[0];
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(bag, false);
    expect(sanitized.mapSeed).toBeUndefined();
    expect(rejectedKeys).toContain('mapSeed');
  });

  it('a request with no seed text never asks the resolver, and keeps a pinned seed', async () => {
    const maker = new RecordingMaker();
    let asks = 0;
    const count = (): number => ++asks;
    await hostMatch(okRequest(), maker, WHO, undefined, count);
    await hostMatch(okRequest({ mapSeed: 99 }), maker, WHO, undefined, count);
    expect(asks).toBe(0);
    expect(maker.created[0].mapSeed).toBeUndefined();
    expect(maker.created[1].mapSeed).toBe(99);
  });

  it('a seed that cannot be resolved still hosts the match, on a random map', async () => {
    const maker = new RecordingMaker();
    const errors: unknown[] = [];
    const reply = await hostMatch(okRequest({ seedText: 'bananas' }), maker, WHO, (err) => errors.push(err), () => {
      throw new Error('no generating seed');
    });
    expect(reply.ok).toBe(true);
    expect(errors).toHaveLength(1);
    expect(maker.created[0].mapSeed).toBeUndefined();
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
