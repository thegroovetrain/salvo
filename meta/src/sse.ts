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
  /** Called once when the stream is over, whichever side ended it. */
  onClose(listener: () => void): void;
}

/** Start a stream on `res`. Nothing else may write to `res` afterwards. */
export function openSse(res: Response): SseStream {
  let closed = false;
  const listeners: Array<() => void> = [];
  res.status(200).set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
    Connection: 'keep-alive',
  });
  res.flushHeaders();
  res.write(SSE_HEARTBEAT);
  res.on('close', () => {
    if (closed) return;
    closed = true;
    for (const listener of listeners) listener();
  });
  return {
    send(event, data) {
      if (!closed) res.write(encodeSseEvent(event, data));
    },
    comment() {
      if (!closed) res.write(SSE_HEARTBEAT);
    },
    close() {
      if (!closed) res.end();
    },
    onClose(listener) {
      listeners.push(listener);
    },
  };
}
