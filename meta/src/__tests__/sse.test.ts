// A pushed stream on a real HTTP response (sse.ts): a browser that left while
// the route was still reading Redis is a closed stream from the start, and a
// browser that stops reading is not buffered for without bound.

import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { connect } from 'node:net';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { SSE_MAX_BUFFERED_BYTES, openSse, type SseStream } from '../sse.js';
import { waitFor } from './httpHarness.js';

const servers: Array<{ close(): void; closeAllConnections(): void }> = [];
afterEach(() => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    s.close();
  }
});

/** One route: `before` runs first (the route's Redis read), then the stream
 *  opens and is handed to `opened`. */
async function serve(before: (req: express.Request) => Promise<void>, opened: (stream: SseStream) => void): Promise<string> {
  const app = express();
  app.get('/s', async (req, res) => {
    await before(req);
    opened(openSse(res));
  });
  const server = app.listen(0);
  await once(server, 'listening');
  servers.push(server);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe('a stream whose browser left before it opened', () => {
  it('is over from the start: its close listener runs, though the close happened first', async () => {
    let gone: Promise<unknown> | undefined;
    let started = false;
    let letGo: () => void = () => undefined;
    const held = new Promise<void>((r) => (letGo = r));
    let closes = 0;
    const base = await serve(
      async (req) => {
        gone = once(req.socket, 'close');
        started = true;
        await held; // the route is still reading Redis...
      },
      (stream) => stream.onClose(() => closes++),
    );
    const ctrl = new AbortController();
    const asked = fetch(`${base}/s`, { signal: ctrl.signal }).catch(() => undefined);
    await waitFor(() => started, 'the route to start');
    ctrl.abort(); // ...when the browser leaves
    await gone;
    letGo();
    await asked;
    await waitFor(() => closes === 1, 'the close listener');
    expect(closes).toBe(1);
  });
});

describe('a browser that stops reading', () => {
  it('is let go once its unread output passes the bound, rather than buffered for without end', async () => {
    let stream: SseStream | undefined;
    let closed = false;
    const base = await serve(async () => undefined, (s) => {
      stream = s;
      s.onClose(() => (closed = true));
    });
    const { port } = new URL(base);
    const socket = connect(Number(port), '127.0.0.1');
    await once(socket, 'connect');
    socket.write(`GET /s HTTP/1.1\r\nHost: localhost\r\n\r\n`);
    await waitFor(() => stream !== undefined, 'the stream to open');
    socket.pause(); // never reads again
    const chunk = 'x'.repeat(64 * 1024);
    // Far more than any socket buffer holds, and far past the bound.
    for (let i = 0; i < 2000 && !closed; i++) {
      stream?.send('big', chunk);
      await new Promise((r) => setImmediate(r));
    }
    expect(closed).toBe(true);
    expect(SSE_MAX_BUFFERED_BYTES).toBeGreaterThan(0);
    socket.destroy();
  });
});
