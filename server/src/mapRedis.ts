// THE MAP STOCK OVER REDIS, game server side — the handful of things
// mapSource.ts does to Redis, and the only file beside linkRedis.ts that names
// the client. The keys and the bytes are shared/src/mapStock.ts.
//
// TWO CONNECTIONS OF ITS OWN: one for ordinary commands, one that only ever
// BLOCKS waiting for the next map reply (a blocked connection can do nothing
// else, and the link's own blocking connection waits for "host this match").
// Neither queues commands while Redis is away: a call fails at once and the
// room's wait tries again (mapSource.ts).

import { allOk, connect } from './linkRedis.js';
import type { MapStockPort } from './mapSource.js';

export interface MapStockRedis extends MapStockPort {
  close(): void;
}

export function createMapStockPort(redisUrl: string): MapStockRedis {
  const commands = connect(redisUrl, 'maps');
  const blocking = connect(redisUrl, 'map-replies');
  return {
    takeReady: (listKey) => commands.lpopBuffer(listKey),
    async openAsk(openKey, ttlMs) {
      await commands.set(openKey, '1', 'PX', ttlMs);
    },
    async ask(listKey, json, ttlMs) {
      await allOk(commands.multi().rpush(listKey, json).pexpire(listKey, ttlMs).exec());
    },
    async closeAsk(openKey) {
      await commands.del(openKey);
    },
    async nextReply(listKey, timeoutSec) {
      const hit = await blocking.blpopBuffer(listKey, timeoutSec);
      return hit === null ? null : hit[1];
    },
    close() {
      commands.disconnect();
      blocking.disconnect();
    },
  };
}
