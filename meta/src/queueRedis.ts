// THE QUEUE PORT OVER REDIS (Story 13.3) — queuePort.ts spoken in Redis. Every
// method is ONE script, so Redis runs it as a single step no other copy can
// interleave; that, not the lock, is what keeps a captain out of two matches.
//
// THE SCRIPTS READ REDIS'S OWN CLOCK (`TIME`) — see queuePort.ts. They also
// build `hc:q:ticket:<ticket>` and `hc:q:batch:<id>` key names from a prefix
// rather than taking each as a declared key: fine on one Redis node (Render Key
// Value is one), and something to revisit only if the queue ever moves onto a
// Redis Cluster.

import type { Redis } from 'ioredis';
import {
  FORMING_MARK,
  QUEUE_KEYS,
  encodeOutcome,
  parseTicketMark,
  type ApplyResult,
  type Attendance,
  type QueuePort,
  type TakenCaptain,
  type TicketState,
} from './queuePort.js';

/** Redis's clock in whole ms, and a number written the way a score is read. */
const PRELUDE = `
local function now()
  local t = redis.call('TIME')
  return tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
end
local function int(n)
  return string.format('%.0f', n)
end
`;

/** KEYS pool, seen, captains, seq · ARGV ticket, captainJson */
const JOIN = `${PRELUDE}
local n = redis.call('INCR', KEYS[4])
redis.call('ZADD', KEYS[1], n, ARGV[1])
redis.call('ZADD', KEYS[2], int(now()), ARGV[1])
redis.call('HSET', KEYS[3], ARGV[1], ARGV[2])
return 1`;

/** KEYS pool, seen, captains · ARGV ticket */
const LEAVE = `
local removed = redis.call('ZREM', KEYS[1], ARGV[1])
redis.call('ZREM', KEYS[2], ARGV[1])
redis.call('HDEL', KEYS[3], ARGV[1])
return removed`;

/** KEYS pool, seen, armed · ARGV ticketPrefix, ticket...
 *  → [now, pooled, armed | '', then per ticket: 'P' | its stored mark | ''] */
const ATTEND = `${PRELUDE}
local t = now()
local out = { int(t), redis.call('ZCARD', KEYS[1]), redis.call('GET', KEYS[3]) or '' }
for i = 2, #ARGV do
  if redis.call('ZSCORE', KEYS[1], ARGV[i]) then
    redis.call('ZADD', KEYS[2], int(t), ARGV[i])
    out[#out + 1] = 'P'
  else
    out[#out + 1] = redis.call('GET', ARGV[1] .. ARGV[i]) or ''
  end
end
return out`;

/** KEYS pool, seen, captains · ARGV graceMs → the tickets dropped */
const DROP_ABSENT = `${PRELUDE}
local stale = redis.call('ZRANGEBYSCORE', KEYS[2], '-inf', int(now() - tonumber(ARGV[1])))
for _, ticket in ipairs(stale) do
  redis.call('ZREM', KEYS[1], ticket)
  redis.call('ZREM', KEYS[2], ticket)
  redis.call('HDEL', KEYS[3], ticket)
end
return stale`;

/** KEYS pool, seen, captains, armed, forming
 *  ARGV expectPooled, expectArmed | '', nextArmed | '', formCount, batchId,
 *       formDeadlineMs, markTtlMs, ticketPrefix, batchPrefix, formingMark
 *  → ['0'] when the pool moved, else ['1', ticket, captainJson, ...] */
const APPLY = `${PRELUDE}
if redis.call('ZCARD', KEYS[1]) ~= tonumber(ARGV[1]) then return { '0' } end
if (redis.call('GET', KEYS[4]) or '') ~= ARGV[2] then return { '0' } end
if ARGV[3] == '' then
  redis.call('DEL', KEYS[4])
else
  redis.call('SET', KEYS[4], ARGV[3])
end
local out = { '1' }
local count = tonumber(ARGV[4])
if count > 0 then
  local taken = redis.call('ZRANGE', KEYS[1], 0, count - 1)
  for _, ticket in ipairs(taken) do
    out[#out + 1] = ticket
    out[#out + 1] = redis.call('HGET', KEYS[3], ticket) or ''
    redis.call('ZREM', KEYS[1], ticket)
    redis.call('ZREM', KEYS[2], ticket)
    redis.call('HDEL', KEYS[3], ticket)
    redis.call('SET', ARGV[8] .. ticket, ARGV[10], 'PX', ARGV[7])
    redis.call('RPUSH', ARGV[9] .. ARGV[5], ticket)
  end
  if #taken > 0 then
    redis.call('PEXPIRE', ARGV[9] .. ARGV[5], ARGV[7])
    redis.call('ZADD', KEYS[5], int(now() + tonumber(ARGV[6])), ARGV[5])
  end
end
return out`;

/** KEYS forming · ARGV batchId, ttlMs, ticketPrefix, batchPrefix, formingMark,
 *  then ticket, outcomeJson pairs → the tickets that took their outcome */
const SETTLE = `
local settled = {}
for i = 6, #ARGV, 2 do
  local key = ARGV[3] .. ARGV[i]
  if redis.call('GET', key) == ARGV[5] then
    redis.call('SET', key, ARGV[i + 1], 'PX', ARGV[2])
    settled[#settled + 1] = ARGV[i]
  end
end
redis.call('ZREM', KEYS[1], ARGV[1])
redis.call('DEL', ARGV[4] .. ARGV[1])
return settled`;

/** KEYS forming · ARGV ttlMs, ticketPrefix, batchPrefix, formingMark,
 *  failedJson → the tickets failed */
const FAIL_ABANDONED = `${PRELUDE}
local failed = {}
local due = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', int(now()))
for _, batch in ipairs(due) do
  for _, ticket in ipairs(redis.call('LRANGE', ARGV[3] .. batch, 0, -1)) do
    local key = ARGV[2] .. ticket
    if redis.call('GET', key) == ARGV[4] then
      redis.call('SET', key, ARGV[5], 'PX', ARGV[1])
      failed[#failed + 1] = ticket
    end
  end
  redis.call('ZREM', KEYS[1], batch)
  redis.call('DEL', ARGV[3] .. batch)
end
return failed`;

const K = QUEUE_KEYS;

function stamp(ms: number | null): string {
  return ms === null ? '' : String(ms);
}

function stateOf(raw: unknown): TicketState {
  return raw === 'P' ? { kind: 'pooled' } : parseTicketMark(typeof raw === 'string' ? raw : undefined);
}

function toAttendance(reply: unknown[]): Attendance {
  const armed = reply[2];
  return {
    snapshot: {
      nowMs: Number(reply[0]),
      pooled: Number(reply[1]),
      armedAtMs: typeof armed === 'string' && armed !== '' ? Number(armed) : null,
    },
    states: reply.slice(3).map(stateOf),
  };
}

function toTaken(reply: string[]): TakenCaptain[] {
  const taken: TakenCaptain[] = [];
  for (let i = 1; i + 1 < reply.length; i += 2) taken.push({ ticket: reply[i], captain: reply[i + 1] });
  return taken;
}

export function createQueuePort(commands: Redis): QueuePort {
  return {
    async join(ticket, captainJson) {
      await commands.eval(JOIN, 4, K.pool, K.seen, K.captains, K.seq, ticket, captainJson);
    },
    async leave(ticket) {
      return (await commands.eval(LEAVE, 3, K.pool, K.seen, K.captains, ticket)) === 1;
    },
    async attend(tickets) {
      const reply = (await commands.eval(ATTEND, 3, K.pool, K.seen, K.armed, K.ticketPrefix, ...tickets)) as unknown[];
      return toAttendance(reply);
    },
    async dropAbsent(graceMs) {
      return (await commands.eval(DROP_ABSENT, 3, K.pool, K.seen, K.captains, String(graceMs))) as string[];
    },
    async apply(change): Promise<ApplyResult> {
      const reply = (await commands.eval(
        APPLY, 5, K.pool, K.seen, K.captains, K.armed, K.forming,
        String(change.expect.pooled), stamp(change.expect.armedAtMs), stamp(change.armedAtMs),
        String(change.formCount), change.batchId, String(change.formDeadlineMs), String(change.markTtlMs),
        K.ticketPrefix, K.batchPrefix, FORMING_MARK,
      )) as string[];
      return reply[0] === '1' ? { applied: true, taken: toTaken(reply) } : { applied: false };
    },
    async settle(batchId, outcomes, ttlMs) {
      const pairs = outcomes.flatMap((o) => [o.ticket, encodeOutcome(o.outcome)]);
      return (await commands.eval(
        SETTLE, 1, K.forming, batchId, String(ttlMs), K.ticketPrefix, K.batchPrefix, FORMING_MARK, ...pairs,
      )) as string[];
    },
    async failAbandoned(ttlMs) {
      return (await commands.eval(
        FAIL_ABANDONED, 1, K.forming, String(ttlMs), K.ticketPrefix, K.batchPrefix, FORMING_MARK, encodeOutcome({ k: 'failed' }),
      )) as string[];
    },
  };
}
