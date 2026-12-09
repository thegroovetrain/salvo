// RESULTS INTAKE (Story 13.3, AC 12): every MatchRecord a game server sends is
// taken EXACTLY ONCE across however many Meta API copies are running, and one
// `match.result` line is logged for it — counts only. (Story 14.1 gives the
// record a store; until then the line is all that is kept.)
//
// TWO MECHANISMS, because "once" has two ways to fail.
//   ONE COPY TAKES EACH ENTRY. The results are a Redis stream read through one
//   consumer group: Redis hands each entry to one reader. An entry a copy took
//   and never acknowledged (it died mid-way) is taken over by another after
//   `resultReclaimMs`.
//   A MATCH IS LOGGED ONCE — AS NEAR AS A LOG LINE CAN BE. A game server that
//   could not tell whether its send landed sends again, and a taken-over entry
//   is processed twice; so the match id's seen-marker is checked first, and a
//   match already marked is not logged again. Then, in this order: the line is
//   logged, the marker written, the entry acknowledged. A log line cannot be
//   exactly-once, and this order prefers never LOSING one: a copy that dies
//   after the line and before the marker leaves the entry unacknowledged, and
//   the copy that takes it over logs it again — at worst one duplicate line,
//   never a missing one. (Two sends of one match read at the same instant by
//   two copies can likewise both log.)
//
//   A clean stop deletes this copy's consumer from the group (when it holds
//   nothing unacknowledged), so restarts do not pile up dead consumers.

import { LINK_KEYS, LINK_RESULTS_GROUP, LINK_TIMING, LINK_VERSION, isLinkId } from '@salvo/shared';
import type { MetaLinkPort, ResultEntry } from './linkPort.js';
import type { LogFields } from './log.js';

/** The counts-only header of a result — everything the Meta API reads today. */
export interface ResultHeader {
  serverId: string;
  matchId: string;
  mode: string;
  participants: number;
  durationS: number;
}

export interface IntakeLog {
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
}

export interface IntakeDeps {
  port: MetaLinkPort;
  /** This copy's consumer name in the group. */
  metaId: string;
  log: IntakeLog;
  /** Test seams; the defaults are the link's real clocks. */
  blockMs?: number;
  reclaimEveryMs?: number;
  reclaimIdleMs?: number;
  retryDelayMs?: number;
}

const BATCH = 16;

function isCount(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function isLabel(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 32;
}

/** The header of one stream entry, or undefined when it is not a result. Pure. */
export function parseResult(body: string): ResultHeader | undefined {
  let b: unknown;
  try {
    b = JSON.parse(body);
  } catch {
    return undefined;
  }
  if (typeof b !== 'object' || b === null) return undefined;
  const { v, serverId, matchId, mode, participants, durationS } = b as Record<string, unknown>;
  if (v !== LINK_VERSION || !isLinkId(serverId) || !isLinkId(matchId)) return undefined;
  if (!isLabel(mode) || !isCount(participants) || !isCount(durationS)) return undefined;
  return { serverId, matchId, mode, participants, durationS };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class ResultsIntake {
  private stopping = false;
  private down = false;
  private loop: Promise<void> | undefined;
  private lastReclaim = 0;

  constructor(private readonly deps: IntakeDeps) {}

  start(): void {
    this.loop ??= this.run();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    await this.loop;
    const { port, metaId } = this.deps;
    await port.dropConsumer(LINK_KEYS.results, LINK_RESULTS_GROUP, metaId).catch(() => false);
  }

  /** Take one entry: claim its match id, log the first claim, acknowledge. */
  async take(entry: ResultEntry): Promise<void> {
    const { port, log } = this.deps;
    const header = parseResult(entry.body);
    if (header === undefined) {
      log.warn('match.result.unreadable', {});
    } else {
      const seenKey = LINK_KEYS.resultSeen(header.matchId);
      if (!(await port.isSeen(seenKey))) {
        log.info('match.result', { ...header });
        await port.markSeen(seenKey, LINK_TIMING.resultSeenTtlMs);
      }
    }
    // Acknowledged either way: an unreadable entry would otherwise come back
    // forever, and a duplicate has nothing left to do.
    await port.ackResult(LINK_KEYS.results, LINK_RESULTS_GROUP, entry.entryId);
  }

  /** One turn: entries nobody has taken, and — now and then — entries a copy
   *  that died left behind. */
  async turn(): Promise<void> {
    const { port, metaId } = this.deps;
    const fresh = await port.readResults(
      LINK_KEYS.results, LINK_RESULTS_GROUP, metaId, this.deps.blockMs ?? 2000, BATCH,
    );
    for (const entry of fresh) await this.take(entry);
    if (Date.now() - this.lastReclaim < (this.deps.reclaimEveryMs ?? 10_000)) return;
    this.lastReclaim = Date.now();
    const orphaned = await port.reclaimResults(
      LINK_KEYS.results, LINK_RESULTS_GROUP, metaId, this.deps.reclaimIdleMs ?? LINK_TIMING.resultReclaimMs, BATCH,
    );
    for (const entry of orphaned) await this.take(entry);
  }

  private async run(): Promise<void> {
    const { port, log } = this.deps;
    let grouped = false;
    while (!this.stopping) {
      try {
        // (Re)made after every failure too: a Redis that came back empty has
        // lost the group along with everything else.
        if (!grouped) await port.ensureResultsGroup(LINK_KEYS.results, LINK_RESULTS_GROUP);
        grouped = true;
        await this.turn();
        if (this.down) log.info('link.results', { state: 'restored' });
        this.down = false;
      } catch (err) {
        grouped = false;
        if (!this.down) log.warn('link.results', { state: 'failed', message: err instanceof Error ? err.message : 'unknown' });
        this.down = true;
        await sleep(this.deps.retryDelayMs ?? 1000);
      }
    }
  }
}
