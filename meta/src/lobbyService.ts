// THE PRIVATE LOBBIES (Story 13.3, AC 6 / AC 9) — the thin adapter over the
// pure policy in lobby.ts, as LobbyRoom was on the game server: nothing here
// decides WHEN a lobby starts. It keeps each lobby in Redis (through
// lobbyPort), runs the once-only start, and forms the match.
//
// EVERY COPY RUNS THIS; ANY COPY CAN DO ANY PART OF IT.
//
//   an action      (join, ready, seed, bots, remove, start, leave) READS the lobby,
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
//   a started      is a READY MATCH: HELD and in the line every ready match
//   lobby          waits in (line.ts) from the same atomic step that started
//                  it. The line asks a game server for it when one has room;
//                  lobbyForming.ts answers the line's questions about it.
//
// WHAT A LOBBY DOES ONCE IT HAS STARTED is the old room's: its roster is frozen
// (a leave changes nothing; the code answers MATCH STARTED), and after its
// match forms it lingers CONFIG.lobby.startedLingerMs holding its code, then
// it is gone. A form that really failed ends the lobby at once. While it waits
// for room it lives for as long as any member's stream is open (lobbyPort.ts).

import { createHash, randomBytes, randomInt } from 'node:crypto';
import {
  CONFIG,
  DEFAULT_CLASS_ID,
  LOBBY_REFUSAL,
  LOBBY_RULES,
  sanitizeClassId,
  type BotDifficulty,
  type HostCaptain,
  type LobbyEnterResponse,
  type LobbyMember,
  type LobbyRefusal,
  type LobbyStateEvent,
} from '@salvo/shared';
import { LobbyPolicy, botsOf, cleanSeedText, mintCode, normalizeCode } from './lobby.js';
import { LOBBY_TIMING, type LobbyLog, type LobbyTiming } from './lobbyForming.js';
import {
  LOBBY_KEYS,
  type LobbyPort,
  type LobbyRecord,
  type LobbySeatRecord,
  type StoredLobby,
  type WriteResult,
} from './lobbyPort.js';
import { errorText } from './log.js';
import { withLock, type PushPort } from './pushPort.js';

export { LOBBY_TIMING, type LobbyLog, type LobbyTiming };

/** How many times an action is redone when another copy wrote first. A lobby
 *  holds at most the seat cap, so a rush on one lobby settles well inside this. */
const WRITE_ATTEMPTS = CONFIG.map.playerCap * 2 + 8;
/** A fresh code that is already taken is drawn again this many times. */
const CODE_ATTEMPTS = 16;

export interface LobbyDeps {
  store: LobbyPort;
  push: PushPort;
  log: LobbyLog;
  /** A lobby just started and is in line: step the line now (line.ts). */
  onReady?: () => void;
  /** Test seams: the clocks and the code's [0, 1) source. */
  timing?: Partial<LobbyTiming>;
  rng?: () => number;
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

/** A seat carrying `browserHash` (the current request's), or none. */
function withBrowser(seat: LobbySeatRecord, browserHash: string | undefined): LobbySeatRecord {
  const next: LobbySeatRecord = { ...seat, browserHash };
  if (browserHash === undefined) delete next.browserHash;
  return next;
}

/** How many removed browsers a lobby remembers; the oldest drop off first. */
const BANNED_CAP = LOBBY_RULES.berths * 4;

/** The `removed` list with `hash` added: deduped, newest last, capped at
 *  BANNED_CAP (oldest dropped). Pure. */
export function banned(list: readonly string[] | undefined, hash: string): string[] {
  return [...(list ?? []).filter((h) => h !== hash), hash].slice(-BANNED_CAP);
}

/** The `removed` a host's removal of `seat` leaves the lobby with; nothing
 *  when it is not a removal or the seat has no browser hash. */
function bannedPatch(record: LobbyRecord, seat: LobbySeatRecord, ban: boolean): Partial<LobbyRecord> {
  if (!ban || seat.browserHash === undefined) return {};
  return { removed: banned(record.removed, seat.browserHash) };
}

function leaveEvent(how: { absentMs?: number; ban?: boolean }): string {
  if (how.ban === true) return 'lobby.removed';
  return how.absentMs === undefined ? 'lobby.leave' : 'lobby.dropped';
}

/** A well-formed browser id: the random id the page keeps for lobbies. */
const BROWSER_ID = /^[A-Za-z0-9_-]{16,64}$/;

/** The ban key of a create/join body's `browser` (Eric 2026-12-14, "Block
 *  the browser"): SHA-256 hex of a well-formed id, so the id itself is never
 *  stored; undefined for anything else (absent or malformed is never an
 *  error). Pure. */
export function browserHash(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !BROWSER_ID.test(raw)) return undefined;
  return createHash('sha256').update(raw).digest('hex');
}

/** Who is asking to board: their browser's hash (`browserHash`), and the
 *  lobby id their presented ticket was removed from, if it was. */
export interface Joiner {
  browserHash?: string;
  removedFrom?: string;
}

/** The host removed this joiner from `record`: by browser, or by the ticket
 *  they hold. Pure. */
function isBanned(record: LobbyRecord, who: Joiner): boolean {
  if (who.removedFrom === record.id) return true;
  return who.browserHash !== undefined && (record.removed ?? []).includes(who.browserHash);
}

/** Why a captain cannot board this lobby, in the old resolve route's order
 *  with the ban before full; null = they can. Pure. */
export function joinRefusal(lobby: StoredLobby | null, who: Joiner = {}): LobbyRefusal | null {
  if (lobby === null) return LOBBY_REFUSAL.none;
  const { record } = lobby;
  if (record.phase !== 'open') return LOBBY_REFUSAL.started;
  if (isBanned(record, who)) return LOBBY_REFUSAL.removed;
  // Bots hold their berths: a lobby the host filled with bots is full.
  if (record.seats.length + botsOf(record.policy).length >= LOBBY_RULES.berths) return LOBBY_REFUSAL.full;
  return null;
}

/** Whom the host's × names: a bot, another captain's seat, or nobody it may
 *  remove (`byId` is not the host, the id is the host's own, or unknown). Pure. */
export function removalTarget(record: LobbyRecord, byId: string, id: string): 'bot' | LobbySeatRecord | null {
  const { hostId } = record.policy;
  if (byId !== hostId) return null;
  if (botsOf(record.policy).some((b) => b.id === id)) return 'bot';
  if (id === hostId) return null;
  return record.seats.find((s) => s.id === id) ?? null;
}

/** The seat a re-join's `held` ticket names in this OPEN lobby, if any. Pure. */
export function heldSeat(lobby: StoredLobby | null, held: string | undefined): LobbySeatRecord | undefined {
  if (lobby === null || held === undefined || lobby.record.phase !== 'open') return undefined;
  return lobby.record.seats.find((s) => s.ticket === held);
}

/** The lobby as member `you` is shown it. Pure; no ticket ever leaves here. */
export function lobbyState(record: LobbyRecord, you: string): LobbyStateEvent {
  const clsOf = new Map(record.seats.map((s) => [s.id, sanitizeClassId(s.captain.cls)]));
  const players: LobbyMember[] = record.policy.captains.map((c) => ({
    id: c.id, name: c.name, ready: c.ready, slot: c.slot, cls: clsOf.get(c.id) ?? DEFAULT_CLASS_ID,
  }));
  return {
    code: record.code,
    you,
    hostId: record.policy.hostId,
    seedText: record.seedText,
    bots: botsOf(record.policy).map((b) => ({ id: b.id, slot: b.slot, tier: b.tier })).sort((a, b) => a.slot - b.slot),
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
  /** How many lobbies this step started: each is a ready match, in line. */
  started: number;
}

interface StartAttempt {
  changed: boolean;
  started?: boolean;
}

export class LobbyService {
  private readonly timing: LobbyTiming;
  private readonly rng: () => number;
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

  /** A new lobby, its creator aboard as host (already sanitized). `browser`
   *  is the body's raw browser id; only its hash is kept (`browserHash`). */
  async create(captain: HostCaptain, browser?: unknown): Promise<LobbyEnterResponse> {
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
        seats: [withBrowser({ id: you, ticket, captain: named }, browserHash(browser))],
      };
      if (await store.create({ record, ticket, ttlMs: this.timing.recordTtlMs })) {
        log.info('lobby.create', { lobbyId });
        return { ticket, you };
      }
      taken.add(code);
    }
    throw new Error('no free lobby code');
  }

  /**
   * Board the lobby holding `rawCode`, or the reason not. A `held` ticket that
   * already names a seat in this open lobby is a RE-JOIN (Eric 2026-12-11,
   * epic-13 amendment 47: the ship changed in the picker while in the lobby):
   * that seat's stored join options are replaced in place and nothing else
   * changes — same seat, ready mark, host, ticket and `you` — except the
   * seat's browser hash, which becomes this request's. `browser` is the
   * body's raw browser id: a fresh join from a browser the host removed is
   * refused, and so is one presenting a ticket the host removed (a re-join
   * names a seat, which a removed captain no longer has).
   */
  async join(rawCode: unknown, captain: HostCaptain, held?: string, browser?: unknown): Promise<LobbyJoinResult> {
    const code = normalizeCode(rawCode);
    if (code === null) return { ok: false, refusal: LOBBY_REFUSAL.none };
    const you = newId();
    const ticket = newTicket();
    const who: Joiner = { browserHash: browserHash(browser), removedFrom: await this.removedFrom(held) };
    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const { lobby } = await this.deps.store.readByCode(code);
      const seat = heldSeat(lobby, held);
      if (lobby !== null && seat !== undefined) {
        if (await this.refit(lobby, withBrowser(seat, who.browserHash), captain)) return { ok: true, ticket: seat.ticket, you: seat.id };
        continue;
      }
      const refusal = joinRefusal(lobby, who);
      if (lobby === null || refusal !== null) return { ok: false, refusal: refusal ?? LOBBY_REFUSAL.none };
      if (await this.board(lobby, withBrowser({ id: you, ticket, captain }, who.browserHash))) return { ok: true, ticket, you };
    }
    throw new Error('the lobby kept changing under the join');
  }

  /** The lobby a held ticket's captain was removed from, if it was. */
  private async removedFrom(held: string | undefined): Promise<string | undefined> {
    if (held === undefined) return undefined;
    const { mark } = await this.deps.store.readByTicket(held);
    return mark.kind === 'removed' ? mark.lobbyId : undefined;
  }

  /** A new captain's seat, written in one compare-and-set against the version
   *  just read; false when another copy wrote in between (read again). */
  private async board(lobby: StoredLobby, seat: LobbySeatRecord): Promise<boolean> {
    const { record } = lobby;
    const joins = record.joins + 1;
    // The blank-callsign fallback is resolved HERE and carried to the arena,
    // so the name on the lobby's roster is the name aboard.
    const named: HostCaptain = { ...seat.captain, name: seat.captain.name ?? `CAPTAIN-${joins}` };
    const policy = LobbyPolicy.restore(record.policy);
    policy.onJoin(seat.id, named.name ?? '');
    const next: LobbyRecord = {
      ...record, joins, policy: policy.snapshot(),
      seats: [...record.seats, { ...seat, captain: named }],
    };
    const wrote = await this.deps.store.write({ lobbyId: record.id, expectV: lobby.v, record: next, ttlMs: this.timing.recordTtlMs, add: [seat.ticket] });
    if (wrote !== 'ok') return false;
    this.deps.log.info('lobby.join', { lobbyId: record.id, aboard: next.seats.length });
    await this.changed();
    return true;
  }

  /** A member's re-join: their seat keeps everything but the new join options
   *  (callsign included, on the roster too) and `seat`'s browser hash (the
   *  re-join's own, already set by the caller); the new roster is pushed. One compare-and-set write against the
   *  version just read, as every other lobby change; false when another copy
   *  wrote in between (read again). */
  private async refit(lobby: StoredLobby, seat: LobbySeatRecord, captain: HostCaptain): Promise<boolean> {
    const { record, v } = lobby;
    // The callsign too (Eric 2026-12-11, "Yes, update the name too"): sanitized
    // at the door as a fresh join's; a blank one gets a fresh CAPTAIN-n, the
    // join count bumped exactly as a fresh join's ("Give a fresh CAPTAIN-n").
    const joins = captain.name === undefined ? record.joins + 1 : record.joins;
    const name = captain.name ?? `CAPTAIN-${joins}`;
    const refitted: LobbySeatRecord = { ...seat, captain: { ...captain, name } };
    const next: LobbyRecord = {
      ...record,
      joins,
      policy: { ...record.policy, captains: record.policy.captains.map((c) => (c.id === seat.id ? { ...c, name } : c)) },
      seats: record.seats.map((s) => (s.ticket === seat.ticket ? refitted : s)),
    };
    const wrote = await this.deps.store.write({ lobbyId: record.id, expectV: v, record: next, ttlMs: this.timing.recordTtlMs });
    if (wrote !== 'ok') return false;
    this.deps.log.info('lobby.refit', { lobbyId: record.id });
    await this.nudge(); // the roster shows each ship: every member's page repaints
    return true;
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

  /** Host only: a bot of `tier` in every empty berth. */
  fillBots(ticket: string, tier: BotDifficulty): Promise<LobbyActionResult> {
    return this.act(ticket, ({ policy, id, nowMs }) => (policy.fillBots(id, tier, nowMs) ? {} : false));
  }

  /** Host only: one bot of `tier` in the empty berth `slot`. */
  addBot(ticket: string, slot: number, tier: BotDifficulty): Promise<LobbyActionResult> {
    return this.act(ticket, ({ policy, id, nowMs }) => (policy.addBot(id, slot, tier, nowMs) ? {} : false));
  }

  /** Host only: a bot's tier, in place. */
  setBotTier(ticket: string, bot: string, tier: BotDifficulty): Promise<LobbyActionResult> {
    return this.act(ticket, ({ policy, id, nowMs }) => (policy.setBotTier(id, bot, tier, nowMs) ? {} : false));
  }

  /**
   * Host only, × on a berth: a bot leaves its berth; a captain (never the
   * host) is taken out exactly as their own LEAVE would (host and count are
   * re-decided) AND their browser is banned from this lobby (Eric
   * 2026-12-14): their ticket is marked `removed`, so their stream hears
   * `removed` and a join presenting it is refused too.
   */
  async remove(ticket: string, id: string): Promise<LobbyActionResult> {
    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const at = await this.locate(ticket);
      if (at === 'gone') return 'gone';
      if (at === 'forming' || at.lobby.record.phase !== 'open') return false;
      const target = removalTarget(at.lobby.record, at.seat.id, id);
      if (target === null) return false;
      if (target === 'bot') return this.act(ticket, ({ policy, id: by, nowMs }) => (policy.removeBot(by, id, nowMs) ? {} : false));
      const wrote = await this.writeLeave(at.lobby, at.nowMs, target, { ban: true });
      if (wrote === 'ok') return true;
    }
    throw new Error('the lobby kept changing under the removal');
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
    const { store } = this.deps;
    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const at = await this.locate(ticket);
      if (typeof at === 'string') {
        await store.forget(ticket);
        return false;
      }
      const wrote = await this.writeLeave(at.lobby, at.nowMs, at.seat, { absentMs });
      if (wrote === 'present') return false; // they came back while the drop was being decided
      if (wrote === 'ok') return true;
    }
    return false;
  }

  /**
   * One captain's leave, written in one compare-and-set against the version
   * read: the policy's leave, the seat and the ticket gone (the last captain
   * out ends the lobby). `absentMs` makes it a presence drop; `ban` (a host's
   * removal) adds the seat's browser hash to the lobby's `removed` and marks
   * the ticket `removed` for the usual mark time.
   */
  private async writeLeave(
    lobby: StoredLobby,
    nowMs: number,
    seat: LobbySeatRecord,
    how: { absentMs?: number; ban?: boolean },
  ): Promise<WriteResult> {
    const { record, v } = lobby;
    const policy = LobbyPolicy.restore(record.policy);
    policy.onLeave(seat.id, nowMs);
    const seats = record.seats.filter((s) => s.ticket !== seat.ticket);
    const next: LobbyRecord | null =
      seats.length === 0 ? null : { ...record, ...bannedPatch(record, seat, how.ban === true), policy: policy.snapshot(), seats };
    const wrote = await this.deps.store.write({
      lobbyId: record.id, expectV: v, record: next, ttlMs: this.timing.recordTtlMs,
      remove: [seat.ticket], onlyIfAbsentMs: how.absentMs,
      removedTtlMs: how.ban === true ? this.timing.markTtlMs : undefined,
    });
    if (wrote !== 'ok') return wrote;
    this.deps.log.info(leaveEvent(how), { lobbyId: record.id, aboard: seats.length });
    if (next === null) this.deps.log.info('lobby.end', { lobbyId: record.id, phase: record.phase });
    await this.changed();
    return 'ok';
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
      if (this.sawRedis) this.deps.log.warn('lobby.step', { state: 'failed', message: errorText(err) });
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
   * right now.
   */
  async step(): Promise<boolean> {
    const result = await withLock(this.deps.push, LOBBY_KEYS.lock, this.timing.lockTtlMs, () => this.lockedStep());
    if (!result.held) return false;
    if (result.value.changed) await this.nudge();
    if (result.value.started > 0) this.deps.onReady?.();
    return true;
  }

  private async lockedStep(): Promise<StepResult> {
    const { store, log } = this.deps;
    if (this.sawRedis) {
      for (const ticket of await store.absent(this.timing.presenceGraceMs)) await this.depart(ticket, this.timing.presenceGraceMs);
    }
    const abandoned = await store.failAbandoned(this.timing.outcomeTtlMs);
    for (const { id, captains } of abandoned) {
      log.warn('lobby.formAbandoned', { lobbyId: id, affected: captains, limitMs: this.timing.formDeadlineMs });
    }
    const result: StepResult = { changed: abandoned.length > 0, started: 0 };
    for (const lobbyId of (await store.due()).due) {
      const attempt = await this.tryStart(lobbyId);
      result.changed ||= attempt.changed;
      if (attempt.started === true) result.started += 1;
    }
    return result;
  }

  /**
   * A lobby whose countdown has ended: ask the policy once more (it re-checks
   * the count's own rule at fire time) and, on `form`, START it — `open` →
   * `started`, its captains frozen, the lobby held and in line, in one
   * compare-and-set.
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
      if (await store.start({ ...base, record, heldTtlMs: this.timing.markTtlMs })) {
        this.deps.log.info('lobby.started', { lobbyId, captains: record.seats.length });
        return { changed: true, started: true };
      }
    }
    return { changed: false };
  }

  private track(work: Promise<void>): void {
    this.work.add(work);
    void work.finally(() => this.work.delete(work));
  }

  /** Tell every copy a lobby changed. A lost nudge costs at most one tick:
   *  every copy re-reads its streams' tickets once a second regardless. */
  private async nudge(): Promise<void> {
    try {
      await this.deps.push.publish(LOBBY_KEYS.channel, '1');
    } catch (err) {
      this.deps.log.warn('lobby.nudge', { state: 'failed', message: errorText(err) });
    }
  }
}
