// LOAD TEST (Story 7-8, task 2; rewritten for three services by Story 13.3) —
// the load leg of AR12 / NFR10.
//
// A real-socket connection SPIKE against a running stack, driving real `"i"`
// input traffic at the real 20 Hz cadence, asserting against the SAME numbers
// ops will watch: the game servers' announcements, read from the Meta API's
// key-gated `GET /dev/servers` (epic-13 amendment 14 a — there is no public
// `/metrics`). Not a unit test and not a smoke — the
// smokes prove a flow is CORRECT, this proves a game server stays INSIDE its
// tick budget while a plausible worst-minute of arrivals lands on it at once.
//
// ============================================================================
// THE PATH A CAPTAIN TAKES (Story 13.3)
// ============================================================================
//
// Exactly a browser's: every captain asks the META API for a seat —
// `POST /queue/join` then the pushed `GET /queue/stream` (the seat arrives as
// the stream's `seat` event), or `POST /queue/join` with kind 'vsai' (a ticket, then the same
// stream) — and then connects straight to the GAME SERVER the seat names. A
// match that is ready while every game server is full or closed WAITS for
// room (amendment 15), so a spike past the stack's capacity shows up here as
// seats that arrive late, not as failures. Nothing here
// knocks on a game server's own door; it has none. There is no self-boot: the
// game server is never a stand-alone program in front of players any more, so
// this runs against a stack that is already up.
//
//   npm run stack:test                              # the local test stack
//   node server/scripts/loadTest.mjs                # Meta API http://localhost:2580
//   HC_LOAD_META=https://meta-host HC_DEV_KEY=… node server/scripts/loadTest.mjs --assert
//   npm run stack:test:down
//
// HC_DEV_KEY, when set, rides every Meta API request as `Authorization: Bearer
// <key>` (the door, AC 7). It never goes to a game server. The Meta API must
// run with HC_DEV_OPTIONS=1: the numbers come from its `/dev/servers`.
//
// ============================================================================
// THE DECLARED THRESHOLD, AND WHY IT IS THAT NUMBER
// ============================================================================
//
//   tick p95 <= HC_LOAD_P95_MS (default 40 ms) on EVERY game server the seats
//   named — REPORT-ONLY unless `--assert`.
//
// The server runs an authoritative fixed 20 Hz simulation: `CONFIG.tick.simDtMs`
// is 50 ms, and that is the WHOLE budget for one room's `update()`. 40 ms is 80 %
// of it, leaving 10 ms of headroom for GC pauses, socket flushes and OS jitter
// on the same thread. A p95 and not a max: one 60 ms outlier during a map
// generation is a hiccup the fixed-step loop absorbs; one step in twenty over
// budget is a process that is structurally late.
//
// Report-only by default because a local stack shares one machine with this
// harness (its ~40 SDK clients decode frames on the same cores — the number is
// biased UPWARD) and a Docker Desktop VM is not the hosted plan. `--assert`
// gates on it when the target is the hosted game server.
//
// ============================================================================
// THE SPIKE SHAPE
// ============================================================================
//
// Default: 34 queue captains + 2 solo captains, every request launched at once.
// The queue forms at the cap (CONFIG.map.playerCap) on its next step, so 34 is
// two full cohorts plus a surplus; with the queue's bot fill ON (the stacks run
// it on) the surplus waits out the hold and forms a bot-filled match too, and
// with it OFF the surplus stays pooled — a real production state either way.
// Each solo is a full playerCap-hull arena (1 human + bots), so the bot-AI cost
// is in the measurement.
//
// The per-address create throttle (the Meta API's, AC 7) counts solo creates.
// Every harness client shares one source address, so solo creates are clamped
// to MAX_SOLO; bring a stack up with the throttle off (the test stack's
// default) to measure past it.
//
// Knobs (all optional): HC_LOAD_META, HC_LOAD_CLIENTS (queue captains),
// HC_LOAD_SOLO, HC_LOAD_SECONDS, HC_LOAD_P95_MS. Any off-default knob CHANGES
// THE OUTPUT FILENAME (perf-gate's own rule) so a variant run can never
// overwrite the record a default run wrote. `--no-evidence` writes none.
//
// Evidence: _bmad-output/implementation-artifacts/perf-gate/loadtest-<target>-<date>.json

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Client } from '@colyseus/sdk';
import { sayLoaded } from './stackLib.mjs';
import { CONFIG, MSG, encodeInput, PROTOCOL_VERSION, QUEUE_EVENT, SHIP_CLASS_IDS, TICKET_HEADER, drainSse } from '@salvo/shared';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const EVIDENCE_DIR = path.join(REPO, '_bmad-output/implementation-artifacts/perf-gate');
const DEFAULT_META = 'http://localhost:2580';
/** Hard ceiling on solo creates: they share one source address. */
const MAX_SOLO = 4;
/** The tick budget the threshold is a fraction of. */
const TICK_BUDGET_MS = CONFIG.tick.simDtMs; // 50
const CAP = CONFIG.map.playerCap;
const HULLS = SHIP_CLASS_IDS;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowMs = () => Date.now();

// --- profile ------------------------------------------------------------------

function stripSlash(s) {
  return s.endsWith('/') ? s.slice(0, -1) : s;
}

function intEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return { value: fallback, custom: false };
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name}=${raw} is not a non-negative number`);
  return { value: Math.floor(n), custom: Math.floor(n) !== fallback };
}

function resolveProfile() {
  const meta = stripSlash(process.env.HC_LOAD_META || DEFAULT_META);
  const queue = intEnv('HC_LOAD_CLIENTS', 2 * CAP + 2);
  const soloRaw = intEnv('HC_LOAD_SOLO', 2);
  const seconds = intEnv('HC_LOAD_SECONDS', 60);
  const p95 = intEnv('HC_LOAD_P95_MS', 40);
  const solo = Math.min(soloRaw.value, MAX_SOLO);
  return {
    meta,
    local: meta === DEFAULT_META,
    queueClients: queue.value,
    solo,
    seconds: seconds.value,
    p95Ms: p95.value,
    enforceP95: process.argv.includes('--assert'),
    evidence: !process.argv.includes('--no-evidence'),
    custom: [queue, soloRaw, seconds, p95].some((k) => k.custom) || solo !== soloRaw.value,
    devKeySent: Boolean(process.env.HC_DEV_KEY?.trim()),
  };
}

/** The Meta API's request headers: JSON, and the dev key when this run has one. */
function metaHeaders(json = false) {
  const headers = {};
  if (json) headers['Content-Type'] = 'application/json';
  const key = process.env.HC_DEV_KEY?.trim();
  if (key) headers.Authorization = `Bearer ${key}`;
  return headers;
}

async function metaPost(cfg, pathname, body) {
  const res = await fetch(`${cfg.meta}${pathname}`, {
    method: 'POST',
    headers: metaHeaders(true),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const json = await res.json().catch(() => null);
  if (res.status !== 200) throw refusal(res.status, json);
  return json;
}

/** A Meta API refusal as an Error carrying its status and its `kind`. */
function refusal(status, body) {
  const err = new Error(`${status} ${body?.kind ?? ''} ${body?.error ?? ''}`.trim());
  err.status = status;
  err.kind = body?.kind ?? null;
  return err;
}

/** A game server's ws:// or wss:// origin from the bare host a seat names. */
function gameOrigin(cfg, address) {
  return `${cfg.meta.startsWith('https:') ? 'wss' : 'ws'}://${address}`;
}

function gameHttp(cfg, address) {
  return `${cfg.meta.startsWith('https:') ? 'https' : 'http'}://${address}`;
}

// --- refusal classification ----------------------------------------------------

/**
 * Bucket a failed request by CAUSE: the Meta API's status and `kind` first
 * (401 = the door; `version`; 429 = the create throttle; `unavailable` = no
 * match could be formed), then the transport's own words.
 */
function refusalCause(err) {
  if (err?.status === 401) return 'door';
  if (err?.kind === 'version') return 'pv';
  if (err?.status === 429) return 'throttle';
  if (err?.kind === 'unavailable') return 'capacity';
  const msg = String(err?.message ?? '');
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|socket hang up|fetch failed|aborted|timeout/i.test(msg)) return 'network';
  return 'other';
}

function makeLedger() {
  return {
    attempted: 0,
    joined: 0,
    refused: { door: 0, pv: 0, capacity: 0, throttle: 0, network: 0, other: 0 },
    refusalSamples: [],
    errored: 0,
    errorSamples: [],
    drops: 0,
    dropSamples: [],
  };
}

/**
 * Every non-join outcome lands in exactly one bucket. A network failure or a
 * harness deadline is an ERROR (no server verdict); anything the Meta API
 * answered is a REFUSAL, filed by cause.
 */
function classifyFailure(ledger, reason) {
  const cause = refusalCause(reason);
  if (cause === 'network') {
    ledger.errored += 1;
    if (ledger.errorSamples.length < 5) ledger.errorSamples.push(String(reason?.message ?? reason));
    return;
  }
  ledger.refused[cause] += 1;
  if (ledger.refusalSamples.length < 5) ledger.refusalSamples.push({ cause, message: String(reason?.message ?? '') });
}

// --- client harness ------------------------------------------------------------

function makeCtx(id, kind, hash) {
  return { id, kind, hash, ticket: null, stream: null, seat: null, arena: null, welcome: null, frames: 0, seq: 0, inputs: 0, arenaLeft: null, failed: null };
}

function joinOptions(ctx) {
  return { pv: PROTOCOL_VERSION, name: ctx.id, cls: HULLS[ctx.hash % HULLS.length], horn: 'standard' };
}

/** Read the queue's pushed stream until the seat (or the end), in the background. */
async function followQueue(cfg, ctx) {
  const ctrl = new AbortController();
  ctx.stream = ctrl;
  const res = await fetch(`${cfg.meta}/queue/stream`, { headers: { ...metaHeaders(), [TICKET_HEADER]: ctx.ticket }, signal: ctrl.signal });
  if (res.status !== 200) throw refusal(res.status, await res.json().catch(() => null));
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
        for (const e of drained.events) onQueueEvent(ctx, e.event, JSON.parse(e.data));
      }
    } catch {
      /* closed by this script */
    }
  })();
}

function onQueueEvent(ctx, event, data) {
  if (event === QUEUE_EVENT.seat) ctx.seat = data.seat;
  if (event === QUEUE_EVENT.failed) ctx.failed = data;
}

/** One QUEUE captain: the door every standard-match player walks through. */
async function joinQueue(cfg, ctx) {
  const res = await metaPost(cfg, '/queue/join', { ...joinOptions(ctx), kind: 'casual' });
  ctx.ticket = res.ticket;
  await followQueue(cfg, ctx);
  return ctx;
}

/** One SOLO VS AI captain: `POST /queue/join` (kind vsai) answers a ticket; the seat is
 *  pushed down that ticket's stream, as soon as a game server has room. */
async function createSolo(cfg, ctx) {
  const res = await metaPost(cfg, '/queue/join', { ...joinOptions(ctx), kind: 'vsai' });
  ctx.ticket = res.ticket;
  await followQueue(cfg, ctx);
  const start = nowMs();
  while (ctx.seat === null && ctx.failed === null && nowMs() - start < 90000) await sleep(100);
  if (ctx.seat === null) throw new Error(`${ctx.id}: no solo seat (${ctx.failed ? JSON.stringify(ctx.failed) : 'still waiting for room'})`);
  await board(cfg, ctx);
  return ctx;
}

/**
 * Bind the message handlers a real client binds. The SDK WARNS AND DISCARDS a
 * message whose type has no handler, so every channel the arena can emit gets
 * one — including MSG.ping, echoed exactly as the shipped client echoes it (the
 * RTT estimator depends on the echo).
 */
function bindArena(ctx, room) {
  ctx.arena = room;
  room.onMessage(MSG.welcome, (w) => { ctx.welcome = w; });
  room.onMessage(MSG.frame, () => { ctx.frames += 1; });
  room.onMessage(MSG.results, () => undefined);
  room.onMessage(MSG.requeue, () => undefined);
  room.onMessage(MSG.ping, (m) => { try { room.send(MSG.ping, { n: m.n }); } catch { /* closing */ } });
  room.onMessage('*', () => undefined);
  room.onLeave((code) => { ctx.arenaLeft = code; });
}

/** Consume the seat on the game server it names — what client/src/net/connection.ts does. */
async function board(cfg, ctx) {
  const client = new Client(gameOrigin(cfg, ctx.seat.publicAddress));
  const room = await withDeadline(client.consumeSeatReservation(ctx.seat), 30000, `${ctx.id} consumeSeatReservation`);
  sayLoaded(room);
  bindArena(ctx, room);
}

function withDeadline(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`timeout after ${ms}ms: ${label}`)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/** Room.leave() that can never hang the teardown. */
async function leaveQuietly(room) {
  if (!room) return;
  let timer;
  await Promise.race([
    room.leave().catch(() => undefined),
    new Promise((res) => { timer = setTimeout(res, 1500); }),
  ]).finally(() => clearTimeout(timer));
}

// --- the input driver ----------------------------------------------------------

/**
 * REAL input traffic at the REAL cadence: one `"i"` per 50 ms sim step, from
 * one shared timer. Helm and aim VARY per client and over time so the world
 * moves, collides and grounds; nothing fires, so the roster does not decay
 * unpredictably inside the measurement window.
 */
function makeInputDriver(clients) {
  let timer = null;
  let ticks = 0;
  let sent = 0;
  const step = () => {
    ticks += 1;
    for (const ctx of clients) {
      if (!ctx.arena || ctx.arenaLeft !== null) continue;
      const phase = (ctx.hash + ticks) * 0.037;
      try {
        ctx.arena.sendBytes(MSG.input, encodeInput({
          seq: ++ctx.seq, throttle: Math.sin(phase) > 0 ? 1 : 0.5, rudder: Math.sin(phase * 0.31), aim: phase % (Math.PI * 2),
          fireSeq: 0, aimDist: 0, slot: 0, fireT: 0, actSeq: 0, act: 0, hornSeq: 0, held: false, sec: false,
        }));
        ctx.inputs += 1;
        sent += 1;
      } catch {
        // socket closing mid-flush; the drop ledger records it
      }
    }
  };
  return {
    start() { if (!timer) timer = setInterval(step, CONFIG.tick.simDtMs); },
    stop() { if (timer) { clearInterval(timer); timer = null; } },
    get sent() { return sent; },
  };
}

// --- the game servers' numbers, from the Meta API's /dev/servers -------------------

async function metaGet(cfg, pathname) {
  const res = await fetch(`${cfg.meta}${pathname}`, { headers: metaHeaders(), signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`${pathname} returned ${res.status}`);
  return await res.json();
}

/** Every 5 s, keep what each game server the seats named last announced
 *  (matches, players, the tick and whole-server load timings, open or closed). */
function makeMetricsPoller(cfg) {
  const servers = new Set();
  const samples = [];
  const errors = [];
  let timer = null;
  const poll = async (label) => {
    try {
      const body = await metaGet(cfg, '/dev/servers');
      for (const s of body.servers) if (servers.has(s.address)) samples.push({ t: nowMs(), label, server: s.address, ...s });
    } catch (e) {
      errors.push({ t: nowMs(), label, message: String(e?.message ?? e) });
    }
  };
  return {
    add(address) { servers.add(address); },
    poll,
    start(label) { if (!timer) timer = setInterval(() => { void poll(label); }, 5000); },
    stop() { if (timer) { clearInterval(timer); timer = null; } },
    get servers() { return [...servers]; },
    get samples() { return samples; },
    get errors() { return errors; },
  };
}

/** Per game server: the worst p95 it reported in the window, and its last reading. */
function summarizeMetrics(samples, sinceT) {
  const out = {};
  for (const s of samples.filter((x) => x.t >= sinceT)) {
    const row = out[s.server] ?? (out[s.server] = { peak: s, end: s, count: 0 });
    if (s.tick.p95 > row.peak.tick.p95) row.peak = s;
    row.end = s;
    row.count += 1;
  }
  return out;
}

// --- phases --------------------------------------------------------------------

/** THE SPIKE: every queue join and every solo create launched at once. */
async function runSpike(cfg, ledger) {
  const attempts = [];
  for (let i = 0; i < cfg.queueClients; i++) {
    const ctx = makeCtx(`LOAD-Q-${String(i).padStart(3, '0')}`, 'queue', i * 7);
    attempts.push({ ctx, run: () => joinQueue(cfg, ctx) });
  }
  for (let i = 0; i < cfg.solo; i++) {
    const ctx = makeCtx(`LOAD-SOLO-${String(i).padStart(3, '0')}`, 'solo', 500 + i * 13);
    attempts.push({ ctx, run: () => createSolo(cfg, ctx) });
  }
  ledger.attempted += attempts.length;
  const clients = [];
  const settled = await Promise.allSettled(attempts.map((a) => a.run()));
  settled.forEach((res, i) => {
    if (res.status === 'fulfilled') {
      ledger.joined += 1;
      clients.push(attempts[i].ctx);
    } else classifyFailure(ledger, res.reason);
  });
  return clients;
}

/**
 * How many queue seats to wait for: every captain when the queue's minimum is
 * one (its bot fill is on — the surplus forms after the hold), else whole
 * cohorts only (the surplus stays pooled). Learned from the queue's own live
 * counts (`/dev/queue`), never assumed.
 */
async function expectedQueueSeats(cfg, queued) {
  const min = (await metaGet(cfg, '/dev/queue').catch(() => null))?.min ?? CAP;
  return min <= 1 ? queued.length : Math.floor(queued.length / CAP) * CAP;
}

/** Wait for the queue to hand out its seats, then board every one that landed. */
async function boardSeats(cfg, clients, timeoutMs) {
  const queued = clients.filter((c) => c.kind === 'queue');
  const expected = await expectedQueueSeats(cfg, queued);
  const start = nowMs();
  while (nowMs() - start < timeoutMs && queued.filter((c) => c.seat !== null).length < expected) await sleep(200);
  const withSeats = queued.filter((c) => c.seat !== null);
  const settled = await Promise.allSettled(withSeats.map((c) => board(cfg, c)));
  const failed = settled.filter((s) => s.status === 'rejected');
  return { expected, seats: withSeats.length, boarded: settled.length - failed.length, boardFailures: failed.map((f) => String(f.reason?.message ?? f.reason)) };
}

const phaseOf = (ctx) => ctx.arena?.state?.matchPhase ?? 'unknown';

/** Best-effort: hold until the arenas go live, so the measured window is the
 *  ACTIVE simulation and not a countdown. */
async function waitForActive(clients, timeoutMs) {
  const inArena = clients.filter((c) => c.arena);
  if (inArena.length === 0) return 0;
  const start = nowMs();
  while (nowMs() - start < timeoutMs && !inArena.every((c) => phaseOf(c) === 'active')) await sleep(250);
  return inArena.filter((c) => phaseOf(c) === 'active').length;
}

/** An arena socket that closed while we were still driving it is a DROP. */
function tallyDrops(clients, ledger) {
  for (const ctx of clients) {
    if (ctx.arenaLeft === null) continue;
    ledger.drops += 1;
    if (ledger.dropSamples.length < 5) ledger.dropSamples.push({ id: ctx.id, code: ctx.arenaLeft });
  }
}

// --- assertions ----------------------------------------------------------------

function assertions(cfg, ledger, seated, activeCount, metrics, inputsSent) {
  const refusedTotal = Object.values(ledger.refused).reduce((a, b) => a + b, 0);
  const out = [];
  const add = (name, pass, detail) => out.push({ name, pass, detail });
  add('every connection accounted for', ledger.attempted === ledger.joined + refusedTotal + ledger.errored,
    `attempted=${ledger.attempted} joined=${ledger.joined} refused=${refusedTotal} errored=${ledger.errored}`);
  add('no connection errors', ledger.errored === 0, ledger.errorSamples.join(' | ') || 'none');
  add('no refusals', refusedTotal === 0, JSON.stringify(ledger.refusalSamples));
  add('no unexplained socket drops', ledger.drops === 0, JSON.stringify(ledger.dropSamples));
  add('every seat boarded', seated.boardFailures.length === 0, `seats=${seated.seats} boarded=${seated.boarded} ${seated.boardFailures.join(' | ')}`);
  add('every expected queue seat formed and boarded', seated.boarded >= seated.expected, `boarded=${seated.boarded} expected=${seated.expected}`);
  add('the spike drove a live simulation', activeCount > 0 && inputsSent > 0, `active clients=${activeCount}, inputs sent=${inputsSent}`);
  const rows = Object.entries(metrics);
  add('/dev/servers listed every game server throughout', rows.length > 0 && rows.every(([, m]) => m.count >= 2),
    rows.map(([s, m]) => `${s}: ${m.count} samples`).join(', ') || 'no samples');
  const worst = rows.reduce((w, [, m]) => Math.max(w, m.peak.tick.p95), rows.length > 0 ? 0 : Infinity);
  const within = worst <= cfg.p95Ms;
  const label = cfg.enforceP95
    ? `tick p95 <= ${cfg.p95Ms}ms on every game server (${Math.round((cfg.p95Ms / TICK_BUDGET_MS) * 100)}% of the ${TICK_BUDGET_MS}ms step)`
    : 'tick p95 (report-only; --assert to enforce)';
  add(label, cfg.enforceP95 ? within : true, `worst peak p95=${worst}ms vs ${cfg.p95Ms}ms — ${within ? 'within' : 'OVER'}`);
  return out;
}

// --- output --------------------------------------------------------------------

function printTable(cfg, ledger, seated, activeCount, metrics, inputsSent, elapsedS) {
  const refusedTotal = Object.values(ledger.refused).reduce((a, b) => a + b, 0);
  console.log('\nCONNECTIONS');
  console.log(`  Meta API ${cfg.meta}; attempted ${ledger.attempted}, joined ${ledger.joined}, refused ${refusedTotal} ${JSON.stringify(ledger.refused)}, errored ${ledger.errored}, dropped ${ledger.drops}`);
  console.log(`  queue seats ${seated.seats} (expected ${seated.expected}), boarded ${seated.boarded}; solo arenas ${ledger.soloArenas}; clients in an ACTIVE match ${activeCount}`);
  console.log(`TRAFFIC\n  ${inputsSent} "i" messages over ${elapsedS}s at ${Math.round(1000 / CONFIG.tick.simDtMs)} Hz`);
  console.log('GAME SERVERS (the Meta API\'s /dev/servers)');
  for (const [server, m] of Object.entries(metrics)) {
    console.log(`  ${server}: peak tick p50/p95/max ${m.peak.tick.p50}/${m.peak.tick.p95}/${m.peak.tick.max} ms, whole-server load p95 ${m.peak.load.p95} ms; end matches ${m.end.matches}/${m.end.capacity}, players ${m.end.players}, ${m.end.open ? 'open' : 'CLOSED'}`);
  }
}

function printVerdicts(checks) {
  console.log('\nASSERTIONS');
  for (const c of checks) console.log(`  ${c.pass ? 'PASS' : 'FAIL'}  ${c.name} — ${c.detail}`);
}

/** perf-gate's own rule: an off-default knob CHANGES the filename. */
function writeEvidence(cfg, payload) {
  const date = new Date().toISOString().slice(0, 10);
  const variant = cfg.custom ? `-n${cfg.queueClients}x${cfg.solo}-${cfg.seconds}s` : '';
  const file = path.join(EVIDENCE_DIR, `loadtest-${cfg.local ? 'local' : 'hosted'}${variant}-${date}.json`);
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`);
  return file;
}

// --- main ----------------------------------------------------------------------

async function measure(cfg, state) {
  const ledger = state.ledger;
  const poller = (state.poller = makeMetricsPoller(cfg));
  console.log('[loadTest] spike: launching every connection with no stagger...');
  const spikeStart = nowMs();
  state.clients = await runSpike(cfg, ledger);
  console.log(`[loadTest] spike settled in ${nowMs() - spikeStart}ms: ${ledger.joined}/${ledger.attempted} joined`);

  const seated = await boardSeats(cfg, state.clients, 90000);
  ledger.soloArenas = state.clients.filter((c) => c.kind === 'solo' && c.arena).length;
  for (const c of state.clients) if (c.seat) poller.add(c.seat.publicAddress);
  console.log(`[loadTest] boarded ${seated.boarded} of ${seated.seats} queue seats (expected ${seated.expected}); game servers: ${poller.servers.join(', ') || 'none'}`);
  poller.start('run');

  const driver = (state.driver = makeInputDriver(state.clients));
  driver.start();
  const activeCount = await waitForActive(state.clients, 60000);
  console.log(`[loadTest] ${activeCount} clients in an ACTIVE match; driving inputs for ${cfg.seconds}s...`);

  const windowStart = nowMs();
  await poller.poll('window');
  await sleep(cfg.seconds * 1000);
  const elapsedS = Math.round((nowMs() - windowStart) / 1000);
  await poller.poll('final');
  driver.stop();

  tallyDrops(state.clients, ledger);
  const metrics = summarizeMetrics(poller.samples, windowStart);
  const checks = assertions(cfg, ledger, seated, activeCount, metrics, driver.sent);
  printTable(cfg, ledger, seated, activeCount, metrics, driver.sent, elapsedS);
  printVerdicts(checks);
  return { seated, activeCount, metrics, checks, elapsedS, inputsSent: driver.sent };
}

async function main() {
  const cfg = resolveProfile();
  const state = { ledger: makeLedger(), clients: [], driver: null, poller: null };
  const startedAt = new Date().toISOString();
  const teardown = async () => {
    state.driver?.stop();
    state.poller?.stop();
    for (const ctx of state.clients) {
      ctx.stream?.abort();
      if (ctx.ticket && !ctx.seat) await metaPost(cfg, '/queue/leave', { ticket: ctx.ticket }).catch(() => undefined);
      await leaveQuietly(ctx.arena);
    }
  };
  const onSignal = () => { void teardown().finally(() => process.exit(130)); };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    console.log(`[loadTest] Meta API ${cfg.meta}: queue ${cfg.queueClients} + solo ${cfg.solo}, drive ${cfg.seconds}s, p95<=${cfg.p95Ms}ms${cfg.enforceP95 ? '' : ' (report-only)'}${cfg.devKeySent ? ', dev key sent' : ''}`);
    const health = await fetch(`${cfg.meta}/health`, { signal: AbortSignal.timeout(10000) }).catch(() => null);
    if (!health?.ok) throw new Error(`${cfg.meta}/health did not answer — is the stack up? (npm run stack:test)`);
    const run = await measure(cfg, state);
    const failed = run.checks.filter((c) => !c.pass);
    if (cfg.evidence) {
      const file = writeEvidence(cfg, {
        story: '7-8 / 13.3', harness: 'server/scripts/loadTest.mjs', startedAt, finishedAt: new Date().toISOString(),
        verdict: failed.length === 0 ? 'PASS' : 'FAIL', node: process.version, platform: `${process.platform} ${process.arch}`,
        protocolVersion: PROTOCOL_VERSION, profile: cfg, tickBudgetMs: TICK_BUDGET_MS,
        connections: { ...state.ledger, ...run.seated, activeInMatch: run.activeCount },
        traffic: { inputMessagesSent: run.inputsSent, driveSeconds: run.elapsedS },
        metrics: { perServer: run.metrics, series: state.poller.samples, pollErrors: state.poller.errors },
        assertions: run.checks,
      });
      console.log(`\nevidence: ${file}`);
    }
    await teardown();
    if (failed.length > 0) {
      console.error(`\nLOAD TEST FAILED (${failed.length} assertion${failed.length === 1 ? '' : 's'})`);
      process.exit(1);
    }
    console.log('\nLOAD TEST OK');
    process.exit(0);
  } catch (err) {
    console.error(`\nLOAD TEST FAILED: ${err?.message ?? err}`);
    await teardown();
    process.exit(1);
  }
}

main();
