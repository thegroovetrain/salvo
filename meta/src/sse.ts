// A PUSHED STREAM (Story 13.3; epic-13 amendment 13): server-sent events over a
// plain HTTP response. The Meta API pushes the queue's (and, next, a lobby's)
// live state down one of these per waiting browser; every action stays an
// ordinary POST.
//
// PROXIES. A proxy in front of the Meta API may buffer a response until it is
// "done", or close one that goes quiet: the headers below switch buffering off,
// the headers are flushed at once with a first comment line behind them, and
// the owner of the stream sends `comment()` as a heartbeat.

import type { Response } from 'express';
import { SSE_HEARTBEAT, encodeSseEvent } from '@salvo/shared';

export interface SseStream {
  /** Push one event. A no-op once the stream is closed. */
  send(event: string, data: unknown): void;
  /** Push a comment line — bytes a reader ignores. */
  comment(): void;
  /** End the stream from this side. */
  close(): void;
  /** Called once when the stream is over, whichever side ended it — on the
   *  next microtask when it is over already. */
  onClose(listener: () => void): void;
}

/**
 * HOW MUCH UNREAD OUTPUT ONE STREAM MAY HOLD, bytes. A browser that stops
 * reading (a stalled connection) makes every write wait in this process's
 * memory; past this the stream is cut, and the browser's reconnect loop — with
 * the outcome waiting in Redis under its ticket — picks the wait back up.
 * Everything a stream normally carries is a few hundred bytes.
 */
export const SSE_MAX_BUFFERED_BYTES = 64 * 1024;

/** True when the browser is already gone: the route's own Redis read ran
 *  while it left, and the response's `close` has fired before anyone listened. */
function alreadyClosed(res: Response): boolean {
  return res.destroyed || res.writableEnded || res.socket === null || res.socket.destroyed;
}

/** Start a stream on `res`. Nothing else may write to `res` afterwards. */
export function openSse(res: Response): SseStream {
  // A browser that left before the stream opened is a stream that is over from
  // the start: nothing is written, and every close listener runs at once — so
  // whoever holds the stream lets go of it and no captain is vouched for by a
  // connection that no longer exists.
  let closed = alreadyClosed(res);
  const listeners: Array<() => void> = [];
  const over = (): void => {
    if (closed) return;
    closed = true;
    for (const listener of listeners) listener();
  };
  const write = (chunk: string): void => {
    if (closed) return;
    res.write(chunk);
    // A reader that stopped reading: cut it, and it is over from here.
    if (res.writableLength > SSE_MAX_BUFFERED_BYTES) {
      res.destroy();
      over();
    }
  };
  if (!closed) {
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    });
    res.flushHeaders();
    res.write(SSE_HEARTBEAT);
    res.on('close', over);
  }
  return {
    send(event, data) {
      write(encodeSseEvent(event, data));
    },
    comment() {
      write(SSE_HEARTBEAT);
    },
    close() {
      if (!closed) res.end();
    },
    onClose(listener) {
      if (closed) queueMicrotask(listener);
      else listeners.push(listener);
    },
  };
}
