// THE STANDARD QUEUE (Story 13.3, AC 6 / AC 8) — the thin adapter over the pure
// policy in queue.ts, as StandardQueueRoom was on the game server: nothing here
// decides WHEN a match forms. It owns the pool (in Redis, through queuePort),
// the once-only step, and the match forming.
//
// EVERY COPY RUNS THIS; ANY COPY CAN DO ANY PART OF IT.
//
//   join / leave   one atomic write, then a nudge on the queue's channel so
//                  whichever copy holds a captain's stream pushes the new count.
//   the step       on a 1 Hz ticker in every copy, at once after a join or a
//                  leave, and AT THE DEADLINE ITSELF (every copy sets a timer
//                  for the moment the hold ends, so the match forms when the
//                  countdown reaches zero, not at the next tick after it) —
//                  but only the copy that takes the LOCK steps:
//                    1. drop the captains nobody has seen for the grace;
//                    2. fail the batches whose forming copy died (deadline);
//                    3. read the pool, ask queueStep, and write its decision.
//                       With bot fill on, a hold that ran out over fewer
//                       captains than the cap is written in TWO steps: first
//                       the pool is marked FINALIZING (the cohort is being
//                       padded; nobody is taken, a leave is still a plain
//                       leave), and the step that follows at once takes
//                       whoever is still there.
//                  Step 3's write is compare-and-set AND takes the forming
//                  captains out of the pool in the same atomic step, so even a
//                  copy that lost the lock mid-step cannot put a captain in two
//                  matches: the second writer finds the pool moved and writes
//                  nothing.
//   a ready match  the captains step 3 takes are a BATCH: a ready match, HELD
//                  and in the line (line.ts) from the same atomic step. The
//                  line asks a game server for it when one has room, and this
//                  file answers the line's questions about a batch — `freeze`
//                  (held → asking, with a deadline), `waiting` and `release`
//                  (no room: held, and marked waiting) and `settle` (the
//                  captains' outcomes).
//                  A copy that dies while a batch is being asked for strands
//                  nobody: at the deadline the next step, on any copy, writes
//                  `failed` — never "back to the pool" and never "held again",
//                  because a match that timed out may yet exist on the game
//                  server (formMatch.ts never retries a timeout for the same
//                  reason).
//   Solo vs AI     is a ready match of ONE (epic-13 amendment 15): `solo` puts
//                  it straight into a batch and the line, skipping the pool,
//                  and the captain waits on the same ticket, stream and leave.
//
// A CAPTAIN CAN LEAVE UNTIL THE GAME STARTS (epic-13 amendment 39 i and j): a
// leave is never refused. Out of a match that is found or waiting for a server
// — by the X, or by having no stream open through the grace — the leaver is out
// and the rest of the cohort is back in the pool, in one atomic step
// (queuePort.ts), to be matched again under the ordinary rules. Out of a match
// a game server is being asked for, the leaver is out, gets no seat, and the
// match goes ahead for the rest; a closed stream drops nobody there. What a
// captain is shown at each point is queueStreams.ts's; every state it shows is
// read from Redis, so any copy can show it.

import { randomBytes, randomUUID } from 'node:crypto';
import { LINK_TIMING, isBotDifficulty, isLinkId, type BotDifficulty, type HostCaptain } from '@salvo/shared';
import type { FormRequest, FormResult, StartIds } from './formMatch.js';
import type { FrozenMatch, LineSource } from './line.js';
import { errorText, type LogFields } from './log.js';
import { captainFrom } from './play.js';
import { withLock, type PushPort } from './pushPort.js';
import { defaultQueueConfig, queueStep, type QueueConfig, type QueueDecision } from './queue.js';
import type { QueueFillSettings } from './queueFill.js';
import {
  QUEUE_KEYS,
  type BatchMember,
  type BatchMode,
  type LeaveResult,
  type QueueChange,
  type QueuePort,
  type QueueSnapshot,
  type SeatVia,
  type TicketOutcome,
} from './queuePort.js';

/**
 * THE QUEUE'S TRANSPORT CLOCKS, in ms. Plumbing, not gameplay: the queue's hold,
 * its arm minimum and its cap are CONFIG's and queueFill.ts's, never these.
 */
export const QUEUE_TIMING = {
  /** How often every copy tries a step and pushes the countdown — the old
   *  queue room's own 1 Hz, which is also the resolution the countdown is
   *  rendered at. */
  tickMs: 1000,
  /**
   * PRESENCE GRACE: how long a pooled captain stays with NO stream open for
   * them on any copy. Longer than a browser's whole reconnect (the client
   * gives up after 6 s of trying — client/src/net/queue.ts), so a dropped
   * connection or a copy restart reconnects into the same place in the pool;
   * far shorter than the queue's hold (60 s), so a closed tab does not ride
   * the timer into a match. A ticket that never opens a stream goes the same
   * way.
   */
  presenceGraceMs: 10_000,
  /** The step's lock. A step is a handful of Redis round trips; this is safely
   *  longer, and a copy that dies holding it frees it this soon. */
  lockTtlMs: 5000,
  /** A batch must have its outcomes this soon after an ask for it begins: the
   *  link's own bounded wait for the seats, and as long again for slack. */
  formDeadlineMs: LINK_TIMING.hostTimeoutMs * 2,
  /** How long a `forming` mark may live: past the deadline, so the deadline's
   *  `failed` — not a silent expiry — is what a captain hears. */
  markTtlMs: LINK_TIMING.hostTimeoutMs * 2 + 10_000,
  /** How long an outcome waits under its ticket for a stream that is late or
   *  reconnecting: a seat's own life (Colyseus holds an unclaimed seat 15 s). */
  outcomeTtlMs: 15_000,
  /** A step that found the lock taken right after a join or a leave tries once
   *  more this soon, rather than waiting out the tick. */
  kickRetryMs: 150,
  /** The deadline timer fires this long AFTER the hold ends by this copy's own
   *  count: the hold is measured on Redis's clock, and a step that lands a hair
   *  early would find nothing to form. */
  deadlinePadMs: 5,
} as const;

export type QueueTiming = { readonly [K in keyof typeof QUEUE_TIMING]: number };

/** The queue as the home screen's live counts need it (today's listing block):
 *  the count, the policy's two bounds, and the deadline as an absolute time. */
export interface QueueLiveCounts {
  pooled: number;
  min: number;
  cap: number;
  /** Epoch ms the pool forms at (Redis's clock); null while there is no
   *  countdown that can fire. */
  deadlineAt: number | null;
}

export interface QueueLog {
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
}

export interface QueueDeps {
  store: QueuePort;
  push: PushPort;
  /** The parsed HC_QUEUE_BOT_FILL (queueFill.ts). The same on every copy. */
  fill: QueueFillSettings;
  log: QueueLog;
  /** A match just became ready and is in line: step the line now (line.ts). */
  onReady?: () => void;
  /** Test seam; the defaults are QUEUE_TIMING. */
  timing?: Partial<QueueTiming>;
}

interface StepResult {
  /** Something a waiting captain would see moved. */
  changed: boolean;
  /** A batch was taken: a match is ready and in line. */
  ready: boolean;
  /** The pool was marked FINALIZING: step again at once to take it. */
  again?: boolean;
}

/** The live counts, from the pool as it stands. Pure. A deadline that cannot
 *  fire is not published: below the arm minimum there is none (epic-6
 *  amendment 4), exactly as the old queue room's listing had it. */
export function queueLiveCounts(snapshot: QueueSnapshot, cfg: QueueConfig): QueueLiveCounts {
  const startsInMs = queueStep(snapshot, cfg).startsInMs;
  const counting = startsInMs !== null && snapshot.pooled >= cfg.minHumans;
  return {
    pooled: snapshot.pooled,
    min: cfg.minHumans,
    cap: cfg.cap,
    deadlineAt: counting ? snapshot.nowMs + startsInMs : null,
  };
}

/** Stored JSON back as a bag; anything unreadable is an empty one. */
function bagOf(json: string): Record<string, unknown> {
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    v = undefined;
  }
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
}

/** A captain back out of the pool's JSON — through the door's own sanitizers
 *  again, so nothing unreadable can reach the link. */
function captainOf(json: string): HostCaptain {
  return captainFrom(bagOf(json));
}

/** A Solo vs AI's bot difficulty (epic-13 amendment 59): the tier its join
 *  carried, kept beside the captain in the stored JSON — checked again on the
 *  way out. Never read for any other mode; nothing when there is none (the
 *  host request's default applies). */
function soloDifficulty(mode: BatchMode, members: BatchMember[]): Pick<FormRequest, 'botDifficulty'> {
  if (mode !== 'soloVsAi' || members.length === 0) return {};
  const tier = bagOf(members[0].captain).difficulty;
  return isBotDifficulty(tier) ? { botDifficulty: tier } : {};
}

/** A ready match's ids for the log: its batch, and — for a queue match — the
 *  joins in it, kept beside each captain in the stored JSON. (A Solo vs AI's
 *  join already logged its batch.) */
function startIds(batchId: string, mode: BatchMode, members: BatchMember[]): StartIds {
  if (mode === 'soloVsAi') return { batchId };
  return { batchId, joinIds: members.map((m) => bagOf(m.captain).joinId).filter(isLinkId) };
}

export class QueueService implements LineSource {
  readonly cfg: QueueConfig;
  private readonly timing: QueueTiming;
  private ticker: ReturnType<typeof setInterval> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  /** The step set for the moment the hold ends (see `armDeadline`). */
  private deadline: ReturnType<typeof setTimeout> | undefined;
  /** Steps and forms in flight, so `idle()` (shutdown, the tests) can wait
   *  them out. */
  private readonly work = new Set<Promise<void>>();
  /** False after a tick that failed (Redis was away): the next step does not
   *  drop anybody, so the copies holding streams get one tick to vouch for
   *  their captains again before "not seen lately" is believed. */
  private sawRedis = true;

  constructor(private readonly deps: QueueDeps) {
    this.cfg = defaultQueueConfig(deps.fill.armMinimum, deps.fill.queueTimerMs);
    this.timing = { ...QUEUE_TIMING, ...deps.timing };
  }

  start(): void {
    const { log } = this.deps;
    log.info('queue.start', {
      minHumans: this.cfg.minHumans,
      cap: this.cfg.cap,
      botFill: this.deps.fill.botFill,
      queueTimerMs: this.cfg.queueTimerMs,
    });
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

  /** Pool a captain (already sanitized). Returns their ticket. */
  async join(captain: HostCaptain): Promise<string> {
    // 192 random bits: the ticket is the captain's whole identity here.
    const ticket = randomBytes(24).toString('base64url');
    // The join's own id, for the log: never the ticket, nor made from it. It
    // rides the stored captain JSON to the match they are taken into.
    const joinId = randomBytes(6).toString('base64url');
    await this.deps.store.join(ticket, JSON.stringify({ ...captain, joinId }));
    this.deps.log.info('queue.join', { joinId });
    await this.nudge();
    this.kick();
    return ticket;
  }

  /**
   * SOLO VS AI: a ready match of one (already sanitized). Returns the ticket
   * the captain waits on — the queue's own stream and leave. When a server has
   * room the seat is under the ticket before the stream is even open. A bot
   * difficulty rides the stored captain JSON (`freeze` reads it back out).
   */
  async solo(captain: HostCaptain, difficulty?: BotDifficulty): Promise<string> {
    const ticket = randomBytes(24).toString('base64url');
    const stored = difficulty === undefined ? captain : { ...captain, difficulty };
    const batchId = randomUUID();
    await this.deps.store.ready({ ticket, captainJson: JSON.stringify(stored), batchId });
    this.deps.log.info('queue.solo', { batchId });
    this.deps.onReady?.();
    return ticket;
  }

  /** Take a captain out of the pool, or out of their ready match (held: it
   *  ends and a cohort's other captains go back to the pool; being asked for:
   *  it goes ahead without them). `gone` = there was nothing to leave. */
  async leave(ticket: string): Promise<LeaveResult> {
    const result = await this.deps.store.leave(ticket);
    if (result !== 'left') return result;
    this.deps.log.info('queue.leave', {});
    await this.nudge();
    this.kick();
    return result;
  }

  /** THE LIVE COUNTS SEAM (AC 11): what `/liveness` reads the queue through. */
  async liveCounts(): Promise<QueueLiveCounts> {
    const { snapshot } = await this.deps.store.attend([]);
    return queueLiveCounts(snapshot, this.cfg);
  }

  /** Try a step now; never throws. Called by the ticker and after every join
   *  and leave. */
  kick(): void {
    this.track(this.tick());
  }

  private async tick(): Promise<void> {
    try {
      const stepped = await this.step();
      this.sawRedis = true;
      if (!stepped) this.retrySoon();
      await this.armDeadline();
    } catch (err) {
      // One line per outage, not one per tick.
      if (this.sawRedis) this.deps.log.warn('queue.step', { state: 'failed', message: errorText(err) });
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
   * STEP AGAIN THE MOMENT THE HOLD ENDS. The ticker alone would notice an
   * expired hold up to a whole tick late — a countdown that reads zero and then
   * sits. Every tick, on every copy (lock or no lock), re-reads how long the
   * pool has left and sets one timer for that moment; whichever copy's timer
   * takes the lock forms the match. A hold that changes (the pool emptied, a
   * match formed) simply moves or clears the timer at the next tick.
   */
  private async armDeadline(): Promise<void> {
    if (this.ticker === undefined) return; // not started, or stopping
    const { snapshot } = await this.deps.store.attend([]);
    if (this.ticker === undefined) return; // stopped while the read was out
    const startsInMs = queueStep(snapshot, this.cfg).startsInMs;
    clearTimeout(this.deadline);
    this.deadline = undefined;
    if (startsInMs === null || startsInMs <= 0 || snapshot.pooled < this.cfg.minHumans) return;
    this.deadline = setTimeout(() => {
      this.deadline = undefined;
      this.kick();
    }, startsInMs + this.timing.deadlinePadMs);
  }

  /**
   * ONE STEP, if this copy can take the lock. False = another copy is stepping
   * right now. Forming is started here and NOT awaited (see the header).
   */
  async step(): Promise<boolean> {
    const { push } = this.deps;
    const result = await withLock(push, QUEUE_KEYS.lock, this.timing.lockTtlMs, () => this.lockedStep());
    if (!result.held) return false;
    if (result.value.changed) await this.nudge();
    if (result.value.ready) this.deps.onReady?.();
    if (result.value.again === true) this.kick();
    return true;
  }

  private async lockedStep(): Promise<StepResult> {
    const { store, log } = this.deps;
    const dropped = this.sawRedis ? await store.dropAbsent(this.timing.presenceGraceMs) : [];
    if (dropped.length > 0) log.info('queue.dropped', { captains: dropped.length });
    const abandoned = await store.failAbandoned(this.timing.outcomeTtlMs);
    for (const { id, captains } of abandoned) {
      log.warn('queue.formAbandoned', { batchId: id, affected: captains, limitMs: this.timing.formDeadlineMs });
    }
    const decided = await this.decide();
    return { ...decided, changed: decided.changed || dropped.length > 0 || abandoned.length > 0 };
  }

  /** Read the pool, ask the policy, write its decision. Re-reads when the pool
   *  moved under the write (a join or a leave landed in between). */
  private async decide(): Promise<StepResult> {
    const { store } = this.deps;
    for (let attempt = 0; attempt < 3; attempt++) {
      const { snapshot } = await store.attend([]);
      const decision = queueStep(snapshot, this.cfg);
      if (!decision.form && decision.armedAtMs === snapshot.armedAtMs) return { changed: false, ready: false };
      const change = this.changeFor(snapshot, decision);
      const result = await store.apply(change);
      if (!result.applied) continue;
      if (result.taken.length > 0) this.deps.log.info('queue.ready', { batchId: change.batchId, captains: result.taken.length });
      return { changed: true, ready: result.taken.length > 0, again: change.finalize };
    }
    return { changed: false, ready: false };
  }

  /** The policy's decision as the write that carries it out. A cohort short of
   *  the cap is padded with bots (bot fill on): it is marked FINALIZING first
   *  — nobody taken, the arm kept — and taken by the step after. */
  private changeFor(snapshot: QueueSnapshot, decision: QueueDecision): QueueChange {
    const padded = decision.form && this.deps.fill.botFill && decision.formCount < this.cfg.cap;
    const finalize = padded && !snapshot.finalizing;
    return {
      expect: { pooled: snapshot.pooled, armedAtMs: snapshot.armedAtMs },
      armedAtMs: finalize ? snapshot.armedAtMs : decision.armedAtMs,
      formCount: finalize ? 0 : decision.formCount,
      batchId: randomUUID(),
      min: this.cfg.minHumans,
      finalize,
      padded,
    };
  }

  private track(work: Promise<void>): void {
    this.work.add(work);
    void work.finally(() => this.work.delete(work));
  }

  // --- the line's questions (LineSource) -----------------------------------------

  /**
   * Freeze a held batch for one ask. The arena is asked for exactly what the
   * old queue room asked: the captains, in join order, a STANDARD match, and —
   * with the queue's bot fill on — the empty seats filled with bots. A Solo vs
   * AI is its one captain and a full bot roster, at its join's difficulty.
   */
  async freeze(batchId: string): Promise<FrozenMatch | 'asking' | 'gone'> {
    const frozen = await this.deps.store.freeze(batchId, this.timing.formDeadlineMs, this.timing.markTtlMs);
    if (frozen.kind !== 'frozen') return frozen.kind;
    // The host request goes out now: every copy shows ALLOCATING_SERVER.
    await this.nudge();
    const { mode, members } = frozen.batch;
    return {
      request: {
        mode,
        botFill: mode === 'soloVsAi' ? true : this.deps.fill.botFill,
        ...soloDifficulty(mode, members),
        captains: members.map((m) => captainOf(m.captain)),
      },
      tickets: members.map((m) => m.ticket),
      ids: startIds(batchId, mode, members),
    };
  }

  /** No server had room: the batch is held again — and marked waiting — its
   *  place in line kept. */
  async release(batchId: string): Promise<void> {
    if (await this.deps.store.release(batchId)) await this.nudge();
  }

  /** The line found no room for these held batches: their captains are shown
   *  WAITING_FOR_SERVER. */
  async waiting(batchIds: string[]): Promise<void> {
    if ((await this.deps.store.wait(batchIds)) > 0) await this.nudge();
  }

  /** Write every captain's outcome — a seat, or (a real failure) `failed`. */
  async settle(batchId: string, match: FrozenMatch, result: FormResult): Promise<void> {
    const { store, fill, log } = this.deps;
    const { mode, botFill, captains } = match.request;
    // Where a queue seat came from, for a stream that missed the match being
    // made (queueStreams.ts). A Solo vs AI was never searched for.
    const via: SeatVia | undefined =
      mode === 'soloVsAi' ? undefined : { matchId: batchId, padded: botFill && captains.length < this.cfg.cap };
    const outcomes = match.tickets.map((ticket, i) => {
      const seat = result.ok ? result.seats[i] : null;
      const outcome: TicketOutcome =
        seat === null || seat === undefined || !result.ok ? { k: 'failed' } : { k: 'seat', seat, build: result.build, pv: result.pv, via };
      return { ticket, outcome };
    });
    const settled = await store.settle(batchId, outcomes, this.timing.outcomeTtlMs);
    await this.nudge();
    const seated = outcomes.filter((o) => o.outcome.k === 'seat').length;
    const failed = match.tickets.length - seated;
    const fields = {
      ...match.ids,
      mode: match.request.mode,
      captains: match.tickets.length,
      seated,
      failed,
      // Outcomes that arrived after the batch's deadline had already failed it.
      late: match.tickets.length - settled.length,
      botFill: fill.botFill,
    };
    if (failed > 0) log.warn('queue.form', fields);
    else log.info('queue.form', fields);
  }

  /** Tell every copy the queue changed. A lost nudge costs at most one tick:
   *  every copy re-reads its streams' tickets once a second regardless. */
  private async nudge(): Promise<void> {
    try {
      await this.deps.push.publish(QUEUE_KEYS.channel, '1');
    } catch (err) {
      this.deps.log.warn('queue.nudge', { state: 'failed', message: errorText(err) });
    }
  }
}
