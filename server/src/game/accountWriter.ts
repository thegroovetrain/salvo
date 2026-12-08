// THE ACCOUNT WRITER PORT (Story 8.21) — where a finished match's
// `MatchRecord` goes. This story ships the port and the NullWriter only: no
// store, no queue, no retry, no env var. Epic 9 branches `createAccountWriter()`
// to a real writer, and AR33's FIFO + retry-once + flush-on-shutdown belong to
// THAT writer (a NullWriter cannot fail, so there is nothing to retry).
//
// The room hands records over FIRE-AND-FORGET (ArenaRoom, under the
// `match.end` latch): `recordMatch` is never awaited on the tick, and a
// rejection is logged as `account.write.failed`. ZERO Colyseus imports.

import type { MatchRecord } from './matchRecord.js';

export interface AccountWriter {
  /** Persist one finished match. Must not be awaited on the tick. */
  recordMatch(record: MatchRecord): Promise<void>;
  /** Drain anything in flight (graceful shutdown). */
  flush(): Promise<void>;
}

/** The writer that writes nothing: both calls resolve at once, nothing kept. */
export class NullWriter implements AccountWriter {
  recordMatch(_record: MatchRecord): Promise<void> {
    return Promise.resolve();
  }

  flush(): Promise<void> {
    return Promise.resolve();
  }
}

/**
 * Where a record goes when this server is on the link (Story 13.3): one
 * function that takes a finished match. The link supplies it (link.ts sends
 * the record to the Meta API through Redis); this module never learns how.
 */
export type RecordSink = (record: MatchRecord) => Promise<void>;

/** The writer that hands every record to a sink. `flush` waits for the
 *  hand-overs still in flight and never rejects. */
export class SinkWriter implements AccountWriter {
  private readonly inFlight = new Set<Promise<void>>();

  constructor(private readonly sink: RecordSink) {}

  recordMatch(record: MatchRecord): Promise<void> {
    const sent = this.sink(record);
    this.inFlight.add(sent);
    const done = (): void => void this.inFlight.delete(sent);
    sent.then(done, done);
    return sent;
  }

  async flush(): Promise<void> {
    await Promise.allSettled([...this.inFlight]);
  }
}

// --- registry (the metrics.ts module-seam pattern) ----------------------------

let writer: AccountWriter = new NullWriter();
/** The server build stamped on every record (root package.json), registered
 *  at boot beside the writer; '' in tests and anywhere nothing registered it. */
let gameVersion = '';

/** The installed writer (the NullWriter unless boot or a test installed one). */
export function getAccountWriter(): AccountWriter {
  return writer;
}

/** Install a writer — the boot path and the tests' seam. */
export function setAccountWriter(w: AccountWriter): void {
  writer = w;
}

export function getGameVersion(): string {
  return gameVersion;
}

export function setGameVersion(v: string): void {
  gameVersion = v;
}

/** THE BOOT FACTORY: nothing else in the server chooses a writer. With a sink
 *  (a server on the link, Story 13.3) every record goes to it; without one (a
 *  stand-alone server) the NullWriter. */
export function createAccountWriter(sink?: RecordSink): AccountWriter {
  return sink === undefined ? new NullWriter() : new SinkWriter(sink);
}
