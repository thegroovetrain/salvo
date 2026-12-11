// THE LIVE DATA, PUSHED (epic-13 amendment 37: "we decided on server-sent
// events. i don't want the page making repeated requests"). Every site page and
// the game home hold ONE stream (`GET /liveness/stream`); this copy re-reads the
// live counts on its OWN timer — no browser request drives it — and pushes the
// payload to a stream only when it changed since that stream was last told.
// The first payload on connect is immediate; after that the tick runs every
// LIVE_STREAM_TICK_MS (the old poll's freshness), one real read per tick, and
// both timers run only while this copy holds at least one stream.
//
// PRESENCE. A stream opened with `?c=<tab id>` IS that tab's home-screen
// presence: every tick records the id of every counted open stream in the
// viewers set (the same set and expiry the old poll fed — liveness.ts
// `PRESENCE_TTL_MS`), so `playersOnline` keeps its meaning. When the stream
// closes its id is taken out of the set at once (unless another open stream
// here carries it): a player who pressed Play is counted by the queue, not
// also as a home viewer for the rest of the expiry.
//
// A FAILED (OR HUNG) READ KEEPS THE STREAMS OPEN: each stream not told already
// is sent one `unavailable` event (the browser shows the API row Down, the
// count "—"), and the next good read is pushed as a payload again. Closing
// them instead would send every browser reconnecting into the same outage.

import { LIVENESS_EVENT, LIVENESS_HEARTBEAT_MS, LIVENESS_UNAVAILABLE_EVENT, type LivenessPayload } from '@salvo/shared';
import type { LiveCounts } from './liveness.js';
import type { SseStream } from './sse.js';
import type { HubLog } from './streamHub.js';

/** How often a copy holding streams re-reads the counts, refreshes its tabs'
 *  presence and pushes a change: the old poll's interval, a third of the
 *  presence expiry (liveness.ts `PRESENCE_TTL_MS`). */
export const LIVE_STREAM_TICK_MS = 10_000;

export interface LiveStreamsDeps {
  live: Pick<LiveCounts, 'payloadFor' | 'leave'>;
  log: HubLog;
  /** Test seams; the defaults are LIVE_STREAM_TICK_MS and the shared
   *  LIVENESS_HEARTBEAT_MS. */
  tickMs?: number;
  heartbeatMs?: number;
}

/** What a stream was last told when that was `unavailable`. */
const TOLD_UNAVAILABLE = 'unavailable';

interface Held {
  stream: SseStream;
  viewer: string | null;
  /** The change key this stream was last told (or TOLD_UNAVAILABLE); null =
   *  told nothing yet. */
  told: string | null;
}

/** What "changed" compares: the payload without its clock stamp (a new
 *  `serverNow` every tick is not news). Pure. */
export function changeKey(p: LivenessPayload): string {
  return JSON.stringify({ ...p, serverNow: 0 });
}

export class LiveStreams {
  private readonly open = new Set<Held>();
  private ticker: ReturnType<typeof setInterval> | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private wanted = false;
  private refreshing: Promise<void> | undefined;
  private down = false;

  constructor(private readonly deps: LiveStreamsDeps) {}

  /** End every stream (their browsers reconnect to another copy) and stop. */
  async stop(): Promise<void> {
    this.closeAll();
    this.stopTimers();
    await this.refreshing;
  }

  /** How many streams this copy holds. */
  get size(): number {
    return this.open.size;
  }

  /** Hold `stream` (counted as `viewer`'s presence when there is one) and push
   *  the payload to it at once. */
  async attach(stream: SseStream, viewer: string | null): Promise<void> {
    const held: Held = { stream, viewer, told: null };
    this.open.add(held);
    this.startTimers();
    stream.onClose(() => this.detach(held));
    this.request();
    await this.settled();
  }

  /** Ask for a re-read. Coalesced and serialized: one runs at a time, and any
   *  number of asks meanwhile become one more. */
  request(): void {
    this.wanted = true;
    if (this.refreshing !== undefined) return;
    this.refreshing = this.drain().finally(() => {
      this.refreshing = undefined;
      if (this.wanted) this.request();
    });
  }

  /** Resolves once no re-read is running or wanted (the tests). */
  async settled(): Promise<void> {
    while (this.refreshing !== undefined) await this.refreshing;
  }

  private startTimers(): void {
    this.ticker ??= setInterval(() => this.request(), this.deps.tickMs ?? LIVE_STREAM_TICK_MS);
    this.heartbeat ??= setInterval(() => this.beat(), this.deps.heartbeatMs ?? LIVENESS_HEARTBEAT_MS);
  }

  private stopTimers(): void {
    clearInterval(this.ticker);
    clearInterval(this.heartbeat);
    this.ticker = undefined;
    this.heartbeat = undefined;
  }

  /** A stream is over: let go of it, take its tab off the home screen unless
   *  another stream here still carries it, and stop the clocks at zero. */
  private detach(held: Held): void {
    if (!this.open.delete(held)) return;
    if (this.open.size === 0) this.stopTimers();
    if (held.viewer !== null && !this.viewers().includes(held.viewer)) void this.deps.live.leave(held.viewer);
  }

  private async drain(): Promise<void> {
    while (this.wanted) {
      this.wanted = false;
      if (this.open.size === 0) continue;
      try {
        this.push(await this.deps.live.payloadFor(this.viewers()));
        this.down = false;
      } catch (err) {
        // One line per outage; the streams stay open and are told.
        if (!this.down) this.deps.log.warn('liveness.streams', { state: 'failed', message: err instanceof Error ? err.message : 'unknown' });
        this.down = true;
        this.unavailable();
      }
    }
  }

  private viewers(): string[] {
    return [...new Set([...this.open].map((h) => h.viewer).filter((v): v is string => v !== null))];
  }

  private push(payload: LivenessPayload): void {
    const key = changeKey(payload);
    for (const held of this.open) {
      if (held.told === key) continue;
      held.told = key;
      held.stream.send(LIVENESS_EVENT, payload);
    }
  }

  /** Tell every stream not told already that the counts cannot be read — once
   *  per outage each; the stream stays open. */
  private unavailable(): void {
    for (const held of this.open) {
      if (held.told === TOLD_UNAVAILABLE) continue;
      held.told = TOLD_UNAVAILABLE;
      held.stream.send(LIVENESS_UNAVAILABLE_EVENT, null);
    }
  }

  private closeAll(): void {
    for (const held of [...this.open]) held.stream.close();
  }

  private beat(): void {
    for (const held of this.open) held.stream.comment();
  }
}
