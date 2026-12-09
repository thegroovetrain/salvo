// ADMISSION smoke (epic-13 amendment 15): the hard cap, the tick-time gate, a
// ready match WAITING for room, and the one waiting window — on the Compose
// TEST stack brought up SMALL, so a handful of matches fills it.
//
//   HC_CAPACITY=2 npm run stack:test           # two game servers, two matches each
//   node server/scripts/admissionSmoke.mjs
//   npm run stack:test:down
//
// Outside step 6 the gates are HELD OPEN (stackLib `holdGates`): on a laptop's
// Docker VM two bot-filled matches can honestly close a server, and steps 2-5
// and 7 are about the cap and the line, not about this machine's speed.
//
//   1. THE STACK IS SMALL AND OPEN: both Meta API copies list both game
//      servers with their whole announcement — matches against capacity, open
//      or closed, the tick and whole-server load timings — and the totals.
//   2. THE HARD CAP: as many solo matches as the stack holds are seated and
//      boarded; both copies read matches = capacity; one more host request is
//      answered "no room", not a failure.
//   3. EVERY KIND OF MATCH WAITS: a solo, a started lobby, a queue cohort and a
//      second solo become ready, in that order, with every server full. Each
//      reads `finalizing` (the lobby: `started`); well past the time a host
//      request is given up on, nobody has been failed and nobody seated.
//   4. A WAITING CAPTAIN CANCELS: the second solo leaves and is told `gone`.
//   5. FIRST COME, FIRST SEATED: one running match ends at a time; each freed
//      room goes to the match that has waited longest — the solo, then the
//      lobby, then the queue cohort — and to nobody else. The captain who
//      cancelled is never seated.
//   6. THE TICK-TIME GATE: a game server told (through its dev-only
//      `POST /dev/tick`, HC_DEV_OPTIONS=1) that its tick p95 is past the upper
//      line announces itself CLOSED and refuses a host request as `closed`;
//      with the other server full, a solo WAITS although the closed server has
//      free rooms; a figure between the two lines keeps it closed; a figure
//      under the lower line reopens it and the waiting solo is seated on it.
//      The server logged one closing and one reopening.
//   7. THE WAITING WINDOW, IN A REAL BROWSER — the built Portal in a headless,
//      MUTED Chromium at 1366x768, with every server full: Solo vs AI opens the
//      window at the finalizing line, CANCEL closes it; the queue opens it at
//      the finding line, the SAME window turns to the finalizing line at the
//      hold's end while its timer keeps counting; a private lobby shows the
//      finalizing line where its countdown stood. A screenshot of each state
//      is saved (HC_SMOKE_SCREENS, default ./admission-screens). Rooms are then
//      freed and both browsers play.
//
// It reaches the stack only the way a browser or an operator could: HTTP to the
// Meta APIs, WebSockets to the game servers, the Portal's page, `docker compose
// logs` — never Redis. Every wait is bounded; the run takes about four minutes.
//
// env: HC_SMOKE_HEADFUL=1 — show the browser; HC_SMOKE_NO_BROWSER=1 — skip step 7.
import fs from 'node:fs';
import path from 'node:path';
import { LINK_TIMING, LOBBY_EVENT, QUEUE_EVENT } from '@salvo/shared';
import { launchMuted, loadPlaywright } from '../../client/scripts/perfLib.mjs';
import {
  GAME, OTHER, assert, board, follow, get, installDevKey, joinOptions, logLines, portalUrl, post, run, sleep, soloSeat, soloTicket, until,
} from './stackLib.mjs';

installDevKey();

const COPIES = ['A', 'B'];
/** The most matches the whole stack may hold for this smoke to be a quick one. */
const SMALL = 6;
const READY_WAIT_MS = 45000;
const SEAT_WAIT_MS = 30000;
/** Comfortably past the time a host request would have been given up on. */
const HOLD_MS = LINK_TIMING.hostTimeoutMs * 2 + 2000;
/** How long a match that must NOT be seated yet is watched. */
const NOT_YET_MS = 4000;
/** Long enough for an announcement to be made and read (a beat is 2 s). */
const BEATS_MS = LINK_TIMING.announceMs * 2 + 1500;
const SCREENS = path.resolve(process.env.HC_SMOKE_SCREENS ?? 'admission-screens');

// --- reading the stack --------------------------------------------------------------

async function registry(copy) {
  const res = await get(copy, '/dev/servers');
  assert(res.status === 200, `GET /dev/servers on copy ${copy} answered ${res.status} — is the test stack up with HC_DEV_OPTIONS=1?`);
  return res.body;
}

async function bothRead(ok, label, timeoutMs = 15000) {
  let last = null;
  await until(async () => {
    last = await Promise.all(COPIES.map(registry));
    return last.every(ok);
  }, timeoutMs, label, 500).catch((err) => {
    throw new Error(`${err.message} — last read ${JSON.stringify(last?.map((r) => r.totals))}`);
  });
  return last;
}

const inLine = async (copy) => (await get(copy, '/dev/line')).body.held;

async function lineReads(n, label) {
  await until(async () => (await Promise.all(COPIES.map(inLine))).every((held) => held === n), 10000, `${label}: both copies reading ${n} in line`, 250);
}

const isCount = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isTimings = (t) => t && ['p50', 'p95', 'max'].every((k) => isCount(t[k]));

let servers = [];
let capacity = 0;

async function stepSmall() {
  const [a] = await bothRead((r) => r.servers.length === 2 && r.totals.matches === 0 && r.totals.open === 2, 'an idle, open stack with both game servers listed');
  for (const s of a.servers) {
    assert(isCount(s.capacity) && isCount(s.matches) && isCount(s.players), `${s.id}'s counts are not counts`);
    assert(typeof s.open === 'boolean' && isTimings(s.tick) && isTimings(s.load), `${s.id} announces open=${s.open} tick=${JSON.stringify(s.tick)} load=${JSON.stringify(s.load)}`);
  }
  const sum = (f) => a.servers.reduce((n, s) => n + s[f], 0);
  for (const f of ['capacity', 'matches', 'players']) assert(a.totals[f] === sum(f), `totals.${f} is ${a.totals[f]}, the servers add up to ${sum(f)}`);
  assert(a.totals.servers === 2, `totals.servers is ${a.totals.servers}`);
  servers = a.servers;
  capacity = a.totals.capacity;
  assert(capacity >= 2 && capacity <= SMALL, `the stack holds ${capacity} matches — bring it up small for this smoke: HC_CAPACITY=2 npm run stack:test`);
  assert((await inLine('A')) === 0 && (await inLine('B')) === 0, 'the line is not empty before the test');
  return `both copies list 2 game servers, each announcing matches/capacity, open, tick and load; totals = the servers added up (capacity ${capacity}, 0 matches, 2 open)`;
}

// --- 2: the hard cap ----------------------------------------------------------------

/** The captains whose matches fill the stack, in the order they will be freed. */
const fillers = [];

async function stepCap() {
  for (let i = 0; i < capacity; i++) fillers.push(await board(await soloSeat(COPIES[i % 2], `FILL-${i + 1}`), `filler ${i + 1}`));
  const [a] = await bothRead((r) => r.totals.matches === capacity && r.servers.every((s) => s.matches === s.capacity), 'both copies reading every server full');
  const over = await post('A', '/dev/host', { captains: 1 });
  assert(over.status === 503 && over.body?.ok === false, `a host request with the stack full answered ${over.status} ${JSON.stringify(over.body)}`);
  assert(over.body.reason === 'no-room', `a host request with the stack full was answered "${over.body.reason}", not "no-room"`);
  const after = (await registry('B')).totals.matches;
  assert(after === capacity, `the stack holds ${after} matches after the refused request — the cap is ${capacity}`);
  return `${capacity} solo matches seated and boarded; both copies read ${a.servers.map((s) => `${s.id} ${s.matches}/${s.capacity}`).join(', ')}; one more host request was answered "no-room" and made nothing`;
}

// --- 3: everybody waits -------------------------------------------------------------

const queuePhase = (c) => c.stream.last(QUEUE_EVENT.status)?.phase ?? null;
const lobbyPhase = (m) => m.stream.last(LOBBY_EVENT.state)?.phase ?? null;
const seatOf = (c, events = QUEUE_EVENT) => c.stream.last(events.seat)?.seat ?? null;

let solo = null;
let host = null;
let queued = null;
let canceller = null;

async function startLobby(copy, name) {
  const res = await post(copy, '/lobby/create', joinOptions(name));
  assert(res.status === 200 && typeof res.body?.ticket === 'string', `${name} could not create a lobby via ${copy}: ${res.status} ${JSON.stringify(res.body)}`);
  const stream = await follow(OTHER[copy], `/lobby/stream?ticket=${res.body.ticket}`);
  assert(stream.http === 200, `${name}'s lobby stream answered ${stream.http}`);
  const m = { name, ticket: res.body.ticket, via: copy, stream };
  const act = async (route, extra = {}) => (await post(copy, route, { ticket: m.ticket, ...extra })).body?.applied === true;
  assert(await act('/lobby/botfill', { on: true }), 'the bot fill was not applied');
  assert(await act('/lobby/start'), 'the start was not applied');
  return m;
}

async function joinQueue(copy, name) {
  const res = await post(copy, '/queue/join', joinOptions(name));
  assert(res.status === 200 && typeof res.body?.ticket === 'string', `${name} could not join the queue via ${copy}: ${res.status} ${JSON.stringify(res.body)}`);
  const stream = await follow(OTHER[copy], `/queue/stream?ticket=${res.body.ticket}`);
  assert(stream.http === 200, `${name}'s queue stream answered ${stream.http}`);
  return { name, ticket: res.body.ticket, via: copy, stream };
}

function assertWaiting(label) {
  for (const c of [solo, queued, canceller]) {
    assert(c.stream.all(QUEUE_EVENT.failed).length === 0, `${label}: ${c.name} was pushed "failed" — a ready match with no room must wait`);
    assert(seatOf(c) === null && !c.stream.ended, `${label}: ${c.name} is no longer waiting`);
    assert(queuePhase(c) === 'finalizing', `${label}: ${c.name} reads "${queuePhase(c)}"`);
  }
  assert(host.stream.all(LOBBY_EVENT.failed).length === 0, `${label}: the lobby's host was pushed "failed" — a started lobby with no room must wait`);
  assert(seatOf(host, LOBBY_EVENT) === null && !host.stream.ended && lobbyPhase(host) === 'started', `${label}: the lobby is no longer waiting`);
}

async function stepWaits() {
  solo = await soloTicket('A', 'SOLO');
  await until(() => queuePhase(solo) === 'finalizing', 5000, 'the solo reading finalizing');
  await lineReads(1, 'the solo');
  host = await startLobby('B', 'HOST');
  await until(() => lobbyPhase(host) === 'started', READY_WAIT_MS, 'the lobby being started at its countdown’s end', 200);
  await lineReads(2, 'the solo and the lobby');
  queued = await joinQueue('A', 'QUEUED');
  await until(() => queuePhase(queued) === 'finding', 5000, 'the queued captain reading finding');
  await until(() => queuePhase(queued) === 'finalizing', READY_WAIT_MS, 'the queue cohort turning finalizing at the hold’s end', 200);
  await lineReads(3, 'the solo, the lobby and the queue cohort');
  canceller = await soloTicket('B', 'CANCELLER');
  await until(() => queuePhase(canceller) === 'finalizing', 5000, 'the second solo reading finalizing');
  await lineReads(4, 'all four');
  await sleep(HOLD_MS);
  assertWaiting(`${HOLD_MS}ms on`);
  const held = (await registry('A')).totals.matches;
  assert(held === capacity, `the stack holds ${held} matches while four more wait — the cap is ${capacity}`);
  return `a solo, a started lobby, a queue cohort and a second solo became ready in that order with every server full: each reads "finalizing" (the lobby "started"), both copies read 4 in line; ${HOLD_MS}ms on nobody was failed or seated and the stack still holds ${capacity}`;
}

async function stepCancel() {
  const left = await post('A', '/queue/leave', { ticket: canceller.ticket });
  assert(left.status === 200 && left.body?.left === true, `the waiting solo's cancel answered ${left.status} ${JSON.stringify(left.body)}`);
  await until(() => canceller.stream.ended, 5000, 'the cancelled solo’s stream ending');
  assert(canceller.stream.all(QUEUE_EVENT.gone).length === 1 && seatOf(canceller) === null, 'the cancelled solo was not simply told `gone`');
  await lineReads(3, 'after the cancel');
  return 'the second solo cancelled while waiting: left, told `gone`, its stream ended; both copies read 3 in line';
}

// --- 5: first come, first seated ----------------------------------------------------

const waiting = () => [
  ['the solo', seatOf(solo)],
  ['the lobby', seatOf(host, LOBBY_EVENT)],
  ['the queue cohort', seatOf(queued)],
];

/** End one running match; the room it frees must go to `next` and nobody else. */
async function freeOneFor(next, seated) {
  await fillers.shift().room.leave(true);
  const seat = await until(() => waiting().find(([who]) => who === next)[1], SEAT_WAIT_MS, `${next} being seated in the freed room`, 100);
  await sleep(NOT_YET_MS);
  const others = waiting().filter(([who, s]) => s !== null && !seated.includes(who) && who !== next).map(([who]) => who);
  assert(others.length === 0, `${others.join(' and ')} was seated out of turn, with ${next}`);
  seated.push(next);
  fillers.push(await board(seat, next));
  return seat;
}

async function stepOrder() {
  const seated = [];
  const seats = [];
  for (const next of ['the solo', 'the lobby', 'the queue cohort']) seats.push(await freeOneFor(next, seated));
  for (const c of [solo, queued]) assert(c.stream.all(QUEUE_EVENT.failed).length === 0 && c.stream.all(QUEUE_EVENT.seat).length === 1, `${c.name} was pushed ${c.stream.all(QUEUE_EVENT.seat).length} seats / ${c.stream.all(QUEUE_EVENT.failed).length} failures`);
  assert(host.stream.all(LOBBY_EVENT.failed).length === 0 && host.stream.all(LOBBY_EVENT.seat).length === 1, 'the lobby was not pushed exactly one seat and no failure');
  assert(seatOf(canceller) === null, 'the captain who cancelled was seated');
  await lineReads(0, 'after everyone was seated');
  const total = (await registry('A')).totals.matches;
  assert(total <= capacity, `the stack holds ${total} matches — the cap is ${capacity}`);
  return `three running matches ended one at a time; each freed room went to the longest-waiting match and nobody else: the solo (${seats[0].publicAddress}), then the lobby (${seats[1].publicAddress}), then the queue cohort (${seats[2].publicAddress}); none failed; the captain who cancelled was never seated; the line is empty`;
}

// --- 6: the tick-time gate ----------------------------------------------------------

async function leaveFillers() {
  await Promise.all(fillers.splice(0).map((f) => (f.leftCode === null ? f.room.leave(true).catch(() => undefined) : undefined)));
  await bothRead((r) => r.totals.matches === 0, 'every match gone', 30000);
}

async function devTick(address, p95) {
  const res = await fetch(`http://${address}/dev/tick`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p95 }), signal: AbortSignal.timeout(15000),
  });
  const body = await res.json().catch(() => null);
  assert(res.status === 200 && body?.ok === true && body.lines, `POST /dev/tick on ${address} answered ${res.status} ${JSON.stringify(body)} — is the game server running with HC_DEV_OPTIONS=1?`);
  return body;
}

async function fillServer(server) {
  for (let i = 0; i < server.capacity; i++) {
    const res = await post('A', '/dev/host', { captains: 1, mode: 'soloVsAi', botFill: true, server: server.id });
    assert(res.status === 200 && res.body?.ok, `filling ${server.id} failed: ${res.status} ${JSON.stringify(res.body)}`);
    fillers.push(await board(res.body.seats[0], `a filler on ${server.id}`));
  }
}


async function stepGate() {
  await leaveFillers();
  const [shut, other] = servers;
  const { lines } = await devTick(shut.address, 0);
  assert(lines.closeAbove > lines.reopenBelow && lines.reopenBelow > 0, `the gate's lines read ${JSON.stringify(lines)}`);
  const gateLines = async () => (await logLines(['game-1', 'game-2'], 'link.gate')).length; // the other server's gate is held open
  const before = await gateLines();
  const of = (r) => r.servers.find((s) => s.id === shut.id);

  await devTick(shut.address, lines.closeAbove + 10);
  await bothRead((r) => of(r)?.open === false, `${shut.id} announcing itself closed`);
  const refused = await post('B', '/dev/host', { captains: 1, server: shut.id });
  assert(refused.status === 503 && refused.body?.reason === 'no-room' && refused.body.refusals?.includes('closed'), `a host request to the closed server answered ${refused.status} ${JSON.stringify(refused.body)}`);

  // The other server full, the closed one empty: a ready match still waits.
  await fillServer(other);
  await bothRead((r) => r.totals.matches === other.capacity && of(r).matches === 0, 'the other server full and the closed one empty');
  const waiter = await soloTicket('A', 'GATED');
  await until(() => queuePhase(waiter) === 'finalizing', 5000, 'the solo reading finalizing');
  await sleep(BEATS_MS);
  assert(seatOf(waiter) === null && waiter.stream.all(QUEUE_EVENT.failed).length === 0 && !waiter.stream.ended, 'the solo did not simply wait while the only server with room was closed');

  // Between the two lines the gate holds where it is.
  const between = (lines.closeAbove + lines.reopenBelow) / 2;
  await devTick(shut.address, between);
  await sleep(BEATS_MS);
  for (const copy of COPIES) assert(of(await registry(copy)).open === false, `${shut.id} reopened at ${between}ms, between the two lines (copy ${copy})`);
  assert(seatOf(waiter) === null, 'the solo was seated while the server was still closed');

  // Under the lower line it reopens, and the match that waited is seated on it.
  await devTick(shut.address, Math.max(0, lines.reopenBelow - 5));
  await bothRead((r) => of(r)?.open === true, `${shut.id} announcing itself open again`);
  const seat = await until(() => seatOf(waiter), SEAT_WAIT_MS, 'the waiting solo being seated once the gate reopened', 100);
  assert(seat.publicAddress === shut.address, `the solo was seated on ${seat.publicAddress}, not the reopened ${shut.address}`);
  fillers.push(await board(seat, 'the gated solo'));
  await devTick(shut.address, 0); // held open again for the rest of the run
  const logged = (await gateLines()) - before;
  assert(logged === 2, `the game server logged ${logged} gate changes, expected one closing and one reopening`);
  return `${shut.id} told its tick p95 was ${lines.closeAbove + 10}ms announced itself closed and refused a host request as "closed"; with ${other.id} full a solo waited although ${shut.id} had ${shut.capacity} free rooms; at ${between}ms (between the lines) it stayed closed; under ${lines.reopenBelow}ms it reopened and the solo was seated on it; two gate changes logged`;
}

// --- 7: the waiting window ----------------------------------------------------------

async function homePage(browser, name, seen) {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  page.on('websocket', (ws) => {
    if (!GAME.some((g) => ws.url().startsWith(`ws://${g}/`))) return;
    ws.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') seen.frames++;
    });
  });
  await page.goto(portalUrl('/'), { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(2000);
  await page.locator('input').first().fill(name);
  await page.locator('[title="Open the class-select layer"]').click();
  await page.waitForTimeout(700);
  await page.getByText('CONFIRM SELECTION').click();
  await page.waitForTimeout(700);
  return page;
}

/** What the waiting window shows right now. */
async function windowOf(page) {
  const status = page.locator('#queue-modal-status');
  await status.waitFor({ state: 'visible', timeout: 15000 });
  const [m, s] = (await page.locator('#queue-modal-elapsed').innerText()).trim().split(':').map(Number);
  return {
    phase: await status.getAttribute('data-phase'),
    line: (await page.locator('#queue-modal-status [data-phase-line]:not([aria-hidden])').innerText()).trim(),
    elapsedS: m * 60 + s,
    box: await page.locator('#queue-modal-status').boundingBox(),
    children: await page.locator('#queue-modal-status').evaluate((el) => el.parentElement.children.length),
  };
}

async function shot(page, name) {
  const file = path.join(SCREENS, `${name}.png`);
  await page.screenshot({ path: file });
  return file;
}

async function stepWindow() {
  const pw = await loadPlaywright();
  assert(pw, 'playwright-core is not installed (npm install; npx playwright-core install chromium)');
  await leaveFillers();
  for (const s of servers) await fillServer(s);
  await bothRead((r) => r.totals.matches === capacity, 'every server full again');
  fs.mkdirSync(SCREENS, { recursive: true });
  const shots = [];
  const browser = await launchMuted(pw, 'chromium', { headless: process.env.HC_SMOKE_HEADFUL !== '1' });
  try {
    const seenQ = { frames: 0 };
    const seenL = { frames: 0 };
    const page = await homePage(browser, 'waitsmoke', seenQ);

    // Solo vs AI: the same window, opened at the finalizing line.
    await page.getByRole('button', { name: 'SOLO VS AI', exact: true }).click();
    const soloWin = await windowOf(page);
    assert(soloWin.phase === 'finalizing', `Solo vs AI opened the window on phase "${soloWin.phase}"`);
    assert(soloWin.children === 3, `the window holds ${soloWin.children} things, not a status line, a timer and CANCEL`);
    await page.waitForTimeout(3000);
    const soloLater = await windowOf(page);
    assert(soloLater.phase === 'finalizing' && soloLater.elapsedS > soloWin.elapsedS, `the solo wait's timer read ${soloWin.elapsedS}s then ${soloLater.elapsedS}s`);
    shots.push(await shot(page, 'solo-finalizing'));
    await page.locator('#queue-modal-cancel').click();
    await until(async () => (await page.locator('#queue-modal').count()) === 0, 5000, 'CANCEL closing the window');
    await lineReads(0, 'after the browser cancelled its solo');

    // The queue: the finding line, then the SAME window at the finalizing line.
    await page.getByRole('button', { name: 'SOLO', exact: true }).click();
    const finding = await windowOf(page);
    assert(finding.phase === 'finding', `the queue opened the window on phase "${finding.phase}"`);
    assert(finding.line !== soloWin.line && finding.line.length > 0, 'the finding line and the finalizing line read the same');
    shots.push(await shot(page, 'queue-finding'));
    await until(async () => (await windowOf(page)).phase === 'finalizing', READY_WAIT_MS, 'the window turning to the finalizing line at the hold’s end', 250);
    const finalizing = await windowOf(page);
    assert(finalizing.line === soloWin.line, `the queue's finalizing line reads "${finalizing.line}", the solo's "${soloWin.line}"`);
    assert(finalizing.elapsedS > finding.elapsedS, `the timer went from ${finding.elapsedS}s to ${finalizing.elapsedS}s across the phase change — it must keep counting up`);
    for (const k of ['x', 'y', 'width', 'height']) assert(finalizing.box[k] === finding.box[k], `the status line's ${k} moved from ${finding.box[k]} to ${finalizing.box[k]} when the phase changed`);
    shots.push(await shot(page, 'queue-finalizing'));

    // A private lobby: the finalizing line where the countdown stood.
    const lobbyPage = await homePage(browser, 'lobbysmoke', seenL);
    await lobbyPage.getByRole('button', { name: 'CREATE', exact: true }).click();
    await lobbyPage.getByRole('button', { name: 'YES', exact: true }).click();
    const start = lobbyPage.getByRole('button', { name: 'START NOW', exact: true });
    await until(async () => start.isEnabled(), 10000, 'START NOW becoming available', 200);
    await start.click();
    const countdown = lobbyPage.locator('[data-lobby="countdown"]');
    await until(async () => /\d:\d\d/.test(await countdown.innerText()), 10000, 'the lobby’s countdown showing', 200);
    const counting = await countdown.boundingBox();
    shots.push(await shot(lobbyPage, 'lobby-countdown'));
    await until(async () => (await countdown.innerText()).trim() === soloWin.line, READY_WAIT_MS, 'the lobby showing the finalizing line where its countdown stood', 250);
    const waitingBox = await countdown.boundingBox();
    for (const k of ['x', 'y', 'width', 'height']) assert(waitingBox[k] === counting[k], `the lobby's line ${k} moved from ${counting[k]} to ${waitingBox[k]}`);
    shots.push(await shot(lobbyPage, 'lobby-finalizing'));
    await lineReads(2, 'the browser’s queue cohort and lobby');
    await sleep(NOT_YET_MS);
    assert(seenQ.frames === 0 && seenL.frames === 0, 'a browser reached a match while every server was full');

    // Room appears: the queue cohort (first in line) plays, then the lobby.
    await fillers.shift().room.leave(true);
    await until(() => seenQ.frames >= 60, SEAT_WAIT_MS + 20000, 'the queued browser receiving frames from a game server', 200);
    assert(seenL.frames === 0, 'the lobby was seated before the queue cohort that waited longer');
    assert((await page.locator('#queue-modal').count()) === 0, 'the waiting window is still up after the match started');
    await fillers.shift().room.leave(true);
    await until(() => seenL.frames >= 60, SEAT_WAIT_MS + 20000, 'the lobby’s browser receiving frames from a game server', 200);
    return `with every server full — Solo vs AI opened the window at "${soloWin.line}" (3 parts: status, timer, CANCEL; timer ${soloWin.elapsedS}s > ${soloLater.elapsedS}s) and CANCEL closed it; the queue opened it at "${finding.line}" and the same window turned to "${finalizing.line}" with the timer still counting (${finding.elapsedS}s > ${finalizing.elapsedS}s) and the line not moving; the lobby showed "${soloWin.line}" where its countdown stood; rooms freed: the queue's browser played (${seenQ.frames} frames), then the lobby's (${seenL.frames}); screenshots: ${shots.join(', ')}`;
  } finally {
    await browser.close();
  }
}

const steps = [
  ['1 the stack is small and open', stepSmall],
  ['2 the hard cap', stepCap],
  ['3 every kind of match waits for room', stepWaits],
  ['4 a waiting captain cancels', stepCancel],
  ['5 first come, first seated', stepOrder],
  ['6 the tick-time gate closes and reopens', stepGate],
];
if (process.env.HC_SMOKE_NO_BROWSER === '1') console.log('SKIP 7 the waiting window in a real browser (HC_SMOKE_NO_BROWSER=1)');
else steps.push(['7 the waiting window in a real browser', stepWindow]);

await run('ADMISSION SMOKE', steps, async () => {
  for (const c of [solo, queued, canceller].filter(Boolean)) {
    c.stream.close();
    await post(c.via, '/queue/leave', { ticket: c.ticket }).catch(() => null);
  }
  if (host) {
    host.stream.close();
    await post(host.via, '/lobby/leave', { ticket: host.ticket }).catch(() => null);
  }
  // The runner hands every gate back to its real reading (stackLib `holdGates`).
});
