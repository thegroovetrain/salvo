// THE MAP MAKER'S END OF REDIS, as one narrow port: the handful of things the
// loop does to Redis, so maker.ts is tested against an in-memory stand-in and
// mapsRedis.ts is the only file that names the client. Every call rejects while
// Redis is away; none of them waits for it to come back.

export interface MapsPort {
  /** The next ask on `listKey` if one is there now; null on none. */
  takeWanted(listKey: string): Promise<string | null>;
  /** Block up to `timeoutSec` for the next ask on `listKey`; null on none. */
  waitWanted(listKey: string, timeoutSec: number): Promise<string | null>;
  /** Remove every ask on `listKey` that is the same bytes as `raw`. */
  dropCopies(listKey: string, raw: string): Promise<void>;
  /** How much longer somebody waits for this ask, ms; 0 when nobody does. */
  openForMs(openKey: string): Promise<number>;
  /** Push a reply onto the asker's list, which is swept after `ttlMs`. */
  reply(listKey: string, bytes: Uint8Array, ttlMs: number): Promise<void>;
  /** Append a map to the ready list and restart its expiry; how many it now
   *  holds. */
  addReady(listKey: string, bytes: Uint8Array, ttlMs: number): Promise<number>;
  /** How many maps are ready. Restarts the list's expiry. */
  readyCount(listKey: string, ttlMs: number): Promise<number>;
  /** Every game server id in the index, live or not. */
  serverIds(indexKey: string): Promise<string[]>;
  /** How many of `keys` exist. */
  countExisting(keys: string[]): Promise<number>;
}
