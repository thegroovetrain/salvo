// An in-memory stand-in for the lobbies' Redis (lobbyPort.ts), for the tests.
// Several Meta API copies share ONE of it exactly as they share one Redis, on
// the same hand-moved clock as the queue's stand-ins (fakeQueue.ts).
//
// It keeps the semantics the lobbies lean on and nothing else of Redis: every
// method is one atomic step; a write lands only at the version it was decided
// from; a code is held by one lobby at a time; records, codes and marks expire.
// It follows lobbyRedis.ts script for script — a started lobby is HELD or being
// ASKED for, is put in the line (fakeLine.ts) by the start itself, and while
// held lives only as long as a read vouches for it.
//
// `beforeWrite` lets a test slip another action in between a read and the
// write decided from it — the interleaving two real copies produce.

import { lineMember } from '../linePort.js';
import {
  aboardMark,
  formingMark,
  parseLobbyMark,
  removedMark,
  type LobbyAttendance,
  type LobbyCreate,
  type LobbyDue,
  type LobbyFreeze,
  type LobbyFreezeResult,
  type LobbyPort,
  type LobbyRead,
  type LobbyRecord,
  type LobbySettle,
  type LobbyStart,
  type LobbyWrite,
  type StoredLobby,
  type TicketRead,
  type WriteResult,
} from '../lobbyPort.js';
import { encodeOutcome, type AbandonedMatch } from '../queuePort.js';
import { FakeLine } from './fakeLine.js';
import type { FakeClock } from './fakeQueue.js';

interface Expiring<T> {
  value: T;
  until: number;
}

interface Stored {
  v: number;
  json: string;
  code: string;
}

export class FakeLobbyStore implements LobbyPort {
  /** Set to make every call fail, as a Redis outage does. */
  down = false;
  /** Called once, just before the next `write` or `start` is applied. */
  beforeWrite: (() => Promise<void>) | undefined;
  /** How many `start`s landed, per lobby id. */
  readonly starts = new Map<string, number>();
  readonly seen = new Map<string, number>();
  readonly dueAt = new Map<string, number>();
  /** The started lobbies that are HELD (waiting for room). No expiry of its
   *  own: a held lobby that ran out is found gone by the next freeze. */
  readonly held = new Set<string>();
  /** Lobby id → its deadline: the started lobbies being ASKED for. */
  readonly forming = new Map<string, number>();
  private readonly lobbies = new Map<string, Expiring<Stored>>();
  private readonly codes = new Map<string, Expiring<string>>();
  private readonly marks = new Map<string, Expiring<string>>();
  /** A started lobby's tickets (`hc:l:batch:<id>`). */
  private readonly batches = new Map<string, Expiring<string[]>>();

  constructor(private readonly clock: FakeClock, readonly line: FakeLine = new FakeLine()) {}

  private check(): void {
    if (this.down) throw new Error('redis is down');
  }

  private live<T>(map: Map<string, Expiring<T>>, key: string): T | undefined {
    const hit = map.get(key);
    if (hit !== undefined && hit.until <= this.clock.now) map.delete(key);
    return map.get(key)?.value;
  }

  private stored(lobbyId: string): StoredLobby | null {
    const hit = this.live(this.lobbies, lobbyId);
    return hit === undefined ? null : { v: hit.v, record: JSON.parse(hit.json) as LobbyRecord };
  }

  private async interleave(): Promise<void> {
    const hook = this.beforeWrite;
    this.beforeWrite = undefined;
    if (hook !== undefined) await hook();
  }

  private releaseCode(code: string, lobbyId: string): void {
    if (this.live(this.codes, code) === lobbyId) this.codes.delete(code);
  }

  /** The script's `touch`: everything a started lobby owns lives `ttlMs` more. */
  private touch(lobbyId: string, ttlMs: number): void {
    const until = this.clock.now + ttlMs;
    const lobby = this.lobbies.get(lobbyId);
    if (this.live(this.lobbies, lobbyId) !== undefined && lobby !== undefined) {
      lobby.until = until;
      const code = this.codes.get(lobby.value.code);
      if (code !== undefined && this.live(this.codes, lobby.value.code) === lobbyId) code.until = until;
    }
    const batch = this.batches.get(lobbyId);
    const tickets = this.live(this.batches, lobbyId) ?? [];
    if (batch !== undefined && tickets.length > 0) batch.until = until;
    for (const ticket of tickets) {
      const mark = this.marks.get(ticket);
      if (mark !== undefined && this.live(this.marks, ticket) === formingMark(lobbyId)) mark.until = until;
    }
  }

  /** The lobby holding `code` right now, if any (the tests). */
  holderOf(code: string): string | undefined {
    return this.live(this.codes, code);
  }

  /** A lobby's record right now, if it exists (the tests). */
  recordOf(lobbyId: string): LobbyRecord | undefined {
    return this.stored(lobbyId)?.record;
  }

  /** The id of the lobby a ticket is aboard or forming in (the tests). */
  lobbyOf(ticket: string): string | undefined {
    const mark = parseLobbyMark(this.live(this.marks, ticket));
    return mark.kind === 'aboard' || mark.kind === 'forming' ? mark.lobbyId : undefined;
  }

  async create({ record, ticket, ttlMs }: LobbyCreate): Promise<boolean> {
    this.check();
    if (this.live(this.codes, record.code) !== undefined) return false;
    const until = this.clock.now + ttlMs;
    this.codes.set(record.code, { value: record.id, until });
    this.lobbies.set(record.id, { value: { v: 1, json: JSON.stringify(record), code: record.code }, until });
    this.marks.set(ticket, { value: aboardMark(record.id), until });
    this.seen.set(ticket, this.clock.now);
    return true;
  }

  async readByCode(code: string): Promise<LobbyRead> {
    this.check();
    const id = this.live(this.codes, code);
    return { nowMs: this.clock.now, lobby: id === undefined ? null : this.stored(id) };
  }

  async readById(lobbyId: string): Promise<LobbyRead> {
    this.check();
    return { nowMs: this.clock.now, lobby: this.stored(lobbyId) };
  }

  async readByTicket(ticket: string): Promise<TicketRead> {
    this.check();
    const mark = parseLobbyMark(this.live(this.marks, ticket));
    const lobby = mark.kind === 'aboard' || mark.kind === 'forming' ? this.stored(mark.lobbyId) : null;
    return { nowMs: this.clock.now, mark, lobby };
  }

  private stillPresent(change: LobbyWrite): boolean {
    const grace = change.onlyIfAbsentMs;
    if (grace === undefined) return false;
    return (change.remove ?? []).some((t) => (this.seen.get(t) ?? -Infinity) > this.clock.now - grace);
  }

  async write(change: LobbyWrite): Promise<WriteResult> {
    this.check();
    await this.interleave();
    const hit = this.live(this.lobbies, change.lobbyId);
    if (hit === undefined || hit.v !== change.expectV) return 'moved';
    if (this.stillPresent(change)) return 'present';
    const until = this.clock.now + change.ttlMs;
    for (const ticket of change.add ?? []) {
      this.marks.set(ticket, { value: aboardMark(change.lobbyId), until });
      this.seen.set(ticket, this.clock.now);
    }
    for (const ticket of change.remove ?? []) {
      if (change.removedTtlMs === undefined) this.marks.delete(ticket);
      else this.marks.set(ticket, { value: removedMark(change.lobbyId), until: this.clock.now + change.removedTtlMs });
      this.seen.delete(ticket);
    }
    if (change.record === null) {
      this.lobbies.delete(change.lobbyId);
      this.dueAt.delete(change.lobbyId);
      this.releaseCode(hit.code, change.lobbyId);
      return 'ok';
    }
    this.lobbies.set(change.lobbyId, { value: { ...hit, v: hit.v + 1, json: JSON.stringify(change.record) }, until });
    const code = this.codes.get(hit.code);
    if (code !== undefined) code.until = until;
    const endT = change.record.policy.countdownEndT;
    if (change.record.phase === 'open' && endT > 0) this.dueAt.set(change.lobbyId, endT);
    else this.dueAt.delete(change.lobbyId);
    return 'ok';
  }

  async start(change: LobbyStart): Promise<boolean> {
    this.check();
    await this.interleave();
    const hit = this.live(this.lobbies, change.lobbyId);
    if (hit === undefined || hit.v !== change.expectV) return false;
    const until = this.clock.now + change.heldTtlMs;
    this.lobbies.set(change.lobbyId, { value: { ...hit, v: hit.v + 1, json: JSON.stringify(change.record) }, until });
    const code = this.codes.get(hit.code);
    if (code !== undefined) code.until = until;
    this.dueAt.delete(change.lobbyId);
    const tickets = change.record.seats.map((s) => s.ticket);
    for (const ticket of tickets) {
      this.marks.set(ticket, { value: formingMark(change.lobbyId), until });
      this.seen.delete(ticket);
    }
    this.batches.set(change.lobbyId, { value: tickets, until });
    this.held.add(change.lobbyId);
    this.line.enqueue(lineMember('l', change.lobbyId));
    this.starts.set(change.lobbyId, (this.starts.get(change.lobbyId) ?? 0) + 1);
    return true;
  }

  async freeze(change: LobbyFreeze): Promise<LobbyFreezeResult> {
    this.check();
    const id = change.lobbyId;
    if (!this.held.has(id)) {
      if (this.forming.has(id)) return { kind: 'asking' };
      this.line.drop(lineMember('l', id));
      return { kind: 'gone' };
    }
    this.held.delete(id);
    const lobby = this.stored(id);
    if (lobby === null) {
      this.line.drop(lineMember('l', id));
      return { kind: 'gone' };
    }
    this.forming.set(id, this.clock.now + change.formDeadlineMs);
    this.touch(id, change.markTtlMs);
    return { kind: 'frozen', lobby };
  }

  async release(lobbyId: string, heldTtlMs: number): Promise<boolean> {
    this.check();
    if (!this.forming.has(lobbyId) || this.stored(lobbyId) === null) return false;
    this.forming.delete(lobbyId);
    this.held.add(lobbyId);
    this.touch(lobbyId, heldTtlMs);
    return true;
  }

  async settle(change: LobbySettle): Promise<string[]> {
    this.check();
    const settled: string[] = [];
    for (const { ticket, outcome } of change.outcomes) {
      if (this.live(this.marks, ticket) !== formingMark(change.lobbyId)) continue;
      this.marks.set(ticket, { value: encodeOutcome(outcome), until: this.clock.now + change.outcomeTtlMs });
      settled.push(ticket);
    }
    this.forming.delete(change.lobbyId);
    this.held.delete(change.lobbyId);
    this.line.drop(lineMember('l', change.lobbyId));
    this.batches.delete(change.lobbyId);
    const hit = this.lobbies.get(change.lobbyId);
    if (hit === undefined || this.live(this.lobbies, change.lobbyId) === undefined) return settled;
    const code = this.codes.get(hit.value.code);
    const mine = code !== undefined && this.live(this.codes, hit.value.code) === change.lobbyId;
    if (change.lingerMs > 0) {
      hit.until = this.clock.now + change.lingerMs;
      if (mine) code.until = hit.until;
    } else {
      this.lobbies.delete(change.lobbyId);
      if (mine) this.codes.delete(hit.value.code);
    }
    return settled;
  }

  async failAbandoned(outcomeTtlMs: number): Promise<AbandonedMatch[]> {
    this.check();
    const failed: AbandonedMatch[] = [];
    for (const [lobbyId, deadline] of [...this.forming]) {
      if (deadline > this.clock.now) continue;
      const told = (this.live(this.batches, lobbyId) ?? []).filter((ticket) => this.live(this.marks, ticket) === formingMark(lobbyId));
      for (const ticket of told) this.marks.set(ticket, { value: encodeOutcome({ k: 'failed' }), until: this.clock.now + outcomeTtlMs });
      if (told.length > 0) failed.push({ id: lobbyId, captains: told.length });
      const hit = this.live(this.lobbies, lobbyId);
      if (hit !== undefined) this.releaseCode(hit.code, lobbyId);
      this.lobbies.delete(lobbyId);
      this.batches.delete(lobbyId);
      this.forming.delete(lobbyId);
      this.line.drop(lineMember('l', lobbyId));
    }
    return failed;
  }

  async attend(tickets: readonly string[], ttlMs: number, heldTtlMs: number): Promise<LobbyAttendance> {
    this.check();
    const lobbies = new Map<string, StoredLobby>();
    const until = this.clock.now + ttlMs;
    /** The kind of the first mark seen for each lobby, as the script keeps it. */
    const kinds = new Map<string, 'aboard' | 'forming'>();
    const marks = tickets.map((ticket) => {
      const mark = parseLobbyMark(this.live(this.marks, ticket));
      if (mark.kind !== 'aboard' && mark.kind !== 'forming') return mark;
      if (!kinds.has(mark.lobbyId)) kinds.set(mark.lobbyId, mark.kind);
      if (mark.kind === 'aboard') this.vouch(ticket, until);
      return mark;
    });
    for (const [lobbyId, kind] of kinds) {
      const lobby = this.stored(lobbyId);
      if (lobby === null) continue;
      lobbies.set(lobbyId, lobby);
      if (kind === 'aboard') this.keep(lobbyId, until);
      // A started lobby still waiting for its match lives while a member watches.
      else if (this.live(this.batches, lobbyId) !== undefined) this.touch(lobbyId, heldTtlMs);
    }
    return { nowMs: this.clock.now, marks, lobbies };
  }

  private vouch(ticket: string, until: number): void {
    this.seen.set(ticket, this.clock.now);
    const mark = this.marks.get(ticket);
    if (mark !== undefined) mark.until = until;
  }

  private keep(lobbyId: string, until: number): void {
    const hit = this.lobbies.get(lobbyId);
    if (hit === undefined) return;
    hit.until = until;
    const code = this.codes.get(hit.value.code);
    if (code !== undefined) code.until = until;
  }

  async absent(graceMs: number): Promise<string[]> {
    this.check();
    return [...this.seen].filter(([, at]) => at <= this.clock.now - graceMs).map(([ticket]) => ticket);
  }

  async forget(ticket: string): Promise<void> {
    this.check();
    this.seen.delete(ticket);
  }

  async due(): Promise<LobbyDue> {
    this.check();
    const now = this.clock.now;
    for (const id of [...this.dueAt.keys()]) if (this.stored(id) === null) this.dueAt.delete(id);
    const later = [...this.dueAt.values()].filter((at) => at > now);
    return {
      nowMs: now,
      due: [...this.dueAt].filter(([, at]) => at <= now).map(([id]) => id),
      nextDueAt: later.length === 0 ? null : Math.min(...later),
    };
  }

  async aboard(): Promise<number> {
    this.check();
    return this.seen.size;
  }
}
