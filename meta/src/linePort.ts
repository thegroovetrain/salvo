// THE LINE, AS A PORT (Story 13.3; epic-13 amendment 15 c: "Everything waits").
// One line for every READY match — a queue cohort, a started private lobby, a
// Solo vs AI — in the order they became ready. A match joins it the moment it
// is ready and stays in it until it is seated, really fails, or its captains
// are all gone; a match no server has room for simply keeps its place.
//
//   hc:line        ZSET  member → its number in line (lower = earlier)
//   hc:line:seq    the counter those numbers come from
//
// A member names where the match lives: `q:<batch id>` (the queue's store, solo
// included) or `l:<lobby id>` (the lobbies'). The line ORDERS; whether a match
// is held or being asked for right now is kept by its own store, in the same
// atomic step as everything else about it (queueRedis.ts, lobbyRedis.ts).
//
// A match is PUT in line by its own store's script, in the step that makes it
// ready — never by a second call a dying copy could miss. This port is the
// reading side, used by line.ts.

/** The keys. Meta API-private: no game server reads them. */
export const LINE_KEYS = {
  line: 'hc:line',
  seq: 'hc:line:seq',
  /** The lock one step of the line is taken under. */
  lock: 'hc:line:lock',
} as const;

/** Which store a match in line lives in. */
export type LineKind = 'q' | 'l';

export const LINE_PREFIX = { queue: 'q:', lobby: 'l:' } as const;

export function lineMember(kind: LineKind, ref: string): string {
  return `${kind}:${ref}`;
}

/** A member read back, or undefined when it is not one. Pure. */
export function parseLineMember(member: string): { kind: LineKind; ref: string } | undefined {
  const kind = member.slice(0, 2);
  const ref = member.slice(2);
  if (ref === '') return undefined;
  if (kind === LINE_PREFIX.queue) return { kind: 'q', ref };
  return kind === LINE_PREFIX.lobby ? { kind: 'l', ref } : undefined;
}

/**
 * The Lua both stores' scripts use to put a match in line: `NX`, so a match
 * that is already in line keeps the place it has.
 */
export const LINE_ENQUEUE_LUA = `
local function enqueue(lineKey, seqKey, member)
  redis.call('ZADD', lineKey, 'NX', redis.call('INCR', seqKey), member)
end
`;

export interface LinePort {
  /** The first `limit` matches in line, earliest first. */
  head(limit: number): Promise<string[]>;
  /** Take a match out of line (it is over, or was never there). */
  remove(member: string): Promise<void>;
  /** How many matches are in line. */
  length(): Promise<number>;
}
