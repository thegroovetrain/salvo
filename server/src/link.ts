// THE LINK, GAME SERVER SIDE (Story 13.3, AC 16; epic-13 amendment 12 (j):
// "it just hosts games. We are linking them through redis"). With REDIS_URL set
// a game server does three things through Redis and nothing else:
//
//   ANNOUNCE   every 2 s, with an expiry, so a stopped server drops out of
//              every Meta API copy's registry by itself. Counts and timings
//              only — nothing per-ship, no callsign.
//   HOST       answer "host this match": create the arena and reserve the
//              seats with Colyseus's own calls (linkHost.ts), reply with one
//              seat per captain, or a refusal.
//   REPORT     send each finished match's record (the AccountWriter seam).
//
// ALL OF IT RUNS OFF THE TICK. The announce beat and the request loop are
// their own timers and promises; the record hand-over is called from the tick
// (ArenaRoom.handOverRecord, fire-and-forget) and does its work on a later
// turn of the event loop. A REDIS FAILURE LOGS AND NEVER TOUCHES A MATCH:
// every Redis call here is awaited inside a try, a failed beat is retried on
// the next one, and nothing throws out of this module.
//
// The shapes and key names are @salvo/shared's link.ts — the whole contract
// with the Meta API.

import {
  LINK_KEYS,
  LINK_TIMING,
  LINK_VERSION,
  PROTOCOL_VERSION,
  type GameServerAnnouncement,
  type HostMatchReply,
  type MatchResultEnvelope,
} from '@salvo/shared';
import type { RecordSink } from './game/accountWriter.js';
import type { MatchRecord } from './game/matchRecord.js';
import {
  HostLedger,
  hostMatch,
  refusal,
  sanitizeHostRequest,
  type ArenaHandle,
  type ArenaMaker,
  type HostRequest,
} from './linkHost.js';
import { emptyCensus, type LinkCensus } from './linkLoad.js';
import type { LinkPort } from './linkRedis.js';
import type { SeedResolver } from './linkSeed.js';
import type { Logger } from './log.js';

/** The load figures an announcement carries, read fresh on every beat. */
export interface LinkLoad {
  matches: number;
  players: number;
  tick: { p50: number; p95: number; max: number };
}

export interface LinkDeps<H extends ArenaHandle = ArenaHandle> {
  port: LinkPort;
  maker: ArenaMaker<H>;
  log: Logger;
  /** This process's id: unique for its life, new on every boot. */
  serverId: string;
  address: string;
  region: string;
  build: string;
  version: string;
  capacity: number;
  load: () => LinkLoad;
  /** Who is aboard this server's matches, and the per-mode split (linkLoad.ts).
   *  Absent, or failing: the announcement carries `load().players` and an
   *  empty split. */
  census?: () => Promise<LinkCensus>;
  /** The host's seed text → the map seed; the default test-generates the map
   *  (linkSeed.ts). */
  resolveSeed?: SeedResolver;
  /** Test seams; the defaults are the link's real clocks. */
  announceEveryMs?: number;
  requestWaitSec?: number;
  retryDelayMs?: number;
}

export interface Link {
  /** The AccountWriter's sink: hand one finished match to the link. */
  sendRecord: RecordSink;
  /** Stop announcing, withdraw the announcement, stop taking requests. Records
   *  of matches still finishing are sent all the same. */
  stop(): Promise<void>;
  /** One announce beat, now (tests). */
  announceOnce(): Promise<void>;
  /** Handle one raw request, exactly as the request loop does (tests). */
  handleRequest(raw: string): Promise<void>;
}

/** Records waiting for Redis to come back. Bounded: the oldest is dropped. */
const OUTBOX_MAX = 64;

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : 'unknown';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The envelope for one record: a counts-only header beside the opaque body. */
export function resultEnvelope(serverId: string, record: MatchRecord): MatchResultEnvelope {
  return {
    v: LINK_VERSION,
    serverId,
    matchId: record.matchId,
    mode: record.mode,
    participants: record.participants.length,
    durationS: record.durationS,
    record,
  };
}

class GameLink<H extends ArenaHandle> implements Link {
  private readonly ledger = new HostLedger<HostMatchReply | null>();
  private readonly outbox: string[] = [];
  private stopping = false;
  private announceDown = false;
  private requestsDown = false;
  /** Arenas being created right now — counted against capacity so a burst of
   *  requests cannot all pass the same stale count. */
  private creating = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private loop: Promise<void> | undefined;
  private draining: Promise<void> | undefined;

  constructor(private readonly deps: LinkDeps<H>) {}

  start(): void {
    this.loop = this.requestLoop();
    void this.beat();
  }

  // --- announce ---------------------------------------------------------------

  /** The census, or what stands in for it: a failed read must never cost the
   *  beat (a server that stops announcing drops out of the registry). */
  private async census(players: number): Promise<LinkCensus> {
    try {
      if (this.deps.census !== undefined) return await this.deps.census();
    } catch {
      // fall through to the stand-in
    }
    return { ...emptyCensus(), players };
  }

  private async announcement(): Promise<GameServerAnnouncement> {
    const d = this.deps;
    const load = d.load();
    const census = await this.census(load.players);
    return {
      v: LINK_VERSION,
      id: d.serverId,
      address: d.address,
      region: d.region,
      build: d.build,
      version: d.version,
      pv: PROTOCOL_VERSION,
      capacity: d.capacity,
      matches: load.matches,
      players: census.players,
      tick: load.tick,
      modes: census.modes,
    };
  }

  async announceOnce(): Promise<void> {
    const { port, serverId, log } = this.deps;
    try {
      const json = JSON.stringify(await this.announcement());
      await port.announce(LINK_KEYS.server(serverId), LINK_KEYS.serverIndex, serverId, json, LINK_TIMING.announceTtlMs);
      if (this.announceDown) log.info('link.announce', { state: 'restored' });
      this.announceDown = false;
      // Redis answered: anything a past outage left behind can go now. (Its
      // own failure is not an announce failure; the next beat tries again.)
      await this.drainOutbox().catch(() => undefined);
    } catch (err) {
      // One line per outage, not one per beat.
      if (!this.announceDown) log.warn('link.announce', { state: 'failed', message: errorText(err) });
      this.announceDown = true;
    }
  }

  private async beat(): Promise<void> {
    if (this.stopping) return;
    await this.announceOnce();
    if (this.stopping) return;
    this.timer = setTimeout(() => void this.beat(), this.deps.announceEveryMs ?? LINK_TIMING.announceEveryMs);
    this.timer.unref?.();
  }

  // --- host this match --------------------------------------------------------

  private async requestLoop(): Promise<void> {
    const { port, serverId, log } = this.deps;
    const key = LINK_KEYS.hostRequests(serverId);
    while (!this.stopping) {
      try {
        const raw = await port.nextRequest(key, this.deps.requestWaitSec ?? 1);
        if (this.requestsDown) log.info('link.requests', { state: 'restored' });
        this.requestsDown = false;
        // Not awaited: one slow create must not hold the next request back.
        if (raw !== null) void this.handleRequest(raw);
      } catch (err) {
        if (!this.requestsDown) log.warn('link.requests', { state: 'failed', message: errorText(err) });
        this.requestsDown = true;
        await sleep(this.deps.retryDelayMs ?? 1000);
      }
    }
  }

  async handleRequest(raw: string): Promise<void> {
    const { log } = this.deps;
    try {
      const read = sanitizeHostRequest(this.parse(raw));
      if (read.kind === 'unreadable') {
        log.warn('link.host.unreadable', {});
        return;
      }
      if (read.kind === 'refused') {
        await this.answer(read.metaId, refusal(read.id, this.deps.serverId, 'bad-request'));
        return;
      }
      const request = read.request;
      // ONE ARENA PER REQUEST ID: a second delivery of the same id waits on the
      // first one's answer and re-sends it.
      const reply = await this.ledger.once(request.id, () => this.decide(request));
      if (reply !== null) await this.answer(request.metaId, reply);
    } catch (err) {
      log.warn('link.host.failed', { message: errorText(err) });
    }
  }

  private parse(raw: string): unknown {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return undefined;
    }
  }

  /** The answer to a request seen for the first time; null = say nothing. */
  private async decide(request: HostRequest): Promise<HostMatchReply | null> {
    const { port, serverId, log, capacity } = this.deps;
    // THE DEADLINE. The asker holds a key open for exactly as long as it will
    // wait; once it is gone nobody is listening, so no arena is created for a
    // match no captain will ever be handed a seat to.
    if (!(await port.isOpen(LINK_KEYS.hostOpen(request.id)))) {
      log.info('link.host.stale', { requestId: request.id });
      return null;
    }
    if (this.stopping) return refusal(request.id, serverId, 'stopping');
    if (this.deps.load().matches + this.creating >= capacity) return refusal(request.id, serverId, 'full');
    this.creating++;
    try {
      const reply = await hostMatch(request, this.deps.maker, { serverId, address: this.deps.address }, (err) =>
        log.error('link.host.createFailed', { requestId: request.id, message: errorText(err) }),
      this.deps.resolveSeed);
      this.logHosted(request, reply);
      return reply;
    } finally {
      this.creating--;
    }
  }

  /** Counts only: no callsign, no session id. */
  private logHosted(request: HostRequest, reply: HostMatchReply): void {
    if (!reply.ok) return;
    const seated = reply.seats.filter((s) => s !== null).length;
    this.deps.log.info('link.host', {
      requestId: request.id,
      arenaRoomId: reply.roomId,
      mode: request.mode,
      seated,
      refused: reply.seats.length - seated,
    });
  }

  private async answer(metaId: string, reply: HostMatchReply): Promise<void> {
    await this.deps.port.reply(LINK_KEYS.hostReplies(metaId), JSON.stringify(reply), LINK_TIMING.mailboxTtlMs);
  }

  // --- results ----------------------------------------------------------------

  /**
   * Resolves once the record is in the outbox — it is the link's from there,
   * sent now or after Redis comes back. Rejects only when it could not even be
   * prepared, which ArenaRoom logs as `account.write.failed`.
   */
  readonly sendRecord: RecordSink = (record) =>
    new Promise<void>((resolve, reject) => {
      // A later turn of the event loop: the tick that ended the match does not
      // pay for the serializing.
      setImmediate(() => {
        try {
          this.enqueue(JSON.stringify(resultEnvelope(this.deps.serverId, record)));
          resolve();
        } catch (err) {
          reject(err instanceof Error ? err : new Error('record not serializable'));
          return;
        }
        void this.drainOutbox().catch((err: unknown) => {
          this.deps.log.warn('link.result.deferred', { waiting: this.outbox.length, message: errorText(err) });
        });
      });
    });

  private enqueue(json: string): void {
    this.outbox.push(json);
    if (this.outbox.length > OUTBOX_MAX) {
      this.outbox.shift();
      this.deps.log.error('link.result.dropped', { reason: 'outbox-full' });
    }
  }

  /** Send in order; stop at the first failure and leave the rest for later.
   *  A record sent twice is harmless: the Meta API de-dupes on match id. */
  private drainOutbox(): Promise<void> {
    // ONE drain at a time: the announce beat and a fresh record both ask, and
    // two loops over the same head would send one record twice and drop the next.
    this.draining ??= this.drainLoop().finally(() => {
      this.draining = undefined;
    });
    return this.draining;
  }

  private async drainLoop(): Promise<void> {
    while (this.outbox.length > 0) {
      await this.deps.port.addResult(LINK_KEYS.results, this.outbox[0]);
      this.outbox.shift();
    }
  }

  // --- stop -------------------------------------------------------------------

  async stop(): Promise<void> {
    if (this.stopping) return;
    this.stopping = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
    const { port, serverId, log } = this.deps;
    try {
      await port.withdraw(LINK_KEYS.server(serverId), LINK_KEYS.serverIndex, serverId);
      await this.drainOutbox();
    } catch (err) {
      log.warn('link.stop', { message: errorText(err) });
    }
    await this.loop;
  }
}

/** Start the link: the first announcement goes out at once. */
export function startLink<H extends ArenaHandle>(deps: LinkDeps<H>): Link {
  const link = new GameLink(deps);
  link.start();
  deps.log.info('link.start', {
    serverId: deps.serverId,
    address: deps.address,
    region: deps.region,
    build: deps.build,
    capacity: deps.capacity,
  });
  return link;
}
