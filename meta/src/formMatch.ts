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
//             (`bad-request`), or the bounded wait ran out. The captains hear
//             today's sentence, `FORM_FAILED_ERROR`.
//
// HOW AN ASK TRAVELS.
//   1. `hc:host:<id>:open` is set with an expiry: the request's deadline. A
//      game server that reaches the request after that never starts it.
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
import type { LogFields } from './log.js';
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
export type FormFailure = 'no-room' | 'refused' | 'timeout' | 'error';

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

function parseAccepted(b: Bag, id: string, serverId: string): HostMatchReply | undefined {
  if (typeof b.roomId !== 'string' || !Array.isArray(b.seats)) return undefined;
  if (!b.seats.every((s) => s === null || isSeat(s))) return undefined;
  return { v: LINK_VERSION, id, ok: true, serverId, roomId: b.roomId, seats: b.seats as Array<LinkSeat | null> };
}

/** A reply off the wire, or undefined when it is not one. Pure. */
export function parseReply(raw: string): HostMatchReply | undefined {
  let b: unknown;
  try {
    b = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isBag(b) || b.v !== LINK_VERSION || !isLinkId(b.id) || !isLinkId(b.serverId)) return undefined;
  if (b.ok === true) return parseAccepted(b, b.id, b.serverId);
  const reason = HOST_REFUSALS.find((r) => r === b.reason);
  return b.ok === false && reason !== undefined
    ? { v: LINK_VERSION, id: b.id, ok: false, serverId: b.serverId, reason }
    : undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * THE REPLY INBOX: one loop, on one blocking connection, reading this copy's
 * reply list and handing each reply to whoever is waiting on its request id.
 * A reply nobody is waiting for (its asker already gave up) is dropped.
 */
export class ReplyInbox {
  private readonly waiting = new Map<string, (reply: HostMatchReply) => void>();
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

  /** The reply to `id`, or null when `timeoutMs` passes without one. */
  wait(id: string, timeoutMs: number): Promise<HostMatchReply | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        resolve(null);
      }, timeoutMs);
      this.waiting.set(id, (reply) => {
        clearTimeout(timer);
        this.waiting.delete(id);
        resolve(reply);
      });
    });
  }

  private deliver(raw: string): void {
    const reply = parseReply(raw);
    if (reply === undefined) {
      this.deps.log.warn('link.reply.unreadable', {});
      return;
    }
    this.waiting.get(reply.id)?.(reply);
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
        if (!this.down) log.warn('link.replies', { state: 'failed', message: err instanceof Error ? err.message : 'unknown' });
        this.down = true;
        await sleep(this.deps.retryDelayMs ?? 1000);
      }
    }
  }
}

/** A reply is only believed if it is the asked server's, with a seat slot per
 *  captain, every seat naming that server's own address. */
function replyFits(reply: HostMatchReply, server: GameServerAnnouncement, captains: number): boolean {
  if (reply.serverId !== server.id) return false;
  if (!reply.ok) return true;
  return reply.seats.length === captains && reply.seats.every((s) => s === null || s.publicAddress === server.address);
}

/** May a refusal be followed by asking the next server? */
function mayAskAnother(reason: HostRefusal): boolean {
  // `bad-request` is about the request itself: every server would say the same.
  return reason !== 'bad-request';
}

const FAILED = (reason: FormFailure, refusals: HostRefusal[] = []): FormResult => ({ ok: false, error: FORM_FAILED_ERROR, reason, refusals });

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
   *  timeout (plus one registry read). */
  async form(request: FormRequest): Promise<FormResult> {
    try {
      const result = await this.ask(request);
      this.logOutcome(request, result);
      return result;
    } catch (err) {
      this.deps.log.warn('form.failed', { reason: 'error', message: err instanceof Error ? err.message : 'unknown' });
      return FAILED('error');
    }
  }

  private async candidates(request: FormRequest): Promise<GameServerAnnouncement[]> {
    const live = await liveServers(this.deps.port);
    if (request.serverId !== undefined) return live.filter((s) => s.id === request.serverId);
    return rankServers(live, { region: this.deps.region, pv: PROTOCOL_VERSION });
  }

  private async ask(request: FormRequest): Promise<FormResult> {
    const total = this.deps.hostTimeoutMs ?? LINK_TIMING.hostTimeoutMs;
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
      const reply = await this.askOne(server, request, left - buildMs, left);
      if (reply === null) return FAILED('timeout', refusals);
      if (reply.ok) {
        return { ok: true, serverId: server.id, address: server.address, build: server.build, pv: server.pv, roomId: reply.roomId, seats: reply.seats };
      }
      refusals.push(reply.reason);
      if (!isRoomRefusal(reply.reason)) failure = 'refused';
      if (!mayAskAnother(reply.reason)) break;
    }
    return FAILED(failure, refusals);
  }

  /** One ask of one server: the reply, or null on a timeout (or a reply that
   *  cannot be believed, which is treated as none). */
  private async askOne(
    server: GameServerAnnouncement,
    request: FormRequest,
    startByMs: number,
    waitMs: number,
  ): Promise<HostMatchReply | null> {
    const { port, metaId } = this.deps;
    const id = randomUUID();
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
    // Listen BEFORE asking, so a fast reply always finds its waiter.
    const waiting = this.inbox.wait(id, waitMs);
    await port.openRequest(LINK_KEYS.hostOpen(id), startByMs);
    await port.pushRequest(LINK_KEYS.hostRequests(server.id), JSON.stringify(message), LINK_TIMING.mailboxTtlMs);
    const reply = await waiting;
    if (reply === null) return null;
    return replyFits(reply, server, request.captains.length) ? reply : null;
  }

  /** Counts only: no callsign, no session id. */
  private logOutcome(request: FormRequest, result: FormResult): void {
    const { log } = this.deps;
    if (!result.ok) {
      const fields = { reason: result.reason, mode: request.mode, captains: request.captains.length, refusals: result.refusals.join(',') };
      // No room is the match waiting, not a failure: its own line, at info.
      if (wantsRoom(result)) log.info('form.noRoom', fields);
      else log.warn('form.failed', fields);
      return;
    }
    const seated = result.seats.filter((s) => s !== null).length;
    log.info('form', {
      serverId: result.serverId,
      arenaRoomId: result.roomId,
      mode: request.mode,
      seated,
      refused: result.seats.length - seated,
    });
  }
}
