// THE LINK PORT OVER REDIS (Story 13.3) — linkPort.ts spoken in Redis commands.
//
// THREE CONNECTIONS. `commands` is the Meta API's ordinary connection (shared
// with everything else it keeps in Redis). The other two only ever BLOCK — one
// waiting for "host this match" replies, one waiting for match results — and a
// blocked connection can do nothing else, so each gets its own. However many
// matches are being formed at once, this copy holds exactly these three.

import type { Redis } from 'ioredis';
import type { MetaLinkPort, ResultEntry } from './linkPort.js';

/** Remove a server id from the index only when its announcement is gone. */
const FORGET_IF_GONE = `
if redis.call('exists', KEYS[1]) == 0 then
  return redis.call('srem', KEYS[2], ARGV[1])
end
return 0`;

/** Delete a consumer from the results group — only when it has no pending
 *  (taken, unacknowledged) entry: XGROUP DELCONSUMER would orphan those. */
const DROP_CONSUMER_LUA = `
local pending = redis.call('XPENDING', KEYS[1], ARGV[1], '-', '+', 1, ARGV[2])
if #pending > 0 then return 0 end
redis.call('XGROUP', 'DELCONSUMER', KEYS[1], ARGV[1], ARGV[2])
return 1`;

type StreamFields = string[];
type StreamEntry = [id: string, fields: StreamFields | null];

/** `['body', '<json>']` → the json; undefined for a trimmed or foreign entry. */
function bodyOf(fields: StreamFields | null): string | undefined {
  if (fields === null) return undefined;
  const at = fields.indexOf('body');
  return at === -1 ? undefined : fields[at + 1];
}

function toEntries(raw: StreamEntry[]): ResultEntry[] {
  const out: ResultEntry[] = [];
  for (const [entryId, fields] of raw) {
    // An entry with no body still has to be acknowledged, or it would be
    // re-read forever: it travels as an empty body and the intake drops it.
    out.push({ entryId, body: bodyOf(fields) ?? '' });
  }
  return out;
}

export interface LinkConnections {
  commands: Redis;
  /** Blocks on this copy's reply list. */
  replies: Redis;
  /** Blocks on the results stream. */
  results: Redis;
}

export function createMetaLinkPort(conn: LinkConnections): MetaLinkPort {
  const { commands, replies, results } = conn;
  return {
    serverIds: (indexKey) => commands.smembers(indexKey),
    async getMany(keys) {
      return keys.length === 0 ? [] : await commands.mget(...keys);
    },
    async forgetServer(indexKey, serverKey, id) {
      await commands.eval(FORGET_IF_GONE, 2, serverKey, indexKey, id);
    },

    async openRequest(openKey, ttlMs) {
      await commands.set(openKey, '1', 'PX', ttlMs);
    },
    async closeRequest(openKey) {
      await commands.del(openKey);
    },
    async pushRequest(listKey, json, ttlMs) {
      const done = await commands.multi().rpush(listKey, json).pexpire(listKey, ttlMs).exec();
      // A transaction resolves even when a command in it failed: a request that
      // was never pushed must be an error here, not a silent wait for a reply.
      const failed = done?.find(([err]) => err !== null)?.[0];
      if (failed) throw failed;
    },
    async nextReply(listKey, timeoutSec) {
      const hit = await replies.blpop(listKey, timeoutSec);
      return hit === null ? null : hit[1];
    },

    async ensureResultsGroup(streamKey, group) {
      try {
        // From the stream's start ('0'): a result sent before any copy was up
        // is still taken.
        await commands.xgroup('CREATE', streamKey, group, '0', 'MKSTREAM');
      } catch (err) {
        if (!(err instanceof Error) || !err.message.includes('BUSYGROUP')) throw err;
      }
    },
    async readResults(streamKey, group, consumer, blockMs, count) {
      const reply = (await results.xreadgroup(
        'GROUP', group, consumer, 'COUNT', count, 'BLOCK', blockMs, 'STREAMS', streamKey, '>',
      )) as Array<[stream: string, entries: StreamEntry[]]> | null;
      return reply === null || reply.length === 0 ? [] : toEntries(reply[0][1]);
    },
    async reclaimResults(streamKey, group, consumer, minIdleMs, count) {
      const reply = (await commands.xautoclaim(streamKey, group, consumer, minIdleMs, '0', 'COUNT', count)) as [
        next: string,
        entries: StreamEntry[],
        ...rest: unknown[],
      ];
      return toEntries(reply[1]);
    },
    async ackResult(streamKey, group, entryId) {
      await commands.xack(streamKey, group, entryId);
    },
    async isSeen(key) {
      return (await commands.exists(key)) === 1;
    },
    async markSeen(key, ttlMs) {
      return (await commands.set(key, '1', 'PX', ttlMs, 'NX')) === 'OK';
    },
    async dropConsumer(streamKey, group, consumer) {
      return (await commands.eval(DROP_CONSUMER_LUA, 1, streamKey, group, consumer)) === 1;
    },

    close() {
      replies.disconnect();
      results.disconnect();
    },
  };
}
