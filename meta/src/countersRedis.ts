// THE COUNTERS PORT OVER REDIS (Story 13.3) — countersPort.ts spoken in Redis.
// Each method is ONE script, so Redis runs it as a single step no other copy
// can interleave, and each reads Redis's own clock (`TIME`).
//
// Both counts are sorted sets scored by time: "how many in the last N ms" is
// then a trim and a count, and an entry that is never refreshed ages out with
// no sweep of its own.

import type { Redis } from 'ioredis';
import type { CountersPort } from './countersPort.js';

const NOW = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
`;

/**
 * KEYS throttleKey · ARGV limit, windowMs, member → 1 admitted, 0 refused.
 * A ROLLING window, and a refusal records nothing: a refused create cost
 * nothing worth metering, and metering refusals would let a flood keep a
 * shared address locked out forever.
 */
const ADMIT = `${NOW}
local window = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[1]) then
  return 0
end
redis.call('ZADD', KEYS[1], now, ARGV[3])
redis.call('PEXPIRE', KEYS[1], window)
return 1`;

/**
 * KEYS viewersKey · ARGV ttlMs, viewer... → the live count.
 * RECORD FIRST, THEN COUNT: a first-time visitor is in the number they are
 * shown.
 */
const VIEWERS = `${NOW}
local ttl = tonumber(ARGV[1])
for i = 2, #ARGV do
  redis.call('ZADD', KEYS[1], now, ARGV[i])
end
if #ARGV > 1 then
  redis.call('PEXPIRE', KEYS[1], ttl)
end
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - ttl)
return redis.call('ZCARD', KEYS[1])`;

export function createCountersPort(redis: Redis): CountersPort {
  return {
    async admit(key, limit, windowMs, member) {
      return (await redis.eval(ADMIT, 1, key, limit, windowMs, member)) === 1;
    },
    async viewers(key, seen, ttlMs) {
      return Number(await redis.eval(VIEWERS, 1, key, ttlMs, ...seen));
    },
    async forget(key, member) {
      await redis.zrem(key, member);
    },
  };
}
