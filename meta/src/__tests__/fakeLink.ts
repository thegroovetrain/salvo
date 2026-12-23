// An in-memory stand-in for the link's Redis (linkPort.ts), for the tests. It
// keeps the semantics the Meta API leans on — a list a reader blocks on, a
// stream each entry of which goes to ONE reader until acknowledged, a
// set-if-absent claim — and nothing else of Redis. Several Meta API copies
// share one FakeLink exactly as they share one Redis.

import {
  LINK_KEYS,
  LINK_VERSION,
  PROTOCOL_VERSION,
  type GameServerAnnouncement,
  type HostMatchReply,
  type HostMatchRequest,
  type LinkSeat,
} from '@salvo/shared';
import type { MetaLinkPort, ResultEntry } from '../linkPort.js';

interface Pending {
  consumer: string;
  takenAt: number;
}

/** What a scripted game server does with a request: a reply, or null to stay
 *  silent (a server that never answers). */
export type Responder = (request: HostMatchRequest) => HostMatchReply | null;

export class FakeLink implements MetaLinkPort {
  readonly values = new Map<string, string>();
  readonly index = new Set<string>();
  readonly lists = new Map<string, string[]>();
  readonly seen = new Set<string>();
  /** The group's consumers: every name that has read, until it is deleted. */
  readonly consumers = new Set<string>();
  /** Every request pushed, by the list it went to — what crossed the link. */
  readonly pushed: Array<{ listKey: string; request: HostMatchRequest }> = [];
  /** Each request's open key, and when it expires. */
  private readonly openUntil = new Map<string, number>();
  /** Set to make every call fail, as a Redis outage does. */
  down = false;

  private readonly responders = new Map<string, Responder>();
  private readonly stream: ResultEntry[] = [];
  private readonly pending = new Map<string, Pending>();
  private delivered = 0;
  private nextEntry = 1;
  private readonly waiters = new Map<string, Array<(v: string) => void>>();

  private check(): void {
    if (this.down) throw new Error('redis is down');
  }

  // --- what a test arranges ---------------------------------------------------

  /** A live game server: its announcement, and how it answers requests. */
  addServer(server: GameServerAnnouncement, responder?: Responder): void {
    this.index.add(server.id);
    this.values.set(LINK_KEYS.server(server.id), JSON.stringify(server));
    if (responder !== undefined) this.responders.set(server.id, responder);
  }

  /** The announcement's expiry passing: the key goes, the index entry stays. */
  expireServer(id: string): void {
    this.values.delete(LINK_KEYS.server(id));
  }

  /** A game server sending one result (any JSON body). */
  addResult(body: string): void {
    this.stream.push({ entryId: `${this.nextEntry++}-0`, body });
  }

  /** How many entries are taken and not yet acknowledged. */
  get unacked(): number {
    return this.pending.size;
  }

  /** `EXISTS` on a request's open key: how a game server sees whether anybody
   *  is still waiting. */
  isOpen(requestId: string): boolean {
    return (this.openUntil.get(LINK_KEYS.hostOpen(requestId)) ?? 0) > Date.now();
  }

  /** A reply arriving on a copy's list, whenever the test says (any text). */
  reply(metaId: string, raw: string): void {
    this.push(LINK_KEYS.hostReplies(metaId), raw);
  }

  private push(listKey: string, value: string): void {
    const waiter = this.waiters.get(listKey)?.shift();
    if (waiter !== undefined) {
      waiter(value);
      return;
    }
    const list = this.lists.get(listKey) ?? [];
    list.push(value);
    this.lists.set(listKey, list);
  }

  // --- the port ---------------------------------------------------------------

  async serverIds(): Promise<string[]> {
    this.check();
    return [...this.index];
  }

  async getMany(keys: string[]): Promise<Array<string | null>> {
    this.check();
    return keys.map((k) => this.values.get(k) ?? null);
  }

  async forgetServer(_indexKey: string, serverKey: string, id: string): Promise<void> {
    this.check();
    if (!this.values.has(serverKey)) this.index.delete(id);
  }

  async openRequest(openKey: string, ttlMs: number): Promise<void> {
    this.check();
    this.openUntil.set(openKey, Date.now() + ttlMs);
  }

  async closeRequest(openKey: string): Promise<void> {
    this.check();
    this.openUntil.delete(openKey);
  }

  async pushRequest(listKey: string, json: string): Promise<void> {
    this.check();
    const request = JSON.parse(json) as HostMatchRequest;
    this.pushed.push({ listKey, request });
    const serverId = [...this.responders.keys()].find((id) => LINK_KEYS.hostRequests(id) === listKey);
    const reply = serverId === undefined ? null : this.responders.get(serverId)?.(request) ?? null;
    if (reply !== null) this.push(LINK_KEYS.hostReplies(request.metaId), JSON.stringify(reply));
  }

  nextReply(listKey: string, timeoutSec: number): Promise<string | null> {
    if (this.down) return Promise.reject(new Error('redis is down'));
    const ready = this.lists.get(listKey)?.shift();
    if (ready !== undefined) return Promise.resolve(ready);
    return new Promise((resolve) => {
      const waiters = this.waiters.get(listKey) ?? [];
      this.waiters.set(listKey, waiters);
      const waiter = (v: string): void => {
        clearTimeout(timer);
        resolve(v);
      };
      const timer = setTimeout(() => {
        waiters.splice(waiters.indexOf(waiter), 1);
        resolve(null);
      }, timeoutSec * 1000);
      waiters.push(waiter);
    });
  }

  async ensureResultsGroup(): Promise<void> {
    this.check();
  }

  async readResults(_s: string, _g: string, consumer: string, _blockMs: number, count: number): Promise<ResultEntry[]> {
    this.check();
    this.consumers.add(consumer);
    const out = this.stream.slice(this.delivered, this.delivered + count);
    this.delivered += out.length;
    for (const e of out) this.pending.set(e.entryId, { consumer, takenAt: Date.now() });
    return out;
  }

  async reclaimResults(_s: string, _g: string, consumer: string, minIdleMs: number, count: number): Promise<ResultEntry[]> {
    this.check();
    const out: ResultEntry[] = [];
    for (const [entryId, p] of this.pending) {
      if (out.length >= count || Date.now() - p.takenAt < minIdleMs) continue;
      const entry = this.stream.find((e) => e.entryId === entryId);
      if (entry === undefined) continue;
      this.pending.set(entryId, { consumer, takenAt: Date.now() });
      out.push(entry);
    }
    return out;
  }

  async ackResult(_s: string, _g: string, entryId: string): Promise<void> {
    this.check();
    this.pending.delete(entryId);
  }

  async isSeen(key: string): Promise<boolean> {
    this.check();
    return this.seen.has(key);
  }

  async markSeen(key: string): Promise<boolean> {
    this.check();
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    return true;
  }

  /** `XGROUP DELCONSUMER`, but only for a consumer with nothing pending — as
   *  the real script does. */
  async dropConsumer(_s: string, _g: string, consumer: string): Promise<boolean> {
    this.check();
    if ([...this.pending.values()].some((p) => p.consumer === consumer)) return false;
    return this.consumers.delete(consumer);
  }

  close(): void {
    /* nothing to hang up */
  }
}

/** An announcement with sensible defaults; override what a test is about. */
export function announcement(over: Partial<GameServerAnnouncement> = {}): GameServerAnnouncement {
  return {
    v: LINK_VERSION,
    id: 'gs1',
    address: 'game-1.test:2567',
    region: 'us',
    build: 'abc123',
    version: '9.9.9',
    pv: PROTOCOL_VERSION,
    capacity: 8,
    matches: 0,
    players: 0,
    tick: { p50: 1, p95: 2, max: 3 },
    load: { p50: 2, p95: 4, max: 6 },
    open: true,
    modes: { standard: { players: 0, games: 0 }, soloVsAi: { players: 0, games: 0 } },
    ...over,
  };
}

/** A game server that seats every captain it is asked to. */
export function seatsEveryone(server: GameServerAnnouncement): Responder {
  return (request) => ({
    v: LINK_VERSION,
    id: request.id,
    ok: true,
    serverId: server.id,
    roomId: `room-${server.id}`,
    seats: request.captains.map(
      (_c, i): LinkSeat => ({
        name: 'arena',
        sessionId: `s${i}`,
        roomId: `room-${server.id}`,
        processId: server.id,
        publicAddress: server.address,
      }),
    ),
  });
}

export interface LoggedLine {
  level: 'info' | 'warn' | 'error';
  event: string;
  fields: Record<string, unknown>;
}

type LogCall = (event: string, fields?: Record<string, unknown>) => void;

export interface MemoryLog {
  lines: LoggedLine[];
  info: LogCall;
  warn: LogCall;
  error: LogCall;
  /** The lines of one event, in order. */
  of(event: string): LoggedLine[];
}

/** A log that keeps its lines for the assertions. */
export function memoryLog(): MemoryLog {
  const lines: LoggedLine[] = [];
  const at = (level: LoggedLine['level']): LogCall => (event, fields = {}) => void lines.push({ level, event, fields });
  return { lines, info: at('info'), warn: at('warn'), error: at('error'), of: (event) => lines.filter((l) => l.event === event) };
}
