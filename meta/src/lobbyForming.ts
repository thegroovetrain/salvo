// A STARTED LOBBY'S MATCH (Story 13.3, AC 9; epic-13 amendment 15 c) — the
// lobbies' answers to the line's three questions (line.ts). A lobby that
// starts is HELD and in the line from the same atomic step (lobbyService.ts,
// `tryStart`); the line asks a game server for it when one has room:
//
//   freeze    held → asking, with a deadline. The arena is asked for exactly
//             what the old room asked: the captains in join order, a PRIVATE
//             match, the host's bots' tiers in berth order, and
//             the host's seed TEXT when there
//             is one — the game server turns the text into the map seed (the
//             Meta API holds no game code and never generates a map).
//   release   no server had room: held again, its place in line kept.
//   settle    every captain's outcome (`seat` / `failed`). A formed lobby
//             lingers CONFIG.lobby.startedLingerMs holding its code (a late
//             join is told the match started); a failed one ends at once.
//
// A copy that dies while a lobby is being asked for strands nobody: at the
// deadline the next lobby step, on any copy, writes `failed` — never "held
// again", because a match that timed out may yet exist on the game server.
//
// Also here: the lobbies' transport clocks, which the service, the streams and
// this file share.

import { CONFIG } from '@salvo/shared';
import type { FormRequest, FormResult } from './formMatch.js';
import type { FrozenMatch, LineSource } from './line.js';
import { botsOf, legacyBotFill } from './lobby.js';
import { LOBBY_KEYS, type LobbyPort, type LobbyRecord, type LobbySeatRecord } from './lobbyPort.js';
import { errorText, type LogFields } from './log.js';
import type { PushPort } from './pushPort.js';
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
  /**
   * How long a STARTED lobby, its code and its captains' marks live with no
   * stream vouching for them — while it is held for room every member's open
   * stream pushes this out once a second, so it only ever runs out for a lobby
   * nobody is watching any more. Longer than the forming deadline, so while a
   * server is being asked the deadline's `failed` — not a silent expiry — is
   * what a captain hears.
   */
  markTtlMs: QUEUE_TIMING.markTtlMs,
  outcomeTtlMs: QUEUE_TIMING.outcomeTtlMs,
  kickRetryMs: QUEUE_TIMING.kickRetryMs,
  deadlinePadMs: QUEUE_TIMING.deadlinePadMs,
  /**
   * THE CRASH BACKSTOP: how long an OPEN lobby, its code and its tickets live
   * with no stream vouching for them and nothing written. Every open stream
   * pushes it out once a second, and the presence grace empties a lobby long
   * before this — it only ever fires when everything that could end a lobby
   * properly is gone.
   */
  recordTtlMs: 5 * 60_000,
} as const;

export type LobbyTiming = { readonly [K in keyof typeof LOBBY_TIMING]: number };

export interface LobbyLog {
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
}

export interface LobbyMatchesDeps {
  store: LobbyPort;
  push: PushPort;
  log: LobbyLog;
  /** Test seam; the defaults are LOBBY_TIMING. */
  timing?: Partial<LobbyTiming>;
}

/** The captains a started lobby's match is for, in join order (the order the
 *  seats are reserved in). Pure. */
export function seatedCaptains(record: LobbyRecord): LobbySeatRecord[] {
  const bySeat = new Map(record.seats.map((s) => [s.id, s]));
  return record.policy.captains.map((c) => bySeat.get(c.id)).filter((s): s is LobbySeatRecord => s !== undefined);
}

/** The host request's `botTiers`: the lobby's bots' tiers in slot order,
 *  the field left out when there are none. Pure. */
export function botTiersOf(record: LobbyRecord): Pick<FormRequest, 'botTiers'> {
  const bots = [...botsOf(record.policy)].sort((a, b) => a.slot - b.slot);
  return bots.length === 0 ? {} : { botTiers: bots.map((b) => b.tier) };
}

/**
 * The host request's bot fields. ROLLING-DEPLOY SAFE: `botFill` is true
 * whenever the lobby has bots, beside their `botTiers` — a game server from
 * before the list (PV 126) reads only `botFill` and fills with its default
 * bots rather than stranding a lone host; a current one builds exactly the
 * list and ignores `botFill` for a private room carrying one. A lobby stored
 * before the list that started on the old Bot-fill switch (`legacyBotFill`)
 * still asks for bot fill. Pure.
 */
export function botFieldsOf(record: LobbyRecord): Pick<FormRequest, 'botFill' | 'botTiers'> {
  const tiers = botTiersOf(record);
  const botFill = tiers.botTiers !== undefined || legacyBotFill(record.policy);
  return { botFill, ...tiers };
}

export class LobbyMatches implements LineSource {
  private readonly timing: LobbyTiming;

  constructor(private readonly deps: LobbyMatchesDeps) {
    this.timing = { ...LOBBY_TIMING, ...deps.timing };
  }

  async freeze(lobbyId: string): Promise<FrozenMatch | 'asking' | 'gone'> {
    const { formDeadlineMs, markTtlMs } = this.timing;
    const result = await this.deps.store.freeze({ lobbyId, formDeadlineMs, markTtlMs });
    if (result.kind !== 'frozen') return result.kind;
    const { record } = result.lobby;
    const seated = seatedCaptains(record);
    return {
      request: {
        mode: 'private',
        ...botFieldsOf(record),
        seedText: record.seedText === '' ? undefined : record.seedText,
        captains: seated.map((s) => s.captain),
      },
      tickets: seated.map((s) => s.ticket),
      ids: { lobbyId },
    };
  }

  async release(lobbyId: string): Promise<void> {
    await this.deps.store.release(lobbyId, this.timing.markTtlMs);
  }

  async settle(lobbyId: string, match: FrozenMatch, result: FormResult): Promise<void> {
    const { store, log } = this.deps;
    const outcomes = match.tickets.map((ticket, i) => {
      const seat = result.ok ? result.seats[i] : null;
      const outcome: TicketOutcome =
        seat === null || seat === undefined || !result.ok ? { k: 'failed' } : { k: 'seat', seat, build: result.build, pv: result.pv };
      return { ticket, outcome };
    });
    const settled = await store.settle({
      lobbyId,
      outcomes,
      outcomeTtlMs: this.timing.outcomeTtlMs,
      lingerMs: result.ok ? CONFIG.lobby.startedLingerMs : 0,
    });
    await this.nudge();
    const seatedCount = outcomes.filter((o) => o.outcome.k === 'seat').length;
    const failed = outcomes.length - seatedCount;
    const fields = {
      lobbyId,
      captains: outcomes.length,
      seated: seatedCount,
      failed,
      // Outcomes that arrived after the lobby's deadline had already failed it.
      late: outcomes.length - settled.length,
      bots: match.request.botTiers?.length ?? 0,
      seeded: match.request.seedText !== undefined,
    };
    if (failed > 0) log.warn('lobby.form', fields);
    else log.info('lobby.form', fields);
  }

  /** Tell every copy a lobby changed (lobbyService.ts, `nudge`). */
  private async nudge(): Promise<void> {
    try {
      await this.deps.push.publish(LOBBY_KEYS.channel, '1');
    } catch (err) {
      this.deps.log.warn('lobby.nudge', { state: 'failed', message: errorText(err) });
    }
  }
}
