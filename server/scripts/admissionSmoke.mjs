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
//   3. EVERY KIND OF MATCH WAITS: a solo, a started lobby, a queue cohort of
//      two captains and a second solo become ready, in that order, with every
//      server full. The solos' streams read WAITING_FOR_SERVER (never a
//      count), the queue cohort SEARCHING → FINALIZING_LOBBY → MATCH_FOUND →
//      WAITING_FOR_SERVER (amendment 39), the lobby reads `started`; well past
//      the time a host request is given up on, nobody has been failed and
//      nobody seated.
//   4. WAITING CAPTAINS LEAVE (a leave is never refused, amendment 39 i–k):
//      one captain of the waiting queue cohort leaves — answered `left`, told
//      `gone`, their stream ends; the other is told SEARCHING again (back to
//      matchmaking, join time kept) and forms again, back to
//      WAITING_FOR_SERVER. The second solo leaves too and is told `gone`.
//   5. FIRST COME, FIRST SEATED: one running match ends at a time; each freed
//      room goes to the match that has waited longest — the solo, then the
//      lobby, then the re-formed queue cohort — and to nobody else. The
//      captains who left are never seated.
//   6. THE TICK-TIME GATE: a game server told (through its dev-only
//      `POST /dev/tick`, HC_DEV_OPTIONS=1) that its tick p95 is past the upper
//      line announces itself CLOSED and refuses a host request as `closed`;
//      with the other server full, a solo WAITS although the closed server has
//      free rooms; a figure between the two lines keeps it closed; a figure
//      under the lower line reopens it and the waiting solo is seated on it.
//      The server logged one closing and one reopening.
//   7. THE SITE'S SCREENS STAY UP, IN A REAL BROWSER (Story 13.5) — the built
//      Portal's site in a headless, MUTED Chromium at 1366x768, with every
//      server full: Vs AI · Solo shows the play slot in WAITING_FOR_SERVER (no
//      timer, no counter; the X, amendment 39 j) and opens no window; Casual ·
//      Solo shows SEARCHING (timer, counter, X) and at the hold's end
//      WAITING_FOR_SERVER in the same box, the timer and the counter gone, the
//      X still there; a private lobby (bot fill,
//      Start now) counts down and then keeps its line as it was. No failure
//      line anywhere. Each slot's `data-queue-state` is followed to the mount
//      and every face obeys amendment 39 Q3 / j / l. A screenshot of each state
//      is saved (HC_SMOKE_SCREENS, default _bmad-output/implementation-artifacts/spec-13-5-shots/admission/; file names
//      prefixed by HC_SMOKE_SCREEN_PREFIX). Rooms are then freed one at a time
//      and the three browsers mount the game and play in the order they waited.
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
  GAME, OTHER, assert, board, follow, get, installDevKey, joinOptions, logLines, post, run, sleep, soloSeat, soloTicket, until,
} from './stackLib.mjs';
import {
  COUNT_RE, TIMER_RE, assertFaces, assertTrail, boxesOf, createLobby, followSlot, lineText, openSite, pageUntil, queueFor, sameBox, setDeploy, slotState, slotText, stateTrail,
  waitMounted, watchGame,
} from './siteLib.mjs';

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
const SCREENS = path.resolve(process.env.HC_SMOKE_SCREENS ?? '_bmad-output/implementation-artifacts/spec-13-5-shots/admission');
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

/** A captain whose ready match waits for room (amendment 39). */
const waitingForRoom = (c) => c.stream.last(QUEUE_EVENT.state)?.state === 'WAITING_FOR_SERVER';
const trailOf = (c) => stateTrail(c.stream.events);
/** A solo / a padded queue cohort, from the ticket to the seat, while every
 *  server is full: an ask may be told before the line learns there is no room. */
const SOLO_WAITED = ['ALLOCATING_SERVER?', 'WAITING_FOR_SERVER', 'ALLOCATING_SERVER', 'seat'];
const QUEUE_WAITED = ['SEARCHING', 'FINALIZING_LOBBY', 'MATCH_FOUND', 'ALLOCATING_SERVER?', 'WAITING_FOR_SERVER', 'ALLOCATING_SERVER', 'seat'];
/** The queued captain whose cohort partner left while it waited (step 4): back
 *  to SEARCHING, formed again (its join time kept, the hold long past — the
 *  padding may be told or not), waiting again, then seated. */
const QUEUE_REGROUPED = [
  'SEARCHING', 'FINALIZING_LOBBY', 'MATCH_FOUND', 'ALLOCATING_SERVER?', 'WAITING_FOR_SERVER',
  'SEARCHING', 'FINALIZING_LOBBY?', 'MATCH_FOUND', 'ALLOCATING_SERVER?', 'WAITING_FOR_SERVER', 'ALLOCATING_SERVER', 'seat',
];
const lobbyPhase = (m) => m.stream.last(LOBBY_EVENT.state)?.phase ?? null;
const seatOf = (c, events = QUEUE_EVENT) => c.stream.last(events.seat)?.seat ?? null;

let solo = null;
let host = null;
let queued = null;
/** QUEUED's cohort partner — the one who leaves it in step 4. */
let partner = null;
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
  const res = await post(copy, '/queue/join', { ...joinOptions(name), kind: 'casual' });
  assert(res.status === 200 && typeof res.body?.ticket === 'string', `${name} could not join the queue via ${copy}: ${res.status} ${JSON.stringify(res.body)}`);
  const stream = await follow(OTHER[copy], '/queue/stream', res.body.ticket);
  assert(stream.http === 200, `${name}'s queue stream answered ${stream.http}`);
  return { name, ticket: res.body.ticket, via: copy, stream };
}

function assertWaiting(label) {
  for (const c of [solo, queued, partner, canceller]) {
    assert(c.stream.all(QUEUE_EVENT.failed).length === 0, `${label}: ${c.name} was pushed "failed" — a ready match with no room must wait`);
    assert(seatOf(c) === null && !c.stream.ended, `${label}: ${c.name} is no longer waiting`);
  }
  for (const c of [solo, canceller]) {
    assertTrail(trailOf(c), SOLO_WAITED.slice(0, 2), `${label}: ${c.name} (a solo)`);
    assert(c.stream.all(QUEUE_EVENT.status).length === 0, `${label}: ${c.name} (a solo) was pushed the retired \`status\``);
  }
  for (const c of [queued, partner]) assertTrail(trailOf(c), QUEUE_WAITED.slice(0, 5), `${label}: the queued ${c.name}`);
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
  partner = await joinQueue('B', 'PARTNER');
  await until(() => [queued, partner].every((c) => c.stream.last(QUEUE_EVENT.state)?.humanCount === 2), 5000, 'both queued captains told SEARCHING 2');
  await until(() => waitingForRoom(queued) && waitingForRoom(partner), READY_WAIT_MS, 'the queue cohort told WAITING_FOR_SERVER at the hold’s end', 200);
  await lineReads(3, 'the solo, the lobby and the queue cohort');
  canceller = await soloTicket('B', 'CANCELLER');
  await lineReads(4, 'all four');
  await sleep(HOLD_MS);
  assertWaiting(`${HOLD_MS}ms on`);
  const held = (await registry('A')).totals.matches;
  assert(held === capacity, `the stack holds ${held} matches while four more wait — the cap is ${capacity}`);
  return `a solo, a started lobby, a queue cohort of two and a second solo became ready in that order with every server full: the solos read [${trailOf(solo).join(' → ')}], the queue cohort [${trailOf(queued).join(' → ')}], the lobby "started"; both copies read 4 in line; ${HOLD_MS}ms on nobody was failed or seated and the stack still holds ${capacity}`;
}

/** Whether `c` was told SEARCHING after it was told WAITING_FOR_SERVER. */
const searchingAgain = (c) => {
  const trail = trailOf(c);
  return trail.indexOf('SEARCHING', trail.indexOf('WAITING_FOR_SERVER') + 1) > 0;
};

async function stepCancel() {
  // A captain of the waiting cohort leaves (39 i/k: no server is building it
  // yet): out, told `gone`; the other goes back to matchmaking and forms again.
  const out = await post('A', '/queue/leave', { ticket: partner.ticket });
  assert(out.status === 200 && out.body?.left === true, `a leave from a cohort waiting for room answered ${out.status} ${JSON.stringify(out.body)}`);
  await until(() => partner.stream.ended, 5000, 'the leaver’s stream ending');
  assert(partner.stream.all(QUEUE_EVENT.gone).length === 1 && seatOf(partner) === null, `the leaver was not simply told \`gone\`: [${trailOf(partner).join(' → ')}]`);
  await until(() => searchingAgain(queued), 10000, 'the other captain told SEARCHING again', 100);
  assert(!queued.stream.ended && queued.stream.all(QUEUE_EVENT.gone).length === 0, 'the other captain was taken out with the leaver');
  await until(() => waitingForRoom(queued), READY_WAIT_MS, 'the other captain’s cohort formed again and waiting for room', 200);
  assertTrail(trailOf(queued), QUEUE_REGROUPED.slice(0, 10), 'the captain left behind');
  const regrouped = trailOf(queued).join(' → ');
  await lineReads(4, 'the cohort back in line');
  const left = await post('A', '/queue/leave', { ticket: canceller.ticket });
  assert(left.status === 200 && left.body?.left === true, `the waiting solo's cancel answered ${left.status} ${JSON.stringify(left.body)}`);
  await until(() => canceller.stream.ended, 5000, 'the cancelled solo’s stream ending');
  assert(canceller.stream.all(QUEUE_EVENT.gone).length === 1 && seatOf(canceller) === null, 'the cancelled solo was not simply told `gone`');
  await lineReads(3, 'after the cancel');
  return `PARTNER left the cohort waiting for room: answered left, told \`gone\`, its stream ended; QUEUED went back to SEARCHING and formed again [${regrouped}]; the second solo cancelled while waiting: left, told \`gone\`, its stream ended; both copies read 3 in line`;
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
  for (const c of [canceller, partner]) assert(seatOf(c) === null, `${c.name}, who left, was seated`);
  assertTrail(trailOf(solo), SOLO_WAITED, 'the solo');
  assertTrail(trailOf(queued), QUEUE_REGROUPED, 'the queued captain (left behind in step 4)');
  await lineReads(0, 'after everyone was seated');
  const total = (await registry('A')).totals.matches;
  assert(total <= capacity, `the stack holds ${total} matches — the cap is ${capacity}`);
  return `three running matches ended one at a time; each freed room went to the longest-waiting match and nobody else: the solo (${seats[0].publicAddress}), then the lobby (${seats[1].publicAddress}), then the queue cohort (${seats[2].publicAddress}); none failed; the captains who left were never seated; the line is empty; the solo read [${trailOf(solo).join(' → ')}], the queued captain [${trailOf(queued).join(' → ')}]`;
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

// --- 7: the site's screens stay up ------------------------------------------------

/** A site page (its own context) with a callsign set through the ship picker. */
async function homePage(browser, name, seen) {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  watchGame(page, GAME, seen);
  seen.faces = await followSlot(page);
  await openSite(null, '/', { page });
  await setDeploy(page, name);
  return page;
}

const SLOT_PARTS = ['#play-slot', '#setup-button'];

/** The slot's queue states as followed (siteLib followSlot), nulls dropped and
 *  repeats folded. */
const foldFaces = (faces) => faces.map((f) => f.state).filter((st) => st !== null).filter((st, i, all) => st !== all[i - 1]);

/** The bar's slot as it shows: state, queue state, the timer, the queues
 *  line, the X's visibility, its box. */
async function slotOf(page) {
  const boxes = await boxesOf(page, SLOT_PARTS);
  return {
    state: await slotState(page),
    queueState: await page.locator('#play-slot').getAttribute('data-queue-state'),
    leave: await page.locator('#play-leave').evaluate((el) => getComputedStyle(el).visibility),
    timer: slotText(await page.locator('#play-timer').textContent()),
    queues: slotText(await page.locator('#play-queues').textContent()),
    box: boxes['#play-slot'],
    setup: boxes['#setup-button'],
  };
}

async function shot(page, name) {
  const file = path.join(SCREENS, `${SCREEN_PREFIX}${name}.png`);
  await page.screenshot({ path: file });
  return file;
}

/** No failure line anywhere the play flow writes one. */
async function noFailure(page, label) {
  for (const id of ['queue-modal-error', 'play-lobby-create-error', 'play-lobby-error']) {
    const text = await lineText(page, id);
    assert(text === '', `${label}: #${id} reads "${text}"`);
  }
}

const waitQueueState = (page, st, timeoutMs, label) => pageUntil(page, (s) => document.querySelector('#play-slot')?.dataset.queueState === s, st, timeoutMs, label);

/** Vs AI · Solo: the slot shows WAITING_FOR_SERVER (no window, no failure,
 *  no timer, no counter; the X, amendment 39 i/j) and simply keeps showing it
 *  while the match waits for room. */
async function soloWaits(browser, seen, shots) {
  const page = await homePage(browser, 'solosmoke', seen);
  const idle = await slotOf(page);
  await queueFor(page, 'vsai');
  await lineReads(1, 'the browser’s solo');
  await waitQueueState(page, 'WAITING_FOR_SERVER', 10000, 'the Vs AI slot reading WAITING_FOR_SERVER');
  const queued = await slotOf(page);
  assert(queued.state === 'queued' && queued.queues === '' && queued.timer === '' && queued.leave === 'visible', `the Vs AI slot reads ${JSON.stringify(queued)}`);
  assert(sameBox(idle.box, queued.box) && sameBox(idle.setup, queued.setup), `the slot moved from ${JSON.stringify(idle)} to ${JSON.stringify(queued)}`);
  shots.push(await shot(page, 'solo-waiting-for-server'));
  await page.waitForTimeout(NOT_YET_MS);
  const later = await slotOf(page);
  assert(later.state === 'queued' && later.queueState === 'WAITING_FOR_SERVER' && sameBox(later.box, queued.box) && seen.frames === 0, 'the solo’s slot changed while it waited for room');
  assert((await page.locator('#queue-modal').count()) === 0, 'a window is up while the solo waits');
  await noFailure(page, 'the waiting solo');
  return page;
}

/** Casual · Solo: SEARCHING (timer, counter, X); at the hold's end the
 *  cohort is found and waits for room: WAITING_FOR_SERVER in the same box,
 *  no timer, no counter, the X still there (amendment 39 Q3, j). */
async function queueWaits(browser, seen, shots) {
  const page = await homePage(browser, 'waitsmoke', seen);
  await queueFor(page, 'casual');
  await waitQueueState(page, 'SEARCHING', 10000, 'the queue slot reading SEARCHING');
  await page.waitForTimeout(1200);
  const armed = await slotOf(page);
  assert(armed.state === 'queued' && COUNT_RE.test(armed.queues) && TIMER_RE.test(armed.timer) && armed.leave === 'visible', `the queue slot reads ${JSON.stringify(armed)}`);
  shots.push(await shot(page, 'queue-searching'));
  await lineReads(2, 'the browsers’ solo and queue cohort', READY_WAIT_MS);
  await waitQueueState(page, 'WAITING_FOR_SERVER', 10000, 'the queue slot reading WAITING_FOR_SERVER');
  const held = await slotOf(page);
  await page.waitForTimeout(NOT_YET_MS);
  const later = await slotOf(page);
  assert(later.state === 'queued' && later.queueState === 'WAITING_FOR_SERVER' && sameBox(later.box, armed.box) && sameBox(held.box, armed.box), `waiting for room, the queue slot went from ${JSON.stringify(armed)} to ${JSON.stringify(later)}`);
  assert(later.timer === '' && later.queues === '' && later.leave === 'visible', `waiting for room the slot shows timer "${later.timer}", counter "${later.queues}", X ${later.leave}`);
  await noFailure(page, 'the waiting queue');
  shots.push(await shot(page, 'queue-waiting-for-room'));
  return { page, armed: armed.queues };
}

/** A private lobby (bot fill, Start now): the countdown, then its line kept. */
async function lobbyWaits(browser, seen, shots) {
  const page = await homePage(browser, 'lobbysmoke', seen);
  await createLobby(page);
  await page.locator('#lobby-bot-fill').click();
  await until(async () => (await page.locator('#lobby-start').getAttribute('aria-disabled')) === null, 10000, 'Start now becoming available', 200);
  await page.locator('#lobby-start').click();
  const countdown = page.locator('#lobby-countdown');
  await until(async () => /\d:\d\d/.test(await countdown.innerText()), 10000, 'the lobby’s countdown showing', 200);
  const counting = await countdown.boundingBox();
  shots.push(await shot(page, 'lobby-countdown'));
  await lineReads(3, 'the browsers’ solo, queue cohort and lobby', READY_WAIT_MS);
  const kept = (await countdown.innerText()).trim();
  await page.waitForTimeout(NOT_YET_MS);
  assert((await countdown.innerText()).trim() === kept, `the lobby's line changed from "${kept}" while it waited for room`);
  const waitingBox = await countdown.boundingBox();
  assert(sameBox(waitingBox, counting), `the lobby's line moved from ${JSON.stringify(counting)} to ${JSON.stringify(waitingBox)}`);
  await noFailure(page, 'the waiting lobby');
  shots.push(await shot(page, 'lobby-started'));
  return { page, kept };
}

/** A frame counter that stamps the wall-clock time of the first frame, so seating ORDER can be asserted after a page is closed. */
function frameClock() {
  let n = 0;
  return {
    firstAt: null,
    get frames() { return n; },
    set frames(v) { if (this.firstAt === null && v > 0) this.firstAt = Date.now(); n = v; },
  };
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
    const seenS = frameClock();
    const seenQ = frameClock();
    const seenL = frameClock();
    const soloPage = await soloWaits(browser, seenS, shots);
    const queue = await queueWaits(browser, seenQ, shots);
    const lobby = await lobbyWaits(browser, seenL, shots);
    assert(seenS.frames + seenQ.frames + seenL.frames === 0, 'a browser reached a match while every server was full');

    // Room appears, one match at a time: the solo (first in line) plays, then
    // the queue cohort, then the lobby.
    // Each browser that has proved its match is closed before the next room
    // is freed: three live game pages rendering at once on one laptop starve
    // the Docker VM, and a game server whose host answer is later than
    // LINK_TIMING.hostTimeoutMs fails the match (form.failed "timeout").
    await fillers.shift().room.leave(true);
    await waitMounted(soloPage, SEAT_WAIT_MS + 20000, 'the solo’s game mounting');
    await until(() => seenS.frames >= 60, SEAT_WAIT_MS + 20000, 'the solo’s browser receiving frames from a game server', 200);
    assert(seenQ.firstAt === null || seenQ.firstAt >= seenS.firstAt, 'the queue cohort was seated before the solo that waited longer');
    assert(seenL.firstAt === null || seenL.firstAt >= seenS.firstAt, 'the lobby was seated before the solo that waited longer');
    const soloFrames = seenS.frames;
    const firstTimes = () => `first frames: solo ${seenS.firstAt}, queue ${seenQ.firstAt}, lobby ${seenL.firstAt}`;
    const soloTrail = foldFaces(seenS.faces);
    assertTrail(soloTrail, ['QUEUE_JOINING?', 'ALLOCATING_SERVER?', 'WAITING_FOR_SERVER', 'ALLOCATING_SERVER?', 'CONNECTING'], 'the solo’s slot');
    assertFaces(seenS.faces, 'the solo’s slot');
    await soloPage.close();
    await fillers.shift().room.leave(true);
    await waitMounted(queue.page, SEAT_WAIT_MS + 20000, 'the queued captain’s game mounting');
    await until(() => seenQ.frames >= 60, SEAT_WAIT_MS + 20000, 'the queued browser receiving frames from a game server', 200);
    assert(seenL.firstAt === null || seenL.firstAt >= seenQ.firstAt, 'the lobby was seated before the queue cohort that waited longer');
    const queueFrames = seenQ.frames;
    const queueTrail = foldFaces(seenQ.faces);
    assertTrail(queueTrail, ['QUEUE_JOINING?', 'SEARCHING', 'FINALIZING_LOBBY', 'MATCH_FOUND', 'ALLOCATING_SERVER?', 'WAITING_FOR_SERVER', 'ALLOCATING_SERVER?', 'CONNECTING'], 'the queue’s slot');
    assertFaces(seenQ.faces, 'the queue’s slot');
    await queue.page.close();
    await fillers.shift().room.leave(true);
    try {
      await waitMounted(lobby.page, SEAT_WAIT_MS + 20000, 'the lobby’s game mounting');
    } catch (err) {
      const words = await lineText(lobby.page, 'play-lobby-error').catch(() => '');
      throw new Error(`${err.message}${words === '' ? '' : ` — the dialog says "${words}"`}`);
    }
    await until(() => seenL.frames >= 60, SEAT_WAIT_MS + 20000, 'the lobby’s browser receiving frames from a game server', 200);
    return `with every server full — Vs AI · Solo showed WAITING_FOR_SERVER and no window; Casual · Solo showed SEARCHING "${queue.armed}" and at the hold's end WAITING_FOR_SERVER in the same box (no timer or counter, the X still there); slot states: solo [${soloTrail.join(' → ')}], queue [${queueTrail.join(' → ')}], every face obeying Q3 / j / l; the lobby counted down and kept "${lobby.kept}"; no failure line anywhere; rooms freed one at a time: the solo mounted and played (${soloFrames} frames), then the queue (${queueFrames}), then the lobby (${seenL.frames}); ${firstTimes()}; screenshots: ${shots.join(', ')}`;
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
if (process.env.HC_SMOKE_NO_BROWSER === '1') console.log('SKIP 7 the site’s screens stay up in a real browser (HC_SMOKE_NO_BROWSER=1)');
else steps.push(['7 the site’s screens stay up while every server is full', stepWindow]);

await run('ADMISSION SMOKE', steps, async () => {
  for (const c of [solo, queued, partner, canceller].filter(Boolean)) {
    c.stream.close();
    await post(c.via, '/queue/leave', { ticket: c.ticket }).catch(() => null);
  }
  if (host) {
    host.stream.close();
    await post(host.via, '/lobby/leave', { ticket: host.ticket }).catch(() => null);
  }
  // The runner hands every gate back to its real reading (stackLib `holdGates`).
});
