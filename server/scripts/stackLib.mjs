// What the smokes that run against the Compose TEST stack share (Story 13.3):
// where the stack listens, the dev key, the Meta API as a browser speaks to it,
// a pushed stream, a scripted captain aboard a game server, and the PASS / FAIL
// runner. A smoke reaches the stack only the way a browser or an operator
// could: HTTP to the Meta APIs, WebSockets to the game servers, the Portal's
// page, and `docker compose` for what an operator does — never Redis.
//
//   npm run stack:test          # Redis, two Meta APIs, two game servers, the Portal
//   node server/scripts/<a smoke>.mjs
//   npm run stack:test:down
//
// THE DEV KEY (AC 7 / AC 19). Bring the stack up with HC_DEV_KEY set and run a
// smoke with the SAME HC_DEV_KEY in its environment: `installDevKey()` then
// sends it as `Authorization: Bearer <key>` on every request to a Meta API (and
// to nothing else), and `portalUrl()` hands the browser the key the way a
// tester's link does — in the page URL's fragment. With no key set both do
// nothing, which is the everyday stack.

import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@colyseus/sdk';
import { FrameDecoder, MSG, PROTOCOL_VERSION, DEFAULT_CLASS_ID, DEFAULT_SHIFT, QUEUE_EVENT, TICKET_HEADER, drainSse } from '@salvo/shared';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const META = { A: 'http://localhost:2580', B: 'http://localhost:2581' };
export const OTHER = { A: 'B', B: 'A' };
export const GAME = ['localhost:2577', 'localhost:2578'];
export const PORTAL = 'http://localhost:5183';

/** The dev key this run was given; '' = the door is open. Never printed. */
export const DEV_KEY = (process.env.HC_DEV_KEY ?? '').trim();

const META_ORIGINS = Object.values(META);

function isMetaUrl(input) {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  return META_ORIGINS.some((origin) => url === origin || url.startsWith(`${origin}/`));
}

/** The real `fetch`, for a request that must go out WITHOUT the key. */
export const bareFetch = globalThis.fetch.bind(globalThis);

/** From here on every `fetch` to a Meta API carries the dev key, when this run
 *  has one. Requests to anything else are untouched. */
export function installDevKey() {
  if (DEV_KEY === '') return;
  globalThis.fetch = (input, init = {}) => {
    if (!isMetaUrl(input)) return bareFetch(input, init);
    const headers = new Headers(init.headers);
    if (!headers.has('authorization')) headers.set('Authorization', `Bearer ${DEV_KEY}`);
    return bareFetch(input, { ...init, headers });
  };
}

/** The Portal's address as a tester's link carries it: the key in the fragment. */
export function portalUrl(pathname = '/') {
  return `${PORTAL}${pathname}${DEV_KEY === '' ? '' : `#key=${encodeURIComponent(DEV_KEY)}`}`;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

export async function until(fn, timeoutMs, label, everyMs = 50) {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error(`timed out: ${label}`);
    await sleep(everyMs);
  }
}

export function within(promise, ms, label) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out: ${label}`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

// --- the Meta API, as a browser speaks to it -------------------------------------

export async function get(copy, pathAndQuery, init = {}) {
  const res = await fetch(`${META[copy]}${pathAndQuery}`, { ...init, signal: AbortSignal.timeout(15000) });
  return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
}

export async function post(copy, pathname, body, init = {}) {
  const res = await fetch(`${META[copy]}${pathname}`, {
    ...init,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
}

/** Today's join options, as the client sends them. */
export const joinOptions = (name) => ({ pv: PROTOCOL_VERSION, name, cls: DEFAULT_CLASS_ID, horn: 'standard', shift: DEFAULT_SHIFT });

/** `GET <path>` on a Meta API copy with `ticket` in its header — how a browser
 *  asks for a pushed stream (a ticket never rides a URL). */
export function askStream(copy, streamPath, ticket, init = {}) {
  return fetch(`${META[copy]}${streamPath}`, { ...init, headers: { [TICKET_HEADER]: ticket, ...(init.headers ?? {}) } });
}

/**
 * Open one pushed stream and keep everything it carries: `events` is every
 * event in order as `{ event, data, at }`; `ended` turns true when the stream
 * closes from either side; `close()` lets it go.
 */
export async function follow(copy, streamPath, ticket) {
  const ctrl = new AbortController();
  const res = await askStream(copy, streamPath, ticket, { signal: ctrl.signal });
  const stream = {
    copy, http: res.status, type: res.headers.get('content-type') ?? '', events: [], ended: false,
    close: () => ctrl.abort(),
    all: (name) => stream.events.filter((e) => e.event === name).map((e) => e.data),
    last: (name) => stream.all(name).at(-1) ?? null,
  };
  if (res.status !== 200) {
    stream.body = await res.json().catch(() => null);
    stream.ended = true;
    return stream;
  }
  void (async () => {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const drained = drainSse(buffer + decoder.decode(value, { stream: true }));
        buffer = drained.rest;
        for (const e of drained.events) stream.events.push({ event: e.event, data: JSON.parse(e.data), at: Date.now() });
      }
    } catch {
      /* closed by this script */
    }
    stream.ended = true;
  })();
  return stream;
}

/**
 * SOLO VS AI as a browser plays it (epic-13 amendment 15): the one join, kind
 * 'vsai', answers a
 * TICKET, and the seat is pushed down that ticket's stream — at once when a
 * game server has room, later when none has. The stream is opened on the
 * OTHER copy. Returns `{ ticket, via, stream }`; the caller reads the stream.
 */
export async function soloTicket(copy, name, extra = {}) {
  const res = await post(copy, '/queue/join', { ...joinOptions(name), kind: 'vsai', ...extra });
  assert(res.status === 200 && typeof res.body?.ticket === 'string', `POST /queue/join (kind vsai) on copy ${copy} answered ${res.status} ${JSON.stringify(res.body)}`);
  const stream = await follow(OTHER[copy], '/queue/stream', res.body.ticket);
  assert(stream.http === 200, `the solo ticket's stream on copy ${OTHER[copy]} answered ${stream.http}`);
  return { name, ticket: res.body.ticket, via: copy, stream };
}

/** Solo vs AI with room to be had: the ticket, then the seat it is pushed. */
export async function soloSeat(copy, name, extra = {}, timeoutMs = 20000) {
  const solo = await soloTicket(copy, name, extra);
  const pushed = await until(() => solo.stream.last(QUEUE_EVENT.seat) ?? solo.stream.last(QUEUE_EVENT.failed), timeoutMs, `${name}'s solo seat`);
  assert(pushed.seat, `${name}'s solo was told ${JSON.stringify(pushed)} instead of a seat`);
  return pushed.seat;
}

// --- a scripted captain aboard a game server --------------------------------------

/**
 * THE LOADED GATE. A formed match's countdown waits for every captain to say
 * their game is built (`MSG.loaded`), or 15 s for one who never does. A browser
 * says it once the game is on screen; a headless captain has nothing to build,
 * so it says it as soon as its welcome lands. Every scripted captain that
 * boards a formed match goes through here — or each match waits out the 15 s.
 */
export function sayLoaded(room) {
  room.onMessage(MSG.welcome, () => room.send(MSG.loaded));
}

/** Every room this run joined, for the teardown. */
const aboard = [];

/**
 * Consume a seat the way the browser does: a Client built for the address the
 * seat names. Resolves once the welcome has landed. `loaded: false` boards a
 * captain who never says their game is built (mapSmoke.mjs's slow browser).
 */
export async function board(seat, label = 'a captain', { loaded = true } = {}) {
  assert(GAME.includes(seat?.publicAddress), `${label}: the seat names "${seat?.publicAddress}", not one of this stack's game servers`);
  const room = await within(new Client(`ws://${seat.publicAddress}`).consumeSeatReservation(seat), 15000, `${label} boarding ${seat.publicAddress}`);
  const ctx = { room, seat, welcome: null, loading: null, frames: 0, results: null, leftCode: null };
  aboard.push(ctx);
  room.onMessage(MSG.welcome, (m) => (ctx.welcome = m));
  room.onMessage(MSG.loading, (m) => (ctx.loading = m));
  if (loaded) sayLoaded(room);
  const decoder = new FrameDecoder(); // one per room: it holds the stream's state
  room.onMessage(MSG.frame, (bytes) => { decoder.decode(bytes); ctx.frames += 1; });
  room.onMessage(MSG.results, (m) => (ctx.results = m));
  room.onMessage('*', () => undefined);
  room.onLeave((code) => (ctx.leftCode = code));
  await until(() => ctx.welcome !== null, 15000, `${label}'s welcome`);
  return ctx;
}

export const phaseOf = (ctx) => ctx.room.state?.matchPhase ?? 'unknown';

/** The roster as plain rows (the schema map the client receives). */
export function rosterOf(ctx) {
  const rows = [];
  ctx.room.state.players.forEach((meta, id) => rows.push({ id, name: meta.name, alive: meta.alive, placement: meta.placement }));
  return rows;
}

/** Leave every room this run is still aboard. Never throws. */
export async function leaveAll() {
  await Promise.all(
    aboard.splice(0).map((ctx) => (ctx.leftCode === null ? within(ctx.room.leave(true), 3000, 'leave').catch(() => undefined) : undefined)),
  );
}

// --- what an operator does ----------------------------------------------------------

/** `docker compose -f compose.test.yml <args>` from the repo root. */
export function compose(args, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    execFile('docker', ['compose', '-f', 'compose.test.yml', ...args], { cwd: REPO, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`docker compose ${args.join(' ')} failed: ${String(stderr || err.message).trim().slice(0, 400)}`));
      else resolve(stdout);
    });
  });
}

/** The log lines `level event {json}` a set of services printed, parsed. */
export async function logLines(services, event) {
  const out = await compose(['logs', '--no-color', '--no-log-prefix', ...services]);
  const lines = [];
  for (const line of out.split('\n')) {
    const at = line.indexOf(` ${event} {`);
    if (at === -1) continue;
    try {
      lines.push(JSON.parse(line.slice(at + event.length + 2)));
    } catch {
      /* not one of ours */
    }
  }
  return lines;
}

// --- the game servers' admission gates ----------------------------------------------

/**
 * A smoke proves a FLOW, not a machine: on a laptop's Docker VM a couple of
 * bot-filled matches are enough to push a game server's whole-server tick past
 * the admission gate's line, and a server that honestly closes makes the next
 * match WAIT — which is right, and is not what a flow smoke is timing. So every
 * smoke holds the gates open for its run through the game servers' dev-only
 * `POST /dev/tick` (HC_DEV_OPTIONS=1): `holdGates(0)` tells each gate its tick
 * reads 0 ms; `holdGates(null)` hands the gates back to their real readings.
 * admissionSmoke.mjs is the one that moves a gate on purpose. Never throws.
 */
export async function holdGates(p95) {
  await Promise.all(GAME.map((address) => bareFetch(`http://${address}/dev/tick`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p95 }), signal: AbortSignal.timeout(5000),
  }).then((res) => res.body?.cancel(), () => undefined)));
}

// --- the runner -------------------------------------------------------------------

/** Fail fast, with the cause, when the stack is not up (or not this one). */
export async function stackIsUp() {
  for (const url of [`${META.A}/health`, `${META.B}/health`, ...GAME.map((g) => `http://${g}/health`), `${PORTAL}/`]) {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) }).catch(() => null);
    assert(res?.ok, `${url} did not answer — bring the test stack up first: npm run stack:test`);
  }
}

/**
 * Run `steps` ([label, fn] pairs) in order, one PASS / FAIL line each; the
 * first FAIL ends the run. `teardown` always runs. Exits the process.
 */
export async function run(name, steps, teardown = async () => undefined) {
  let failed = false;
  try {
    await stackIsUp();
    await holdGates(0);
    for (const [label, fn] of steps) {
      try {
        console.log(`PASS ${label} — ${await fn()}`);
      } catch (err) {
        failed = true;
        console.log(`FAIL ${label} — ${err instanceof Error ? err.message : String(err)}`);
        break;
      }
    }
  } catch (err) {
    failed = true;
    console.log(`FAIL ${name} could not start — ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    await leaveAll();
    await teardown().catch((err) => console.log(`WARN teardown: ${err instanceof Error ? err.message : String(err)}`));
    await holdGates(null);
  }
  console.log(failed ? `${name}: FAILED` : `${name}: all steps passed`);
  process.exit(failed ? 1 : 0);
}
