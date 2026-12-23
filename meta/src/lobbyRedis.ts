// THE LOBBY PORT OVER REDIS (Story 13.3) — lobbyPort.ts spoken in Redis. Every
// method is ONE script, so Redis runs it as a single step no other copy can
// interleave. The scripts never read a lobby's JSON: the version is its own
// field of the record's hash, so compare-and-set is a string compare, and
// everything a script must do beside the write (marks, presence, the countdown
// index, the code) is told to it by the caller.
//
// THE SCRIPTS READ REDIS'S OWN CLOCK (`TIME`) and build key names from a prefix
// rather than taking each as a declared key — as queueRedis.ts does, and with
// the same caveat: fine on one Redis node, to be revisited only if this ever
// moves onto a Redis Cluster.

import type { Redis } from 'ioredis';
import { LINE_ENQUEUE_LUA, LINE_KEYS, LINE_PREFIX } from './linePort.js';
import {
  LOBBY_KEYS,
  LOBBY_MARK_PREFIX,
  parseLobbyMark,
  parseStoredLobby,
  type LobbyAttendance,
  type LobbyDue,
  type LobbyFreezeResult,
  type LobbyPort,
  type LobbyRead,
  type LobbyRecord,
  type StoredLobby,
  type TicketRead,
  type WriteResult,
} from './lobbyPort.js';
import { encodeOutcome } from './queuePort.js';
import { toAbandoned } from './queueRedis.js';

const I = LOBBY_MARK_PREFIX.aboard;
const F = LOBBY_MARK_PREFIX.forming;
const R = LOBBY_MARK_PREFIX.removed;
const L = LINE_PREFIX.lobby;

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

/** KEYS code, lobby, ticket, seen · ARGV lobbyId, code, json, ticket, ttlMs
 *  → 1, or 0 when the code is taken */
const CREATE = `${PRELUDE}
if not redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[5]) then return 0 end
redis.call('HSET', KEYS[2], 'v', 1, 'code', ARGV[2], 'json', ARGV[3])
redis.call('PEXPIRE', KEYS[2], ARGV[5])
redis.call('SET', KEYS[3], '${I}' .. ARGV[1], 'PX', ARGV[5])
redis.call('ZADD', KEYS[4], int(now()), ARGV[4])
return 1`;

/** ARGV kind ('code' | 'id' | 'ticket'), value, lobbyPrefix, codePrefix,
 *  ticketPrefix → [now, mark | '', v | '', json | ''] */
const READ = `${PRELUDE}
local id = ARGV[2]
local mark = ''
if ARGV[1] == 'code' then
  id = redis.call('GET', ARGV[4] .. ARGV[2]) or ''
elseif ARGV[1] == 'ticket' then
  mark = redis.call('GET', ARGV[5] .. ARGV[2]) or ''
  local p = string.sub(mark, 1, 2)
  if p == '${I}' or p == '${F}' then id = string.sub(mark, 3) else id = '' end
end
local v = ''
local json = ''
if id ~= '' then
  local got = redis.call('HMGET', ARGV[3] .. id, 'v', 'json')
  v = got[1] or ''
  json = got[2] or ''
end
return { int(now()), mark, v, json }`;

/** KEYS lobby, seen, due
 *  ARGV lobbyId, expectV, json | '' (end), ttlMs, dueAt | '', onlyIfAbsentMs | '',
 *       codePrefix, ticketPrefix, addCount, removedTtlMs | '',
 *       added tickets..., removed tickets...
 *  → 'ok' | 'moved' | 'present' */
const WRITE = `${PRELUDE}
local v = redis.call('HGET', KEYS[1], 'v')
if not v or v ~= ARGV[2] then return 'moved' end
local t = now()
local firstRemoved = 11 + tonumber(ARGV[9])
if ARGV[6] ~= '' then
  for i = firstRemoved, #ARGV do
    local seen = redis.call('ZSCORE', KEYS[2], ARGV[i])
    if seen and tonumber(seen) > t - tonumber(ARGV[6]) then return 'present' end
  end
end
local codeKey = ARGV[7] .. (redis.call('HGET', KEYS[1], 'code') or '')
for i = 11, firstRemoved - 1 do
  redis.call('SET', ARGV[8] .. ARGV[i], '${I}' .. ARGV[1], 'PX', ARGV[4])
  redis.call('ZADD', KEYS[2], int(t), ARGV[i])
end
for i = firstRemoved, #ARGV do
  if ARGV[10] == '' then
    redis.call('DEL', ARGV[8] .. ARGV[i])
  else
    redis.call('SET', ARGV[8] .. ARGV[i], '${R}' .. ARGV[1], 'PX', ARGV[10])
  end
  redis.call('ZREM', KEYS[2], ARGV[i])
end
if ARGV[3] == '' then
  redis.call('DEL', KEYS[1])
  redis.call('ZREM', KEYS[3], ARGV[1])
  if redis.call('GET', codeKey) == ARGV[1] then redis.call('DEL', codeKey) end
  return 'ok'
end
redis.call('HSET', KEYS[1], 'v', tonumber(v) + 1, 'json', ARGV[3])
redis.call('PEXPIRE', KEYS[1], ARGV[4])
redis.call('PEXPIRE', codeKey, ARGV[4])
if ARGV[5] == '' then
  redis.call('ZREM', KEYS[3], ARGV[1])
else
  redis.call('ZADD', KEYS[3], ARGV[5], ARGV[1])
end
return 'ok'`;

/** The keys of everything a started lobby owns beside its record: pushed out
 *  together, so they live and expire as one. */
const TOUCH = `
local function touch(lobbyKey, codePrefix, ticketPrefix, batchKey, id, ttl)
  redis.call('PEXPIRE', lobbyKey, ttl)
  local code = redis.call('HGET', lobbyKey, 'code')
  if code and redis.call('GET', codePrefix .. code) == id then redis.call('PEXPIRE', codePrefix .. code, ttl) end
  redis.call('PEXPIRE', batchKey, ttl)
  for _, ticket in ipairs(redis.call('LRANGE', batchKey, 0, -1)) do
    if redis.call('GET', ticketPrefix .. ticket) == '${F}' .. id then redis.call('PEXPIRE', ticketPrefix .. ticket, ttl) end
  end
end
`;

/** KEYS lobby, seen, due, held, line, lineSeq
 *  ARGV lobbyId, expectV, json, heldTtlMs, codePrefix, ticketPrefix,
 *       batchPrefix, tickets... → 1, or 0 when the lobby moved */
const START = `${PRELUDE}${LINE_ENQUEUE_LUA}
local v = redis.call('HGET', KEYS[1], 'v')
if not v or v ~= ARGV[2] then return 0 end
redis.call('HSET', KEYS[1], 'v', tonumber(v) + 1, 'json', ARGV[3])
redis.call('PEXPIRE', KEYS[1], ARGV[4])
redis.call('PEXPIRE', ARGV[5] .. (redis.call('HGET', KEYS[1], 'code') or ''), ARGV[4])
redis.call('ZREM', KEYS[3], ARGV[1])
local batch = ARGV[7] .. ARGV[1]
for i = 8, #ARGV do
  redis.call('SET', ARGV[6] .. ARGV[i], '${F}' .. ARGV[1], 'PX', ARGV[4])
  redis.call('ZREM', KEYS[2], ARGV[i])
  redis.call('RPUSH', batch, ARGV[i])
end
redis.call('PEXPIRE', batch, ARGV[4])
redis.call('SADD', KEYS[4], ARGV[1])
enqueue(KEYS[5], KEYS[6], '${L}' .. ARGV[1])
return 1`;

/** KEYS lobby, forming, held, line
 *  ARGV lobbyId, formDeadlineMs, markTtlMs, codePrefix, ticketPrefix, batchPrefix
 *  → ['frozen', v, json] | ['asking'] | ['gone'] */
const FREEZE = `${PRELUDE}${TOUCH}
local id = ARGV[1]
if redis.call('SISMEMBER', KEYS[3], id) == 0 then
  if redis.call('ZSCORE', KEYS[2], id) then return { 'asking' } end
  redis.call('ZREM', KEYS[4], '${L}' .. id)
  return { 'gone' }
end
local got = redis.call('HMGET', KEYS[1], 'v', 'json')
redis.call('SREM', KEYS[3], id)
if not got[1] or not got[2] then
  redis.call('ZREM', KEYS[4], '${L}' .. id)
  return { 'gone' }
end
redis.call('ZADD', KEYS[2], int(now() + tonumber(ARGV[2])), id)
touch(KEYS[1], ARGV[4], ARGV[5], ARGV[6] .. id, id, ARGV[3])
return { 'frozen', got[1], got[2] }`;

/** KEYS lobby, forming, held
 *  ARGV lobbyId, heldTtlMs, codePrefix, ticketPrefix, batchPrefix → 1 when held again */
const RELEASE = `${TOUCH}
local id = ARGV[1]
if not redis.call('ZSCORE', KEYS[2], id) or redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
redis.call('ZREM', KEYS[2], id)
redis.call('SADD', KEYS[3], id)
touch(KEYS[1], ARGV[3], ARGV[4], ARGV[5] .. id, id, ARGV[2])
return 1`;

/** KEYS forming, lobby, held, line
 *  ARGV lobbyId, outcomeTtlMs, lingerMs, codePrefix, ticketPrefix, batchPrefix,
 *       then ticket, outcomeJson pairs → the tickets that took their outcome */
const SETTLE = `
local settled = {}
for i = 7, #ARGV, 2 do
  local key = ARGV[5] .. ARGV[i]
  if redis.call('GET', key) == '${F}' .. ARGV[1] then
    redis.call('SET', key, ARGV[i + 1], 'PX', ARGV[2])
    settled[#settled + 1] = ARGV[i]
  end
end
redis.call('ZREM', KEYS[1], ARGV[1])
redis.call('SREM', KEYS[3], ARGV[1])
redis.call('ZREM', KEYS[4], '${L}' .. ARGV[1])
redis.call('DEL', ARGV[6] .. ARGV[1])
local code = redis.call('HGET', KEYS[2], 'code')
if code then
  local codeKey = ARGV[4] .. code
  local mine = redis.call('GET', codeKey) == ARGV[1]
  if tonumber(ARGV[3]) > 0 then
    redis.call('PEXPIRE', KEYS[2], ARGV[3])
    if mine then redis.call('PEXPIRE', codeKey, ARGV[3]) end
  else
    redis.call('DEL', KEYS[2])
    if mine then redis.call('DEL', codeKey) end
  end
end
return settled`;

/** KEYS forming, line · ARGV outcomeTtlMs, codePrefix, ticketPrefix, batchPrefix,
 *  lobbyPrefix, failedJson → [lobby id, captains failed] per lobby that had any */
const FAIL_ABANDONED = `${PRELUDE}
local failed = {}
for _, id in ipairs(redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', int(now()))) do
  local n = 0
  for _, ticket in ipairs(redis.call('LRANGE', ARGV[4] .. id, 0, -1)) do
    local key = ARGV[3] .. ticket
    if redis.call('GET', key) == '${F}' .. id then
      redis.call('SET', key, ARGV[6], 'PX', ARGV[1])
      n = n + 1
    end
  end
  if n > 0 then failed[#failed + 1] = { id, n } end
  local code = redis.call('HGET', ARGV[5] .. id, 'code')
  if code and redis.call('GET', ARGV[2] .. code) == id then redis.call('DEL', ARGV[2] .. code) end
  redis.call('DEL', ARGV[5] .. id)
  redis.call('DEL', ARGV[4] .. id)
  redis.call('ZREM', KEYS[1], id)
  redis.call('ZREM', KEYS[2], '${L}' .. id)
end
return failed`;

/** KEYS seen · ARGV ttlMs, codePrefix, ticketPrefix, lobbyPrefix, heldTtlMs,
 *  batchPrefix, tickets...
 *  → [now, ticketCount, a mark per ticket..., then (lobbyId, v, json) per lobby] */
const ATTEND = `${PRELUDE}${TOUCH}
local t = now()
local out = { int(t), #ARGV - 6 }
local kinds = {}
local order = {}
for i = 7, #ARGV do
  local key = ARGV[3] .. ARGV[i]
  local mark = redis.call('GET', key) or ''
  out[#out + 1] = mark
  local p = string.sub(mark, 1, 2)
  if p == '${I}' or p == '${F}' then
    local id = string.sub(mark, 3)
    if not kinds[id] then
      kinds[id] = p
      order[#order + 1] = id
    end
    if p == '${I}' then
      redis.call('ZADD', KEYS[1], int(t), ARGV[i])
      redis.call('PEXPIRE', key, ARGV[1])
    end
  end
end
for _, id in ipairs(order) do
  local got = redis.call('HMGET', ARGV[4] .. id, 'v', 'json', 'code')
  out[#out + 1] = id
  out[#out + 1] = got[1] or ''
  out[#out + 1] = got[2] or ''
  if kinds[id] == '${I}' and got[3] then
    redis.call('PEXPIRE', ARGV[4] .. id, ARGV[1])
    redis.call('PEXPIRE', ARGV[2] .. got[3], ARGV[1])
  elseif kinds[id] == '${F}' and got[1] and redis.call('EXISTS', ARGV[6] .. id) == 1 then
    -- A started lobby still waiting for its match lives while a member watches.
    touch(ARGV[4] .. id, ARGV[2], ARGV[3], ARGV[6] .. id, id, ARGV[5])
  end
end
return out`;

/** KEYS seen · ARGV graceMs → the tickets nobody has seen for the grace */
const ABSENT = `${PRELUDE}
return redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', int(now() - tonumber(ARGV[1])))`;

/** KEYS due · ARGV lobbyPrefix → [now, nextDueAt | '', due lobby ids...] */
const DUE = `${PRELUDE}
local t = now()
local due = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', int(t))
local nxt = redis.call('ZRANGEBYSCORE', KEYS[1], '(' .. int(t), '+inf', 'WITHSCORES', 'LIMIT', 0, 1)
local out = { int(t), nxt[2] or '' }
for _, id in ipairs(due) do
  if redis.call('EXISTS', ARGV[1] .. id) == 1 then
    out[#out + 1] = id
  else
    redis.call('ZREM', KEYS[1], id)
  end
end
return out`;

const K = LOBBY_KEYS;

const lobbyKey = (id: string): string => `${K.lobbyPrefix}${id}`;

function toRead(reply: unknown[]): TicketRead {
  return {
    nowMs: Number(reply[0]),
    mark: parseLobbyMark(typeof reply[1] === 'string' ? reply[1] : undefined),
    lobby: parseStoredLobby(reply[2], reply[3]),
  };
}

function toAttendance(reply: unknown[]): LobbyAttendance {
  const count = Number(reply[1]);
  const marks = reply.slice(2, 2 + count).map((raw) => parseLobbyMark(typeof raw === 'string' ? raw : undefined));
  const lobbies = new Map<string, StoredLobby>();
  for (let i = 2 + count; i + 2 < reply.length; i += 3) {
    const lobby = parseStoredLobby(reply[i + 1], reply[i + 2]);
    if (lobby !== null) lobbies.set(String(reply[i]), lobby);
  }
  return { nowMs: Number(reply[0]), marks, lobbies };
}

/** When an open lobby's countdown ends, as the index keeps it; '' = none. */
function dueOf(record: LobbyRecord): string {
  const endT = record.policy.countdownEndT;
  return record.phase === 'open' && endT > 0 ? String(Math.round(endT)) : '';
}

export function createLobbyPort(commands: Redis): LobbyPort {
  const read = async (kind: 'code' | 'id' | 'ticket', value: string): Promise<TicketRead> =>
    toRead((await commands.eval(READ, 0, kind, value, K.lobbyPrefix, K.codePrefix, K.ticketPrefix)) as unknown[]);
  const plain = async (kind: 'code' | 'id', value: string): Promise<LobbyRead> => {
    const { nowMs, lobby } = await read(kind, value);
    return { nowMs, lobby };
  };
  return {
    async create({ record, ticket, ttlMs }) {
      const reply = await commands.eval(
        CREATE, 4, `${K.codePrefix}${record.code}`, lobbyKey(record.id), `${K.ticketPrefix}${ticket}`, K.seen,
        record.id, record.code, JSON.stringify(record), ticket, String(ttlMs),
      );
      return reply === 1;
    },
    readByCode: (code) => plain('code', code),
    readById: (lobbyId) => plain('id', lobbyId),
    readByTicket: (ticket) => read('ticket', ticket),
    async write(change) {
      const added = change.add ?? [];
      const absent = change.onlyIfAbsentMs;
      const reply = await commands.eval(
        WRITE, 3, lobbyKey(change.lobbyId), K.seen, K.due,
        change.lobbyId, String(change.expectV), change.record === null ? '' : JSON.stringify(change.record),
        String(change.ttlMs), change.record === null ? '' : dueOf(change.record), absent === undefined ? '' : String(absent),
        K.codePrefix, K.ticketPrefix, String(added.length),
        change.removedTtlMs === undefined ? '' : String(change.removedTtlMs), ...added, ...(change.remove ?? []),
      );
      return reply as WriteResult;
    },
    async start(change) {
      const reply = await commands.eval(
        START, 6, lobbyKey(change.lobbyId), K.seen, K.due, K.held, LINE_KEYS.line, LINE_KEYS.seq,
        change.lobbyId, String(change.expectV), JSON.stringify(change.record), String(change.heldTtlMs),
        K.codePrefix, K.ticketPrefix, K.batchPrefix, ...change.record.seats.map((s) => s.ticket),
      );
      return reply === 1;
    },
    async freeze(change): Promise<LobbyFreezeResult> {
      const reply = (await commands.eval(
        FREEZE, 4, lobbyKey(change.lobbyId), K.forming, K.held, LINE_KEYS.line,
        change.lobbyId, String(change.formDeadlineMs), String(change.markTtlMs), K.codePrefix, K.ticketPrefix, K.batchPrefix,
      )) as string[];
      if (reply[0] === 'asking') return { kind: 'asking' };
      const lobby = reply[0] === 'frozen' ? parseStoredLobby(reply[1], reply[2]) : null;
      return lobby === null ? { kind: 'gone' } : { kind: 'frozen', lobby };
    },
    async release(lobbyId, heldTtlMs) {
      const reply = await commands.eval(
        RELEASE, 3, lobbyKey(lobbyId), K.forming, K.held,
        lobbyId, String(heldTtlMs), K.codePrefix, K.ticketPrefix, K.batchPrefix,
      );
      return reply === 1;
    },
    async settle(change) {
      const pairs = change.outcomes.flatMap((o) => [o.ticket, encodeOutcome(o.outcome)]);
      return (await commands.eval(
        SETTLE, 4, K.forming, lobbyKey(change.lobbyId), K.held, LINE_KEYS.line,
        change.lobbyId, String(change.outcomeTtlMs), String(change.lingerMs), K.codePrefix, K.ticketPrefix, K.batchPrefix, ...pairs,
      )) as string[];
    },
    async failAbandoned(outcomeTtlMs) {
      return toAbandoned(await commands.eval(
        FAIL_ABANDONED, 2, K.forming, LINE_KEYS.line,
        String(outcomeTtlMs), K.codePrefix, K.ticketPrefix, K.batchPrefix, K.lobbyPrefix, encodeOutcome({ k: 'failed' }),
      ));
    },
    async attend(tickets, ttlMs, heldTtlMs) {
      const reply = (await commands.eval(
        ATTEND, 1, K.seen, String(ttlMs), K.codePrefix, K.ticketPrefix, K.lobbyPrefix, String(heldTtlMs), K.batchPrefix, ...tickets,
      )) as unknown[];
      return toAttendance(reply);
    },
    async absent(graceMs) {
      return (await commands.eval(ABSENT, 1, K.seen, String(graceMs))) as string[];
    },
    async forget(ticket) {
      await commands.zrem(K.seen, ticket);
    },
    async due(): Promise<LobbyDue> {
      const reply = (await commands.eval(DUE, 1, K.due, K.lobbyPrefix)) as unknown[];
      const next = reply[1];
      return {
        nowMs: Number(reply[0]),
        nextDueAt: typeof next === 'string' && next !== '' ? Number(next) : null,
        due: reply.slice(2).map(String),
      };
    },
    async aboard() {
      return await commands.zcard(K.seen);
    },
  };
}
