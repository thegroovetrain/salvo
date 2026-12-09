// A Meta API copy OVER HTTP, for the route tests: harness.ts's copy behind the
// real Express app on an ephemeral port, every route family mounted as index.ts
// mounts it. Two of these over one world are two copies behind a load balancer
// with no sticky sessions — a captain's POSTs go to one and their stream to the
// other.

import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { TICKET_HEADER, drainSse, type SseEvent } from '@salvo/shared';
import { createApp } from '../app.js';
import { SOLO_CREATE_WINDOW_MS, createGate, joinGate } from '../createThrottle.js';
import { keyDoor } from '../door.js';
import { LiveCounts } from '../liveness.js';
import type { LobbyStreams } from '../lobbyStreams.js';
import type { QueueStreams } from '../queueStreams.js';
import { metaCopy, type CopyOptions, type MetaCopy, type World } from './harness.js';

export const PORTAL = 'http://portal.test';
/** The limits' rolling window, as the gates are built with it here. */
export const WINDOW = SOLO_CREATE_WINDOW_MS;

export interface HttpOptions extends CopyOptions {
  devKey?: string;
  /** The match-start limit (solo + lobby create); 0 / absent = off. */
  createLimit?: number;
  /** The queue join's own limit; 0 / absent = off. */
  joinLimit?: number;
  proxyHops?: number;
  /** Mount `/dev/*`. */
  dev?: boolean;
  /** Start every ticker at this period (ms). Absent = nothing ticks: the test
   *  steps by hand, or waits on nothing. */
  tickMs?: number;
}

export interface HttpCopy {
  base: string;
  copy: MetaCopy;
  queueStreams: QueueStreams;
  lobbyStreams: LobbyStreams;
  close(): Promise<void>;
}

const open: Array<() => Promise<void>> = [];

/** Close every copy and stream a test opened. Call from `afterEach`. */
export async function closeAll(): Promise<void> {
  await Promise.all(open.splice(0).map((close) => close()));
}

function ticking(o: HttpOptions): CopyOptions {
  if (o.tickMs === undefined) return o;
  const fast = { tickMs: o.tickMs, kickRetryMs: 5 };
  return {
    ...o,
    queueTiming: { ...fast, ...o.queueTiming },
    lobbyTiming: { ...fast, ...o.lobbyTiming },
    lineTiming: { ...fast, ...o.lineTiming },
  };
}

export async function bootHttp(w: World, o: HttpOptions = {}): Promise<HttpCopy> {
  const copy = metaCopy(w, ticking(o));
  const streamTicks = o.tickMs === undefined ? { heartbeatMs: 20 } : { tickMs: o.tickMs, heartbeatMs: o.tickMs };
  const queueStreams = copy.queueStreams(streamTicks);
  const lobbyStreams = copy.lobbyStreams(streamTicks);
  if (o.tickMs !== undefined) copy.start();
  await queueStreams.start();
  await lobbyStreams.start();
  const door = keyDoor(o.devKey);
  const gates = { counters: w.counters, log: copy.log, windowMs: WINDOW };
  const admitCreate = createGate({ ...gates, limit: o.createLimit ?? 0 });
  const admitJoin = joinGate({ ...gates, limit: o.joinLimit ?? 0 });
  const servers = o.servers ?? (() => Promise.resolve(w.servers));
  const queueCounts = () => copy.queue.liveCounts();
  const aboard = () => copy.lobbies.aboard();
  const app = createApp({
    build: { version: '9.9.9-test', build: 'abc123' },
    portalOrigins: [PORTAL],
    proxyHops: o.proxyHops,
    play: { solo: (c) => copy.queue.solo(c), door, admitCreate },
    queue: { queue: copy.queue, streams: queueStreams, door, admitJoin },
    lobby: { lobbies: copy.lobbies, streams: lobbyStreams, door, admitCreate },
    live: { live: new LiveCounts({ servers, queue: queueCounts, lobbies: aboard, counters: w.counters, now: () => w.clock.now }) },
    dev: o.dev === true
      ? { former: o.former ?? w.former, door, servers, metaId: 'meta-test', queue: queueCounts, lobbies: aboard, line: () => copy.line.held() }
      : undefined,
  });
  const server: Server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', () => r()));
  const close = async (): Promise<void> => {
    await queueStreams.stop();
    await lobbyStreams.stop();
    await copy.stop();
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  };
  open.push(close);
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, copy, queueStreams, lobbyStreams, close };
}

export function post(base: string, path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: PORTAL, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

export async function waitFor<T>(read: () => T | undefined | false, label: string, timeoutMs = 2000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = read();
    if (v !== undefined && v !== false) return v;
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

export interface Reading {
  res: Response;
  events: SseEvent[];
  /** Resolves when the server ends the stream. */
  ended: Promise<void>;
  /** The first event named `event` at or after index `from`, once it arrives. */
  next(event: string, from?: number): Promise<SseEvent>;
  /** The names of every event so far, in order. */
  names(): string[];
  abort(): void;
}

async function drain(res: Response, events: SseEvent[]): Promise<void> {
  if (res.body === null) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      const drained = drainSse(buffer + decoder.decode(value, { stream: true }));
      buffer = drained.rest;
      events.push(...drained.events);
    }
  } catch {
    /* aborted by the test */
  }
}

/** `GET <path>` with the ticket in its header — how a browser asks for a
 *  stream. Answered with whatever the copy says; nothing is read. */
export function askStream(base: string, path: string, ticket: string, init: RequestInit & { headers?: Record<string, string> } = {}): Promise<Response> {
  return fetch(`${base}${path}`, { ...init, headers: { [TICKET_HEADER]: ticket, ...init.headers } });
}

/** Open `GET <path>` with the ticket in its header on a copy and read it as a
 *  browser would. */
export async function readStream(base: string, path: string, ticket: string, headers: Record<string, string> = {}): Promise<Reading> {
  const ctrl = new AbortController();
  const res = await askStream(base, path, ticket, { signal: ctrl.signal, headers: { Origin: PORTAL, ...headers } });
  const events: SseEvent[] = [];
  const ended = drain(res, events);
  open.push(async () => ctrl.abort());
  return {
    res,
    events,
    ended,
    next: (event, from = 0) => waitFor(() => events.slice(from).find((e) => e.event === event), `a "${event}" event`),
    names: () => events.map((e) => e.event),
    abort: () => ctrl.abort(),
  };
}

/**
 * Let `ms` of the world's clock pass the way time really does: a little at a
 * time, with the copies' tickers (period `tickMs`) running in between — so an
 * open stream keeps vouching for its captain exactly as it would over real
 * seconds.
 */
export async function pass(w: World, ms: number, tickMs: number): Promise<void> {
  for (let left = ms; left > 0; left -= 4000) {
    w.clock.advance(Math.min(left, 4000));
    await new Promise((r) => setTimeout(r, tickMs * 3));
  }
}
