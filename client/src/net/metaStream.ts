// A PUSHED STREAM FROM THE META API, FOLLOWED (Story 13.3; epic-13 amendment
// 13). The queue and a private lobby each hold ONE server-sent-events stream on
// which the Meta API pushes what the captain is waiting on. This is the loop
// both share: open it, hand each event to the caller, and re-open it with the
// same path and ticket when it drops.
//
// The stream is read with `fetch`, not `EventSource`, so headers can ride it:
// the captain's ticket (TICKET_HEADER — a bearer capability, so never in the
// URL, where logs and proxies keep it) and the dev key (AC 19).
//
// A CAPTAIN IS "HERE" WHILE THEIR STREAM IS OPEN. If it drops, the Meta API
// keeps their place for a short grace and this loop reconnects — to whichever
// Meta API copy answers; whatever happened meanwhile (a seat, most of all) is
// waiting under their ticket. If it cannot get back in time, the wait is over.

import { TICKET_HEADER, drainSse, type SseEvent } from '@salvo/shared/metaApi';
import { metaFetch } from './meta.js';

/**
 * THE STREAM'S CLOCKS, in ms. Transport only — nothing a player waits on.
 *
 * `giveUpAfter` is how long a dropped stream is retried before the wait fails,
 * by default. A stream that HOLDS A PLACE (a queue ticket, a lobby berth)
 * retries for `outlastGrace` instead: LONGER than the Meta API's presence
 * grace (10 s — meta/src/queueService.ts `presenceGraceMs`, which the lobbies
 * share), so the client never drops a ticket the server still holds (a ghost
 * seat, two berths). Past the grace the server has dropped the place itself,
 * and whoever gives up after a lost transport sends a best-effort leave too.
 *
 * "Dropped" counts until the stream carries a byte (an event or a heartbeat):
 * a 200 that closes before any byte is a drop like any other, so it backs off
 * and counts toward giving up (amendment 37: never a request loop).
 */
export const META_STREAM = {
  /** The stream must answer (its headers) this soon. */
  connectTimeout: 5000,
  /** An open stream that goes this long without a byte is treated as dropped.
   *  The Meta API sends a heartbeat every 5 s. */
  stallTimeout: 20_000,
  /** The first retry waits this long; each one after waits twice as long... */
  retryFirst: 250,
  /** ...up to this. */
  retryMax: 2000,
  giveUpAfter: 6000,
  /** The give-up for a stream that holds a place: past the Meta API's 10 s
   *  presence grace (see above). */
  outlastGrace: 12_000,
} as const;

/**
 * Why a followed stream is over without the value it was waited on for:
 *   refused  the Meta API no longer knows the ticket
 *   lost     the stream dropped and could not be got back in time
 *   aborted  the caller's own signal ended the wait
 */
export class StreamOver extends Error {
  readonly kind: 'refused' | 'lost' | 'aborted';
  constructor(kind: 'refused' | 'lost' | 'aborted') {
    super(`stream ${kind}`);
    this.name = 'StreamOver';
    this.kind = kind;
  }
}

export interface FollowOptions<T> {
  /** The stream's path on the Meta API. */
  path: string;
  /** The captain's ticket: sent in TICKET_HEADER on every (re)connect. */
  ticket: string;
  /** Aborting it ends the wait with `StreamOver('aborted')`. */
  signal: AbortSignal;
  /** How long a dropped stream is retried (ms); `META_STREAM.giveUpAfter`
   *  when unset. */
  giveUpAfter?: number;
  /**
   * One event off the stream. Return a value to end the wait with it; return
   * `undefined` to keep waiting; THROW to end the wait with that error.
   */
  onEvent(event: SseEvent): T | undefined;
}

/** What `onEvent` threw, carried out past the "a dropped stream is retried"
 *  catch so it ends the wait instead. */
class Final {
  constructor(readonly error: unknown) {}
}

/** Read events until `onEvent` returns a value (returned) or the stream ends
 *  (null). `alive` is called on every chunk that carries a byte, heartbeats
 *  included. */
async function readEvents<T>(body: ReadableStream<Uint8Array>, o: FollowOptions<T>, alive: () => void): Promise<T | null> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return null;
    if (value.byteLength === 0) continue;
    alive();
    const drained = drainSse(buffer + decoder.decode(value, { stream: true }));
    buffer = drained.rest;
    for (const event of drained.events) {
      let got: T | undefined;
      try {
        got = o.onEvent(event);
      } catch (err) {
        throw new Final(err);
      }
      if (got !== undefined) return got;
    }
  }
}

/**
 * Open the stream once and follow it. Resolves the value, or NULL when the
 * stream dropped (could not open, ended, errored, stalled) and may be retried.
 * Throws a `Final` when the wait is over.
 */
async function followOnce<T>(o: FollowOptions<T>, alive: () => void): Promise<T | null> {
  const ctrl = new AbortController();
  const abort = (): void => ctrl.abort();
  o.signal.addEventListener('abort', abort);
  let watchdog = setTimeout(abort, META_STREAM.connectTimeout);
  const arm = (): void => {
    clearTimeout(watchdog);
    watchdog = setTimeout(abort, META_STREAM.stallTimeout);
  };
  const beat = (): void => {
    arm();
    alive();
  };
  try {
    const res = await metaFetch(o.path, { signal: ctrl.signal, headers: { [TICKET_HEADER]: o.ticket } });
    if (res.status === 404 || res.status === 400) throw new Final(new StreamOver('refused'));
    if (!res.ok || res.body === null) return null;
    arm(); // the stream answered; it counts as back only once a byte arrives
    return await readEvents(res.body, o, beat);
  } catch (err) {
    if (err instanceof Final) throw err;
    return null;
  } finally {
    clearTimeout(watchdog);
    o.signal.removeEventListener('abort', abort);
    ctrl.abort(); // whatever is left of the response is not wanted
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}

async function followLoop<T>(o: FollowOptions<T>): Promise<T> {
  let lostAt: number | null = null;
  let delay: number = META_STREAM.retryFirst;
  const alive = (): void => {
    lostAt = null;
    delay = META_STREAM.retryFirst;
  };
  for (;;) {
    const got = await followOnce(o, alive);
    if (got !== null) return got;
    if (o.signal.aborted) throw new StreamOver('aborted');
    const now = Date.now();
    lostAt ??= now;
    if (now - lostAt + delay > (o.giveUpAfter ?? META_STREAM.giveUpAfter)) throw new StreamOver('lost');
    await sleep(delay, o.signal);
    delay = Math.min(delay * 2, META_STREAM.retryMax);
  }
}

/**
 * Follow a stream until `onEvent` returns a value, re-opening it when it
 * drops. No timeout on the wait itself, deliberately: what a captain waits on
 * (a queue's hold, a lobby's host) has no bound this module knows. The exits
 * are the value, whatever `onEvent` throws, and a `StreamOver`.
 */
export async function followStream<T>(o: FollowOptions<T>): Promise<T> {
  try {
    return await followLoop(o);
  } catch (err) {
    throw err instanceof Final ? err.error : err;
  }
}
