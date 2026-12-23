// THE LINK, GAME SERVER SIDE (Story 13.3, AC 16; epic-13 amendment 12 (j):
// "it just hosts games. We are linking them through redis"). With REDIS_URL set
// a game server does three things through Redis and nothing else:
//
//   ANNOUNCE   every 2 s, with an expiry, so a stopped server drops out of
//              every Meta API copy's registry by itself. Counts and timings
//              only — nothing per-ship, no callsign. Each beat first re-judges
//              the ADMISSION GATE (admission.ts, epic-13 amendment 15) from the
//              whole server's tick, and announces it as `open`.
//   HOST       answer "host this match": create the arena and reserve the
//              seats with Colyseus's own calls (linkHost.ts), reply with one
//              seat per captain, or a refusal. The arena exists before its
//              map (rooms/ArenaRoom.ts), so the create returns at once. A NEW match is refused when
//              the server holds HC_CAPACITY matches (`full` — the hard cap) or
//              its gate is shut (`closed`); running matches are never touched.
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
  type HostRefusal,
  type MatchResultEnvelope,
} from '@salvo/shared';
import { nextGate, type GateState } from './admission.js';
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
import type { Logger } from './log.js';

/** p50 / p95 / max, ms. */
export interface Timings {
  p50: number;
  p95: number;
  max: number;
}

/** The load figures an announcement carries, read fresh on every beat — each
 *  one cheap to read: none grows with the number of matches. */
export interface LinkLoad {
  matches: number;
  players: number;
  /** THE WHOLE SERVER'S TICK, ms, over `samples` tick periods — what the
   *  admission gate reads. `forced` is the dev override (metrics.ts): a figure
   *  that stands even with no match running. */
  load: Timings & { samples: number; forced?: boolean };
}

export interface LinkDeps<H extends ArenaHandle = ArenaHandle> {
  port: LinkPort;
  maker: ArenaMaker<H>;
  log: Logger;
  /** This process's id: unique for its life, new on every boot. */
  serverId: string;
  address: string;
  region: string;
  /** The name the site's server list shows (HC_SERVER_NAME, else
   *  RENDER_SERVICE_NAME); absent = none is announced and the list names the
   *  server by region. */
  name?: string;
  build: string;
  version: string;
  capacity: number;
  load: () => LinkLoad;
  /** ONE MATCH'S sim step, ms, across every match's recent steps. Its cost
   *  grows with the number of matches, so it is read only for the once-a-
   *  minute `link.load` line (and once at start); the announcement carries
   *  that reading until the next. */
  roomTick: () => Timings;
  /** Who is aboard this server's matches, and the per-mode split (linkLoad.ts).
   *  Absent, or failing: the announcement carries `load().players` and an
   *  empty split. */
  census?: () => Promise<LinkCensus>;
  /** Test seams; the defaults are the link's real clocks. */
  hostTimeoutMs?: number;
  hostStartByMs?: number;
  now?: () => number;
  announceEveryMs?: number;
  requestWaitSec?: number;
  retryDelayMs?: number;
  loadLogEveryMs?: number;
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
/** How often the server's load goes to the log (`link.load`): the ops numbers
 *  live there, not on a route (epic-13 amendment 14 (a)). */
const LOAD_LOG_EVERY_MS = 60_000;
/** How long a stopping server keeps answering what is still on its request
 *  list (with `stopping`), so a Meta API copy that had not yet seen the
 *  withdrawal holds its match instead of timing out and failing it. */
const STOP_DRAIN_MS = 3000;

/** p50 / p95 / max and nothing else: what an announcement or a log line carries. */
function timings(t: Timings): Timings {
  return { p50: t.p50, p95: t.p95, max: t.max };
}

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
  /** THE ADMISSION GATE (epic-13 amendment 15): re-judged on every announce
   *  beat, read by `decide`. A server starts open. */
  private gate: GateState = 'open';
  /** Captains aboard, as last announced (the census is async; the log is not). */
  private lastPlayers = 0;
  /** One match's step, as last read for the `link.load` line. */
  private lastTick: Timings = { p50: 0, p95: 0, max: 0 };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private loadTimer: ReturnType<typeof setInterval> | undefined;
  private loop: Promise<void> | undefined;
  private draining: Promise<void> | undefined;

  constructor(private readonly deps: LinkDeps<H>) {}

  start(): void {
    this.readRoomTick();
    this.loop = this.requestLoop();
    void this.beat();
    this.loadTimer = setInterval(() => this.logLoad(), this.deps.loadLogEveryMs ?? LOAD_LOG_EVERY_MS);
    this.loadTimer.unref?.();
  }

  // --- the admission gate -------------------------------------------------------

  /**
   * Re-judge the gate from the whole server's tick. OFF THE TICK: the announce
   * beat calls it. A server with no match is idle — open — whatever old samples
   * its last minute still holds (the dev override alone stands without one).
   */
  private judgeGate(load: LinkLoad): void {
    const idle = load.matches === 0 && load.load.forced !== true;
    const next = nextGate(this.gate, { p95: load.load.p95, samples: idle ? 0 : load.load.samples });
    if (next === this.gate) return;
    this.gate = next;
    this.deps.log.info('link.gate', {
      state: next,
      p95: load.load.p95,
      matches: load.matches,
      capacity: this.deps.capacity,
    });
  }

  /** One match's step, read now — off the tick, about once a minute. */
  private readRoomTick(): void {
    try {
      this.lastTick = timings(this.deps.roomTick());
    } catch {
      // Keep the last reading.
    }
  }

  /** The ops numbers, about once a minute. Counts and timings only. */
  private logLoad(): void {
    try {
      this.readRoomTick();
      const load = this.deps.load();
      this.deps.log.info('link.load', {
        matches: load.matches,
        capacity: this.deps.capacity,
        players: this.lastPlayers,
        open: this.gate === 'open',
        tick: this.lastTick,
        load: timings(load.load),
      });
    } catch {
      // A failed read costs one log line, never the process.
    }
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
    // The gate is judged BEFORE the announcement is built: what is announced
    // is what `decide` answers by until the next beat.
    this.judgeGate(load);
    const census = await this.census(load.players);
    this.lastPlayers = census.players;
    return {
      v: LINK_VERSION,
      id: d.serverId,
      address: d.address,
      region: d.region,
      ...(d.name !== undefined ? { name: d.name } : {}),
      build: d.build,
      version: d.version,
      pv: PROTOCOL_VERSION,
      capacity: d.capacity,
      matches: load.matches,
      players: census.players,
      // As of the last `link.load` line: reading it is not cheap (see deps).
      tick: this.lastTick,
      load: timings(load.load),
      open: this.gate === 'open',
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
    // The pickup: every elapsed figure a host line carries runs from here.
    const pickedUpAt = this.now();
    let requestId: string | undefined;
    try {
      const read = sanitizeHostRequest(this.parse(raw));
      if (read.kind === 'unreadable') {
        log.warn('link.host.unreadable', {});
        return;
      }
      requestId = read.kind === 'refused' ? read.id : read.request.id;
      if (read.kind === 'refused') {
        log.warn('link.host.badRequest', { requestId: read.id, metaId: read.metaId });
        await this.answer(read.metaId, refusal(read.id, this.deps.serverId, 'bad-request'));
        return;
      }
      const request = read.request;
      // ONE ARENA PER REQUEST ID: a second delivery of the same id waits on the
      // first one's answer and re-sends it.
      const reply = await this.ledger.once(request.id, () => this.decideInTime(request, pickedUpAt));
      if (reply !== null) await this.answer(request.metaId, reply);
    } catch (err) {
      log.warn('link.host.failed', { requestId, elapsedMs: Math.round(this.now() - pickedUpAt), message: errorText(err) });
    }
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** The asker's whole wait, ms: the limit the late and stale lines carry. */
  private get hostTimeoutMs(): number {
    return this.deps.hostTimeoutMs ?? LINK_TIMING.hostTimeoutMs;
  }

  private parse(raw: string): unknown {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return undefined;
    }
  }

  /**
   * THE START CHECK. The asker holds a key open for its whole wait less the
   * reply's trip back (`hostTimeoutMs - replyTripMs`), so the key's remaining
   * life says how long the asker will still wait. A request must BEGIN within
   * `hostStartByMs` of being asked, which seen from here is: at least
   * `hostTimeoutMs - hostStartByMs - replyTripMs` of the key's life is left.
   * Later than that — or with the key gone, the asker having given up —
   * nothing is created for a match no captain will be handed a seat to.
   * True = too late to start (logged).
   */
  private async tooLateToStart(request: HostRequest, pickedUpAt: number): Promise<boolean> {
    const leftMs = await this.deps.port.openForMs(LINK_KEYS.hostOpen(request.id));
    const startByMs = this.deps.hostStartByMs ?? LINK_TIMING.hostStartByMs;
    const needMs = this.hostTimeoutMs - startByMs - LINK_TIMING.replyTripMs;
    if (leftMs >= needMs) return false;
    this.deps.log.warn('link.host.stale', {
      requestId: request.id,
      elapsedMs: Math.round(this.now() - pickedUpAt),
      createMs: 0,
      leftMs,
      needMs,
      limitMs: this.hostTimeoutMs,
    });
    return true;
  }

  /** The answer to a request seen for the first time; null = say nothing. */
  private async decide(request: HostRequest, pickedUpAt: number): Promise<HostMatchReply | null> {
    const { serverId, log } = this.deps;
    if (await this.tooLateToStart(request, pickedUpAt)) return null;
    const matches = this.deps.load().matches;
    const noRoom = this.noRoom(matches);
    if (noRoom !== null) {
      log.info('link.host.refused', { requestId: request.id, reason: noRoom, matches, capacity: this.deps.capacity });
      return refusal(request.id, serverId, noRoom);
    }
    // THE HARD CAP HOLDS UNDER A BURST: there is no await between the check in
    // `noRoom` and this increment, so two requests can never both pass on the
    // same count; `creating` covers an arena from here until it is counted in
    // `load().matches` (it registers inside the create), and a failed create
    // gives its place back in the `finally`.
    this.creating++;
    try {
      const reply = await hostMatch(
        request,
        this.deps.maker,
        { serverId, address: this.deps.address },
        (err) => log.error('link.host.createFailed', { requestId: request.id, message: errorText(err) }),
      );
      this.logHosted(request, reply);
      return reply;
    } finally {
      this.creating--;
    }
  }

  /**
   * `decide`, and then THE DEADLINE ONCE MORE: does the asker's open key still
   * exist? It lives for (almost) the asker's whole wait, so an arena made
   * while it stands is answered — its seats reach a waiting asker. Once it is
   * gone the asker has given up (its bounded wait ended, and it told the
   * captains the match failed — a timeout is never asked again): seats handed
   * to nobody must not hold a place under the hard cap, so the arena is ended
   * at once and nothing is sent.
   *
   * A REDIS FAILURE IN THIS CHECK IS NOT "LATE" and is logged as what it is
   * (`link.host.checkFailed`). The reply would most likely fail too, so the
   * arena is ended all the same.
   *
   * An arena whose seats WERE handed over but never claimed needs nothing
   * here: Colyseus ends it by itself when the seats lapse. @colyseus/core
   * 0.18.13 Room.mjs:1316-1321 — each reserved seat expires after
   * `seatReservationTimeout` (15 s, Room.mjs:43 / :137) and re-arms the
   * auto-dispose timer for the same span; Room.mjs:1350-1356 — at that timer a
   * room with no clients and no reserved seats is disposed (bots are not
   * clients). ArenaRoom keeps `autoDispose = true` and its onDispose takes it
   * out of `arenaCount()` (metrics.ts), which is what the hard cap counts.
   */
  private async decideInTime(request: HostRequest, pickedUpAt: number): Promise<HostMatchReply | null> {
    const startedAt = this.now();
    const reply = await this.decide(request, pickedUpAt);
    if (reply === null || !reply.ok) return reply;
    const timing = {
      requestId: request.id,
      elapsedMs: Math.round(this.now() - pickedUpAt),
      createMs: Math.round(this.now() - startedAt),
      limitMs: this.hostTimeoutMs,
    };
    if (await this.stillOpen(request, timing)) return reply;
    await this.deps.maker.dispose(reply.roomId).catch((err: unknown) => {
      this.deps.log.error('link.host.disposeFailed', { requestId: request.id, message: errorText(err) });
    });
    return null;
  }

  /** The post-create check; false (logged, as late or as a failed check) when
   *  the arena must be ended. */
  private async stillOpen(request: HostRequest, timing: Record<string, unknown>): Promise<boolean> {
    try {
      if (await this.deps.port.isOpen(LINK_KEYS.hostOpen(request.id))) return true;
      this.deps.log.warn('link.host.late', timing);
    } catch (err) {
      this.deps.log.warn('link.host.checkFailed', { ...timing, message: errorText(err) });
    }
    return false;
  }

  /**
   * Why this server has no room for a NEW match, or null when it has. `full`
   * is the hard cap (HC_CAPACITY — matches running plus arenas being created);
   * `closed` is the tick-time gate. Neither touches a running match.
   */
  private noRoom(matches: number): HostRefusal | null {
    if (this.stopping) return 'stopping';
    if (matches + this.creating >= this.deps.capacity) return 'full';
    if (this.gate === 'closed') return 'closed';
    return null;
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
    if (this.loadTimer !== undefined) clearInterval(this.loadTimer);
    const { port, serverId, log } = this.deps;
    try {
      await port.withdraw(LINK_KEYS.server(serverId), LINK_KEYS.serverIndex, serverId);
      await this.drainOutbox();
    } catch (err) {
      log.warn('link.stop', { message: errorText(err) });
    }
    await this.loop;
    await this.answerLeftovers().catch((err: unknown) => log.warn('link.stop', { message: errorText(err) }));
  }

  /**
   * A Meta API copy reads the registry a beat behind, so a request can still
   * land on this server's list after it withdrew. Each one is answered — with
   * `stopping`, since `noRoom` says so from here on (or not at all, past its
   * deadline) — so its asker holds the match for the next server instead of
   * waiting out its timeout and failing it. Bounded: until the list stays
   * empty for one blocking pop, or STOP_DRAIN_MS.
   */
  private async answerLeftovers(): Promise<void> {
    const key = LINK_KEYS.hostRequests(this.deps.serverId);
    const until = Date.now() + STOP_DRAIN_MS;
    while (Date.now() < until) {
      const raw = await this.deps.port.nextRequest(key, this.deps.requestWaitSec ?? 1);
      if (raw === null) return;
      await this.handleRequest(raw);
    }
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
    name: deps.name,
    build: deps.build,
    capacity: deps.capacity,
  });
  return link;
}
