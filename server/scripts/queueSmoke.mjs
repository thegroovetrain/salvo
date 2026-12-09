#!/usr/bin/env node
// THE QUEUE SMOKE (Story 6.1; rewritten by Story 13.3) — the standard queue end
// to end on the Compose TEST stack, through the Meta API, with BOTH Meta API
// copies taking requests. The queue is no longer a room on a game server: it is
// HTTP actions plus one pushed stream per captain, its state is in Redis, and a
// captain's stream and their POSTs land on DIFFERENT copies. This is the proof
// no unit test can give: real Redis scripts, two real copies, a real game
// server issuing the seats.
//
//   npm run stack:test                       # Redis, two Meta APIs, two game servers, the Portal
//   node server/scripts/queueSmoke.mjs       # this script
//   npm run stack:test:down
//
// THE STACK'S SETTINGS IT LEANS ON (compose.test.yml): HC_QUEUE_BOT_FILL=15 on
// both Meta API copies — bot fill ON, a fifteen-second hold. The smoke FAILS
// FAST, naming the cause, if the queue's live counts do not read `min 1`.
//
// THE STEPS (one PASS / FAIL line each; the first FAIL ends the run, because
// every step starts from an empty pool)
//   0. THE DOORS — on each copy: a join with no `pv` is refused with the
//      "refresh" sentence; a malformed ticket is a bad request; a ticket that
//      names nobody gets no stream.
//   1. A LONE CAPTAIN, JOINED ON A, STREAMED FROM B — the status arrives at once
//      and carries ONE thing, the phase (`finding`), and is NOT repeated while
//      nothing changes; both copies' live counts agree (pooled 1, min 1, the
//      arena's cap, one deadline bounded by the hold); NO seat before the hold
//      ends; at the deadline the phase turns `finalizing`, the seat is pushed
//      down the stream and the stream ends. The captain boards the game server the seat names:
//      an arena filled to the cap (one human + bots) that arms its countdown,
//      and the Shift they picked at the Meta API's door is the Shift on their
//      own frames (it crossed Redis and the seat's server-only `auth`).
//   2. PRESENCE — a captain whose stream is closed is still pooled inside the
//      grace, is dropped after it (before the hold could seat them), is seated
//      nowhere, and is told `gone` if they come back.
//   3. ONE MATCH FROM CAPTAINS SPLIT ACROSS THE COPIES — five captains, joins
//      and streams criss-crossed between A and B. One LEAVES (the leave POSTed
//      to the copy that does not hold their stream) and is not seated; one loses
//      their stream shortly before the deadline and re-opens it on the OTHER
//      copy after the match formed — the seat was waiting. Everyone else is
//      pushed a seat when the hold ends: ONE arena, every seat a different
//      session, no captain seated twice, none stranded.
//   4. THE CAP, UNDER A RUSH — cap + 2 captains join both copies AT THE SAME
//      INSTANT. Exactly `cap` are seated at once (the remaining hold ignored)
//      in ONE arena, a different session each.
//   5. THE COUNTDOWN WAITS FOR THE LAST LOADER — the cap cohort's arena sits in
//      `waiting` with cap - 1 aboard and arms only when the last captain
//      consumes their seat: `expectedCaptains` crossed the link.
//   6. THE SURPLUS — the two captains the cap left behind wait their OWN full
//      hold and form a second match. Across the rush no captain holds two
//      seats and none is stranded.
//   7. A QUEUE-FORMED MATCH'S RESULT IS TAKEN ONCE — the cap cohort's match
//      goes active, every captain but one leaves, the last one afloat wins,
//      and exactly ONE `match.result` line for it is logged across the two
//      Meta API copies — counts only.
//   8. THE REAL HOME SCREEN — the built Portal in a headless, MUTED Chromium:
//      the queue button, the waiting window (one status line, a timer that
//      counts up, CANCEL), then a match on a game server.
//
// It reaches the stack only the way a browser or an operator could: HTTP to the
// Meta APIs, WebSockets to the game servers, the Portal's page — never Redis.
// Every wait is bounded; the whole run takes about two minutes.
//
// env: HC_SMOKE_HEADFUL=1 — show the browser; HC_SMOKE_NO_BROWSER=1 — skip step 8.

import { Client } from '@colyseus/sdk';
import { CONFIG, DEFAULT_CLASS_ID, DEFAULT_SHIFT, MSG, PROTOCOL_VERSION, QUEUE_EVENT, SHIFT_IDS, TICKET_HEADER, drainSse } from '@salvo/shared';
import { launchMuted, loadPlaywright } from '../../client/scripts/perfLib.mjs';
import { holdGates, installDevKey, logLines, portalUrl } from './stackLib.mjs';

// With HC_DEV_KEY set (a stack brought up behind the door) every request to a
// Meta API below carries it, and the browser gets it in the page's fragment.
installDevKey();

const META = { A: 'http://localhost:2580', B: 'http://localhost:2581' };
const OTHER = { A: 'B', B: 'A' };
const GAME = ['localhost:2577', 'localhost:2578'];
const PORTAL = 'http://localhost:5183';

const CAP = CONFIG.map.playerCap;
/** The hold compose.test.yml sets (HC_QUEUE_BOT_FILL), in ms: an upper bound
 *  the published deadline is checked against. The hold the steps actually wait
 *  out is LEARNED from the first deadline, never assumed. */
const STACK_HOLD_MS = 15000;
/** The queue's presence grace (meta/src/queueService.ts). Restated here only
 *  to time the presence step; the step fails if the stack disagrees. */
const GRACE_MS = 10000;
/** How long the arena must SIT at cap - 1 captains without arming. */
const BOARDING_HOLD_MS = 3000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

/** `fn()` until it returns a truthy value, or throw `label` after `timeoutMs`. */
async function until(fn, timeoutMs, label, everyMs = 100) {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error(`timed out: ${label}`);
    await sleep(everyMs);
  }
}

function within(promise, ms, label) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out: ${label}`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

// --- the Meta API, as a browser speaks to it -------------------------------------

async function post(copy, path, body) {
  const res = await fetch(`${META[copy]}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

/** The queue's live counts as one copy reads them (dev route). */
async function counts(copy) {
  const res = await fetch(`${META[copy]}/dev/queue`, { signal: AbortSignal.timeout(15000) });
  assert(res.status === 200, `GET /dev/queue on copy ${copy} answered ${res.status} — is the test stack up with HC_DEV_OPTIONS=1?`);
  return await res.json();
}

/** Every captain this run created, for the teardown. */
const everyone = [];

/** Join the queue through `copy`. */
async function join(copy, name, extra = {}) {
  const res = await post(copy, '/queue/join', { pv: PROTOCOL_VERSION, name, cls: DEFAULT_CLASS_ID, horn: 'standard', ...extra });
  assert(res.status === 200 && typeof res.body?.ticket === 'string', `join via ${copy} failed: ${res.status} ${JSON.stringify(res.body)}`);
  const captain = { name, ticket: res.body.ticket, joinedVia: copy, stream: null, room: null, welcome: null, frames: [], results: null };
  everyone.push(captain);
  return captain;
}

/**
 * Open a captain's stream on `copy` and read it the way the browser does:
 * `fetch` and a stream reader. What arrives is kept on the returned object.
 */
async function follow(captain, copy) {
  const ctrl = new AbortController();
  const res = await fetch(`${META[copy]}/queue/stream`, { headers: { [TICKET_HEADER]: captain.ticket }, signal: ctrl.signal });
  const stream = {
    copy, http: res.status, type: res.headers.get('content-type') ?? '',
    statuses: [], seats: [], failed: [], gone: 0, ended: false,
    close: () => ctrl.abort(),
  };
  captain.stream = stream;
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => {});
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
        for (const e of drained.events) record(stream, e);
      }
    } catch {
      /* closed by this script */
    }
    stream.ended = true;
  })();
  return stream;
}

function record(stream, e) {
  const data = JSON.parse(e.data);
  if (e.event === QUEUE_EVENT.status) stream.statuses.push({ ...data, at: Date.now() });
  else if (e.event === QUEUE_EVENT.seat) stream.seats.push(data.seat);
  else if (e.event === QUEUE_EVENT.failed) stream.failed.push(data);
  else if (e.event === QUEUE_EVENT.gone) stream.gone++;
}

/** Join through one copy and stream from the OTHER. */
async function joinAcross(joinCopy, name, extra) {
  const captain = await join(joinCopy, name, extra);
  await follow(captain, OTHER[joinCopy]);
  assert(captain.stream.http === 200, `${name}: the stream on copy ${OTHER[joinCopy]} answered ${captain.stream.http}`);
  return captain;
}

const lastStatus = (c) => c.stream.statuses.at(-1) ?? null;
const phaseTold = (c) => lastStatus(c)?.phase ?? null;

/** Both copies read `n` captains pooled. */
async function pooledOnBoth(n, label, timeoutMs = 5000) {
  await until(async () => {
    const [a, b] = await Promise.all([counts('A'), counts('B')]);
    return a.pooled === n && b.pooled === n;
  }, timeoutMs, label);
}
const seatOf = (c) => c.stream.seats[0] ?? null;
const seated = (list) => list.filter((c) => seatOf(c) !== null);

// --- a scripted captain aboard a game server -------------------------------------

/** Consume a seat the way the browser does: a Client built for the address the
 *  seat names. */
async function board(captain) {
  const seat = seatOf(captain);
  assert(GAME.includes(seat.publicAddress), `${captain.name}: the seat names "${seat.publicAddress}", not one of this stack's game servers`);
  const client = new Client(`ws://${seat.publicAddress}`);
  const room = await within(client.consumeSeatReservation(seat), 10000, `${captain.name} consuming the seat`);
  captain.room = room;
  room.onMessage(MSG.welcome, (m) => { captain.welcome = m; });
  room.onMessage(MSG.frame, (f) => { captain.frames.push(f); });
  room.onMessage(MSG.results, (m) => { captain.results = m; });
  room.onMessage(MSG.ping, (m) => room.send(MSG.ping, { n: m.n }));
  room.onMessage('*', () => {});
  return captain;
}

const phase = (c) => c.room?.state?.matchPhase ?? 'unknown';
const roster = (c) => c.room?.state?.players?.size ?? 0;

async function leaveQuietly(captain) {
  if (!captain.room) return;
  await within(captain.room.leave(), 2000, 'leave').catch(() => {});
  captain.room = null;
}

/** Seats must be one match's: one arena, one server, a different session each. */
function assertOneMatch(list, label) {
  const seats = list.map(seatOf);
  assert(seats.every((s) => s !== null), `${label}: ${seats.filter((s) => s === null).length} captain(s) were never seated`);
  const rooms = new Set(seats.map((s) => `${s.publicAddress}/${s.roomId}`));
  assert(rooms.size === 1, `${label}: the captains were seated in ${rooms.size} arenas: ${[...rooms].join(', ')}`);
  const sessions = new Set(seats.map((s) => s.sessionId));
  assert(sessions.size === seats.length, `${label}: ${seats.length} seats carry only ${sessions.size} different sessions`);
  for (const c of list) assert(c.stream.seats.length === 1, `${label}: ${c.name} was pushed ${c.stream.seats.length} seats`);
  return [...rooms][0];
}

async function poolEmptyOnBoth(label) {
  await until(async () => {
    const [a, b] = await Promise.all([counts('A'), counts('B')]);
    return a.pooled === 0 && b.pooled === 0;
  }, 5000, `${label}: the pool reading empty on both copies`);
}

// --- the steps -------------------------------------------------------------------

async function stepDoors() {
  for (const copy of ['A', 'B']) {
    const stale = await post(copy, '/queue/join', { name: 'STALE' }); // no pv on purpose
    assert(stale.status === 409 && stale.body?.kind === 'version', `copy ${copy}: a pv-less join answered ${stale.status} ${JSON.stringify(stale.body)}`);
    assert(/refresh/.test(stale.body.error ?? ''), `copy ${copy}: the pv refusal lacks the refresh sentence (got: ${stale.body.error})`);
    const malformed = await post(copy, '/queue/leave', { ticket: 'nope' });
    assert(malformed.status === 400, `copy ${copy}: a malformed ticket answered ${malformed.status}`);
    const nobody = await fetch(`${META[copy]}/queue/stream`, { headers: { [TICKET_HEADER]: '0'.repeat(32) }, signal: AbortSignal.timeout(15000) });
    assert(nobody.status === 404, `copy ${copy}: a stream for a ticket that names nobody answered ${nobody.status}`);
    await nobody.body?.cancel();
  }
  await poolEmptyOnBoth('after the refused joins');
  return 'both copies refuse a pv-less join with the refresh sentence, a malformed ticket (400) and a stream for a ticket that names nobody (404); nobody was pooled';
}

async function stepLoneCaptain() {
  const pick = SHIFT_IDS.find((id) => id !== DEFAULT_SHIFT) ?? DEFAULT_SHIFT;
  const lone = await joinAcross('A', 'ALPHA', { shift: pick });
  const joinedAt = Date.now();
  assert(lone.stream.type.includes('text/event-stream'), `the stream is "${lone.stream.type}", not an event stream`);
  const first = await until(() => lone.stream.statuses[0], 3000, 'the first status');
  const { at: _at, ...told } = first;
  assert(Object.keys(told).join() === 'phase' && told.phase === 'finding', `the first status reads ${JSON.stringify(told)}, expected the phase "finding" and nothing else`);

  // The live counts seam, read on BOTH copies.
  const armed = await until(async () => {
    const c = await counts('A');
    return typeof c.deadlineAt === 'number' ? c : null;
  }, 3000, 'a deadline for the armed pool');
  assert(armed.min === 1, `the queue reads min=${armed.min}, expected 1 — the Meta API copies were NOT started with HC_QUEUE_BOT_FILL (bot fill ON); this smoke needs it`);
  const b = await counts('B');
  for (const [copy, c] of [['A', armed], ['B', b]]) {
    assert(c.pooled === 1 && c.min === 1 && c.cap === CAP, `copy ${copy} live counts read ${JSON.stringify(c)}`);
    assert(typeof c.deadlineAt === 'number', `copy ${copy} publishes no deadline for an armed pool`);
  }
  assert(armed.deadlineAt === b.deadlineAt, `the two copies disagree on the deadline: ${armed.deadlineAt} vs ${b.deadlineAt}`);
  const holdMs = armed.deadlineAt - joinedAt;
  assert(holdMs > 0 && holdMs <= STACK_HOLD_MS + 2000, `the deadline is ${holdMs}ms after the join, outside the stack's ${STACK_HOLD_MS}ms hold`);

  // Nothing changes, so nothing is pushed: the status is the phase, said once.
  await sleep(3500);
  assert(lone.stream.statuses.length === 1, `3.5 s of waiting pushed ${lone.stream.statuses.length - 1} more statuses — the phase did not change`);
  assert(seatOf(lone) === null, 'the lone captain was seated BEFORE the hold ended — one captain arms the timer, it must not skip it');

  await until(() => seatOf(lone), holdMs + 8000, 'the lone captain seated at the deadline');
  const waited = Date.now() - joinedAt;
  assert(waited >= holdMs - 1500, `the lone captain was seated ${waited}ms after joining, before the ${holdMs}ms hold`);
  await until(() => lone.stream.ended, 3000, 'the stream ending once the seat was pushed');
  assert(lone.stream.seats.length === 1, `the lone captain was pushed ${lone.stream.seats.length} seats`);
  const phases = lone.stream.statuses.map((x) => x.phase).join(' > ');
  assert(phases === 'finding' || phases === 'finding > finalizing', `the lone captain's phases read "${phases}"`);

  await board(lone);
  await until(() => lone.welcome !== null, 10000, 'the welcome');
  await until(() => roster(lone) === CAP, 15000, `the arena's roster reaching ${CAP}`);
  await until(() => phase(lone) === 'countdown' || phase(lone) === 'active', 15000, 'one human arming the countdown');
  const own = await until(() => lone.frames.find((f) => f.you), 10000, 'an own frame');
  assert(own.you.shift === pick, `the own frame reads shift "${own.you.shift}", the captain picked "${pick}" at the Meta API's door`);
  await leaveQuietly(lone);
  return {
    holdMs,
    line: `joined on A, streamed from B: the status is the phase alone ("${phases}"), said once while nothing changed; both copies' live counts agree (pooled 1, min 1, cap ${CAP}, one deadline); seated ${waited}ms after joining (hold ${holdMs}ms) on ${seatOf(lone).publicAddress}; the arena held ${CAP} (one human + ${CAP - 1} bots) and armed; Shift "${pick}" crossed the seat`,
  };
}

async function stepPresence(holdMs) {
  const ghost = await joinAcross('B', 'GHOST');
  await until(() => lastStatus(ghost), 3000, 'the first status');
  ghost.stream.close(); // the tab is gone: no leave, just a closed stream
  const closedAt = Date.now();
  assert(GRACE_MS + 3000 < holdMs, `the stack's hold (${holdMs}ms) is too close to the presence grace (${GRACE_MS}ms) to tell a drop from a form`);

  await sleep(GRACE_MS - 3000);
  const inside = await counts('B');
  assert(inside.pooled === 1, `${Date.now() - closedAt}ms after the stream closed the pool reads ${inside.pooled} — dropped INSIDE the grace`);

  await until(async () => (await counts('A')).pooled === 0, 6500, 'the captain being dropped after the grace', 250);
  const droppedAfter = Date.now() - closedAt;
  assert(droppedAfter < holdMs - 500, `the pool emptied ${droppedAfter}ms after the close — the hold could have done that`);
  const back = await follow(ghost, 'A');
  assert(back.http === 404, `the dropped captain's ticket still opens a stream (${back.http})`);
  await poolEmptyOnBoth('after the drop');
  const after = await counts('B');
  assert(after.deadlineAt === null, 'an empty pool still publishes a deadline');
  return `a closed stream stayed pooled ${GRACE_MS - 3000}ms into the ${GRACE_MS}ms grace, was dropped by ${droppedAfter}ms (hold ${holdMs}ms: never seated), and its ticket then got no stream (404)`;
}

async function stepSplitCohort(holdMs) {
  const start = Date.now();
  const one = await joinAcross('A', 'ONE');
  const two = await joinAcross('B', 'TWO');
  const three = await joinAcross('A', 'THREE');
  const leaver = await joinAcross('B', 'LEAVER'); // stream on A
  const late = await joinAcross('A', 'LATE'); // stream on B
  const cohort = [one, two, three, leaver, late];
  await until(() => cohort.every((c) => phaseTold(c) === 'finding'), 5000, 'all five captains told they are finding a match');
  await pooledOnBoth(5, 'both copies reading five pooled');

  // The leave is POSTed to the copy that does NOT hold the leaver's stream.
  const left = await post('B', '/queue/leave', { ticket: leaver.ticket });
  assert(left.status === 200 && left.body.left === true, `the leave answered ${left.status} ${JSON.stringify(left.body)}`);
  await until(() => leaver.stream.gone === 1 && leaver.stream.ended, 3000, 'the leaver’s stream ending with `gone`');
  const staying = [one, two, three, late];
  await pooledOnBoth(4, 'both copies reading four pooled after the leave', 3000);
  const again = await post('A', '/queue/leave', { ticket: leaver.ticket });
  assert(again.status === 200 && again.body.left === false, 'leaving twice was not a quiet no-op');

  // LATE loses their stream a few seconds before the deadline...
  await sleep(Math.max(0, holdMs - 4000 - (Date.now() - start)));
  late.stream.close();
  assert(seated(cohort).length === 0, 'a match formed before the hold ended');

  await until(() => [one, two, three].every((c) => seatOf(c)), 12000, 'the captains with open streams being pushed their seats');
  const into = Date.now() - start;
  assert(into >= holdMs - 1500, `the match formed ${into}ms into a ${holdMs}ms hold`);
  // ...and re-opens it on the OTHER copy after the match formed: the seat waited.
  await follow(late, 'A');
  assert(late.stream.http === 200, `LATE's reconnect answered ${late.stream.http}`);
  await until(() => seatOf(late), 3000, 'the seat that was waiting under the ticket');

  const arena = assertOneMatch(staying, 'the split cohort');
  await sleep(1500);
  assert(leaver.stream.seats.length === 0, 'the captain who left was seated');
  const dead = await follow(leaver, 'B');
  assert(dead.http === 404, `the leaver's ticket still opens a stream (${dead.http})`);

  await Promise.all(staying.map((c) => board(c)));
  await until(() => staying.every((c) => c.welcome !== null), 10000, 'a welcome for every seated captain');
  const seeds = new Set(staying.map((c) => c.welcome.mapSeed));
  assert(seeds.size === 1, `the captains were welcomed onto ${seeds.size} different maps`);
  await until(() => roster(one) === CAP, 15000, `the arena's roster reaching ${CAP}`);
  await Promise.all(staying.map(leaveQuietly));
  await poolEmptyOnBoth('after the split cohort');
  return `5 captains criss-crossed over A and B; the leaver (leave POSTed to B, stream on A) got \`gone\` and no seat; the other 4 were seated ${into}ms in (hold ${holdMs}ms) in ONE arena ${arena} with 4 different sessions — one of them collecting a seat that formed while their stream was closed, from the other copy`;
}

async function stepCapRush(holdMs) {
  const start = Date.now();
  const total = CAP + 2;
  // Everyone at once, half through each copy, each stream on the other one.
  const rush = await Promise.all(
    Array.from({ length: total }, (_, i) => joinAcross(i % 2 === 0 ? 'A' : 'B', `RUSH-${i + 1}`)),
  );
  await until(() => seated(rush).length >= CAP, 15000, `${CAP} captains seated by the cap`);
  const formedIn = Date.now() - start;
  assert(formedIn < holdMs - 3000, `the cap form landed ${formedIn}ms in — too close to the ${holdMs}ms hold to tell the cap from the timer`);
  await sleep(1500); // anything wrongly seated twice, or a 17th seat, would show by now
  const first = seated(rush);
  assert(first.length === CAP, `${first.length} captains were seated at the cap, expected exactly ${CAP}`);
  const arena = assertOneMatch(first, 'the cap cohort');
  const surplus = rush.filter((c) => seatOf(c) === null);
  assert(surplus.every((c) => !c.stream.ended), 'a surplus captain’s stream ended without a seat');
  await pooledOnBoth(surplus.length, 'both copies reading only the surplus pooled');
  assert(surplus.every((c) => phaseTold(c) === 'finding'), 'a surplus captain is not told they are still finding a match');
  return { rush, first, surplus, start, line: `${total} captains joined A and B at the same instant: exactly ${CAP} seated in ${formedIn}ms (hold ${holdMs}ms ignored) in ONE arena ${arena}, ${CAP} different sessions` };
}

async function stepLastLoader(first) {
  const early = first.slice(0, CAP - 1);
  const lastCaptain = first[CAP - 1];
  await Promise.all(early.map((c) => board(c)));
  const a = early[0];
  await until(() => roster(a) === CAP - 1, 20000, `the arena's roster reaching ${CAP - 1}`);
  const heldFrom = Date.now();
  await sleep(BOARDING_HOLD_MS);
  assert(phase(a) === 'waiting', `the arena left boarding at ${CAP - 1}/${CAP} captains (phase=${phase(a)}) — the countdown must wait for the last loader`);
  await board(lastCaptain);
  await until(() => roster(a) === CAP, 10000, `the arena's roster reaching ${CAP}`);
  await until(() => phase(a) === 'countdown' || phase(a) === 'active', 10000, 'the last loader arming the countdown');
  const armedIn = Date.now() - heldFrom;
  await until(() => first.every((c) => c.welcome !== null), 10000, 'a welcome for every captain');
  return `the arena sat in 'waiting' at ${CAP - 1}/${CAP} for ${BOARDING_HOLD_MS}ms and armed ${armedIn}ms in, when the last captain consumed their seat`;
}

async function stepSurplus(cap, holdMs) {
  const { surplus, first, start } = cap;
  await until(() => surplus.every(seatOf), holdMs + 10000, 'the surplus seated at its own deadline');
  const into = Date.now() - start;
  assert(into >= holdMs - 1500, `the surplus was seated ${into}ms after the rush — it did not serve its own hold`);
  const second = assertOneMatch(surplus, 'the surplus');
  const firstArena = `${seatOf(first[0]).publicAddress}/${seatOf(first[0]).roomId}`;
  assert(second !== firstArena, 'the surplus was seated into the cap cohort’s arena');
  const sessions = new Set(cap.rush.map((c) => `${seatOf(c).roomId}/${seatOf(c).sessionId}`));
  assert(sessions.size === cap.rush.length, 'two captains of the rush share a seat');
  await Promise.all(surplus.map((c) => board(c)));
  await until(() => surplus.every((c) => c.welcome !== null), 10000, 'a welcome for the surplus');
  await Promise.all(surplus.map(leaveQuietly));
  await poolEmptyOnBoth('after the rush');
  return `the ${surplus.length} left over waited their own hold (seated ${into}ms after the rush) and formed a SECOND match ${second}; across the rush, ${cap.rush.length} captains hold ${sessions.size} different seats`;
}

const META_SERVICES = ['meta-a', 'meta-b'];

/** The cap cohort's match — formed by the queue, all humans — ends for real by
 *  the most deterministic route the win logic allows: everyone but one captain
 *  leaves while it is active. */
async function stepResultOnce(first) {
  const before = (await logLines(META_SERVICES, 'match.result')).map((l) => l.matchId);
  const [winner, ...rest] = first;
  await until(() => phase(winner) === 'active', CONFIG.match.countdown + 40000, 'the cap cohort’s match going active');
  await Promise.all(rest.map(leaveQuietly));
  await until(() => winner.results !== null, 30000, 'the results reaching the captain still afloat');
  assert(winner.results.winnerId === winner.room.sessionId, `the winner is "${winner.results.winnerId}", not the captain still afloat`);
  const registry = await (await fetch(`${META.A}/dev/servers`, { signal: AbortSignal.timeout(15000) })).json();
  const serverId = registry.servers.find((x) => x.address === seatOf(winner).publicAddress)?.id;
  assert(serverId, 'the registry does not list the game server the cohort was seated on');
  const fresh = async () => (await logLines(META_SERVICES, 'match.result')).filter((l) => !before.includes(l.matchId) && l.mode === 'standard' && l.participants === CAP && l.serverId === serverId);
  await until(async () => (await fresh()).length > 0, 20000, 'a match.result line on a Meta API copy', 1000);
  await sleep(3000); // give the other copy every chance to log the same match again
  const lines = await fresh();
  assert(lines.length === 1, `expected ONE match.result line for the queue's match across both copies, found ${lines.length}`);
  const [line] = lines;
  assert(Object.keys(line).sort().join() === 'durationS,matchId,mode,participants,serverId', `the line carries more than counts: ${Object.keys(line).join(', ')}`);
  for (const c of first) assert(!JSON.stringify(line).includes(c.name), 'the line names a captain');
  await leaveQuietly(winner);
  return `the queue's ${CAP}-captain match went active, ${CAP - 1} left and the last one afloat won; exactly one match.result line across both copies: mode ${line.mode}, ${line.participants} participants, ${line.durationS}s — counts only`;
}

async function stepBrowser(holdMs) {
  const pw = await loadPlaywright();
  assert(pw, 'playwright-core is not installed (npm install; npx playwright-core install chromium)');
  const browser = await launchMuted(pw, 'chromium', { headless: process.env.HC_SMOKE_HEADFUL !== '1' });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const seen = { join: null, stream: null, streamType: '', streamTicket: null, socket: null, frames: 0, ticketInUrl: false };
    page.on('request', (req) => {
      if (/[?&]ticket=/.test(req.url())) seen.ticketInUrl = true;
      if (new URL(req.url()).pathname === '/queue/stream') seen.streamTicket = req.headers()[TICKET_HEADER.toLowerCase()] ?? null;
    });
    page.on('response', (res) => {
      const url = res.url();
      if (url.endsWith('/queue/join')) seen.join = res.status();
      if (new URL(url).pathname === '/queue/stream') {
        seen.stream = res.status();
        seen.streamType = res.headers()['content-type'] ?? '';
      }
    });
    page.on('websocket', (ws) => {
      const address = GAME.find((x) => ws.url().startsWith(`ws://${x}/`));
      if (!address) return;
      seen.socket = address;
      ws.on('framereceived', ({ payload }) => {
        if (typeof payload !== 'string') seen.frames++;
      });
    });
    await page.goto(portalUrl('/'), { waitUntil: 'load', timeout: 60000 });
    await page.waitForTimeout(2000);
    await page.locator('input').first().fill('queuesmoke');
    await page.locator('[title="Open the class-select layer"]').click();
    await page.waitForTimeout(700);
    await page.getByText('CONFIRM SELECTION').click();
    await page.waitForTimeout(700);
    await page.getByRole('button', { name: 'SOLO', exact: true }).click();
    await until(() => seen.join !== null && seen.stream !== null, 20000, 'the browser joining the queue and opening its stream');
    assert(seen.join === 200, `POST /queue/join answered ${seen.join}`);
    assert(seen.stream === 200 && seen.streamType.includes('text/event-stream'), `GET /queue/stream answered ${seen.stream} "${seen.streamType}"`);
    assert(typeof seen.streamTicket === 'string' && seen.streamTicket.length > 0, 'the browser opened its stream without the ticket header');
    assert(!seen.ticketInUrl, 'the browser put a ticket in a request URL');
    // The waiting window: one status line, a timer that counts up, CANCEL.
    const status = page.locator('#queue-modal-status');
    await status.waitFor({ state: 'visible', timeout: 10000 });
    assert((await status.getAttribute('data-phase')) === 'finding', `the waiting window opened on phase "${await status.getAttribute('data-phase')}"`);
    const shown = (await page.locator('#queue-modal-status [data-phase-line]:not([aria-hidden])').innerText()).trim();
    assert(shown.length > 0, 'the status line shows no words');
    await page.locator('#queue-modal-cancel').waitFor({ state: 'visible', timeout: 5000 });
    const elapsed = async () => {
      const [m, sec] = (await page.locator('#queue-modal-elapsed').innerText()).trim().split(':').map(Number);
      return m * 60 + sec;
    };
    const t0 = await elapsed();
    await page.waitForTimeout(2500);
    const t1 = await elapsed();
    assert(Number.isFinite(t0) && t1 > t0, `the timer read ${t0}s then ${t1}s — it does not count up`);
    assert(seen.socket === null, 'the browser reached a game server before the hold ended');
    await until(() => seen.frames >= 100, holdMs + 40000, 'the browser receiving frames from a game server', 200);
    assert((await page.locator('#queue-modal').count()) === 0, 'the waiting window is still up after the match started');
    return `the built Portal's home screen queued through the Meta API (join 200, an event stream), showed the waiting window ("${shown}", a timer counting up ${t0}s > ${t1}s, CANCEL), and at the hold's end played on ${seen.socket} (${seen.frames} frames)`;
  } finally {
    await browser.close();
  }
}

// --- run -------------------------------------------------------------------------

async function preflight() {
  for (const url of [`${META.A}/health`, `${META.B}/health`, ...GAME.map((g) => `http://${g}/health`), `${PORTAL}/`]) {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) }).catch(() => null);
    assert(res && res.status === 200, `${url} is not answering — is the test stack up? (npm run stack:test)`);
  }
  assert(Number.isInteger(PROTOCOL_VERSION), 'shared is not built (npm run build -w shared)');
  const [a, b] = await Promise.all([counts('A'), counts('B')]);
  assert(a.pooled === 0 && b.pooled === 0, `the queue is in use (pooled ${a.pooled}/${b.pooled}) — this smoke needs an empty pool`);
  await holdGates(0); // a flow smoke: the admission gates stay open (stackLib.mjs)
}

async function teardown() {
  for (const c of everyone) c.stream?.close();
  await Promise.all(everyone.map((c) => post(c.joinedVia, '/queue/leave', { ticket: c.ticket }).catch(() => null)));
  await Promise.all(everyone.map(leaveQuietly));
  await holdGates(null);
}

async function main() {
  await preflight();
  const done = [];
  let current = '';
  const step = async (title, budgetMs, fn) => {
    current = title;
    const result = await within(fn(), budgetMs, `step "${title}"`);
    const line = typeof result === 'string' ? result : result.line;
    console.log(`PASS ${title} — ${line}`);
    done.push(title);
    return result;
  };
  try {
    await step('0 the doors', 30000, stepDoors);
    const { holdMs } = await step('1 a lone captain, joined on A, streamed from B', 90000, stepLoneCaptain);
    await step('2 presence and its grace', 60000, () => stepPresence(holdMs));
    await step('3 one match from captains split across the copies', 90000, () => stepSplitCohort(holdMs));
    const cap = await step('4 the cap, under a rush on both copies', 60000, () => stepCapRush(holdMs));
    await step('5 the countdown waits for the last loader', 60000, () => stepLastLoader(cap.first));
    await step('6 the surplus forms its own match', 90000, () => stepSurplus(cap, holdMs));
    await step('7 a queue-formed match’s result is taken once', 150000, () => stepResultOnce(cap.first));
    if (process.env.HC_SMOKE_NO_BROWSER === '1') console.log('SKIP 8 the real home screen (HC_SMOKE_NO_BROWSER=1)');
    else await step('8 the real home screen queues and lands in a match', 150000, () => stepBrowser(holdMs));
    console.log(`QUEUE SMOKE OK: ${done.length} steps`);
    return 0;
  } catch (err) {
    console.log(`FAIL ${current} — ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  } finally {
    await teardown();
  }
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`queueSmoke could not run: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  },
);
