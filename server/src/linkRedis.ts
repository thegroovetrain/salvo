// THE GAME SERVER'S END OF REDIS (Story 13.3, AC 16) — the handful of things
// the link does to Redis, behind one narrow port so link.ts is tested against
// an in-memory stand-in and this file is the only one that names the client.
//
// TWO CONNECTIONS: one for ordinary commands, one that only ever BLOCKS waiting
// for the next "host this match" (a blocked connection can do nothing else).
//
// A REDIS OUTAGE MUST NEVER REACH A MATCH. Neither connection queues commands
// while it is down (`enableOfflineQueue: false`): a call fails at once, the
// caller logs and tries again on its next beat, and nothing piles up in memory.
// ioredis reconnects on its own. The URL is never logged (it may carry a
// password).

import { Redis } from 'ioredis';
import { logInfo, logWarn } from './log.js';

export interface LinkPort {
  /** Write this server's announcement with its expiry, and index its id. */
  announce(key: string, indexKey: string, id: string, json: string, ttlMs: number): Promise<void>;
  /** Remove the announcement now (a clean stop) rather than wait for expiry. */
  withdraw(key: string, indexKey: string, id: string): Promise<void>;
  /** Block up to `timeoutSec` for the next request on `listKey`; null on none. */
  nextRequest(listKey: string, timeoutSec: number): Promise<string | null>;
  /** Is the asker of a request still waiting? */
  isOpen(openKey: string): Promise<boolean>;
  /** How long the asker of a request will still wait, ms: the life its open
   *  key has left. 0 when the key is gone. */
  openForMs(openKey: string): Promise<number>;
  /** Push a reply onto the asker's list, which is swept after `ttlMs`. */
  reply(listKey: string, json: string, ttlMs: number): Promise<void>;
  /** Append one finished match to the results stream. */
  addResult(streamKey: string, json: string): Promise<void>;
  /** Resolves once both connections are up — or after `timeoutMs`, whichever
   *  comes first: a Redis that is down at boot delays the link, never stops it. */
  ready(timeoutMs: number): Promise<void>;
  close(): void;
}

/** The results stream is trimmed to about this many entries: a Meta API that
 *  is down for a while loses nothing recent, and the stream cannot grow
 *  without bound. */
const RESULTS_MAX_LEN = 10_000;

/** A connection that has sent a command and heard nothing for this long is
 *  dropped and dialed again: a dead peer would otherwise leave it waiting in
 *  silence. Longer than any wait asked for here. */
const SOCKET_TIMEOUT_MS = 10_000;

/** The error of the first command that failed in a MULTI, thrown: EXEC itself
 *  resolves when one of its commands fails. */
export async function allOk(exec: Promise<Array<[error: Error | null, result: unknown]> | null>): Promise<void> {
  const failed = (await exec)?.find(([err]) => err !== null)?.[0];
  if (failed) throw failed;
}

/** One connection, named for the log by its `role`. Also the map stock's
 *  (mapRedis.ts). */
export function connect(url: string, role: string): Redis {
  const redis = new Redis(url, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    socketTimeout: SOCKET_TIMEOUT_MS,
    // Never give up reconnecting; back off to 2 s.
    retryStrategy: (attempt: number) => Math.min(attempt * 200, 2000),
  });
  let down = false;
  redis.on('ready', () => {
    down = false;
    logInfo('link.redis', { role, state: 'ready' });
  });
  // An 'error' event with no listener would crash the process.
  redis.on('error', (err: Error) => {
    if (down) return;
    down = true;
    logWarn('link.redis', { role, state: 'error', message: err.message });
  });
  return redis;
}

export function createLinkPort(redisUrl: string): LinkPort {
  const commands = connect(redisUrl, 'commands');
  const blocking = connect(redisUrl, 'requests');
  return {
    async announce(key, indexKey, id, json, ttlMs) {
      await commands.multi().set(key, json, 'PX', ttlMs).sadd(indexKey, id).exec();
    },
    async withdraw(key, indexKey, id) {
      await commands.multi().del(key).srem(indexKey, id).exec();
    },
    async nextRequest(listKey, timeoutSec) {
      const hit = await blocking.blpop(listKey, timeoutSec);
      return hit === null ? null : hit[1];
    },
    async isOpen(openKey) {
      return (await commands.exists(openKey)) === 1;
    },
    async openForMs(openKey) {
      // PTTL: -2 = no such key; -1 = a key with no expiry, which no asker
      // writes — read as gone rather than as "waits forever".
      return Math.max(0, await commands.pttl(openKey));
    },
    async reply(listKey, json, ttlMs) {
      await commands.multi().rpush(listKey, json).pexpire(listKey, ttlMs).exec();
    },
    async addResult(streamKey, json) {
      await commands.xadd(streamKey, 'MAXLEN', '~', RESULTS_MAX_LEN, '*', 'body', json);
    },
    async ready(timeoutMs) {
      const up = (r: Redis): Promise<void> =>
        r.status === 'ready' ? Promise.resolve() : new Promise((resolve) => r.once('ready', () => resolve()));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const gaveUp = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      });
      await Promise.race([Promise.all([up(commands), up(blocking)]), gaveUp]);
      clearTimeout(timer);
    },
    close() {
      commands.disconnect();
      blocking.disconnect();
    },
  };
}
