// THE QUEUE PORT OVER REDIS (Story 13.3) — queuePort.ts spoken in Redis. Every
// method is ONE script, so Redis runs it as a single step no other copy can
// interleave; that, not the lock, is what keeps a captain out of two matches.
//
// THE SCRIPTS READ REDIS'S OWN CLOCK (`TIME`) — see queuePort.ts. They also
// build `hc:q:ticket:<ticket>` and `hc:q:batch:<id>` key names from a prefix
// rather than taking each as a declared key: fine on one Redis node (Render Key
// Value is one), and something to revisit only if the queue ever moves onto a
// Redis Cluster.
//
// EVERY SCRIPT IS HANDED THE SAME KEYS, IN THE SAME ORDER (`KEYS_ALL`), and the
// two prefixes as its first two arguments, so the helpers below read alike in
// all of them. A script's own arguments start at ARGV[3].

import type { Redis } from 'ioredis';
import { LINE_ENQUEUE_LUA, LINE_KEYS, LINE_PREFIX } from './linePort.js';
import {
  QUEUE_KEYS,
  encodeOutcome,
  parseStoredBatch,
  parseTicketMark,
  type ApplyResult,
  type Attendance,
  type FreezeResult,
  type QueuePort,
  type TicketState,
} from './queuePort.js';

const K = QUEUE_KEYS;

/** KEYS[1..10], the same for every script. */
const KEYS_ALL = [K.pool, K.seen, K.captains, K.seq, K.armed, K.forming, K.held, K.heldSeen, LINE_KEYS.line, LINE_KEYS.seq] as const;

/**
 * Redis's clock in whole ms, a number written the way a score is read, the
 * keys by name, and the three things every script that touches a READY MATCH
 * needs:
 *   fmark(id)             the mark of a ticket in batch `id` — the same text
 *                         queuePort.ts's `formingMark` builds
 *   hold(id, batch, t)    a new batch: HELD, its tickets marked and seen, in line
 *   leave_held(ticket, t) one captain out of a HELD batch (queuePort.ts, "A
 *                         TICKET'S LIFE"): the batch shrinks, ends when it is
 *                         empty, and goes back to the front of the pool when it
 *                         falls under the arm minimum it was taken with
 */
const PRELUDE = `${LINE_ENQUEUE_LUA}
local pool, seen, captains, seq, armed, forming, held, hseen, line, lineSeq =
  KEYS[1], KEYS[2], KEYS[3], KEYS[4], KEYS[5], KEYS[6], KEYS[7], KEYS[8], KEYS[9], KEYS[10]
local ticketPrefix, batchPrefix = ARGV[1], ARGV[2]
local function now()
  local t = redis.call('TIME')
  return tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
end
local function int(n)
  return string.format('%.0f', n)
end
local function fmark(id)
  return '{"k":"forming","b":"' .. id .. '"}'
end
local function batch_of(mark)
  return mark and string.match(mark, '^{"k":"forming","b":"([%w_-]+)"}$') or nil
end
local function hold(id, batch, t)
  redis.call('SET', batchPrefix .. id, cjson.encode(batch))
  redis.call('SADD', held, id)
  for _, m in ipairs(batch.m) do
    redis.call('SET', ticketPrefix .. m.t, fmark(id))
    redis.call('ZADD', hseen, int(t), m.t)
  end
  enqueue(line, lineSeq, '${LINE_PREFIX.queue}' .. id)
end
local function end_batch(id)
  redis.call('DEL', batchPrefix .. id)
  redis.call('SREM', held, id)
  redis.call('ZREM', forming, id)
  redis.call('ZREM', line, '${LINE_PREFIX.queue}' .. id)
end
local function unmark(ticket)
  redis.call('DEL', ticketPrefix .. ticket)
  redis.call('ZREM', hseen, ticket)
end
local function leave_held(ticket, t)
  local id = batch_of(redis.call('GET', ticketPrefix .. ticket))
  if not id or redis.call('SISMEMBER', held, id) == 0 then return false end
  local raw = redis.call('GET', batchPrefix .. id)
  if not raw then return false end
  local batch = cjson.decode(raw)
  local rest = {}
  for _, m in ipairs(batch.m) do
    if m.t ~= ticket then rest[#rest + 1] = m end
  end
  unmark(ticket)
  if #rest >= batch.min then
    batch.m = rest
    redis.call('SET', batchPrefix .. id, cjson.encode(batch))
    return true
  end
  for _, m in ipairs(rest) do
    unmark(m.t)
    redis.call('ZADD', pool, m.s, m.t)
    redis.call('ZADD', seen, int(t), m.t)
    redis.call('HSET', captains, m.t, m.c)
  end
  end_batch(id)
  return true
end
`;

/** ARGV ticket, captainJson */
const JOIN = `${PRELUDE}
local n = redis.call('INCR', seq)
redis.call('ZADD', pool, n, ARGV[3])
redis.call('ZADD', seen, int(now()), ARGV[3])
redis.call('HSET', captains, ARGV[3], ARGV[4])
return 1`;

/** ARGV ticket, captainJson, batchId — a Solo vs AI: a batch of one */
const READY = `${PRELUDE}
hold(ARGV[5], { mode = 'soloVsAi', min = 1, m = { { t = ARGV[3], c = ARGV[4], s = 0 } } }, now())
return 1`;

/** ARGV ticket → 1 when it left the pool or a held batch */
const LEAVE = `${PRELUDE}
if redis.call('ZREM', pool, ARGV[3]) == 1 then
  redis.call('ZREM', seen, ARGV[3])
  redis.call('HDEL', captains, ARGV[3])
  return 1
end
if leave_held(ARGV[3], now()) then return 1 end
return 0`;

/** ARGV ticket...
 *  → [now, pooled, armed | '', then per ticket: 'P' | its stored mark | ''] */
const ATTEND = `${PRELUDE}
local t = now()
local out = { int(t), redis.call('ZCARD', pool), redis.call('GET', armed) or '' }
for i = 3, #ARGV do
  if redis.call('ZSCORE', pool, ARGV[i]) then
    redis.call('ZADD', seen, int(t), ARGV[i])
    out[#out + 1] = 'P'
  else
    if redis.call('ZSCORE', hseen, ARGV[i]) then redis.call('ZADD', hseen, int(t), ARGV[i]) end
    out[#out + 1] = redis.call('GET', ticketPrefix .. ARGV[i]) or ''
  end
end
return out`;

/** ARGV graceMs → the tickets dropped, from the pool and from held batches */
const DROP_ABSENT = `${PRELUDE}
local t = now()
local cutoff = int(t - tonumber(ARGV[3]))
local dropped = redis.call('ZRANGEBYSCORE', seen, '-inf', cutoff)
for _, ticket in ipairs(dropped) do
  redis.call('ZREM', pool, ticket)
  redis.call('ZREM', seen, ticket)
  redis.call('HDEL', captains, ticket)
end
for _, ticket in ipairs(redis.call('ZRANGEBYSCORE', hseen, '-inf', cutoff)) do
  if leave_held(ticket, t) then
    dropped[#dropped + 1] = ticket
  else
    redis.call('ZREM', hseen, ticket)
  end
end
return dropped`;

/** ARGV expectPooled, expectArmed | '', nextArmed | '', formCount, batchId, min
 *  → ['0'] when the pool moved, else ['1', ticket...] */
const APPLY = `${PRELUDE}
if redis.call('ZCARD', pool) ~= tonumber(ARGV[3]) then return { '0' } end
if (redis.call('GET', armed) or '') ~= ARGV[4] then return { '0' } end
if ARGV[5] == '' then
  redis.call('DEL', armed)
else
  redis.call('SET', armed, ARGV[5])
end
local out = { '1' }
local count = tonumber(ARGV[6])
if count > 0 then
  local taken = redis.call('ZRANGE', pool, 0, count - 1, 'WITHSCORES')
  local members = {}
  for i = 1, #taken, 2 do
    local ticket = taken[i]
    members[#members + 1] = { t = ticket, c = redis.call('HGET', captains, ticket) or '', s = tonumber(taken[i + 1]) }
    redis.call('ZREM', pool, ticket)
    redis.call('ZREM', seen, ticket)
    redis.call('HDEL', captains, ticket)
    out[#out + 1] = ticket
  end
  if #members > 0 then
    hold(ARGV[7], { mode = 'standard', min = tonumber(ARGV[8]), m = members }, now())
  end
end
return out`;

/** ARGV batchId, formDeadlineMs, markTtlMs → ['frozen', batchJson] | ['asking'] | ['gone'] */
const FREEZE = `${PRELUDE}
local id = ARGV[3]
if redis.call('SISMEMBER', held, id) == 0 then
  if redis.call('ZSCORE', forming, id) then return { 'asking' } end
  redis.call('ZREM', line, '${LINE_PREFIX.queue}' .. id)
  return { 'gone' }
end
local raw = redis.call('GET', batchPrefix .. id)
if not raw then
  end_batch(id)
  return { 'gone' }
end
redis.call('SREM', held, id)
redis.call('ZADD', forming, int(now() + tonumber(ARGV[4])), id)
redis.call('PEXPIRE', batchPrefix .. id, ARGV[5])
for _, m in ipairs(cjson.decode(raw).m) do
  redis.call('ZREM', hseen, m.t)
  redis.call('PEXPIRE', ticketPrefix .. m.t, ARGV[5])
end
return { 'frozen', raw }`;

/** ARGV batchId → 1 when the batch is held again */
const RELEASE = `${PRELUDE}
local id = ARGV[3]
local raw = redis.call('GET', batchPrefix .. id)
if not redis.call('ZSCORE', forming, id) or not raw then return 0 end
local t = now()
redis.call('ZREM', forming, id)
redis.call('SADD', held, id)
redis.call('PERSIST', batchPrefix .. id)
for _, m in ipairs(cjson.decode(raw).m) do
  if redis.call('GET', ticketPrefix .. m.t) == fmark(id) then
    redis.call('PERSIST', ticketPrefix .. m.t)
    redis.call('ZADD', hseen, int(t), m.t)
  end
end
return 1`;

/** ARGV batchId, ttlMs, then ticket, outcomeJson pairs
 *  → the tickets that took their outcome */
const SETTLE = `${PRELUDE}
local settled = {}
for i = 5, #ARGV, 2 do
  local key = ticketPrefix .. ARGV[i]
  if redis.call('GET', key) == fmark(ARGV[3]) then
    redis.call('SET', key, ARGV[i + 1], 'PX', ARGV[4])
    redis.call('ZREM', hseen, ARGV[i])
    settled[#settled + 1] = ARGV[i]
  end
end
end_batch(ARGV[3])
return settled`;

/** ARGV ttlMs, failedJson → the tickets failed */
const FAIL_ABANDONED = `${PRELUDE}
local failed = {}
for _, id in ipairs(redis.call('ZRANGEBYSCORE', forming, '-inf', int(now()))) do
  local raw = redis.call('GET', batchPrefix .. id)
  for _, m in ipairs(raw and cjson.decode(raw).m or {}) do
    local key = ticketPrefix .. m.t
    if redis.call('GET', key) == fmark(id) then
      redis.call('SET', key, ARGV[4], 'PX', ARGV[3])
      failed[#failed + 1] = m.t
    end
  end
  end_batch(id)
end
return failed`;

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

function toFreeze(reply: string[]): FreezeResult {
  if (reply[0] === 'asking') return { kind: 'asking' };
  const batch = reply[0] === 'frozen' ? parseStoredBatch(reply[1] ?? '') : undefined;
  return batch === undefined ? { kind: 'gone' } : { kind: 'frozen', batch };
}

export function createQueuePort(commands: Redis): QueuePort {
  const run = (script: string, ...args: string[]): Promise<unknown> =>
    commands.eval(script, KEYS_ALL.length, ...KEYS_ALL, K.ticketPrefix, K.batchPrefix, ...args);
  return {
    async join(ticket, captainJson) {
      await run(JOIN, ticket, captainJson);
    },
    async ready({ ticket, captainJson, batchId }) {
      await run(READY, ticket, captainJson, batchId);
    },
    async leave(ticket) {
      return (await run(LEAVE, ticket)) === 1;
    },
    async attend(tickets) {
      return toAttendance((await run(ATTEND, ...tickets)) as unknown[]);
    },
    async dropAbsent(graceMs) {
      return (await run(DROP_ABSENT, String(graceMs))) as string[];
    },
    async apply(change): Promise<ApplyResult> {
      const reply = (await run(
        APPLY,
        String(change.expect.pooled), stamp(change.expect.armedAtMs), stamp(change.armedAtMs),
        String(change.formCount), change.batchId, String(change.min),
      )) as string[];
      return reply[0] === '1' ? { applied: true, taken: reply.slice(1) } : { applied: false };
    },
    async freeze(batchId, formDeadlineMs, markTtlMs) {
      return toFreeze((await run(FREEZE, batchId, String(formDeadlineMs), String(markTtlMs))) as string[]);
    },
    async release(batchId) {
      return (await run(RELEASE, batchId)) === 1;
    },
    async settle(batchId, outcomes, ttlMs) {
      const pairs = outcomes.flatMap((o) => [o.ticket, encodeOutcome(o.outcome)]);
      return (await run(SETTLE, batchId, String(ttlMs), ...pairs)) as string[];
    },
    async failAbandoned(ttlMs) {
      return (await run(FAIL_ABANDONED, String(ttlMs), encodeOutcome({ k: 'failed' }))) as string[];
    },
  };
}
