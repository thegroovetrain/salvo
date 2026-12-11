// THE LIVE DATA, PUSHED (epic-13 amendment 37: "we decided on server-sent
// events. i don't want the page making repeated requests"). Every site page and
// the game home hold ONE stream (`GET /liveness/stream`); this copy re-reads the
// live counts on its OWN timer — no browser request drives it — and pushes the
// payload to a stream only when it changed since that stream was last told.
//
// PRESENCE. A stream opened with `?c=<tab id>` IS that tab's home-screen
// presence: every tick records the id of every counted open stream in the
// viewers set (the same set and expiry the old poll fed — liveness.ts
// `PRESENCE_TTL_MS`), so `playersOnline` keeps its meaning. When the stream
// closes its id is no longer refreshed and ages out on that expiry.
//
// A FAILED READ CLOSES THE STREAMS: the browser shows the read as failed (the
// API row Down, the count "—") and reconnects with backoff — the same signal a
// 503 gave the poll.

import { LIVENESS_EVENT, type LivenessPayload } from '@salvo/shared';
import { LIVENESS_CACHE_MS, type LiveCounts } from './liveness.js';
import type { SseStream } from './sse.js';
import { STREAM_HEARTBEAT_MS, type HubLog } from './streamHub.js';

export interface LiveStreamsDeps {
  live: Pick<LiveCounts, 'payloadFor'>;
  log: HubLog;
  /** Test seams; the defaults are the counts' own cache window and the
   *  streams' heartbeat. */
  tickMs?: number;
  heartbeatMs?: number;
}

interface Held {
  stream: SseStream;
  viewer: string | null;
  /** The change key this stream was last told; null = told nothing yet. */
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

  start(): void {
    this.ticker ??= setInterval(() => this.request(), this.deps.tickMs ?? LIVENESS_CACHE_MS);
    this.heartbeat ??= setInterval(() => this.beat(), this.deps.heartbeatMs ?? STREAM_HEARTBEAT_MS);
  }

  /** End every stream (their browsers reconnect to another copy) and stop. */
  async stop(): Promise<void> {
    clearInterval(this.ticker);
    clearInterval(this.heartbeat);
    this.ticker = undefined;
    this.heartbeat = undefined;
    this.closeAll();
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
    stream.onClose(() => this.open.delete(held));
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

  private async drain(): Promise<void> {
    while (this.wanted) {
      this.wanted = false;
      if (this.open.size === 0) continue;
      try {
        this.push(await this.deps.live.payloadFor(this.viewers()));
        this.down = false;
      } catch (err) {
        // One line per outage; the browsers reconnect with backoff.
        if (!this.down) this.deps.log.warn('liveness.streams', { state: 'failed', message: err instanceof Error ? err.message : 'unknown' });
        this.down = true;
        this.closeAll();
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

  private closeAll(): void {
    for (const held of [...this.open]) held.stream.close();
  }

  private beat(): void {
    for (const held of this.open) held.stream.comment();
  }
}
