// A COPY'S OPEN STREAMS (Story 13.3; epic-13 amendment 13) — the one thing a
// Meta API copy holds that is not in Redis: which waiting browsers are
// connected to IT. Nothing is decided from this map; it only says where to
// push. The queue's streams and the lobbies' streams are each one of these.
//
// ONE RULE DRIVES EVERY PUSH: read each open stream's ticket from Redis and
// push what its state says (the owner's `refresh`). It runs once a second —
// which is also what keeps each waiting captain "seen": the read vouches for
// every ticket it asks about — and at once whenever any copy says something
// changed. A captain's POSTs land on OTHER copies, so that word arrives over a
// Redis channel; and because a published message reaches only whoever is
// listening at that instant, it carries NO state. A missed one costs a second,
// never a seat: the seat is in Redis under the ticket, and the next read finds
// it.

import type { LogFields } from './log.js';
import type { PushPort } from './pushPort.js';
import type { SseStream } from './sse.js';

/** How often an open stream gets a comment line, so no proxy idles it out
 *  while nothing is changing. */
export const STREAM_HEARTBEAT_MS = 5000;

const DEFAULT_TICK_MS = 1000;

export interface HubLog {
  warn(event: string, fields?: LogFields): void;
}

export interface HubDeps {
  push: PushPort;
  /** The channel "something changed — re-read" arrives on. */
  channel: string;
  /** Names this hub in its one log line (`<name>.streams`). */
  name: string;
  log: HubLog;
  /**
   * Read every open ticket from Redis and push what its state says. `always`
   * is true when something changed (or a stream just attached), false on the
   * once-a-second re-read.
   */
  refresh(tickets: string[], always: boolean): Promise<void>;
  /** A stream closed (not replaced, not ended by `end`): the last "seen", so
   *  the presence grace runs from now. */
  onDetach(ticket: string): void;
  /** Test seams; the defaults are 1 Hz and the heartbeat above. */
  tickMs?: number;
  heartbeatMs?: number;
}

export class StreamHub {
  private readonly open = new Map<string, SseStream>();
  private ticker: ReturnType<typeof setInterval> | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private subscribed = false;
  /** A refresh that is wanted: null = none; true = something changed, false =
   *  only the once-a-second re-read. */
  private wanted: boolean | null = null;
  private refreshing: Promise<void> | undefined;
  private down = false;

  constructor(private readonly deps: HubDeps) {}

  async start(): Promise<void> {
    this.ticker ??= setInterval(() => this.request(false), this.deps.tickMs ?? DEFAULT_TICK_MS);
    this.heartbeat ??= setInterval(() => this.beat(), this.deps.heartbeatMs ?? STREAM_HEARTBEAT_MS);
    if (this.subscribed) return;
    this.subscribed = true;
    await this.deps.push.subscribe(this.deps.channel, () => this.request(true));
  }

  /** End every stream (their browsers reconnect to another copy, inside the
   *  presence grace) and stop the tickers. */
  async stop(): Promise<void> {
    clearInterval(this.ticker);
    clearInterval(this.heartbeat);
    this.ticker = undefined;
    this.heartbeat = undefined;
    for (const stream of [...this.open.values()]) stream.close();
    await this.refreshing;
  }

  /** How many streams this copy holds. */
  get size(): number {
    return this.open.size;
  }

  get(ticket: string): SseStream | undefined {
    return this.open.get(ticket);
  }

  /**
   * Hold `stream` for `ticket` and push its state at once. The stream is
   * registered BEFORE the read, so an outcome written in between is found
   * either by the read or by the nudge that follows it — never by neither.
   * A second stream for the same ticket (a reconnect that beat the old
   * socket's close) replaces the first.
   */
  async attach(ticket: string, stream: SseStream): Promise<void> {
    this.open.get(ticket)?.close();
    this.open.set(ticket, stream);
    stream.onClose(() => this.detach(ticket, stream));
    this.request(true);
    await this.settled();
  }

  /** The stream's last word has been pushed: let go of it and end it. */
  end(ticket: string): void {
    const stream = this.open.get(ticket);
    if (stream === undefined) return;
    this.open.delete(ticket);
    stream.close();
  }

  private detach(ticket: string, stream: SseStream): void {
    if (this.open.get(ticket) !== stream) return;
    this.open.delete(ticket);
    this.deps.onDetach(ticket);
  }

  /** Ask for a refresh of every open stream. Coalesced and serialized: one
   *  runs at a time (so a later read's push is never overtaken by an earlier
   *  one's), and any number of asks meanwhile become one more. */
  request(always: boolean): void {
    this.wanted = this.wanted === true ? true : always;
    if (this.refreshing !== undefined) return;
    this.refreshing = this.drain().finally(() => {
      this.refreshing = undefined;
      if (this.wanted !== null) this.request(this.wanted);
    });
  }

  /** Resolves once no refresh is running or wanted (the tests). */
  async settled(): Promise<void> {
    while (this.refreshing !== undefined) await this.refreshing;
  }

  private async drain(): Promise<void> {
    while (this.wanted !== null) {
      const always = this.wanted;
      this.wanted = null;
      try {
        const tickets = [...this.open.keys()];
        if (tickets.length > 0) await this.deps.refresh(tickets, always);
        this.down = false;
      } catch (err) {
        // One line per outage; the streams stay open and the next tick retries.
        if (!this.down) this.deps.log.warn(`${this.deps.name}.streams`, { state: 'failed', message: err instanceof Error ? err.message : 'unknown' });
        this.down = true;
      }
    }
  }

  private beat(): void {
    for (const stream of this.open.values()) stream.comment();
  }
}
