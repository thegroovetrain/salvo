// The maps port in memory: Redis's lists and keys as plain maps, an outage
// switch, and a record of every call the loop made.

import { LINK_KEYS, MAP_STOCK_KEYS, MAP_VERSION, type MapReply, parseMapReply } from '@salvo/shared';
import type { MapsPort } from '../mapsPort.js';

export class FakePort implements MapsPort {
  readonly lists = new Map<string, Uint8Array[]>();
  readonly wanted: string[] = [];
  readonly index = new Set<string>();
  readonly live = new Set<string>();
  readonly expiries = new Map<string, number>();
  /** Every call rejects, as with Redis away. */
  down = false;
  /** Only the count of game servers rejects. */
  countDown = false;
  /** Writes reject while reads answer, as with Redis out of memory. */
  full = false;

  // --- what a test does to it -------------------------------------------------

  setServers(...ids: string[]): void {
    this.live.clear();
    for (const id of ids) {
      this.index.add(id);
      this.live.add(LINK_KEYS.server(id));
    }
  }

  /** Push an ask exactly as a game server does. */
  ask(id: string, what: { seed: number } | { seedText: string }, serverId = 'gs1'): void {
    this.wanted.push(JSON.stringify({ v: MAP_VERSION, id, serverId, ...what }));
  }

  /** A game server taking a map. */
  take(): Uint8Array | undefined {
    return this.ready.shift();
  }

  get ready(): Uint8Array[] {
    return this.list(MAP_STOCK_KEYS.ready);
  }

  replies(serverId = 'gs1'): MapReply[] {
    return this.list(MAP_STOCK_KEYS.replies(serverId)).map((bytes) => {
      const reply = parseMapReply(bytes);
      if (reply === undefined) throw new Error('an unreadable reply');
      return reply;
    });
  }

  private list(key: string): Uint8Array[] {
    const list = this.lists.get(key) ?? [];
    this.lists.set(key, list);
    return list;
  }

  private gate(blocked = false): void {
    if (this.down || blocked) throw new Error('connect ECONNREFUSED');
  }

  private push(key: string, bytes: Uint8Array, ttlMs: number): number {
    this.gate(this.full);
    this.expiries.set(key, ttlMs);
    return this.list(key).push(bytes);
  }

  // --- the port ---------------------------------------------------------------

  async nextWanted(): Promise<string | null> {
    this.gate();
    return this.wanted.shift() ?? null;
  }

  async reply(listKey: string, bytes: Uint8Array, ttlMs: number): Promise<void> {
    this.push(listKey, bytes, ttlMs);
  }

  async addReady(listKey: string, bytes: Uint8Array, ttlMs: number): Promise<number> {
    return this.push(listKey, bytes, ttlMs);
  }

  async readyCount(listKey: string, ttlMs: number): Promise<number> {
    this.gate();
    this.expiries.set(listKey, ttlMs);
    return this.list(listKey).length;
  }

  async serverIds(): Promise<string[]> {
    this.gate(this.countDown);
    return [...this.index];
  }

  async countExisting(keys: string[]): Promise<number> {
    this.gate();
    return keys.filter((key) => this.live.has(key)).length;
  }
}
