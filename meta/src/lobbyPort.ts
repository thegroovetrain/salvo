// THE LOBBIES' STATE, AS A PORT (Story 13.3, AC 6 / AC 9). Everything a private
// lobby is lives in Redis — a Meta API copy holds only its open streams — and
// this is every way the lobbies touch it, named by what it means. Each method
// is ONE atomic step in Redis (lobbyRedis.ts runs each as a single script).
//
// A LOBBY IS ONE RECORD WITH A VERSION. An action never edits a lobby in place:
// it READS the record, lets the policy (lobby.ts) decide in this process, and
// WRITES the whole new record back only if the version is still the one it
// read. If another copy wrote in between, nothing is written and the action is
// simply done again from the new record. That is what makes two members acting
// on two copies at the same instant safe — the last seat joined twice seats
// one and tells the other LOBBY FULL; a join racing the start either rides
// into the match or is told MATCH STARTED — and it is what makes the start
// once-only: `start` is the same compare-and-set, so a lobby leaves `open`
// exactly once.
//
// THE CLOCK IS REDIS'S OWN. Every read returns it; the countdown's end, "last
// seen" and every deadline are on it, so no two copies' clocks are compared.
//
// A TICKET'S LIFE
//   aboard    in an open lobby. "Last seen" is refreshed while a stream is open
//             for it on any copy; a ticket nobody has seen for the grace
//             leaves the lobby exactly as if its captain had left.
//   forming   the lobby STARTED: its roster is frozen for the match (a leave
//             changes nothing — the old room's rule for a started lobby), it
//             is in the line every ready match waits in (linePort.ts), and it
//             is in one of two states (epic-13 amendment 15 c):
//               HELD     waiting for a game server with room. It lives for as
//                        long as ANY member's stream vouches for it: each
//                        once-a-second read pushes its expiry out, and a
//                        started lobby nobody has watched for that long simply
//                        expires — no match is made for captains who are gone.
//               ASKING   a game server is being asked for it. It carries a
//                        deadline: if no outcome is written by then (the copy
//                        asking died), the next step writes `failed` for
//                        everyone and ends the lobby — never "held again",
//                        because the match may exist on the game server.
//   outcome   `seat` or `failed`, kept under the ticket for a short while so a
//             stream that connects or reconnects just after still receives it.
//   gone      anything else: never issued, left, dropped, or long since over.
//
// A CODE IS RESERVED IN REDIS (`SET NX`), so it is unique across every copy.
// It is released when its lobby ends; while the lobby lives, the open streams
// keep the reservation (and the record) from expiring, and the expiry is what
// frees a code if everything that could release it died.

import type { HostCaptain, LinkSeat, LobbyPhase } from '@salvo/shared';
import type { LobbyPolicySnapshot } from './lobby.js';
import { seatOutcomeOf, type AbandonedMatch, type TicketOutcome } from './queuePort.js';

/** The keys and the channel. All Meta API-private: no game server reads them. */
export const LOBBY_KEYS = {
  /** `hc:l:code:<CODE>` → the id of the lobby holding the code. */
  codePrefix: 'hc:l:code:',
  /** `hc:l:lobby:<id>` HASH: `v` (the version), `code`, `json` (LobbyRecord). */
  lobbyPrefix: 'hc:l:lobby:',
  /** `hc:l:ticket:<ticket>` → the ticket's mark (see `parseLobbyMark`). */
  ticketPrefix: 'hc:l:ticket:',
  /** ZSET ticket → when a stream last vouched for it (Redis ms). Its members
   *  are exactly the tickets aboard OPEN lobbies. */
  seen: 'hc:l:seen',
  /** ZSET lobby id → when its countdown ends. */
  due: 'hc:l:due',
  /** ZSET lobby id → the deadline its match's outcomes must be written by:
   *  the started lobbies being ASKED for. */
  forming: 'hc:l:forming',
  /** SET of the started lobbies that are HELD (waiting for room). */
  held: 'hc:l:held',
  /** `hc:l:batch:<id>` LIST: the tickets of a forming lobby. */
  batchPrefix: 'hc:l:batch:',
  /** The lock one lobby step is taken under. */
  lock: 'hc:l:lock',
  /** Fan-out: "a lobby changed — re-read yours". */
  channel: 'hc:l:events',
} as const;

/** One captain's place in a lobby. `ticket` is private to its captain and never
 *  leaves the Meta API except to them; `id` is what every member sees. */
export interface LobbySeatRecord {
  id: string;
  ticket: string;
  /** Sanitized at the door; `name` is always set (the CAPTAIN-n fallback is
   *  resolved at join, so the lobby's roster name IS the arena's). */
  captain: HostCaptain;
  /** SHA-256 (hex) of the random browser id the captain's last create/join
   *  carried, when it carried a well-formed one (`browserHash`): what a
   *  removal bans (Eric 2026-12-14, "Block the browser"). Never the id itself,
   *  and never pushed to anyone. */
  browserHash?: string;
}

/** A lobby, whole — the `json` of its Redis record. */
export interface LobbyRecord {
  id: string;
  code: string;
  phase: LobbyPhase;
  /** The host's seed text as typed (cleaned); '' = a random map. */
  seedText: string;
  /** Joins ever, for the CAPTAIN-n fallback. */
  joins: number;
  policy: LobbyPolicySnapshot;
  /** In join order. */
  seats: LobbySeatRecord[];
  /** The browser hashes of the captains the host removed, oldest first and
   *  capped (`banned`): a join from one is refused (LOBBY_REFUSAL.removed)
   *  while the lobby lives. Absent = none (nobody removed yet). */
  removed?: string[];
}

/** A record as read: its version beside it. */
export interface StoredLobby {
  v: number;
  record: LobbyRecord;
}

export type LobbyMark =
  | { kind: 'aboard'; lobbyId: string }
  | { kind: 'forming'; lobbyId: string }
  | { kind: 'outcome'; outcome: TicketOutcome }
  /** The host removed this ticket's captain from `lobbyId`: their stream
   *  hears `removed`, and a join presenting this ticket is refused. */
  | { kind: 'removed'; lobbyId: string }
  | { kind: 'gone' };

export interface LobbyRead {
  nowMs: number;
  /** Null when there is no such lobby. */
  lobby: StoredLobby | null;
}

export interface TicketRead extends LobbyRead {
  mark: LobbyMark;
}

/** A new lobby with its first captain aboard. */
export interface LobbyCreate {
  record: LobbyRecord;
  ticket: string;
  /** How long the record, the code and the ticket live with no stream
   *  vouching for them. */
  ttlMs: number;
}

/** One action's result, written only if the lobby is still at `expectV`. */
export interface LobbyWrite {
  lobbyId: string;
  expectV: number;
  /** The new record; null = the lobby is over (its last captain left): the
   *  record is deleted and the code released. */
  record: LobbyRecord | null;
  ttlMs: number;
  /** Tickets that came aboard with this write. */
  add?: readonly string[];
  /** Tickets that left with it. */
  remove?: readonly string[];
  /** When set, the write is a PRESENCE DROP: it lands only if every removed
   *  ticket has still not been seen for this long — a captain who reconnected
   *  while the drop was being decided stays. */
  onlyIfAbsentMs?: number;
  /** When set, the write is a HOST'S REMOVAL: each removed ticket is marked
   *  `removed` (`removedMark`) for this long instead of forgotten. */
  removedTtlMs?: number;
}

/** `ok`; `moved` = the lobby is no longer at `expectV` (or is gone);
 *  `present` = a presence drop whose captain came back. */
export type WriteResult = 'ok' | 'moved' | 'present';

/** The start: `open` → `started`, the captains frozen for the match, and the
 *  lobby HELD and in line. */
export interface LobbyStart {
  lobbyId: string;
  expectV: number;
  record: LobbyRecord;
  /** How long a started lobby (its record, code and marks) lives with no
   *  stream vouching for it. */
  heldTtlMs: number;
}

/** HELD → ASKING. */
export interface LobbyFreeze {
  lobbyId: string;
  /** How long the match has to produce its outcomes. */
  formDeadlineMs: number;
  /** How long the lobby and its marks may live now: longer than the deadline,
   *  so the deadline — not an expiry — is what ends it. */
  markTtlMs: number;
}

export type LobbyFreezeResult = { kind: 'frozen'; lobby: StoredLobby } | { kind: 'asking' } | { kind: 'gone' };

export interface LobbySettle {
  lobbyId: string;
  outcomes: ReadonlyArray<{ ticket: string; outcome: TicketOutcome }>;
  outcomeTtlMs: number;
  /** How long the started lobby keeps its code (a late join is told the match
   *  started); 0 = the lobby ends now and the code is released. */
  lingerMs: number;
}

export interface LobbyAttendance {
  nowMs: number;
  /** Lines up with the tickets asked about. */
  marks: LobbyMark[];
  /** Every lobby one of those tickets is aboard or forming in, by id. */
  lobbies: Map<string, StoredLobby>;
}

export interface LobbyDue {
  nowMs: number;
  /** The lobbies whose countdown has ended. */
  due: string[];
  /** When the next countdown ends; null when none is running. */
  nextDueAt: number | null;
}

export interface LobbyPort {
  /** Reserve the record's code and write the lobby. False = the code is taken
   *  (nothing was written). */
  create(lobby: LobbyCreate): Promise<boolean>;
  readByCode(code: string): Promise<LobbyRead>;
  readById(lobbyId: string): Promise<LobbyRead>;
  /** A ticket's mark, and its lobby when it is aboard or forming. */
  readByTicket(ticket: string): Promise<TicketRead>;
  write(change: LobbyWrite): Promise<WriteResult>;
  /** False = the lobby is no longer at `expectV`. */
  start(change: LobbyStart): Promise<boolean>;
  /** Freeze a held started lobby for one ask. */
  freeze(change: LobbyFreeze): Promise<LobbyFreezeResult>;
  /** ASKING → HELD: the ask found no room. False when the lobby is no longer
   *  being asked for. */
  release(lobbyId: string, heldTtlMs: number): Promise<boolean>;
  /** Write a started lobby's outcomes and take it out of line. Only a ticket
   *  still marked `forming` takes one. Returns the tickets that took theirs. */
  settle(change: LobbySettle): Promise<string[]>;
  /** Fail and end every started lobby being asked for whose deadline has
   *  passed. Returns the ones that still had a captain to tell. */
  failAbandoned(outcomeTtlMs: number): Promise<AbandonedMatch[]>;
  /** Each ticket's mark and lobby — and "a stream is open for it": for a
   *  ticket aboard an open lobby its last-seen is set to now and its lobby's
   *  expiry pushed out by `ttlMs`; for a ticket of a started lobby the lobby's
   *  and the mark's expiry are pushed out by `heldTtlMs`. */
  attend(tickets: readonly string[], ttlMs: number, heldTtlMs: number): Promise<LobbyAttendance>;
  /** The tickets aboard open lobbies that nobody has seen for `graceMs`. */
  absent(graceMs: number): Promise<string[]>;
  /** Stop tracking a ticket that turned out to be aboard nothing. */
  forget(ticket: string): Promise<void>;
  due(): Promise<LobbyDue>;
  /** How many captains are aboard open lobbies. */
  aboard(): Promise<number>;
}

const ABOARD = 'I:';
const FORMING = 'F:';
const REMOVED = 'R:';

/** The stored mark of a ticket aboard an open lobby / frozen for its match. */
export function aboardMark(lobbyId: string): string {
  return `${ABOARD}${lobbyId}`;
}
export function formingMark(lobbyId: string): string {
  return `${FORMING}${lobbyId}`;
}
/** The stored mark of a ticket whose captain the host removed. */
export function removedMark(lobbyId: string): string {
  return `${REMOVED}${lobbyId}`;
}
export const LOBBY_MARK_PREFIX = { aboard: ABOARD, forming: FORMING, removed: REMOVED } as const;

type Bag = Record<string, unknown>;

function seatOf(v: unknown): LinkSeat | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const s = v as Bag;
  const ok = [s.name, s.sessionId, s.roomId, s.processId, s.publicAddress].every((f) => typeof f === 'string' && f !== '');
  return ok ? (v as LinkSeat) : undefined;
}

function outcomeMark(raw: string): LobbyMark {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { kind: 'gone' };
  }
  const k = (v as Bag | null)?.k;
  if (k === 'failed') return { kind: 'outcome', outcome: { k: 'failed' } };
  const seat = k === 'seat' ? seatOf((v as Bag).seat) : undefined;
  return seat === undefined ? { kind: 'gone' } : { kind: 'outcome', outcome: seatOutcomeOf(seat, v as Bag) };
}

/** A ticket's mark from what is stored under it (`undefined` = nothing).
 *  Anything unreadable is `gone`. Pure. */
export function parseLobbyMark(raw: string | undefined): LobbyMark {
  if (raw === undefined || raw === '') return { kind: 'gone' };
  if (raw.startsWith(ABOARD)) return { kind: 'aboard', lobbyId: raw.slice(ABOARD.length) };
  if (raw.startsWith(FORMING)) return { kind: 'forming', lobbyId: raw.slice(FORMING.length) };
  if (raw.startsWith(REMOVED)) return { kind: 'removed', lobbyId: raw.slice(REMOVED.length) };
  return outcomeMark(raw);
}

/** A stored lobby from its version and JSON, or null when either is unreadable. Pure. */
export function parseStoredLobby(v: unknown, json: unknown): StoredLobby | null {
  const version = Number(v);
  if (typeof json !== 'string' || json === '' || !Number.isInteger(version)) return null;
  try {
    const record = JSON.parse(json) as LobbyRecord;
    return typeof record === 'object' && record !== null && Array.isArray(record.seats) ? { v: version, record } : null;
  } catch {
    return null;
  }
}
