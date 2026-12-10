// ADMISSION smoke (epic-13 amendments 15 a-c and 16): the hard cap, the
// tick-time gate, a ready match WAITING for room, and the old screens simply
// staying up while it waits — on the Compose TEST stack brought up SMALL, so a
// handful of matches fills it.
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
//      second solo become ready, in that order, with every server full. The
//      solos' streams stay open and silent, the queue cohort is told its count
//      once more with the countdown cleared, the lobby reads `started`; well
//      past the time a host request is given up on, nobody has been failed and
//      nobody seated.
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
//   7. THE OLD SCREENS STAY UP, IN A REAL BROWSER — the built Portal in a
//      headless, MUTED Chromium at 1366x768, with every server full: Solo vs AI
//      shows CONNECTING… on a busy home and opens no window; the queue window
//      reads `1/<cap> QUEUED` with its STARTS IN countdown and CANCEL, and at the
//      hold's end keeps its count with the countdown line blank — the same
//      three parts, nothing moved; a private lobby counts down and then keeps
//      its line as it was. Nothing shows a failure. A screenshot of each state
//      is saved (HC_SMOKE_SCREENS, default ./admission-screens; file names
//      prefixed by HC_SMOKE_SCREEN_PREFIX). Rooms are then freed one at a time
//      and the three browsers play in the order they waited.
//
// It reaches the stack only the way a browser or an operator could: HTTP to the
// Meta APIs, WebSockets to the game servers, the Portal's page, `docker compose
// logs` — never Redis. Every wait is bounded; the run takes about four minutes.
//
// env: HC_SMOKE_HEADFUL=1 — show the browser; HC_SMOKE_NO_BROWSER=1 — skip step 7.
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG, LINK_TIMING, LOBBY_EVENT, QUEUE_EVENT } from '@salvo/shared';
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
const SCREEN_PREFIX = process.env.HC_SMOKE_SCREEN_PREFIX ?? '';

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

async function lineReads(n, label, timeoutMs = 10000) {
  await until(async () => (await Promise.all(COPIES.map(inLine))).every((held) => held === n), timeoutMs, `${label}: both copies reading ${n} in line`, 250);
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

/** A queue captain whose match is ready: told its count once more, with no
 *  countdown (the hold is over). */
const queueReady = (c) => c.stream.all(QUEUE_EVENT.status).length > 1 && c.stream.last(QUEUE_EVENT.status)?.startsInMs === null;
const lobbyPhase = (m) => m.stream.last(LOBBY_EVENT.state)?.phase ?? null;
const seatOf = (c, events = QUEUE_EVENT) => c.stream.last(events.seat)?.seat ?? null;

let solo = null;
let host = null;
let queued = null;
let canceller = null;

async function startLobby(copy, name) {
  const res = await post(copy, '/lobby/create', joinOptions(name));
  assert(res.status === 200 && typeof res.body?.ticket === 'string', `${name} could not create a lobby via ${copy}: ${res.status} ${JSON.stringify(res.body)}`);
  const stream = await follow(OTHER[copy], '/lobby/stream', res.body.ticket);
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
  const stream = await follow(OTHER[copy], '/queue/stream', res.body.ticket);
  assert(stream.http === 200, `${name}'s queue stream answered ${stream.http}`);
  return { name, ticket: res.body.ticket, via: copy, stream };
}

function assertWaiting(label) {
  for (const c of [solo, queued, canceller]) {
    assert(c.stream.all(QUEUE_EVENT.failed).length === 0, `${label}: ${c.name} was pushed "failed" — a ready match with no room must wait`);
    assert(seatOf(c) === null && !c.stream.ended, `${label}: ${c.name} is no longer waiting`);
  }
  for (const c of [solo, canceller]) assert(c.stream.all(QUEUE_EVENT.status).length === 0, `${label}: ${c.name} (a solo) was pushed a queue status`);
  assert(queueReady(queued), `${label}: the queued captain's last status is ${JSON.stringify(queued.stream.last(QUEUE_EVENT.status))}`);
  assert(host.stream.all(LOBBY_EVENT.failed).length === 0, `${label}: the lobby's host was pushed "failed" — a started lobby with no room must wait`);
  assert(seatOf(host, LOBBY_EVENT) === null && !host.stream.ended && lobbyPhase(host) === 'started', `${label}: the lobby is no longer waiting`);
}

async function stepWaits() {
  solo = await soloTicket('A', 'SOLO');
  await lineReads(1, 'the solo');
  host = await startLobby('B', 'HOST');
  await until(() => lobbyPhase(host) === 'started', READY_WAIT_MS, 'the lobby being started at its countdown’s end', 200);
  await lineReads(2, 'the solo and the lobby');
  queued = await joinQueue('A', 'QUEUED');
  await until(() => typeof queued.stream.last(QUEUE_EVENT.status)?.startsInMs === 'number', 5000, 'the queued captain told its count and countdown');
  await until(() => queueReady(queued), READY_WAIT_MS, 'the queue cohort told its count with no countdown at the hold’s end', 200);
  await lineReads(3, 'the solo, the lobby and the queue cohort');
  canceller = await soloTicket('B', 'CANCELLER');
  await lineReads(4, 'all four');
  await sleep(HOLD_MS);
  assertWaiting(`${HOLD_MS}ms on`);
  const held = (await registry('A')).totals.matches;
  assert(held === capacity, `the stack holds ${held} matches while four more wait — the cap is ${capacity}`);
  return `a solo, a started lobby, a queue cohort and a second solo became ready in that order with every server full: the solos' streams open and silent, the queue cohort told its count with no countdown, the lobby "started"; both copies read 4 in line; ${HOLD_MS}ms on nobody was failed or seated and the stack still holds ${capacity}`;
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

// --- 7: the old screens stay up ---------------------------------------------------

async function homePage(browser, name, seen) {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  page.on('websocket', (ws) => {
    if (!GAME.some((g) => ws.url().startsWith(`ws://${g}/`))) return;
    ws.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') seen.frames++;
    });
  });
  await page.goto(portalUrl('/play/'), { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(2000);
  await page.locator('input').first().fill(name);
  await page.locator('[title="Open the class-select layer"]').click();
  await page.waitForTimeout(700);
  await page.getByText('CONFIRM SELECTION').click();
  await page.waitForTimeout(700);
  return page;
}

/** The queue window's panel as rendered: each part's text and whether it shows,
 *  and the panel's box. Null when no window is up. */
async function queueWindowOf(page) {
  if ((await page.locator('#queue-modal').count()) === 0) return null;
  return await page.locator('#queue-modal').evaluate((overlay) => {
    const panel = overlay.firstElementChild;
    const r = panel.getBoundingClientRect();
    return {
      box: { x: r.x, y: r.y, width: r.width, height: r.height },
      parts: [...panel.children].map((el) => ({
        tag: el.tagName,
        id: el.id,
        text: el.textContent.trim(),
        shown: getComputedStyle(el).visibility !== 'hidden',
      })),
    };
  });
}

const sameBox = (a, b) => ['x', 'y', 'width', 'height'].every((k) => a[k] === b[k]);

async function shot(page, name) {
  const file = path.join(SCREENS, `${SCREEN_PREFIX}${name}.png`);
  await page.screenshot({ path: file });
  return file;
}

/** Solo vs AI: CONNECTING… on a busy home, and no window of any kind. */
async function soloConnecting(browser, seen, shots) {
  const page = await homePage(browser, 'solosmoke', seen);
  const soloBtn = page.getByRole('button', { name: 'SOLO VS AI', exact: true });
  await soloBtn.click();
  const connecting = page.getByText('CONNECTING…', { exact: true });
  await connecting.waitFor({ state: 'visible', timeout: 10000 });
  await lineReads(1, 'the browser’s solo');
  shots.push(await shot(page, 'solo-connecting'));
  assert((await page.locator('#queue-modal').count()) === 0, 'Solo vs AI opened the queue window');
  assert((await page.getByRole('button', { name: 'CANCEL', exact: true }).count()) === 0, 'Solo vs AI shows a CANCEL');
  await page.waitForTimeout(NOT_YET_MS);
  assert((await page.locator('#queue-modal').count()) === 0 && seen.frames === 0, 'the solo’s home changed while it waited for room');
  assert(!(await page.getByText(/QUEUE CLOSED|CONNECTION FAILED/).isVisible().catch(() => false)), 'the waiting solo shows a failure line');
  return page;
}

/** The queue: the count, the countdown and CANCEL; at the hold's end the count
 *  stays and the countdown line blanks, nothing moved. */
async function queueWindow(browser, seen, shots) {
  const page = await homePage(browser, 'waitsmoke', seen);
  await page.getByRole('button', { name: 'SOLO', exact: true }).click();
  const count = `1/${CONFIG.map.playerCap} QUEUED`;
  const armed = await until(async () => {
    const w = await queueWindowOf(page);
    return w && w.parts[0].text === count && w.parts[1].shown && /\d:\d\d/.test(w.parts[1].text) ? w : null;
  }, 15000, `the queue window reading "${count}" with a countdown`, 250);
  assert(armed.parts.length === 3 && armed.parts[2].id === 'queue-modal-cancel' && armed.parts[2].text === 'CANCEL', `the queue window holds ${JSON.stringify(armed.parts)}`);
  shots.push(await shot(page, 'queue-armed'));
  const held = await until(async () => {
    const w = await queueWindowOf(page);
    return w && !w.parts[1].shown ? w : null;
  }, READY_WAIT_MS, 'the countdown line blanking at the hold’s end', 250);
  assert(held.parts.length === 3 && held.parts[0].text === count && held.parts[0].shown && held.parts[2].shown, `waiting for room, the queue window holds ${JSON.stringify(held.parts)}`);
  assert(sameBox(held.box, armed.box), `the queue window moved from ${JSON.stringify(armed.box)} to ${JSON.stringify(held.box)}`);
  await lineReads(2, 'the browsers’ solo and queue cohort');
  await page.waitForTimeout(NOT_YET_MS);
  const later = await queueWindowOf(page);
  assert(later && JSON.stringify(later) === JSON.stringify(held), 'the queue window changed while it waited for room');
  shots.push(await shot(page, 'queue-waiting-for-room'));
  return { page, count, armed: armed.parts[1].text };
}

/** A private lobby: the countdown, then its line kept as it was. */
async function lobbyWaits(browser, seen, shots) {
  const page = await homePage(browser, 'lobbysmoke', seen);
  await page.getByRole('button', { name: 'CREATE', exact: true }).click();
  await page.getByRole('button', { name: 'YES', exact: true }).click();
  const start = page.getByRole('button', { name: 'START NOW', exact: true });
  await until(async () => start.isEnabled(), 10000, 'START NOW becoming available', 200);
  await start.click();
  const countdown = page.locator('[data-lobby="countdown"]');
  await until(async () => /\d:\d\d/.test(await countdown.innerText()), 10000, 'the lobby’s countdown showing', 200);
  const counting = await countdown.boundingBox();
  shots.push(await shot(page, 'lobby-countdown'));
  await lineReads(3, 'the browsers’ solo, queue cohort and lobby', READY_WAIT_MS);
  const kept = (await countdown.innerText()).trim();
  await page.waitForTimeout(NOT_YET_MS);
  assert((await countdown.innerText()).trim() === kept, `the lobby's line changed from "${kept}" while it waited for room`);
  const waitingBox = await countdown.boundingBox();
  assert(sameBox(waitingBox, counting), `the lobby's line moved from ${JSON.stringify(counting)} to ${JSON.stringify(waitingBox)}`);
  shots.push(await shot(page, 'lobby-started'));
  return { page, kept };
}

async function stepWindow() {
  const pw = await loadPlaywright();
  assert(pw, 'playwright-core is not installed (npm install; npx playwright-core install chromium)');
  await leaveFillers();
  for (const s of servers) await fillServer(s);
  await bothRead((r) => r.totals.matches === capacity, 'every server full again');
  assert(fillers.length >= 3, `only ${fillers.length} running matches to free — three browsers wait`);
  fs.mkdirSync(SCREENS, { recursive: true });
  const shots = [];
  const browser = await launchMuted(pw, 'chromium', { headless: process.env.HC_SMOKE_HEADFUL !== '1' });
  try {
    const seenS = { frames: 0 };
    const seenQ = { frames: 0 };
    const seenL = { frames: 0 };
    await soloConnecting(browser, seenS, shots);
    const queue = await queueWindow(browser, seenQ, shots);
    const lobby = await lobbyWaits(browser, seenL, shots);
    assert(seenS.frames + seenQ.frames + seenL.frames === 0, 'a browser reached a match while every server was full');

    // Room appears, one match at a time: the solo (first in line) plays, then
    // the queue cohort, then the lobby.
    await fillers.shift().room.leave(true);
    await until(() => seenS.frames >= 60, SEAT_WAIT_MS + 20000, 'the solo’s browser receiving frames from a game server', 200);
    assert(seenQ.frames === 0 && seenL.frames === 0, 'another browser was seated before the solo that waited longer');
    await fillers.shift().room.leave(true);
    await until(() => seenQ.frames >= 60, SEAT_WAIT_MS + 20000, 'the queued browser receiving frames from a game server', 200);
    assert(seenL.frames === 0, 'the lobby was seated before the queue cohort that waited longer');
    assert((await queue.page.locator('#queue-modal').count()) === 0, 'the queue window is still up after the match started');
    await fillers.shift().room.leave(true);
    await until(() => seenL.frames >= 60, SEAT_WAIT_MS + 20000, 'the lobby’s browser receiving frames from a game server', 200);
    return `with every server full — Solo vs AI showed CONNECTING… and no window; the queue window read "${queue.count}" + "${queue.armed}" + CANCEL, then at the hold's end kept "${queue.count}" with the countdown line blank and nothing moved; the lobby counted down and kept "${lobby.kept}"; no failure anywhere; rooms freed one at a time: the solo played (${seenS.frames} frames), then the queue (${seenQ.frames}), then the lobby (${seenL.frames}); screenshots: ${shots.join(', ')}`;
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
if (process.env.HC_SMOKE_NO_BROWSER === '1') console.log('SKIP 7 the old screens stay up in a real browser (HC_SMOKE_NO_BROWSER=1)');
else steps.push(['7 the old screens stay up while every server is full', stepWindow]);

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
