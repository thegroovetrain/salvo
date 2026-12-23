// THE LINE (Story 13.3; epic-13 amendment 15 c — "Everything waits"). Every
// READY match — a queue cohort, a started private lobby, a Solo vs AI — waits
// here for a game server with room, and is asked for in the order it became
// ready. Nothing fails for lack of room.
//
// EVERY COPY RUNS THIS; ANY COPY CAN DO ANY PART OF IT.
//
//   the step     on a 1 Hz ticker in every copy and at once whenever a match
//                becomes ready or an ask ends — but only the copy that takes
//                the LOCK steps:
//                  1. read the registry: how many more matches do the OPEN
//                     servers with room say they can take? None = nothing is
//                     asked of anybody (a full or closed server is skipped, not
//                     knocked on once a second).
//                  2. walk the line from the front. Each match is FROZEN for
//                     one ask by its own store — held → asking, with a
//                     deadline, in one atomic step, so only one copy ever asks
//                     for it — until the room counted in (1) is spoken for.
//                  3. the matches left behind it are told they WAIT, so their
//                     store can show it (epic-13 amendment 39).
//   the ask      OUTSIDE the lock (it waits on a game server). It ends one of
//                three ways:
//                  seats        the captains' outcomes are written; out of line
//                  NO ROOM      nothing was created anywhere (formMatch.ts).
//                               The match is RELEASED — asking → held — and
//                               keeps its place in line for the next step.
//                  a real failure  the captains are told; out of line
//
// FIRST COME, FIRST SEATED. Every match needs the same thing — one room on a
// server — so the line is strict: the earliest ready match is always the first
// one asked for, and a later match is asked for in the same step only when the
// servers announce room for both. (An announcement can be two seconds stale: a
// later match asked alongside an earlier one may, rarely, land the last real
// room; the earlier one is then at the front for the very next.)
//
// A COPY CAN DIE AT ANY POINT. A held match is all in Redis: the next step, on
// any copy, carries it on. A match a dead copy was ASKING for is failed at its
// deadline by its store's own step — never asked again, because the game
// server may have built it (the same rule as a timeout).

import { PROTOCOL_VERSION, type GameServerAnnouncement } from '@salvo/shared';
import { freeRooms } from './chooseServer.js';
import { wantsRoom, type FormRequest, type FormResult, type StartIds } from './formMatch.js';
import { LINE_KEYS, parseLineMember, type LineKind, type LinePort } from './linePort.js';
import { errorText, type LogFields } from './log.js';
import type { Former } from './play.js';
import { withLock, type PushPort } from './pushPort.js';

/** The line's transport clocks, in ms. Plumbing, not gameplay. */
export const LINE_TIMING = {
  /** How often every copy tries a step. A server that opens announces it
   *  within two seconds; this is how soon after that the line moves. */
  tickMs: 1000,
  /** The step's lock: a registry read and a handful of round trips. The walk
   *  renews it before each match it freezes, and stops if it was lost. */
  lockTtlMs: 5000,
  /** A step that found the lock taken tries once more this soon. */
  kickRetryMs: 150,
} as const;

export type LineTiming = { readonly [K in keyof typeof LINE_TIMING]: number };

/** How far down the line one step looks. Far more than one step can seat. */
const LINE_SCAN = 64;

/** A match frozen for one ask: what to ask for, and whose it is. */
export interface FrozenMatch {
  request: FormRequest;
  /** The captains' tickets, lined up with `request.captains`. */
  tickets: string[];
  /** The start's ids, for the log. */
  ids: StartIds;
}

/** What a store that keeps ready matches gives the line. */
export interface LineSource {
  /** Held → asking, with a deadline, in one atomic step. `asking` = another
   *  ask is in flight; `gone` = there is no such match any more. */
  freeze(ref: string): Promise<FrozenMatch | 'asking' | 'gone'>;
  /** The ask found no room: asking → held, the same place in line. */
  release(ref: string): Promise<void>;
  /** This step had no room for these matches, which are still in line. Called
   *  every step that leaves them behind; a store that shows nothing for it
   *  leaves it out. */
  waiting?(refs: string[]): Promise<void>;
  /** The ask ended in seats or a real failure: write the outcomes. */
  settle(ref: string, match: FrozenMatch, result: FormResult): Promise<void>;
}

export interface LineLog {
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
}

export interface LineDeps {
  port: LinePort;
  push: PushPort;
  former: Former;
  /** The registry, read fresh on every step. */
  servers: () => Promise<GameServerAnnouncement[]>;
  region: string;
  sources: Record<LineKind, LineSource>;
  log: LineLog;
  /** Test seam; the defaults are LINE_TIMING. */
  timing?: Partial<LineTiming>;
}

interface Claimed {
  member: string;
  source: LineSource;
  ref: string;
  match: FrozenMatch;
}

export class MatchLine {
  private readonly timing: LineTiming;
  private ticker: ReturnType<typeof setInterval> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  /** Steps and asks in flight, so `idle()` (shutdown, the tests) can wait
   *  them out. */
  private readonly work = new Set<Promise<void>>();
  private sawRedis = true;
  /** True while matches are in line and no server has room — logged once per
   *  spell, not once a second. */
  private waiting = false;

  constructor(private readonly deps: LineDeps) {
    this.timing = { ...LINE_TIMING, ...deps.timing };
  }

  start(): void {
    this.ticker ??= setInterval(() => this.kick(), this.timing.tickMs);
  }

  async stop(): Promise<void> {
    clearInterval(this.ticker);
    clearTimeout(this.retry);
    this.ticker = undefined;
    this.retry = undefined;
    await this.idle();
  }

  /** Resolves once no step or ask this copy started is still in flight. */
  async idle(): Promise<void> {
    while (this.work.size > 0) await Promise.allSettled([...this.work]);
  }

  /** How many matches are in line (held or being asked for). */
  held(): Promise<number> {
    return this.deps.port.length();
  }

  /** Try a step now; never throws. Called by the ticker, by a store the
   *  moment a match becomes ready, and after every ask. */
  kick(): void {
    this.track(this.tick());
  }

  private async tick(): Promise<void> {
    try {
      const stepped = await this.step();
      this.sawRedis = true;
      if (!stepped) this.retrySoon();
    } catch (err) {
      // One line per outage, not one per tick.
      if (this.sawRedis) this.deps.log.warn('line.step', { state: 'failed', message: errorText(err) });
      this.sawRedis = false;
    }
  }

  private retrySoon(): void {
    if (this.ticker === undefined) return; // not started, or stopping
    this.retry ??= setTimeout(() => {
      this.retry = undefined;
      this.kick();
    }, this.timing.kickRetryMs);
  }

  /**
   * ONE STEP, if this copy can take the lock. False = another copy is stepping
   * right now. The asks are started here and NOT awaited (see the header).
   */
  async step(): Promise<boolean> {
    const result = await withLock(this.deps.push, LINE_KEYS.lock, this.timing.lockTtlMs, (renew) => this.lockedStep(renew));
    if (!result.held) return false;
    for (const claimed of result.value) this.track(this.ask(claimed));
    return true;
  }

  private async lockedStep(renew: () => Promise<boolean>): Promise<Claimed[]> {
    const { port, region } = this.deps;
    const members = await port.head(LINE_SCAN);
    if (members.length === 0) {
      this.note(false, 0, []);
      return [];
    }
    const servers = await this.deps.servers();
    const room = freeRooms(servers, { region, pv: PROTOCOL_VERSION });
    this.note(room <= 0, members.length, servers);
    const claimed: Claimed[] = [];
    try {
      await this.tellWaiting(await this.walk(members, room, renew, claimed));
    } catch (err) {
      // What was frozen before the error IS asking now: it must be asked for
      // here, or nothing asks and its deadline fails it. The rest wait for
      // the next step.
      this.deps.log.warn('line.walkError', { claimed: claimed.length, message: errorText(err) });
    }
    return claimed;
  }

  /**
   * Walk the line from the front, freezing matches into `claimed` until the
   * `room` is spoken for. Before each freeze the lock is renewed; a renewal
   * that fails means the lock was lost (another copy may be stepping), and
   * the walk stops with what it has. Returns the matches there was no room
   * for.
   */
  private async walk(members: string[], room: number, renew: () => Promise<boolean>, claimed: Claimed[]): Promise<string[]> {
    let left = room;
    for (const [i, member] of members.entries()) {
      if (left <= 0) return members.slice(i);
      if (!(await renew())) return [];
      const taken = await this.claim(member);
      if (taken === 'gone') {
        await this.deps.port.remove(member);
        continue;
      }
      // An ask already in flight is on its way to a room too.
      left -= 1;
      if (taken !== 'asking') claimed.push(taken);
    }
    return [];
  }

  /** Tell each store which of its matches this step left waiting for room. */
  private async tellWaiting(members: string[]): Promise<void> {
    const refs: Record<LineKind, string[]> = { q: [], l: [] };
    for (const member of members) {
      const parsed = parseLineMember(member);
      if (parsed !== undefined) refs[parsed.kind].push(parsed.ref);
    }
    for (const kind of ['q', 'l'] as const) {
      if (refs[kind].length > 0) await this.deps.sources[kind].waiting?.(refs[kind]);
    }
  }

  private async claim(member: string): Promise<Claimed | 'asking' | 'gone'> {
    const parsed = parseLineMember(member);
    if (parsed === undefined) return 'gone';
    const source = this.deps.sources[parsed.kind];
    const match = await source.freeze(parsed.ref);
    return typeof match === 'string' ? match : { member, source, ref: parsed.ref, match };
  }

  /** One line when the wait for room begins and one when it ends. Counts only;
   *  the servers' say why there is none: nobody live, another protocol
   *  version, gates shut, or simply full. */
  private note(waiting: boolean, held: number, servers: readonly GameServerAnnouncement[]): void {
    if (waiting === this.waiting) return;
    this.waiting = waiting;
    if (!waiting) return this.deps.log.info('line.moving', { held });
    this.deps.log.info('line.waiting', {
      held,
      servers: servers.length,
      sameProtocol: servers.filter((s) => s.pv === PROTOCOL_VERSION).length,
      open: servers.filter((s) => s.open).length,
    });
  }

  /** One ask for one frozen match. Never rejects. */
  private async ask(claimed: Claimed): Promise<void> {
    const { former, port, log } = this.deps;
    const { source, ref, match, member } = claimed;
    // How far it got: what a failure below left undone.
    let formed: string | undefined;
    try {
      const result = await former.form(match.request, match.ids);
      formed = result.ok ? 'seats' : result.reason;
      if (wantsRoom(result)) {
        // Nothing was created anywhere: the match keeps its place in line.
        await source.release(ref);
        return;
      }
      await source.settle(ref, match, result);
      await port.remove(member);
    } catch (err) {
      // Neither released nor settled: the match's own deadline fails it.
      log.warn('line.askError', { ...match.ids, affected: match.tickets.length, formed, message: errorText(err) });
    }
    // A room may have opened behind this one, or the next in line is waiting.
    this.kick();
  }

  private track(work: Promise<void>): void {
    this.work.add(work);
    void work.finally(() => this.work.delete(work));
  }
}
