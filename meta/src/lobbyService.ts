// THE PRIVATE LOBBIES (Story 13.3, AC 6 / AC 9) — the thin adapter over the
// pure policy in lobby.ts, as LobbyRoom was on the game server: nothing here
// decides WHEN a lobby starts. It keeps each lobby in Redis (through
// lobbyPort), runs the once-only start, and forms the match.
//
// EVERY COPY RUNS THIS; ANY COPY CAN DO ANY PART OF IT.
//
//   an action      (join, ready, seed, bot fill, start, leave) READS the lobby,
//                  rebuilds the policy from it, asks the policy, and WRITES the
//                  new lobby back only if nobody else wrote in between — else
//                  it does the same again from the new lobby (lobbyPort.ts).
//                  Then a nudge on the lobbies' channel, so whichever copies
//                  hold the members' streams push the new state.
//   the step       on a 1 Hz ticker in every copy and AT THE MOMENT THE NEXT
//                  COUNTDOWN ENDS (every copy sets a timer for it) — but only
//                  the copy that takes the LOCK steps:
//                    1. the captains nobody has seen for the grace leave their
//                       lobbies, exactly as if they had pressed LEAVE;
//                    2. the started lobbies whose forming copy died (deadline)
//                       are failed and ended;
//                    3. each lobby whose countdown has ended is asked of the
//                       policy once more and STARTED: `open` → `started` is a
//                       compare-and-set, so it happens once however many
//                       copies try, lock or no lock.
//   forming        OUTSIDE the lock (it waits on a game server). A started
//                  lobby carries a deadline in Redis; the forming copy writes
//                  each captain's outcome (`seat` / `failed`) and nudges. A
//                  copy that dies in between strands nobody: at the deadline
//                  the next step, on any copy, writes `failed` — never "back to
//                  open", because a match that timed out may yet exist on the
//                  game server.
//
// WHAT A LOBBY DOES AFTER ITS MATCH FORMS is the old room's: it lingers
// CONFIG.lobby.startedLingerMs holding its code (a late join is told the match
// started), then it is gone. A form that failed ends the lobby at once.

import { randomBytes, randomInt } from 'node:crypto';
import {
  CONFIG,
  LOBBY_REFUSAL,
  type HostCaptain,
  type LobbyEnterResponse,
  type LobbyMember,
  type LobbyRefusal,
  type LobbyStateEvent,
} from '@salvo/shared';
import { LobbyPolicy, cleanSeedText, mintCode, normalizeCode } from './lobby.js';
import {
  LOBBY_KEYS,
  type LobbyPort,
  type LobbyRecord,
  type LobbySeatRecord,
  type StoredLobby,
} from './lobbyPort.js';
import { seedResolver, type SeedResolver } from './lobbySeed.js';
import type { LogFields } from './log.js';
import type { Former } from './play.js';
import { withLock, type PushPort } from './pushPort.js';
import type { TicketOutcome } from './queuePort.js';
import { QUEUE_TIMING } from './queueService.js';

/**
 * THE LOBBIES' TRANSPORT CLOCKS, in ms. Plumbing, not gameplay: the countdown,
 * the linger, the code's length and the seat cap are CONFIG's, never these.
 * Presence, the lock and the forming deadline are the queue's own figures —
 * one grace for a waiting captain, whichever door they wait at.
 */
export const LOBBY_TIMING = {
  tickMs: QUEUE_TIMING.tickMs,
  presenceGraceMs: QUEUE_TIMING.presenceGraceMs,
  lockTtlMs: QUEUE_TIMING.lockTtlMs,
  formDeadlineMs: QUEUE_TIMING.formDeadlineMs,
  markTtlMs: QUEUE_TIMING.markTtlMs,
  outcomeTtlMs: QUEUE_TIMING.outcomeTtlMs,
  kickRetryMs: QUEUE_TIMING.kickRetryMs,
  deadlinePadMs: QUEUE_TIMING.deadlinePadMs,
  /**
   * THE CRASH BACKSTOP: how long a lobby, its code and its tickets live with
   * no stream vouching for them and nothing written. Every open stream pushes
   * it out once a second, and the presence grace empties a lobby long before
   * this — it only ever fires when everything that could end a lobby properly
   * is gone.
   */
  recordTtlMs: 5 * 60_000,
} as const;

export type LobbyTiming = { readonly [K in keyof typeof LOBBY_TIMING]: number };

/** How many times an action is redone when another copy wrote first. A lobby
 *  holds at most the seat cap, so a rush on one lobby settles well inside this. */
const WRITE_ATTEMPTS = CONFIG.map.playerCap * 2 + 8;
/** A fresh code that is already taken is drawn again this many times. */
const CODE_ATTEMPTS = 16;

export interface LobbyLog {
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
}

export interface LobbyDeps {
  store: LobbyPort;
  push: PushPort;
  former: Former;
  log: LobbyLog;
  /** Test seams: the clocks, the code's [0, 1) source, the seed resolver. */
  timing?: Partial<LobbyTiming>;
  rng?: () => number;
  resolveSeed?: SeedResolver;
}

export type LobbyJoinResult = ({ ok: true } & LobbyEnterResponse) | { ok: false; refusal: LobbyRefusal };

/** `gone` = the ticket names no captain aboard anything; otherwise whether the
 *  lobby took the action. */
export type LobbyActionResult = 'gone' | boolean;

/** A [0, 1) source backed by node:crypto — a join code must not be guessable
 *  from another lobby's code. */
function cryptoRng(): number {
  return randomInt(0x1000000) / 0x1000000;
}

/** A short public id (a lobby's, a member's). */
function newId(): string {
  return randomBytes(9).toString('base64url');
}

/** 192 random bits: the ticket is the captain's whole identity here. */
function newTicket(): string {
  return randomBytes(24).toString('base64url');
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : 'unknown';
}

/** Why a captain cannot board this lobby, in the old resolve route's order;
 *  null = they can. Pure. */
export function joinRefusal(lobby: StoredLobby | null): LobbyRefusal | null {
  if (lobby === null) return LOBBY_REFUSAL.none;
  if (lobby.record.phase !== 'open') return LOBBY_REFUSAL.started;
  if (lobby.record.seats.length >= CONFIG.map.playerCap) return LOBBY_REFUSAL.full;
  return null;
}

/** The lobby as member `you` is shown it. Pure; no ticket ever leaves here. */
export function lobbyState(record: LobbyRecord, you: string): LobbyStateEvent {
  const players: LobbyMember[] = record.policy.captains.map((c) => ({ id: c.id, name: c.name, ready: c.ready, slot: c.slot }));
  return {
    code: record.code,
    you,
    hostId: record.policy.hostId,
    seedText: record.seedText,
    botFill: record.policy.botFill,
    countdownEndT: record.policy.countdownEndT,
    forced: record.policy.forced,
    phase: record.phase,
    players,
  };
}

/** One member's action, decided over the rebuilt policy. Returns false when
 *  the lobby ignores it, else whatever else of the record changes. */
type Decide = (ctx: { record: LobbyRecord; policy: LobbyPolicy; id: string; nowMs: number }) => false | Partial<LobbyRecord>;

interface Boarded {
  nowMs: number;
  lobby: StoredLobby;
  seat: LobbySeatRecord;
}

interface StepResult {
  changed: boolean;
  /** Lobbies this step started; each is formed outside the lock. */
  started: LobbyRecord[];
}

interface StartAttempt {
  changed: boolean;
  record?: LobbyRecord;
}

export class LobbyService {
  private readonly timing: LobbyTiming;
  private readonly rng: () => number;
  private readonly resolveSeed: SeedResolver;
  private ticker: ReturnType<typeof setInterval> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  /** The step set for the moment the next countdown ends (see `arm`). */
  private deadline: ReturnType<typeof setTimeout> | undefined;
  /** Steps and forms in flight, so `idle()` (shutdown, the tests) can wait
   *  them out. */
  private readonly work = new Set<Promise<void>>();
  /** False after a tick that failed (Redis was away): the next step does not
   *  drop anybody, so the copies holding streams get one tick to vouch for
   *  their captains again before "not seen lately" is believed. */
  private sawRedis = true;

  constructor(private readonly deps: LobbyDeps) {
    this.timing = { ...LOBBY_TIMING, ...deps.timing };
    this.rng = deps.rng ?? cryptoRng;
    this.resolveSeed = deps.resolveSeed ?? seedResolver();
  }

  start(): void {
    this.deps.log.info('lobby.start', { cap: CONFIG.map.playerCap, countdownMs: CONFIG.lobby.countdownMs });
    this.ticker ??= setInterval(() => this.kick(), this.timing.tickMs);
  }

  async stop(): Promise<void> {
    clearInterval(this.ticker);
    clearTimeout(this.retry);
    clearTimeout(this.deadline);
    this.ticker = undefined;
    this.retry = undefined;
    this.deadline = undefined;
    await this.idle();
  }

  /** Resolves once no step or form this copy started is still in flight. */
  async idle(): Promise<void> {
    while (this.work.size > 0) await Promise.allSettled([...this.work]);
  }

  // --- the doors ----------------------------------------------------------------

  /** A new lobby, its creator aboard as host (already sanitized). */
  async create(captain: HostCaptain): Promise<LobbyEnterResponse> {
    const { store, log } = this.deps;
    const lobbyId = newId();
    const you = newId();
    const ticket = newTicket();
    const named: HostCaptain = { ...captain, name: captain.name ?? 'CAPTAIN-1' };
    const policy = new LobbyPolicy();
    policy.onJoin(you, named.name ?? '');
    const taken = new Set<string>();
    for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
      const code = mintCode(this.rng, taken);
      const record: LobbyRecord = {
        id: lobbyId, code, phase: 'open', seedText: '', joins: 1,
        policy: policy.snapshot(),
        seats: [{ id: you, ticket, captain: named }],
      };
      if (await store.create({ record, ticket, ttlMs: this.timing.recordTtlMs })) {
        log.info('lobby.create', { lobbyId });
        return { ticket, you };
      }
      taken.add(code);
    }
    throw new Error('no free lobby code');
  }

  /** Board the lobby holding `rawCode`, or the reason not. */
  async join(rawCode: unknown, captain: HostCaptain): Promise<LobbyJoinResult> {
    const { store, log } = this.deps;
    const code = normalizeCode(rawCode);
    if (code === null) return { ok: false, refusal: LOBBY_REFUSAL.none };
    const you = newId();
    const ticket = newTicket();
    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const { lobby } = await store.readByCode(code);
      const refusal = joinRefusal(lobby);
      if (lobby === null || refusal !== null) return { ok: false, refusal: refusal ?? LOBBY_REFUSAL.none };
      const { record } = lobby;
      const joins = record.joins + 1;
      // The blank-callsign fallback is resolved HERE and carried to the arena,
      // so the name on the lobby's roster is the name aboard.
      const named: HostCaptain = { ...captain, name: captain.name ?? `CAPTAIN-${joins}` };
      const policy = LobbyPolicy.restore(record.policy);
      policy.onJoin(you, named.name ?? '');
      const next: LobbyRecord = {
        ...record, joins, policy: policy.snapshot(),
        seats: [...record.seats, { id: you, ticket, captain: named }],
      };
      const wrote = await store.write({ lobbyId: record.id, expectV: lobby.v, record: next, ttlMs: this.timing.recordTtlMs, add: [ticket] });
      if (wrote !== 'ok') continue;
      log.info('lobby.join', { lobbyId: record.id, aboard: next.seats.length });
      await this.changed();
      return { ok: true, ticket, you };
    }
    throw new Error('the lobby kept changing under the join');
  }

  /** Any captain: their ready mark. */
  ready(ticket: string, ready: boolean): Promise<LobbyActionResult> {
    return this.act(ticket, ({ policy, id, nowMs }) => {
      policy.onReady(id, ready, nowMs);
      return {};
    });
  }

  /**
   * Host only: the seed text, stored and shown to everyone at once. It is NOT
   * resolved here — resolving is a full map generation per candidate and
   * happens exactly once, at form time. Blank clears the seed.
   */
  seed(ticket: string, raw: unknown): Promise<LobbyActionResult> {
    return this.act(ticket, ({ policy, id }) => {
      const text = cleanSeedText(raw);
      return id === policy.hostId && text !== null ? { seedText: text } : false;
    });
  }

  /** Host only: fill the empty seats with bots. */
  botFill(ticket: string, on: boolean): Promise<LobbyActionResult> {
    return this.act(ticket, ({ policy, id, nowMs }) => {
      if (id !== policy.hostId) return false;
      policy.onBotFill(id, on, nowMs);
      return {};
    });
  }

  /** Host only, and only while a start is legal: ARM the forced countdown.
   *  The step starts the lobby when it ends. */
  startNow(ticket: string): Promise<LobbyActionResult> {
    return this.act(ticket, ({ policy, id, nowMs }) => (policy.forceStart(id, nowMs) ? {} : false));
  }

  /** Take a captain out of their lobby. False when they were not aboard an
   *  open one (a started lobby's captains are already frozen for the match). */
  leave(ticket: string): Promise<boolean> {
    return this.depart(ticket, undefined);
  }

  /** THE LIVE COUNTS SEAM (AC 11): how many captains are aboard open lobbies. */
  aboard(): Promise<number> {
    return this.deps.store.aboard();
  }

  // --- one member's action --------------------------------------------------------

  /** Where a ticket's captain is right now: aboard an open lobby (with the
   *  lobby as it stands), frozen for a forming match, or nowhere. */
  private async locate(ticket: string): Promise<Boarded | 'forming' | 'gone'> {
    const read = await this.deps.store.readByTicket(ticket);
    if (read.mark.kind === 'forming') return 'forming';
    if (read.mark.kind !== 'aboard' || read.lobby === null) return 'gone';
    const seat = read.lobby.record.seats.find((s) => s.ticket === ticket);
    return seat === undefined ? 'gone' : { nowMs: read.nowMs, lobby: read.lobby, seat };
  }

  private async act(ticket: string, decide: Decide): Promise<LobbyActionResult> {
    const { store } = this.deps;
    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const at = await this.locate(ticket);
      if (at === 'gone') return 'gone';
      if (at === 'forming' || at.lobby.record.phase !== 'open') return false;
      const { record, v } = at.lobby;
      const policy = LobbyPolicy.restore(record.policy);
      const patch = decide({ record, policy, id: at.seat.id, nowMs: at.nowMs });
      if (patch === false) return false;
      const next: LobbyRecord = { ...record, ...patch, policy: policy.snapshot() };
      if (JSON.stringify(next) === JSON.stringify(record)) return true; // taken; nothing to write
      const wrote = await store.write({ lobbyId: record.id, expectV: v, record: next, ttlMs: this.timing.recordTtlMs });
      if (wrote !== 'ok') continue;
      await this.changed();
      return true;
    }
    throw new Error('the lobby kept changing under the action');
  }

  /**
   * A captain leaves — by their own LEAVE, or (with `absentMs`) because no
   * stream has vouched for them for the grace. The host passes on and the
   * count is re-decided by the policy, exactly as the old room's onLeave; the
   * last captain out ends the lobby and releases its code.
   */
  private async depart(ticket: string, absentMs: number | undefined): Promise<boolean> {
    const { store, log } = this.deps;
    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const at = await this.locate(ticket);
      if (typeof at === 'string') {
        await store.forget(ticket);
        return false;
      }
      const { record, v } = at.lobby;
      const policy = LobbyPolicy.restore(record.policy);
      policy.onLeave(at.seat.id, at.nowMs);
      const seats = record.seats.filter((s) => s.ticket !== ticket);
      const next: LobbyRecord | null = seats.length === 0 ? null : { ...record, policy: policy.snapshot(), seats };
      const wrote = await store.write({
        lobbyId: record.id, expectV: v, record: next, ttlMs: this.timing.recordTtlMs,
        remove: [ticket], onlyIfAbsentMs: absentMs,
      });
      if (wrote === 'present') return false; // they came back while the drop was being decided
      if (wrote !== 'ok') continue;
      log.info(absentMs === undefined ? 'lobby.leave' : 'lobby.dropped', { lobbyId: record.id, aboard: seats.length });
      if (next === null) log.info('lobby.end', { lobbyId: record.id, phase: record.phase });
      await this.changed();
      return true;
    }
    return false;
  }

  /** Something a member would see moved: tell every copy, and make sure this
   *  one is set for the countdown the change may have started. */
  private async changed(): Promise<void> {
    await this.nudge();
    this.track(this.arm().catch(() => undefined));
  }

  // --- the step -------------------------------------------------------------------

  /** Try a step now; never throws. Called by the ticker and the deadline timer. */
  kick(): void {
    this.track(this.tick());
  }

  private async tick(): Promise<void> {
    try {
      const stepped = await this.step();
      this.sawRedis = true;
      if (!stepped) this.retrySoon();
      await this.arm();
    } catch (err) {
      // One line per outage, not one per tick.
      if (this.sawRedis) this.deps.log.warn('lobby.step', { state: 'failed', message: messageOf(err) });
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
   * STEP AGAIN THE MOMENT THE NEXT COUNTDOWN ENDS, so a lobby starts when its
   * countdown reaches zero rather than at the next tick after it. Every copy
   * sets the timer; whichever takes the lock starts the lobby.
   */
  private async arm(): Promise<void> {
    if (this.ticker === undefined) return; // not started, or stopping
    const { nowMs, nextDueAt } = await this.deps.store.due();
    if (this.ticker === undefined) return; // stopped while the read was out
    clearTimeout(this.deadline);
    this.deadline = undefined;
    if (nextDueAt === null) return;
    this.deadline = setTimeout(() => {
      this.deadline = undefined;
      this.kick();
    }, Math.max(0, nextDueAt - nowMs) + this.timing.deadlinePadMs);
  }

  /**
   * ONE STEP, if this copy can take the lock. False = another copy is stepping
   * right now. Forming is started here and NOT awaited (see the header).
   */
  async step(): Promise<boolean> {
    const result = await withLock(this.deps.push, LOBBY_KEYS.lock, this.timing.lockTtlMs, () => this.lockedStep());
    if (!result.held) return false;
    if (result.value.changed) await this.nudge();
    for (const record of result.value.started) this.track(this.form(record));
    return true;
  }

  private async lockedStep(): Promise<StepResult> {
    const { store, log } = this.deps;
    if (this.sawRedis) {
      for (const ticket of await store.absent(this.timing.presenceGraceMs)) await this.depart(ticket, this.timing.presenceGraceMs);
    }
    const abandoned = await store.failAbandoned(this.timing.outcomeTtlMs);
    if (abandoned.length > 0) log.warn('lobby.formAbandoned', { affected: abandoned.length });
    const result: StepResult = { changed: abandoned.length > 0, started: [] };
    for (const lobbyId of (await store.due()).due) {
      const attempt = await this.tryStart(lobbyId);
      result.changed ||= attempt.changed;
      if (attempt.record !== undefined) result.started.push(attempt.record);
    }
    return result;
  }

  /**
   * A lobby whose countdown has ended: ask the policy once more (it re-checks
   * the count's own rule at fire time) and, on `form`, START it — `open` →
   * `started` and its captains frozen, in one compare-and-set.
   */
  private async tryStart(lobbyId: string): Promise<StartAttempt> {
    const { store } = this.deps;
    for (let attempt = 0; attempt < 3; attempt++) {
      const { nowMs, lobby } = await store.readById(lobbyId);
      if (lobby === null || lobby.record.phase !== 'open') return { changed: false };
      const policy = LobbyPolicy.restore(lobby.record.policy);
      const verdict = policy.evaluate(nowMs);
      if (verdict === 'counting') return { changed: false };
      const base = { lobbyId, expectV: lobby.v };
      if (verdict === 'idle') {
        // The count's rule no longer holds: write that down (and out of the index).
        const record: LobbyRecord = { ...lobby.record, policy: policy.snapshot() };
        if ((await store.write({ ...base, record, ttlMs: this.timing.recordTtlMs })) === 'ok') return { changed: true };
        continue;
      }
      policy.countdownEndT = 0;
      policy.forced = false;
      const record: LobbyRecord = { ...lobby.record, phase: 'started', policy: policy.snapshot() };
      const started = await store.start({ ...base, record, formDeadlineMs: this.timing.formDeadlineMs, markTtlMs: this.timing.markTtlMs });
      if (started) return { changed: true, record };
    }
    return { changed: false };
  }

  private track(work: Promise<void>): void {
    this.work.add(work);
    void work.finally(() => this.work.delete(work));
  }

  // --- forming ------------------------------------------------------------------

  /** The host's text resolved ONCE; any throw falls back to no seed (a random
   *  map): a lobby that has started must still form rather than wedge. */
  private seedOf(record: LobbyRecord): number | undefined {
    try {
      return this.resolveSeed(record.seedText) ?? undefined;
    } catch (err) {
      this.deps.log.warn('lobby.seedFailed', { lobbyId: record.id, message: messageOf(err) });
      return undefined;
    }
  }

  /**
   * Form the match for one started lobby and write every captain's outcome.
   * The arena is asked for exactly what the old room asked: the captains in
   * join order, a PRIVATE match, the host's bot fill, and the resolved seed
   * when there is one. Never rejects.
   */
  private async form(record: LobbyRecord): Promise<void> {
    const { former, store, log } = this.deps;
    try {
      const askedAt = Date.now();
      const mapSeed = this.seedOf(record);
      const bySeat = new Map(record.seats.map((s) => [s.id, s]));
      const seated = record.policy.captains.map((c) => bySeat.get(c.id)).filter((s): s is LobbySeatRecord => s !== undefined);
      const result = await former.form({
        mode: 'private',
        botFill: record.policy.botFill,
        mapSeed,
        captains: seated.map((s) => s.captain),
      });
      const outcomes = seated.map((s, i) => {
        const seat = result.ok ? result.seats[i] : null;
        const outcome: TicketOutcome = seat === null || seat === undefined ? { k: 'failed' } : { k: 'seat', seat };
        return { ticket: s.ticket, outcome };
      });
      const settled = await store.settle({
        lobbyId: record.id,
        outcomes,
        outcomeTtlMs: this.timing.outcomeTtlMs,
        lingerMs: result.ok ? CONFIG.lobby.startedLingerMs : 0,
      });
      await this.nudge();
      const seatedCount = outcomes.filter((o) => o.outcome.k === 'seat').length;
      log.info('lobby.form', {
        lobbyId: record.id,
        captains: seated.length,
        seated: seatedCount,
        failed: seated.length - seatedCount,
        // Outcomes that arrived after the lobby's deadline had already failed it.
        late: seated.length - settled.length,
        botFill: record.policy.botFill,
        seeded: mapSeed !== undefined,
        // From the start to the seats: the seed's resolution and the game
        // server's answer.
        formMs: Date.now() - askedAt,
      });
    } catch (err) {
      // The outcomes were not written: the lobby's deadline fails its captains.
      log.warn('lobby.formError', { lobbyId: record.id, affected: record.seats.length, message: messageOf(err) });
    }
  }

  /** Tell every copy a lobby changed. A lost nudge costs at most one tick:
   *  every copy re-reads its streams' tickets once a second regardless. */
  private async nudge(): Promise<void> {
    try {
      await this.deps.push.publish(LOBBY_KEYS.channel, '1');
    } catch (err) {
      this.deps.log.warn('lobby.nudge', { state: 'failed', message: messageOf(err) });
    }
  }
}
