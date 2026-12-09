// `POST /dev/tick` (devTick.ts): the dev-only way a smoke moves the admission
// gate. Proven here: it is mounted under HC_DEV_OPTIONS=1 and NEVER otherwise,
// a malformed body is refused without touching anything, and a good one sets
// or clears the override the gate reads.
import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { ADMISSION_GATE } from '../admission.js';
import { devRoutesEnabled, mountDevRoutes, readDevTick } from '../devTick.js';
import { resetMetrics, serverLoad } from '../metrics.js';

type Handler = (req: Request, res: Response) => void;

class FakeApp {
  routes = new Map<string, Handler>();
  post(path: string, handler: Handler): this {
    this.routes.set(path, handler);
    return this;
  }
}

interface Answer {
  status: number;
  body: unknown;
}

/** Run a mounted handler against one request body, as express would. */
function send(handler: Handler, raw: string): Answer {
  const req = Object.assign(new EventEmitter(), { setEncoding: () => undefined });
  const answer: Answer = { status: 200, body: undefined };
  const res = {
    status(code: number) {
      answer.status = code;
      return res;
    },
    json(body: unknown) {
      answer.body = body;
      return res;
    },
  };
  handler(req as unknown as Request, res as unknown as Response);
  if (raw !== '') req.emit('data', raw);
  req.emit('end');
  return answer;
}

function mounted(): Handler {
  const app = new FakeApp();
  mountDevRoutes(app as never, { HC_DEV_OPTIONS: '1' });
  const handler = app.routes.get('/dev/tick');
  if (handler === undefined) throw new Error('not mounted');
  return handler;
}

/** The gate's two lines, as the route must answer them. */
const LINES = { closeAbove: ADMISSION_GATE.closeAboveMs, reopenBelow: ADMISSION_GATE.reopenBelowMs };

afterEach(() => resetMetrics());

describe('the dev routes mount decision', () => {
  it('mounts only for exactly HC_DEV_OPTIONS=1 (fail closed)', () => {
    expect(devRoutesEnabled({ HC_DEV_OPTIONS: '1' })).toBe(true);
    for (const value of [undefined, '', '0', 'true', 'yes', ' 1', '1 ']) {
      expect(devRoutesEnabled({ HC_DEV_OPTIONS: value })).toBe(false);
    }
  });

  it('adds no route at all without it', () => {
    for (const env of [{}, { HC_DEV_OPTIONS: 'true' }]) {
      const app = new FakeApp();
      expect(mountDevRoutes(app as never, env)).toBe(false);
      expect(app.routes.size).toBe(0);
    }
  });

  it('adds the route with it', () => {
    const app = new FakeApp();
    expect(mountDevRoutes(app as never, { HC_DEV_OPTIONS: '1' })).toBe(true);
    expect([...app.routes.keys()]).toEqual(['/dev/tick']);
  });
});

describe('reading a /dev/tick body', () => {
  it('takes a number or null', () => {
    expect(readDevTick('{"p95": 41.5}')).toEqual({ ok: true, p95: 41.5 });
    expect(readDevTick('{"p95": 0}')).toEqual({ ok: true, p95: 0 });
    expect(readDevTick('{"p95": null}')).toEqual({ ok: true, p95: null });
  });

  it('refuses everything else', () => {
    for (const raw of ['', '{not json', 'null', '7', '"7"', '[]', '{}', '{"p95":"7"}', '{"p95":-1}', '{"p95":true}', '{"p95":1e999}']) {
      expect(readDevTick(raw)).toEqual({ ok: false });
    }
  });
});

describe('POST /dev/tick', () => {
  it("sets the override the gate reads, null clears it, and both answer the gate's lines", () => {
    const handler = mounted();
    expect(send(handler, '{"p95": 55}')).toEqual({ status: 200, body: { ok: true, p95: 55, lines: LINES } });
    expect(serverLoad()).toMatchObject({ p50: 55, p95: 55, max: 55, forced: true });
    expect(send(handler, '{"p95": null}')).toEqual({ status: 200, body: { ok: true, p95: null, lines: LINES } });
    expect(serverLoad().forced).toBeUndefined();
  });

  it('answers a malformed body 400 and changes nothing', () => {
    const handler = mounted();
    send(handler, '{"p95": 55}');
    expect(send(handler, '{"p95": "high"}').status).toBe(400);
    expect(send(handler, '').status).toBe(400);
    expect(send(handler, 'x'.repeat(5000)).status).toBe(400);
    expect(serverLoad()).toMatchObject({ p95: 55, forced: true });
  });
});
