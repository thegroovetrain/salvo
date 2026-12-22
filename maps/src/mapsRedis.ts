// THE MAPS PORT OVER REDIS.
//
// TWO CONNECTIONS: one for ordinary commands, one that only ever BLOCKS waiting
// for the next ask (a blocked connection can do nothing else).
//
// A REDIS OUTAGE NEVER ENDS THIS PROGRAM. Neither connection queues commands
// while it is down (`enableOfflineQueue: false`): a call fails at once and the
// loop tries again on its next pass, saying so once (maker.ts). ioredis
// reconnects on its own. The URL is never logged (it may carry a password).

import { Redis } from 'ioredis';
import type { MapsPort } from './mapsPort.js';

/** A connection that has sent a command and heard nothing for this long is
 *  dropped and dialed again: a dead peer would otherwise leave the loop waiting
 *  in silence. Longer than any wait the loop asks for. */
const SOCKET_TIMEOUT_MS = 10_000;

export interface MapsRedis extends MapsPort {
  /** Resolves once both connections are up — or after `timeoutMs`, whichever
   *  comes first: a Redis that is down at boot delays the loop, never stops it. */
  ready(timeoutMs: number): Promise<void>;
  close(): void;
}

/** One connection, and a way to run a command on it that says WHY it failed: a
 *  command on a dead connection only reports that the connection is dead. */
interface Link {
  redis: Redis;
  run<T>(command: (redis: Redis) => Promise<T>): Promise<T>;
}

function connect(url: string): Link {
  const redis = new Redis(url, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    socketTimeout: SOCKET_TIMEOUT_MS,
    // Never give up reconnecting; back off to 2 s.
    retryStrategy: (attempt: number) => Math.min(attempt * 200, 2000),
  });
  let cause: Error | undefined;
  redis.on('ready', () => {
    cause = undefined;
  });
  // An 'error' event with no listener would crash the process.
  redis.on('error', (err: Error) => {
    cause = err;
  });
  return {
    redis,
    async run(command) {
      try {
        return await command(redis);
      } catch (err) {
        throw redis.status === 'ready' ? err : (cause ?? err);
      }
    },
  };
}

/** The answers of a MULTI, or the first error among them (EXEC itself succeeds
 *  when one of its commands fails). */
async function answers(exec: Promise<Array<[error: Error | null, result: unknown]> | null>): Promise<unknown[]> {
  const replies = (await exec) ?? [];
  const failed = replies.find(([error]) => error !== null);
  if (failed !== undefined) throw failed[0];
  return replies.map(([, result]) => result);
}

export function createMapsPort(redisUrl: string): MapsRedis {
  const commands = connect(redisUrl);
  const blocking = connect(redisUrl);
  return {
    takeWanted: (listKey) => commands.run((r) => r.lpop(listKey)),
    async waitWanted(listKey, timeoutSec) {
      const hit = await blocking.run((r) => r.blpop(listKey, timeoutSec));
      return hit === null ? null : hit[1];
    },
    async dropCopies(listKey, raw) {
      await commands.run((r) => r.lrem(listKey, 0, raw));
    },
    async openForMs(openKey) {
      return Math.max(0, await commands.run((r) => r.pttl(openKey)));
    },
    async reply(listKey, bytes, ttlMs) {
      await commands.run((r) => answers(r.multi().rpush(listKey, Buffer.from(bytes)).pexpire(listKey, ttlMs).exec()));
    },
    async addReady(listKey, bytes, ttlMs) {
      const [count] = await commands.run((r) =>
        answers(r.multi().rpush(listKey, Buffer.from(bytes)).pexpire(listKey, ttlMs).exec()));
      return Number(count);
    },
    async readyCount(listKey, ttlMs) {
      const [count] = await commands.run((r) => answers(r.multi().llen(listKey).pexpire(listKey, ttlMs).exec()));
      return Number(count);
    },
    serverIds: (indexKey) => commands.run((r) => r.smembers(indexKey)),
    async countExisting(keys) {
      return keys.length === 0 ? 0 : await commands.run((r) => r.exists(...keys));
    },
    async ready(timeoutMs) {
      const up = (r: Redis): Promise<void> =>
        r.status === 'ready' ? Promise.resolve() : new Promise((resolve) => r.once('ready', () => resolve()));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const gaveUp = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      });
      await Promise.race([Promise.all([up(commands.redis), up(blocking.redis)]), gaveUp]);
      clearTimeout(timer);
    },
    close() {
      commands.redis.disconnect();
      blocking.redis.disconnect();
    },
  };
}
