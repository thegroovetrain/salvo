// FORMING A MATCH (Story 13.3, AC 10; epic-13 amendment 15). The Meta API picks
// a live game server, sends it "host this match" through Redis, waits a BOUNDED
// time for the seats and returns them.
//
// TWO WAYS IT CAN END WITHOUT SEATS, AND THEY ARE NOT THE SAME.
//   no-room   nothing was created anywhere, for lack of room: no server is
//             live, in the region, speaking the protocol, open and under its
//             cap — or every server asked answered `full`, `closed` or
//             `stopping`. The match is still good; whoever holds it (line.ts)
//             asks again when a server has room. Nobody is told anything.
//   a REAL failure — a server took the request and its create or its seats
//             went wrong (`failed`), the request itself was unhostable
//             (`bad-request`), the reply could not be believed (`unbelieved`)
//             or the bounded wait ran out (`timeout`). The captains hear
//             today's sentence, `FORM_FAILED_ERROR`.
//
// HOW AN ASK TRAVELS.
//   1. `hc:host:<id>:open` is set with an expiry: this ask's whole wait, less
//      REPLY_TRIP_MS for the reply to travel. The game server does not start
//      a request with too little of it left, and once the arena is made it
//      only answers while the key is still there. An ask that ends without a
//      reply that can be used lets the key go at once.
//   2. The request is pushed onto the chosen server's own list.
//   3. The reply comes back on THIS copy's list, which one loop reads for every
//      ask this copy has outstanding (`ReplyInbox`).
//
// A REFUSAL may be retried on the next-best server: a refusal is the server
// saying it created nothing. A TIMEOUT is never retried — not on the next
// server and not later from the line: the first server may yet have built the
// arena, and asking again would risk two.
//
// The queue, the lobbies and solo all reach `form` through the line (line.ts),
// which is what makes one copy ask for a given match.
//
// THE LOG JOINS THREE PROGRAMS' LINES. Every ask is announced (`form.ask`) with
// its request id — the id the game server logs too — and every line carries
// the start's own ids (`StartIds`), which the join or the lobby logged before.

import { randomUUID } from 'node:crypto';
import {
  DEFAULT_BOT_DIFFICULTY,
  FORM_FAILED_ERROR,
  HOST_REFUSALS,
  LINK_KEYS,
  LINK_TIMING,
  LINK_VERSION,
  PROTOCOL_VERSION,
  isLinkId,
  isRoomRefusal,
  type BotDifficulty,
  type GameServerAnnouncement,
  type HostCaptain,
  type HostMatchReply,
  type HostMatchRequest,
  type HostRefusal,
  type LinkMatchMode,
  type LinkSeat,
} from '@salvo/shared';
import { rankServers } from './chooseServer.js';
import type { MetaLinkPort } from './linkPort.js';
import { errorText, type LogFields } from './log.js';
import { liveServers } from './registry.js';

/** The host request's bot difficulty (epic-13 amendment 59): a Solo vs AI
 *  always names one — its join's, else the default; every other mode names
 *  none, and the game server picks (Casual fill rolls a mix, a private lobby
 *  gets the default). */
export function botDifficultyOf(request: FormRequest): Pick<HostMatchRequest, 'botDifficulty'> {
  return request.mode === 'soloVsAi' ? { botDifficulty: request.botDifficulty ?? DEFAULT_BOT_DIFFICULTY } : {};
}

/** The host request's bot list: a private lobby's own, when it has bots;
 *  every other mode sends none. */
export function botTiersFor(request: FormRequest): Pick<HostMatchRequest, 'botTiers'> {
  return request.mode === 'private' && request.botTiers !== undefined ? { botTiers: request.botTiers } : {};
}

/** How much of an ask's wait is kept back for the reply's trip through Redis,
 *  ms: the open key ends this long before the wait does, so a server that saw
 *  the key still there reaches an asker who is still listening. */
const REPLY_TRIP_MS = LINK_TIMING.replyTripMs;

/** WHICH START AN ASK IS FOR, for the log and nothing else (never sent to a
 *  game server, never told to a browser as such). Never a ticket: a ticket is
 *  a bearer secret. */
export interface StartIds {
  /** A queue match or a Solo vs AI: its batch id. */
  batchId?: string;
  /** The queue joins in that batch, as `queue.join` logged them. */
  joinIds?: string[];
  /** A private lobby's match: its lobby id. */
  lobbyId?: string;
}

export interface FormRequest {
  mode: LinkMatchMode;
  botFill: boolean;
  mapSeed?: number;
  /** A private lobby host's seed text, already cleaned; the game server turns
   *  it into the map seed. */
  seedText?: string;
  /** Solo vs AI only: its join's bot difficulty, already checked; absent =
   *  the default. Never sent on any other mode (`askOne`). */
  botDifficulty?: BotDifficulty;
  /** Private lobby only: the host's bots' tiers in berth order (Eric
   *  2026-12-14). Never sent on any other mode (`askOne`). */
  botTiers?: BotDifficulty[];
  /** Already sanitized: nothing a browser sent reaches the link as it came. */
  captains: HostCaptain[];
  /** Dev only: ask this server and no other. */
  serverId?: string;
}

/** Why a match was not formed. `no-room` is not a failure (see the header):
 *  the match is held and asked again. The rest are, and the captains hear one
 *  sentence for all of them. */
export type FormFailure = 'no-room' | 'refused' | 'timeout' | 'unbelieved' | 'error';

export type FormResult =
  | {
      ok: true;
      serverId: string;
      address: string;
      /** The chosen server's announced commit (Story 13.5, R2): the seat event
       *  names it so the site loads that game build. */
      build: string;
      /** The chosen server's announced protocol version (the site picks the
       *  game build by it). */
      pv: number;
      roomId: string;
      seats: Array<LinkSeat | null>;
    }
  | { ok: false; error: string; reason: FormFailure; /** What each server asked answered, in order. */ refusals: HostRefusal[] };

/** True when a match that was not formed is still good and only wants room. */
export function wantsRoom(result: FormResult): boolean {
  return !result.ok && result.reason === 'no-room';
}

export interface FormerLog {
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
}

export interface FormerDeps {
  port: MetaLinkPort;
  /** This copy's id: names its reply list. */
  metaId: string;
  region: string;
  log: FormerLog;
  /** Test seams; the defaults are the link's real clocks. */
  hostTimeoutMs?: number;
  hostStartByMs?: number;
  replyWaitSec?: number;
  retryDelayMs?: number;
}

type Bag = Record<string, unknown>;

function isBag(v: unknown): v is Bag {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isSeat(v: unknown): v is LinkSeat {
  if (!isBag(v)) return false;
  return [v.name, v.sessionId, v.roomId, v.processId, v.publicAddress].every((f) => typeof f === 'string' && f !== '');
}

/** A reply off the wire — or what is wrong with it, and the request id it named
 *  if that much could be read. */
export type ReadReply = { ok: true; reply: HostMatchReply } | { ok: false; id?: string; problem: string };

function readAccepted(b: Bag, id: string, serverId: string): ReadReply {
  if (typeof b.roomId !== 'string') return { ok: false, id, problem: 'no room id' };
  if (!Array.isArray(b.seats)) return { ok: false, id, problem: 'no seats' };
  const bad = b.seats.filter((s) => s !== null && !isSeat(s)).length;
  if (bad > 0) return { ok: false, id, problem: `${bad} of ${b.seats.length} seats malformed` };
  const seats = b.seats as Array<LinkSeat | null>;
  return { ok: true, reply: { v: LINK_VERSION, id, ok: true, serverId, roomId: b.roomId, seats } };
}

function readRefused(b: Bag, id: string, serverId: string): ReadReply {
  const reason = HOST_REFUSALS.find((r) => r === b.reason);
  if (b.ok === false && reason !== undefined) return { ok: true, reply: { v: LINK_VERSION, id, ok: false, serverId, reason } };
  return { ok: false, id, problem: b.ok === false ? 'a refusal with an unknown reason' : 'neither seats nor a refusal' };
}

/** Read a reply off the wire. Pure. */
export function readReply(raw: string): ReadReply {
  let b: unknown;
  try {
    b = JSON.parse(raw);
  } catch {
    return { ok: false, problem: 'not JSON' };
  }
  if (!isBag(b)) return { ok: false, problem: 'not an object' };
  if (!isLinkId(b.id)) return { ok: false, problem: 'no request id' };
  if (b.v !== LINK_VERSION) return { ok: false, id: b.id, problem: `not link version ${LINK_VERSION}` };
  if (!isLinkId(b.serverId)) return { ok: false, id: b.id, problem: 'no server id' };
  return b.ok === true ? readAccepted(b, b.id, b.serverId) : readRefused(b, b.id, b.serverId);
}

/** A reply off the wire, or undefined when it is not one. Pure. */
export function parseReply(raw: string): HostMatchReply | undefined {
  const read = readReply(raw);
  return read.ok ? read.reply : undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** How one ask's wait ended. `unbelieved` = something came back for it that was
 *  not a usable reply, and `problem` says why. */
type Heard = { kind: 'reply'; reply: HostMatchReply } | { kind: 'timeout' } | { kind: 'unbelieved'; problem: string };

interface Waiter {
  answer(reply: HostMatchReply): void;
  /** An unreadable reply came for this ask: the wait goes on (a good one may
   *  follow), but it no longer ends as a plain timeout. */
  spoiled(problem: string): void;
  cancel(): void;
}

/**
 * THE REPLY INBOX: one loop, on one blocking connection, reading this copy's
 * reply list and handing each reply to whoever is waiting on its request id.
 * A reply nobody is waiting for (its asker already gave up) is logged and
 * dropped.
 */
export class ReplyInbox {
  private readonly waiting = new Map<string, Waiter>();
  /** Asks whose wait ended with no reply, and when — so a reply that comes
   *  after all can be told from one nobody ever asked for. Kept as long as a
   *  reply can sit uncollected. */
  private readonly gaveUp = new Map<string, number>();
  private stopping = false;
  private down = false;
  private loop: Promise<void> | undefined;

  constructor(private readonly deps: FormerDeps) {}

  start(): void {
    this.loop ??= this.run();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    await this.loop;
  }

  /** The reply to `id`, or how the wait ended without one after `timeoutMs`. */
  wait(id: string, timeoutMs: number): Promise<Heard> {
    return new Promise((resolve) => {
      let problem: string | undefined;
      const end = (heard: Heard): void => {
        clearTimeout(timer);
        this.waiting.delete(id);
        if (heard.kind !== 'reply') this.remember(id);
        resolve(heard);
      };
      const expire = (): void => end(problem === undefined ? { kind: 'timeout' } : { kind: 'unbelieved', problem });
      const timer = setTimeout(expire, timeoutMs);
      this.waiting.set(id, {
        answer: (reply) => end({ kind: 'reply', reply }),
        spoiled: (what) => {
          problem = what;
        },
        cancel: expire,
      });
    });
  }

  /** Stop waiting for `id` now: the ask never got out. */
  cancel(id: string): void {
    this.waiting.get(id)?.cancel();
  }

  private remember(id: string): void {
    const now = Date.now();
    for (const [old, at] of this.gaveUp) {
      if (now - at <= LINK_TIMING.mailboxTtlMs) break; // in the order they ended
      this.gaveUp.delete(old);
    }
    this.gaveUp.set(id, now);
  }

  private deliver(raw: string): void {
    const read = readReply(raw);
    if (!read.ok) {
      this.deps.log.warn('link.reply.unreadable', { requestId: read.id, message: read.problem });
      if (read.id !== undefined) this.waiting.get(read.id)?.spoiled(read.problem);
      return;
    }
    const waiter = this.waiting.get(read.reply.id);
    if (waiter === undefined) this.logUnclaimed(read.reply);
    else waiter.answer(read.reply);
  }

  /** A reply with nobody waiting: `late` when its ask gave up first (with
   *  `ok`, an arena stands on that server with nobody coming), `unasked` when
   *  this copy has no such ask. */
  private logUnclaimed(reply: HostMatchReply): void {
    const endedAt = this.gaveUp.get(reply.id);
    this.deps.log.warn(endedAt === undefined ? 'link.reply.unasked' : 'link.reply.late', {
      requestId: reply.id,
      serverId: reply.serverId,
      ok: reply.ok,
      ...(reply.ok ? { arenaRoomId: reply.roomId } : { reason: reply.reason }),
      lateMs: endedAt === undefined ? undefined : Date.now() - endedAt,
    });
  }

  private async run(): Promise<void> {
    const { port, metaId, log } = this.deps;
    const key = LINK_KEYS.hostReplies(metaId);
    while (!this.stopping) {
      try {
        const raw = await port.nextReply(key, this.deps.replyWaitSec ?? 1);
        if (this.down) log.info('link.replies', { state: 'restored' });
        this.down = false;
        if (raw !== null) this.deliver(raw);
      } catch (err) {
        // One line per outage, not one per turn.
        if (!this.down) log.warn('link.replies', { state: 'failed', message: errorText(err) });
        this.down = true;
        await sleep(this.deps.retryDelayMs ?? 1000);
      }
    }
  }
}

/** A reply is only believed if it is the asked server's, with a seat slot per
 *  captain, every seat naming that server's own address. Returns what does not
 *  fit, or null when it all does. Pure. */
function misfit(reply: HostMatchReply, server: GameServerAnnouncement, captains: number): string | null {
  if (reply.serverId !== server.id) return `answered by server ${reply.serverId}`;
  if (!reply.ok) return null;
  if (reply.seats.length !== captains) return `${reply.seats.length} seats for ${captains} captains`;
  const strays = reply.seats.filter((s) => s !== null && s.publicAddress !== server.address).length;
  return strays === 0 ? null : `${strays} of ${captains} seats name another address`;
}

/** May a refusal be followed by asking the next server? */
function mayAskAnother(reason: HostRefusal): boolean {
  // `bad-request` is about the request itself: every server would say the same.
  return reason !== 'bad-request';
}

const FAILED = (reason: FormFailure, refusals: HostRefusal[] = []): FormResult => ({ ok: false, error: FORM_FAILED_ERROR, reason, refusals });

/** One server asked, as the log tells it. */
interface Asked {
  requestId: string;
  serverId: string;
  at: number;
  /** What it answered, and how long that took, when it refused. */
  refusal?: { reason: HostRefusal; ms: number };
}

/** What one `form` did, for its log lines. */
interface Trace {
  startedAt: number;
  limitMs: number;
  asked: Asked[];
  /** What went wrong, in words: an error's message, or what did not fit. */
  message?: string;
}

/** The ask a failure is about: the server whose refusal was not about room,
 *  else the last one asked; undefined when nobody was. Pure. */
function failedAsk(asked: readonly Asked[], reason: FormFailure): Asked | undefined {
  const refused = reason === 'refused' ? asked.find((a) => a.refusal !== undefined && !isRoomRefusal(a.refusal.reason)) : undefined;
  return refused ?? asked.at(-1);
}

export class MatchFormer {
  readonly inbox: ReplyInbox;

  constructor(private readonly deps: FormerDeps) {
    this.inbox = new ReplyInbox(deps);
  }

  start(): void {
    this.inbox.start();
  }

  stop(): Promise<void> {
    return this.inbox.stop();
  }

  /** Ask for one match, once. Never rejects; always answers within the host
   *  timeout (plus one registry read). `ids` name the start in the log. */
  async form(request: FormRequest, ids: StartIds = {}): Promise<FormResult> {
    const trace: Trace = { startedAt: Date.now(), limitMs: this.deps.hostTimeoutMs ?? LINK_TIMING.hostTimeoutMs, asked: [] };
    let result: FormResult;
    try {
      result = await this.ask(request, ids, trace);
    } catch (err) {
      trace.message = errorText(err);
      result = FAILED('error');
    }
    this.logOutcome(request, ids, result, trace);
    return result;
  }

  private async candidates(request: FormRequest): Promise<GameServerAnnouncement[]> {
    const live = await liveServers(this.deps.port);
    if (request.serverId !== undefined) return live.filter((s) => s.id === request.serverId);
    return rankServers(live, { region: this.deps.region, pv: PROTOCOL_VERSION });
  }

  private async ask(request: FormRequest, ids: StartIds, trace: Trace): Promise<FormResult> {
    const total = trace.limitMs;
    const startBy = this.deps.hostStartByMs ?? LINK_TIMING.hostStartByMs;
    // What a server needs AFTER it starts: the gap between the two clocks.
    const buildMs = total - startBy;
    const deadline = Date.now() + total;
    // Nobody to ask, or nobody with room, is `no-room`; one refusal that is not
    // about room makes the whole ask a real failure.
    let failure: FormFailure = 'no-room';
    const refusals: HostRefusal[] = [];
    for (const server of await this.candidates(request)) {
      const left = deadline - Date.now();
      if (left <= buildMs) break; // no time for another full attempt
      const asked: Asked = { requestId: randomUUID(), serverId: server.id, at: Date.now() };
      trace.asked.push(asked);
      const heard = await this.askOne(server, request, ids, asked.requestId, left);
      if (heard.kind !== 'reply') {
        if (heard.kind === 'unbelieved') trace.message = heard.problem;
        return FAILED(heard.kind, refusals);
      }
      const { reply } = heard;
      if (reply.ok) {
        return { ok: true, serverId: server.id, address: server.address, build: server.build, pv: server.pv, roomId: reply.roomId, seats: reply.seats };
      }
      asked.refusal = { reason: reply.reason, ms: Date.now() - asked.at };
      refusals.push(reply.reason);
      if (!isRoomRefusal(reply.reason)) failure = 'refused';
      if (!mayAskAnother(reply.reason)) break;
    }
    return FAILED(failure, refusals);
  }

  /** One ask of one server, and how it ended. Rejects when Redis would not
   *  take the ask. */
  private async askOne(server: GameServerAnnouncement, request: FormRequest, ids: StartIds, id: string, waitMs: number): Promise<Heard> {
    const { port, metaId, log } = this.deps;
    const message: HostMatchRequest = {
      v: LINK_VERSION,
      id,
      metaId,
      expectedCaptains: request.captains.length,
      botFill: request.botFill,
      mode: request.mode,
      mapSeed: request.mapSeed,
      seedText: request.seedText,
      ...botDifficultyOf(request),
      ...botTiersFor(request),
      captains: request.captains,
    };
    const openKey = LINK_KEYS.hostOpen(id);
    const openMs = Math.max(1, waitMs - REPLY_TRIP_MS);
    // Before the ask, so a copy that dies waiting still leaves the request id.
    log.info('form.ask', { ...ids, requestId: id, serverId: server.id, mode: request.mode, captains: request.captains.length, waitMs, openMs });
    // Listen BEFORE asking, so a fast reply always finds its waiter.
    const waiting = this.inbox.wait(id, waitMs);
    try {
      await port.openRequest(openKey, openMs);
      await port.pushRequest(LINK_KEYS.hostRequests(server.id), JSON.stringify(message), LINK_TIMING.mailboxTtlMs);
    } catch (err) {
      this.inbox.cancel(id);
      this.letGo(id, openKey);
      throw err;
    }
    const heard = await waiting;
    const problem = heard.kind === 'reply' ? misfit(heard.reply, server, request.captains.length) : null;
    if (heard.kind === 'reply' && problem === null) return heard;
    this.letGo(id, openKey);
    return problem === null ? heard : { kind: 'unbelieved', problem };
  }

  /** Nobody is waiting on this ask any more: drop its key, so a server that is
   *  late sees so. Not awaited — the captains' answer does not wait on it, and
   *  the key's own expiry is the backstop. */
  private letGo(requestId: string, openKey: string): void {
    void this.deps.port.closeRequest(openKey).catch((err: unknown) => {
      this.deps.log.warn('form.letGo', { state: 'failed', requestId, message: errorText(err) });
    });
  }

  /** Ids and counts only: no callsign, no session id, no seed text. */
  private logOutcome(request: FormRequest, ids: StartIds, result: FormResult, trace: Trace): void {
    if (result.ok) this.logFormed(request, ids, result, trace);
    else this.logNotFormed(request, ids, result.reason, trace);
  }

  private logFormed(request: FormRequest, ids: StartIds, result: Extract<FormResult, { ok: true }>, trace: Trace): void {
    const { log } = this.deps;
    const seated = result.seats.filter((s) => s !== null).length;
    const refused = result.seats.length - seated;
    const fields = {
      ...ids,
      requestId: trace.asked.at(-1)?.requestId,
      serverId: result.serverId,
      arenaRoomId: result.roomId,
      mode: request.mode,
      seated,
      refused,
      elapsedMs: Date.now() - trace.startedAt,
    };
    // A captain without a seat is told the match failed.
    if (refused > 0) log.warn('form', fields);
    else log.info('form', fields);
  }

  private logNotFormed(request: FormRequest, ids: StartIds, reason: FormFailure, trace: Trace): void {
    const { log } = this.deps;
    const about = failedAsk(trace.asked, reason);
    const fields = {
      ...ids,
      requestId: about?.requestId,
      serverId: about?.serverId,
      reason,
      message: trace.message,
      elapsedMs: Date.now() - trace.startedAt,
      limitMs: trace.limitMs,
      mode: request.mode,
      captains: request.captains.length,
      refusals: trace.asked.flatMap((a) => (a.refusal === undefined ? [] : [{ serverId: a.serverId, requestId: a.requestId, ...a.refusal }])),
    };
    // No room is the match waiting, not a failure: its own line, at info.
    if (reason === 'no-room') log.info('form.noRoom', fields);
    else log.warn('form.failed', fields);
  }
}
