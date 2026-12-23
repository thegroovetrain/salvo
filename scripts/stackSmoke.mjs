#!/usr/bin/env node
// THE OPENING TEST (Story 13.3, AC 1) — proves the link between the three
// services on the Compose TEST stack before anything is built on it.
//
//   npm run stack:test      # Redis, two Meta APIs, two game servers, the built Portal
//   npm run stack:smoke     # this script
//   npm run stack:test:down
//
// It prints exactly one PASS / FAIL line for each of AC 1 (a)–(e) and exits
// non-zero on any FAIL:
//
//   (a) Redis carries the link: both game servers' announcements are seen by
//       BOTH Meta API copies; a game server that is KILLED (no goodbye) drops
//       out of both within its expiry, and comes back when restarted.
//   (b) "Host this match": asked through copy A and through copy B, each gets
//       seats back and two scripted captains connect to the server the seats
//       name and receive frames — the same result both ways.
//   (c) A reload reaches the right game server: with a match on each, a resume
//       sent to the server holding the ship lands on the same captain; the
//       same token sent to the OTHER server, a forged token and a replayed
//       token are all refused.
//   (d) CORS: the Meta API allows the Portal's origin and no other (and so
//       does each game server).
//   (e) A client built at commit X, served from the Portal's origin, plays
//       Vs AI · Solo from the SITE (Story 13.5: ship picker → PLAY → Let's go
//       → the game mounts at /play/<id>) in a real (headless, MUTED) Chromium
//       on a game server whose /health reports build X. A reload of
//       /play/<id> resumes the same match on the same server; /play/garbage
//       and the bare /play/ go to the front page. The page holds the live
//       stream (`/liveness/stream`) and never polls `GET /liveness`
//       (epic-13 amendment 37).
//
// It reaches the stack only the way a browser or an operator could: HTTP to
// the Meta APIs (their dev-only `/dev/*` routes, on under HC_DEV_OPTIONS=1),
// WebSockets to the game servers, the Portal's pages — never Redis. The one
// thing it does to the stack is kill and restart `game-2` for (a).
//
// Every wait is bounded; the whole run takes about two minutes.
//
// env: HC_BUILD — the commit the stack was built from (default: whatever the
//      Portal's /build.txt says, which every server must then match);
//      HC_SMOKE_HEADFUL=1 — show the browser.

import { execFile } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@colyseus/sdk';
import { CONFIG, FrameDecoder, LINK_TIMING, LIVENESS_STREAM_PATH, PROTOCOL_VERSION } from '@salvo/shared';
import { launchMuted, loadPlaywright } from '../client/scripts/perfLib.mjs';
import { holdGates, installDevKey, sayLoaded } from '../server/scripts/stackLib.mjs';
import { assertFaces, assertTrail, followSlot, openSite, queueFor, setDeploy, waitMounted } from '../server/scripts/siteLib.mjs';

// With HC_DEV_KEY set (a stack brought up behind the door) every request to a
// Meta API below carries it, and the browser gets it in the page's fragment.
installDevKey();

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const run = promisify(execFile);

const META = { A: 'http://localhost:2580', B: 'http://localhost:2581' };
const GAME = { 1: 'localhost:2577', 2: 'localhost:2578' };
const PORTAL = 'http://localhost:5183';
const FOREIGN = 'http://evil.example';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

/** `fn()` until it returns a truthy value, or throw `label` after `timeoutMs`. */
async function until(fn, timeoutMs, label, everyMs = 250) {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error(`timed out: ${label}`);
    await sleep(everyMs);
  }
}

/** A promise that rejects after `ms` — every network call below races one. */
function within(promise, ms, label) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out: ${label}`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

async function http(url, init = {}) {
  return await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
}

async function json(url, init) {
  const res = await http(url, init);
  return { status: res.status, body: await res.json() };
}

function compose(...args) {
  return run('docker', ['compose', '-f', 'compose.test.yml', ...args], { cwd: REPO, timeout: 120000 });
}

// --- the Meta API's dev routes -------------------------------------------------

/** The registry as one Meta API copy sees it: address → announcement. */
async function registry(meta) {
  const { body } = await json(`${meta}/dev/servers`);
  return new Map(body.servers.map((s) => [s.address, s]));
}

async function host(meta, body) {
  const res = await json(`${meta}/dev/host`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert(res.status === 200 && res.body.ok, `host via ${meta} failed: ${JSON.stringify(res.body)}`);
  return res.body;
}

// --- a scripted captain --------------------------------------------------------

function watch(room) {
  const captain = { room, frames: 0, welcome: null };
  room.onMessage('w', (m) => { captain.welcome = m; });
  const decoder = new FrameDecoder(); // one per room: it holds the stream's state
  room.onMessage('f', (bytes) => { decoder.decode(bytes); captain.frames++; });
  room.onMessage('*', () => {});
  return captain;
}

/**
 * Consume a seat the way the browser does: a Client built for the address the
 * seat names. The Client never spoke to that server's matchmake route — the
 * seat was issued to the Meta API, over Redis.
 */
async function board(seat) {
  const client = new Client(`ws://${seat.publicAddress}`);
  const room = await within(client.consumeSeatReservation(seat), 10000, 'consuming the seat');
  sayLoaded(room);
  return watch(room);
}

async function framesArrive(captain, label) {
  const from = captain.frames;
  await until(() => captain.welcome !== null && captain.frames >= from + 10, 10000, `${label}: welcome + frames`);
}

/** Kill the raw socket with no goodbye (an abnormal close, as a reload is). */
function drop(room) {
  room.reconnection.enabled = false;
  const ws = room.connection.transport.ws;
  if (typeof ws.terminate === 'function') ws.terminate();
  else ws.close();
}

/**
 * True only when the SERVER said no: the matchmake route answered with an
 * error code. A timeout or a dead connection is not a refusal — it proves
 * nothing — and throws instead.
 */
async function refused(address, token) {
  let room;
  try {
    room = await within(new Client(`ws://${address}`).reconnect(token), 10000, `a resume at ${address}`);
  } catch (err) {
    if (typeof err?.code === 'number') return true;
    throw new Error(`the resume at ${address} did not get an answer: ${err?.message ?? err}`);
  }
  await room.leave().catch(() => {});
  return false;
}

const leaveAll = (captains) => Promise.all(captains.map((c) => within(c.room.leave(), 3000, 'leave').catch(() => {})));

// --- (a) -------------------------------------------------------------------------

async function bothSee(addresses, timeoutMs, label) {
  return await until(async () => {
    const [a, b] = await Promise.all([registry(META.A), registry(META.B)]);
    const want = (reg) => reg.size === addresses.length && addresses.every((x) => reg.has(x));
    return want(a) && want(b) ? { a, b } : null;
  }, timeoutMs, label);
}

async function stepA() {
  const both = [GAME[1], GAME[2]];
  await bothSee(both, 20000, 'both Meta API copies see both game servers');
  const killedAt = Date.now();
  await compose('kill', 'game-2');
  let goneMs;
  try {
    // Killed, so it said no goodbye: only the announcement's expiry removes it.
    const allowedMs = LINK_TIMING.announceTtlMs + 3000;
    await bothSee([GAME[1]], allowedMs, `game-2 gone from both copies within ${allowedMs} ms`);
    goneMs = Date.now() - killedAt;
  } finally {
    // Whatever happened, the stack is left with both game servers running.
    await compose('start', 'game-2');
  }
  await bothSee(both, 60000, 'game-2 back in both copies after a restart');
  return `both copies saw both servers; killed game-2 dropped out of both in ${goneMs} ms (expiry ${LINK_TIMING.announceTtlMs} ms) and came back`;
}

// --- (b) -------------------------------------------------------------------------

async function hostAndBoard(name, meta) {
  const reg = await registry(meta);
  const hosted = await host(meta, { captains: 2 });
  assert(hosted.seats.length === 2 && hosted.seats.every((s) => s !== null), `via ${name}: expected 2 seats`);
  assert(reg.has(hosted.address), `via ${name}: seats name ${hosted.address}, which is not in the registry`);
  assert(hosted.seats.every((s) => s.publicAddress === hosted.address), `via ${name}: a seat names another server`);
  const captains = [];
  try {
    for (const seat of hosted.seats) captains.push(await board(seat));
    await Promise.all(captains.map((c, i) => framesArrive(c, `via ${name}, captain ${i + 1}`)));
    assert(new Set(captains.map((c) => c.room.sessionId)).size === 2, `via ${name}: the captains share a session`);
    assert(captains.every((c) => c.room.roomId === hosted.roomId), `via ${name}: a captain is in another room`);
    return { seats: hosted.seats.length, framed: captains.length, address: hosted.address };
  } finally {
    await leaveAll(captains);
  }
}

async function stepB() {
  const a = await hostAndBoard('A', META.A);
  const b = await hostAndBoard('B', META.B);
  assert(a.seats === b.seats && a.framed === b.framed, 'A and B gave different results');
  return `via A → ${a.address}, via B → ${b.address}: ${a.seats} seats each, both captains on frames each time`;
}

// --- (c) -------------------------------------------------------------------------

/** One captain's match on a NAMED game server, sailed until it is live — a
 *  ship is only held for a reload once the match is active. */
async function liveMatchOn(serverAddress) {
  const reg = await registry(META.A);
  const server = reg.get(serverAddress);
  assert(server, `${serverAddress} is not in the registry`);
  const hosted = await host(META.B, { captains: 1, mode: 'soloVsAi', server: server.id });
  assert(hosted.address === serverAddress, `asked for ${serverAddress}, got ${hosted.address}`);
  const captain = await board(hosted.seats[0]);
  return { captain, address: serverAddress };
}

async function resumeChecks(match, otherAddress) {
  const { captain, address } = match;
  const sessionId = captain.room.sessionId;
  const token = captain.room.reconnectionToken;
  assert(typeof token === 'string' && token.includes(':'), 'no resume token');
  const [roomId] = token.split(':');
  drop(captain.room);
  await sleep(500);
  // The token is good — but only where the ship is.
  assert(await refused(otherAddress, token), `the resume was accepted by ${otherAddress}, which does not hold the ship`);
  assert(await refused(address, `${roomId}:FORGED0000`), 'a forged token was accepted');
  const room = await within(new Client(`ws://${address}`).reconnect(token), 10000, 'the resume');
  assert(room.sessionId === sessionId, `resumed as ${room.sessionId}, not ${sessionId}`);
  const back = watch(room);
  await until(() => back.frames >= 10, 10000, 'frames after the resume');
  // That resume spent the token (a resume rotates it).
  assert(await refused(address, token), 'a replayed token was accepted');
  return back;
}

async function stepC() {
  const matches = await Promise.all([liveMatchOn(GAME[1]), liveMatchOn(GAME[2])]);
  const captains = matches.map((m) => m.captain);
  try {
    await Promise.all(
      matches.map((m) => until(() => m.captain.room.state?.matchPhase === 'active', 45000, `the match on ${m.address} going live`)),
    );
    const reg = await registry(META.A);
    assert([...reg.values()].every((s) => s.matches >= 1), 'both game servers should be holding a match');
    captains.push(await resumeChecks(matches[0], GAME[2]));
    captains.push(await resumeChecks(matches[1], GAME[1]));
    return `a match live on each server; each resume landed on its own server and the same captain; wrong-server, forged and replayed tokens refused (x2)`;
  } finally {
    await leaveAll(captains);
  }
}

// --- (d) -------------------------------------------------------------------------

async function allowOrigin(url, origin, method) {
  const headers = { Origin: origin };
  if (method === 'OPTIONS') {
    headers['Access-Control-Request-Method'] = 'POST';
    headers['Access-Control-Request-Headers'] = 'content-type';
  } else {
    headers['Content-Type'] = 'application/json';
  }
  const res = await http(url, { method, headers, body: method === 'POST' ? JSON.stringify({ pv: -1 }) : undefined });
  return res.headers.get('access-control-allow-origin');
}

async function corsHolds(label, url) {
  for (const method of ['OPTIONS', 'POST']) {
    const portal = await allowOrigin(url, PORTAL, method);
    assert(portal === PORTAL, `${label} ${method}: the Portal origin got "${portal}"`);
    const foreign = await allowOrigin(url, FOREIGN, method);
    assert(foreign === null, `${label} ${method}: a foreign origin got "${foreign}"`);
  }
}

async function stepD() {
  await corsHolds('Meta API A', `${META.A}/queue/join`);
  await corsHolds('Meta API B', `${META.B}/queue/join`);
  // The game servers' own HTTP (the resume route) keeps the same rule.
  await corsHolds('game-1', `http://${GAME[1]}/matchmake/reconnect/none`);
  await corsHolds('game-2', `http://${GAME[2]}/matchmake/reconnect/none`);
  return `the Meta API (both copies) allows ${PORTAL} and refuses ${FOREIGN}, preflight and answer alike; so does each game server`;
}

// --- (e) -------------------------------------------------------------------------

/** Vs AI · Solo from the site's front page, as a captain plays it (Story
 *  13.5): the ship picker sets the callsign, PLAY opens the Play dialog, Let's
 *  go queues, and the game mounts on the seat at `/play/<match id>`. */
async function enterSolo(page) {
  await openSite(null, '/', { page });
  await setDeploy(page, 'stacksmoke');
  await queueFor(page, 'vsai');
  return await waitMounted(page, 30000, 'the game mounting on the seat');
}

async function playInBrowser() {
  const pw = await loadPlaywright();
  assert(pw, 'playwright-core is not installed (npm install; npx playwright-core install chromium)');
  const browser = await launchMuted(pw, 'chromium', { headless: process.env.HC_SMOKE_HEADFUL !== '1' });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const seen = { playStatus: null, socket: null, sockets: [], frames: 0, liveStreams: 0, livenessPolls: 0 };
    page.on('request', (req) => {
      const url = new URL(req.url());
      if (!Object.values(META).includes(url.origin)) return;
      if (url.pathname === LIVENESS_STREAM_PATH) seen.liveStreams++;
      if (url.pathname === '/liveness') seen.livenessPolls++;
    });
    page.on('response', (res) => {
      if (res.url() === `${META.A}/queue/join` && res.request().method() === 'POST') seen.playStatus = res.status();
    });
    page.on('websocket', (ws) => {
      const address = Object.values(GAME).find((a) => ws.url().startsWith(`ws://${a}/`));
      if (!address) return;
      seen.socket = address;
      seen.sockets.push(address);
      ws.on('framereceived', ({ payload }) => {
        if (typeof payload !== 'string') seen.frames++;
      });
    });
    const faces = await followSlot(page);
    const roomId = await enterSolo(page);
    // The slot's states on the way (amendment 39): a solo with room is never
    // shown a search — the join, at most the ask, then the seat.
    const slotTrail = faces.map((f) => f.state).filter((st) => st !== null).filter((st, i, all) => st !== all[i - 1]);
    assertTrail(slotTrail, ['QUEUE_JOINING?', 'WAITING_FOR_SERVER?', 'ALLOCATING_SERVER?', 'CONNECTING'], 'the Vs AI slot');
    assertFaces(faces, 'the Vs AI slot');
    seen.slotTrail = slotTrail;
    await until(() => seen.playStatus !== null, 20000, 'the browser asking the Meta API to play', 200);
    assert(seen.playStatus === 200, `POST /queue/join (kind vsai) answered ${seen.playStatus}`);
    // A few seconds of the match's own traffic: frames arrive at 20 a second.
    await until(() => seen.frames >= 100, 30000, 'the browser receiving frames from a game server', 200);
    seen.roomId = roomId;
    // A RELOAD MID-MATCH RESUMES (R3, 38 d): the same /play/<id>, the same
    // server, frames again — and the front page is never shown. MID-MATCH: the
    // game server holds a dropped captain's berth only once the match is
    // active (server/src/game/match.ts `dropPolicy`), so the reload waits out
    // the pre-start countdown (CONFIG.match.countdown) with a margin.
    await until(() => seen.frames >= ((CONFIG.match.countdown + 4000) / 1000) * 20, CONFIG.match.countdown + 30000, 'the match going active', 200);
    const before = seen.frames;
    await page.reload({ waitUntil: 'load', timeout: 60000 });
    const again = await waitMounted(page, 15000, 'the match resuming after a reload');
    assert(again === roomId, `the reload landed on /play/${again}, not /play/${roomId}`);
    await until(() => seen.frames >= before + 60, 20000, 'frames again after the reload', 200);
    assert(seen.sockets.length >= 2 && seen.sockets.at(-1) === seen.sockets[0], `the resume went to ${seen.sockets.at(-1)}, the match is on ${seen.sockets[0]}`);
    // A STALE GAME ADDRESS GOES HOME: /play/<anything this tab holds no match
    // for> and the bare /play/ land on the front page.
    for (const stale of ['/play/garbage', '/play/']) {
      const other = await browser.newPage({ viewport: { width: 1366, height: 768 } });
      await other.goto(`${PORTAL}${stale}`, { waitUntil: 'load', timeout: 60000 });
      await until(async () => new URL(other.url()).pathname === '/', 10000, `${stale} going to the front page`, 200);
      await other.locator('#play-slot').waitFor({ state: 'visible', timeout: 10000 });
      await other.close();
    }
    return seen;
  } finally {
    await browser.close();
  }
}

async function stepE() {
  const stamp = (await (await http(`${PORTAL}/build.txt`)).text()).trim();
  const want = (process.env.HC_BUILD ?? '').trim() || stamp;
  assert(want !== '', 'the Portal carries no build stamp');
  assert(stamp === want, `the Portal was built at "${stamp}", expected "${want}"`);
  const seen = await playInBrowser();
  assert(seen.liveStreams >= 1, 'the page never opened the live stream');
  assert(seen.livenessPolls === 0, `the page polled GET /liveness ${seen.livenessPolls} times`);
  const health = (await json(`http://${seen.socket}/health`)).body;
  assert(health.build === want, `the game server at ${seen.socket} reports build "${health.build}", the client is "${want}"`);
  for (const meta of Object.values(META)) {
    const m = (await json(`${meta}/health`)).body;
    assert(m.build === want, `the Meta API at ${meta} reports build "${m.build}", the client is "${want}"`);
  }
  return `the Portal's site (build ${want}) played Vs AI · Solo in Chromium: Let's go → the slot read [${seen.slotTrail.join(' → ')}] → the game mounted at /play/${seen.roomId} on ${seen.socket}, whose /health reports build ${health.build} (${seen.frames} frames); a reload of /play/<id> resumed the same match on the same server; /play/garbage and /play/ went to the front page; the page opened the live stream ${seen.liveStreams}x and polled /liveness 0x`;
}

// --- run -------------------------------------------------------------------------

const STEPS = [
  ['a', 'Redis carries the link', stepA, 120000],
  ['b', 'host this match, through either copy', stepB, 60000],
  ['c', 'a reload reaches the right game server', stepC, 120000],
  ['d', 'CORS', stepD, 30000],
  ['e', 'a built client plays on a server of its own build', stepE, 120000],
];

async function preflight() {
  for (const url of [`${META.A}/health`, `${META.B}/health`, `http://${GAME[1]}/health`, `${PORTAL}/`]) {
    const res = await http(url).catch(() => null);
    assert(res && res.status === 200, `${url} is not answering — is the test stack up? (npm run stack:test)`);
  }
  const pv = PROTOCOL_VERSION;
  assert(Number.isInteger(pv), 'shared is not built (npm run build -w shared)');
}

async function main() {
  await preflight();
  let failed = 0;
  for (const [id, title, step, budgetMs] of STEPS) {
    // A flow smoke: the admission gates stay open (stackLib.mjs). Re-applied
    // before EVERY step, because step (a) restarts a game server and a
    // restarted server comes back judging its gate from its real tick.
    await holdGates(0);
    try {
      console.log(`PASS AC1(${id}) ${title} — ${await within(step(), budgetMs, `step (${id})`)}`);
    } catch (err) {
      failed++;
      console.log(`FAIL AC1(${id}) ${title} — ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  await holdGates(null);
  return failed;
}

main().then(
  (failed) => process.exit(failed === 0 ? 0 : 1),
  (err) => {
    console.error(`stackSmoke could not run: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  },
);
