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
//   1. A LONE CAPTAIN, JOINED ON A, STREAMED FROM B — SEARCHING arrives at once
//      (humanCount 1, maxPlayers = the arena's cap, elapsedSeconds ~0) and is
//      NOT re-pushed while nothing changes (the slot ticks its own timer,
//      amendment 37); both copies' live counts agree (min 1, a deadline bounded
//      by the hold); NO seat before the hold ends; at the deadline the stream
//      reads SEARCHING → FINALIZING_LOBBY → MATCH_FOUND → ALLOCATING_SERVER →
//      seat (amendment 39) and ends. The captain boards the game server the seat names:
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
//   8. THE REAL SITE — the built Portal in a headless, MUTED Chromium (Story
//      13.5): Casual · Solo from the Play dialog, the slot's X leaving at
//      once; queued again, the slot keeps counting across a link to another
//      page and a reload (re-attached, not re-joined); at the hold's end the
//      game mounts at /play/<id> and plays on a game server. The slot's
//      `data-queue-state` is followed throughout (SEARCHING → FINALIZING_LOBBY
//      → MATCH_FOUND → … → CONNECTING) and every face it showed obeys Q3 (the
//      timer, the counter, the X). A `failed` pushed after Let's go (the Meta
//      API's join and stream answered by the page's own route — no real
//      failure can be induced cleanly on a healthy stack) reopens the Play
//      dialog with QUEUE_ERROR's words, read from the site's copy.ts.
//
// It reaches the stack only the way a browser or an operator could: HTTP to the
// Meta APIs, WebSockets to the game servers, the Portal's page — never Redis.
// Every wait is bounded; the whole run takes about two minutes.
//
// env: HC_SMOKE_HEADFUL=1 — show the browser; HC_SMOKE_NO_BROWSER=1 — skip step 8.

import { Client } from '@colyseus/sdk';
import { CONFIG, DEFAULT_CLASS_ID, DEFAULT_SHIFT, FrameDecoder, MSG, PROTOCOL_VERSION, QUEUE_EVENT, QUEUE_STATE, SHIFT_IDS, TICKET_HEADER, drainSse } from '@salvo/shared';
import { launchMuted, loadPlaywright } from '../../client/scripts/perfLib.mjs';
import { holdGates, installDevKey, logLines, sayLoaded } from './stackLib.mjs';
import { COUNT_RE, DIALOG, TIMER_RE, assertFaces, assertTrail, fakeQueue, followSlot, openSite, pageUntil, queueFor, setDeploy, siteCopy, slotText, slotState, stateTrail, waitMounted, waitSlot, watchGame } from './siteLib.mjs';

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
 *  out is LEARNED from the first deadline (`/dev/queue` deadlineAt), never
 *  assumed. */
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
  const res = await post(copy, '/queue/join', { pv: PROTOCOL_VERSION, kind: 'casual', name, cls: DEFAULT_CLASS_ID, horn: 'standard', ...extra });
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
    events: [], states: [], seats: [], failed: [], gone: 0, ended: false,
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
  stream.events.push({ event: e.event, data });
  if (e.event === QUEUE_EVENT.state) stream.states.push({ ...data, at: Date.now() });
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

const lastState = (c) => c.stream.states.at(-1) ?? null;
/** The captain's last SEARCHING (its count), or null. */
const lastSearch = (c) => c.stream.states.findLast((x) => x.state === QUEUE_STATE.searching) ?? null;
const trailOf = (c) => stateTrail(c.stream.events);
/** A pooled captain left alone by the hold, padded with bots (bot fill on). */
const PADDED = ['SEARCHING', 'FINALIZING_LOBBY', 'MATCH_FOUND', 'WAITING_FOR_SERVER?', 'ALLOCATING_SERVER', 'seat'];
/** A stream that may have opened late (after the match formed): what it can
 *  be told is the tail. Watching SEARCHING obliges MATCH_FOUND (amendment 39). */
function assertLateTrail(c, label) {
  const t = trailOf(c);
  assertTrail(t, ['SEARCHING?', 'FINALIZING_LOBBY?', 'MATCH_FOUND?', 'WAITING_FOR_SERVER?', 'ALLOCATING_SERVER?', 'seat'], `${label} ${c.name}`);
  assert(!t.includes('SEARCHING') || t.includes('MATCH_FOUND'), `${label} ${c.name}: watched SEARCHING but was never told MATCH_FOUND: [${t.join(' → ')}]`);
  return t;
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
  sayLoaded(room);
  const frames = new FrameDecoder(); // one per room: it holds the stream's state
  room.onMessage(MSG.welcome, (m) => { captain.welcome = m; });
  room.onMessage(MSG.frame, (f) => { captain.frames.push(frames.decode(f)); });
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
    const stale = await post(copy, '/queue/join', { kind: 'casual', name: 'STALE' }); // no pv on purpose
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
  const first = await until(() => lone.stream.states[0], 3000, 'the first state');
  assert(first.state === QUEUE_STATE.searching, `the first state is ${JSON.stringify(first)}, not SEARCHING`);
  assert(first.humanCount === 1 && first.maxPlayers === CAP, `the lone captain sees ${first.humanCount}/${first.maxPlayers}, expected 1/${CAP}`);
  assert(first.elapsedSeconds >= 0 && first.elapsedSeconds <= 2, `a fresh ticket reads elapsedSeconds ${first.elapsedSeconds}`);
  const armedRead = await until(async () => {
    const c = await counts('A');
    return typeof c.deadlineAt === 'number' ? c : null;
  }, 3000, 'a published deadline');
  assert(armedRead.min === 1, `the live counts read min=${armedRead.min}, expected 1 — the Meta API copies were NOT started with HC_QUEUE_BOT_FILL (bot fill ON); this smoke needs it`);
  const startsInMs = armedRead.deadlineAt - Date.now();
  assert(startsInMs > 0 && startsInMs <= STACK_HOLD_MS, `the deadline is ${startsInMs}ms away, outside the stack's ${STACK_HOLD_MS}ms hold`);
  const holdMs = armedRead.deadlineAt - joinedAt;

  // NOT pushed while nothing changes: the client ticks its own timer.
  const from = lone.stream.events.length;
  await sleep(3500);
  const pushed = lone.stream.events.slice(from);
  assert(pushed.length === 0, `3.5 s of an unchanged pool pushed ${pushed.length} events (${pushed.map((e) => e.event).join(', ')}) — the clock alone is never a reason to push`);

  // The live counts seam, read on BOTH copies.
  const [a, b] = await Promise.all([counts('A'), counts('B')]);
  for (const [copy, c] of [['A', a], ['B', b]]) {
    assert(c.pooled === 1 && c.min === 1 && c.cap === CAP, `copy ${copy} live counts read ${JSON.stringify(c)}`);
    assert(typeof c.deadlineAt === 'number', `copy ${copy} publishes no deadline for an armed pool`);
  }
  assert(a.deadlineAt === b.deadlineAt, `the two copies disagree on the deadline: ${a.deadlineAt} vs ${b.deadlineAt}`);
  assert(seatOf(lone) === null, 'the lone captain was seated BEFORE the hold ended — one captain arms the timer, it must not skip it');

  await until(() => seatOf(lone), holdMs + 8000, 'the lone captain seated at the deadline');
  const waited = Date.now() - joinedAt;
  assert(waited >= holdMs - 1500, `the lone captain was seated ${waited}ms after joining, before the ${holdMs}ms hold`);
  await until(() => lone.stream.ended, 3000, 'the stream ending once the seat was pushed');
  assert(lone.stream.seats.length === 1, `the lone captain was pushed ${lone.stream.seats.length} seats`);
  // The state machine, bot fill on, one human: padded, found, allocated, seated.
  const loneTrail = trailOf(lone);
  assertTrail(loneTrail, PADDED, 'the lone captain');
  assert(lone.stream.states.filter((x) => x.state === QUEUE_STATE.searching).every((x) => x.humanCount === 1), 'the lone captain was told another cohort’s count');
  const found = lone.stream.states.find((x) => x.state === QUEUE_STATE.matchFound);
  assert(typeof found.matchId === 'string' && found.matchId !== '', `MATCH_FOUND carries matchId ${JSON.stringify(found.matchId)}`);

  await board(lone);
  await until(() => lone.welcome !== null, 10000, 'the welcome');
  await until(() => roster(lone) === CAP, 15000, `the arena's roster reaching ${CAP}`);
  await until(() => phase(lone) === 'countdown' || phase(lone) === 'active', 15000, 'one human arming the countdown');
  const own = await until(() => lone.frames.find((f) => f.you), 10000, 'an own frame');
  assert(own.you.shift === pick, `the own frame reads shift "${own.you.shift}", the captain picked "${pick}" at the Meta API's door`);
  await leaveQuietly(lone);
  return {
    holdMs,
    line: `joined on A, streamed from B: SEARCHING 1/${CAP} at once, min 1, deadline ${startsInMs}ms away, nothing re-pushed in 3.5 s; both copies' live counts agree; states [${loneTrail.join(' → ')}]; seated ${waited}ms after joining (hold ${holdMs}ms) on ${seatOf(lone).publicAddress}; the arena held ${CAP} (one human + ${CAP - 1} bots) and armed; Shift "${pick}" crossed the seat`,
  };
}

async function stepPresence(holdMs) {
  const ghost = await joinAcross('B', 'GHOST');
  await until(() => lastState(ghost), 3000, 'the first state');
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
  await until(() => cohort.every((c) => lastSearch(c)?.humanCount === 5), 5000, 'all five captains seeing 5 searching, on either copy');

  // The leave is POSTed to the copy that does NOT hold the leaver's stream.
  const left = await post('B', '/queue/leave', { ticket: leaver.ticket });
  assert(left.status === 200 && left.body.left === true, `the leave answered ${left.status} ${JSON.stringify(left.body)}`);
  await until(() => leaver.stream.gone === 1 && leaver.stream.ended, 3000, 'the leaver’s stream ending with `gone`');
  const staying = [one, two, three, late];
  await until(() => [one, two, three].every((c) => lastSearch(c)?.humanCount === 4), 3000, 'the captains who stayed seeing 4 searching');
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
  for (const c of [one, two, three]) assertTrail(trailOf(c), PADDED, `the split cohort's ${c.name}`);
  const lateTrail = assertLateTrail(late, 'the split cohort’s');
  assertTrail(trailOf(leaver), ['SEARCHING', 'gone'], 'the leaver');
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
  return `5 captains criss-crossed over A and B; the leaver (leave POSTed to B, stream on A) got \`gone\` and no seat; the other 4 were seated ${into}ms in (hold ${holdMs}ms) in ONE arena ${arena} with 4 different sessions — one of them collecting a seat that formed while their stream was closed, from the other copy; states [${trailOf(one).join(' → ')}], the re-opened stream [${lateTrail.join(' → ')}], the leaver [SEARCHING → gone]`;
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
  // A full cohort is never padded: no FINALIZING_LOBBY (a stream that opened
  // after the cap formed may have seen only the tail).
  const trails = first.map((c) => assertLateTrail(c, 'the cap cohort’s'));
  assert(trails.every((t) => !t.includes('FINALIZING_LOBBY')), 'a full cohort was told FINALIZING_LOBBY');
  const full = trails.filter((t) => t[0] === 'SEARCHING').length;
  assert(full > 0, 'no captain of the cap cohort watched SEARCHING → MATCH_FOUND');
  const surplus = rush.filter((c) => seatOf(c) === null);
  assert(surplus.every((c) => !c.stream.ended), 'a surplus captain’s stream ended without a seat');
  await until(() => surplus.every((c) => lastSearch(c)?.humanCount === surplus.length), 5000, 'the surplus seeing its own count');
  return { rush, first, surplus, start, line: `${total} captains joined A and B at the same instant: exactly ${CAP} seated in ${formedIn}ms (hold ${holdMs}ms ignored) in ONE arena ${arena}, ${CAP} different sessions; ${full} streams read [SEARCHING → MATCH_FOUND → … → seat], none FINALIZING_LOBBY (e.g. [${trails.find((t) => t[0] === 'SEARCHING').join(' → ')}])` };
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
  for (const c of surplus) assertTrail(trailOf(c), PADDED, `the surplus ${c.name}`);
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

/** The slot's elapsed wait in seconds (`#play-timer`'s MM:SS), or null. */
async function timerSeconds(page) {
  const text = slotText(await page.locator('#play-timer').textContent());
  const m = TIMER_RE.test(text) ? /^(\d+):(\d\d)$/.exec(text) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** The queued display, as the bar shows it: the slot `queued` in SEARCHING,
 *  a running MM:SS, the counter filled, the X visible and the setup button
 *  disabled. */
async function readQueued(page, label) {
  assert((await slotState(page)) === 'queued', `${label}: the play slot reads "${await slotState(page)}", not queued`);
  const qs = await page.locator('#play-slot').getAttribute('data-queue-state');
  assert(qs === QUEUE_STATE.searching, `${label}: the slot's queue state is ${qs}, not SEARCHING`);
  assert(COUNT_RE.test(slotText(await page.locator('#play-queues').textContent())), `${label}: the counter reads "${await page.locator('#play-queues').textContent()}"`);
  assert((await page.locator('#play-leave').evaluate((el) => getComputedStyle(el).visibility)) === 'visible', `${label}: the X is not visible while SEARCHING`);
  const secs = await timerSeconds(page);
  assert(secs !== null, `${label}: the slot's timer reads "${await page.locator('#play-timer').textContent()}"`);
  assert(((await page.locator('#play-queues').textContent()) ?? '').trim() !== '', `${label}: the slot names no queue`);
  assert((await page.locator('#setup-button').getAttribute('aria-disabled')) === 'true', `${label}: the setup button is not disabled while queued`);
  return secs;
}

async function stepBrowser(holdMs) {
  const pw = await loadPlaywright();
  assert(pw, 'playwright-core is not installed (npm install; npx playwright-core install chromium)');
  const browser = await launchMuted(pw, 'chromium', { headless: process.env.HC_SMOKE_HEADFUL !== '1' });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const seen = { join: null, joins: 0, stream: null, streamType: '', streamTicket: null, leaves: 0, socket: null, frames: 0, ticketInUrl: false };
    page.on('request', (req) => {
      if (/[?&]ticket=/.test(req.url())) seen.ticketInUrl = true;
      const path = new URL(req.url()).pathname;
      if (path === '/queue/stream') seen.streamTicket = req.headers()[TICKET_HEADER.toLowerCase()] ?? null;
      if (path === '/queue/leave') seen.leaves++;
    });
    page.on('response', (res) => {
      const url = res.url();
      if (url.endsWith('/queue/join')) {
        seen.join = res.status();
        seen.joins++;
      }
      if (new URL(url).pathname === '/queue/stream') {
        seen.stream = res.status();
        seen.streamType = res.headers()['content-type'] ?? '';
      }
    });
    watchGame(page, GAME, seen);
    const faces = await followSlot(page);
    await openSite(null, '/', { page });
    await setDeploy(page, 'queuesmoke');

    // FAILED AFTER LET'S GO (39 Q4): the join and the stream are answered by
    // the page's own route — a ticket, SEARCHING, then `failed` exactly as the
    // Meta API words it — so nothing touches the real pool. The slot goes back
    // to idle and the Play dialog reopens with QUEUE_ERROR's words.
    const { QUEUE_WORDS } = await siteCopy();
    const fake = await fakeQueue(page);
    fake.events = [
      [QUEUE_EVENT.state, { state: QUEUE_STATE.searching, elapsedSeconds: 0, humanCount: 1, maxPlayers: CAP }],
      [QUEUE_EVENT.failed, { error: 'could not start a match — please try again' }],
    ];
    const failedFrom = faces.length;
    let failedWords = '';
    try {
      await queueFor(page, 'casual').catch(() => undefined); // the dialog may reopen before the slot is seen queued
      failedWords = await pageUntil(page, () => {
        const words = document.querySelector('#queue-modal-error')?.textContent?.trim() ?? '';
        return document.querySelector('#play-slot')?.dataset.state === 'idle' && document.querySelector('#queue-modal') !== null && words !== '' ? words : null;
      }, undefined, 15000, 'a `failed` reopening the Play dialog with words under Let\'s go');
    } finally {
      await fake.stop();
    }
    assert(failedWords === QUEUE_WORDS.QUEUE_ERROR, `after \`failed\` the dialog reads "${failedWords}", not QUEUE_ERROR's "${QUEUE_WORDS.QUEUE_ERROR}"`);
    assert(faces.slice(failedFrom).some((f) => f.state === QUEUE_STATE.searching), 'the slot never showed the faked SEARCHING before the failure');
    await page.keyboard.press('Escape');
    await page.locator(DIALOG).waitFor({ state: 'detached', timeout: 5000 });
    assert((await counts('A')).pooled === 0, 'the faked failure reached the real pool');
    seen.join = null;
    seen.stream = null;
    seen.joins = 0;
    seen.leaves = 0;

    // X LEAVES: a queue joined from the dialog, left from the slot at once.
    await queueFor(page, 'casual');
    await until(() => seen.join !== null && seen.stream !== null, 20000, 'the browser joining the queue and opening its stream');
    assert(seen.join === 200, `POST /queue/join answered ${seen.join}`);
    assert(seen.stream === 200 && seen.streamType.includes('text/event-stream'), `GET /queue/stream answered ${seen.stream} "${seen.streamType}"`);
    assert(typeof seen.streamTicket === 'string' && seen.streamTicket.length > 0, 'the browser opened its stream without the ticket header');
    await until(async () => (await counts('A')).pooled === 1, 10000, 'the captain pooled');
    await readQueued(page, 'queued');
    await page.locator('#play-leave').click();
    await waitSlot(page, 'idle', 5000);
    assert((await page.locator('#play-slot').getAttribute('data-queue-state')) === null, 'the slot keeps a queue state after X');
    assert((await page.locator('#setup-button').getAttribute('aria-disabled')) === null, 'the setup button stayed disabled after X');
    await until(async () => (await counts('A')).pooled === 0 && (await counts('B')).pooled === 0, 10000, 'X emptying the pool');
    assert(seen.leaves >= 1, 'X sent no /queue/leave');

    // THE QUEUE ACROSS PAGES (R5): queued on the front page, the captain
    // follows a link (the page swap) and then reloads (a real navigation):
    // the slot stays queued and the timer keeps counting from the stored start.
    const secondFrom = faces.length;
    await queueFor(page, 'casual');
    const joinedAt = Date.now();
    await until(async () => (await counts('A')).pooled === 1, 10000, 'the captain pooled again');
    await sleep(1200);
    const t0 = await readQueued(page, 'queued on the front page');
    await page.locator('a.front-link[href="/guide/"]').first().click();
    await until(async () => new URL(page.url()).pathname === '/guide/' && (await page.locator('#page').getAttribute('data-page')) === 'guide', 10000, 'the link landing on /guide/', 100);
    await sleep(1500);
    const t1 = await readQueued(page, 'after the page move');
    assert(t1 > t0, `the timer did not keep counting across the page move (${t0}s, then ${t1}s)`);
    await page.reload({ waitUntil: 'load', timeout: 30000 });
    await waitSlot(page, 'queued', 10000);
    await sleep(1200);
    const t2 = await readQueued(page, 'after a reload');
    assert(t2 > t1, `the timer did not keep counting across the reload (${t1}s, then ${t2}s)`);
    assert(seen.joins === 2, `the page joined ${seen.joins} times — the reload re-joined instead of re-attaching`);
    assert(seen.socket === null, 'the browser reached a game server before the hold ended');

    // THE SEAT: at the hold's end the game mounts on /play/<id> and plays.
    const roomId = await waitMounted(page, holdMs + 40000, 'the game mounting on the seat');
    // The slot's states, as it showed them (a page swap or reload re-reads the
    // state it stands in, folded here): bot fill on, one human.
    const rawTrail = faces.slice(secondFrom).map((f) => f.state).filter((st) => st !== null).filter((st, i, all) => st !== all[i - 1]);
    // A reload re-attaches: the slot reads QUEUE_JOINING until the stream's
    // first `state` (queueClient `state`), then where the ticket stands.
    const searchedAt = rawTrail.indexOf(QUEUE_STATE.searching);
    const reattached = rawTrail.filter((st, i) => i > searchedAt && st === QUEUE_STATE.joining).length;
    assert(reattached <= 1, `the slot went back to QUEUE_JOINING ${reattached} times after one reload: [${rawTrail.join(' → ')}]`);
    const slotTrail = rawTrail.filter((st, i) => i <= searchedAt || st !== QUEUE_STATE.joining).filter((st, i, all) => st !== all[i - 1]);
    assertTrail(slotTrail, ['QUEUE_JOINING?', 'SEARCHING', 'FINALIZING_LOBBY', 'MATCH_FOUND', 'WAITING_FOR_SERVER?', 'ALLOCATING_SERVER?', 'CONNECTING'], 'the slot');
    assertFaces(faces, 'the slot');
    const shown = faces.filter((f) => f.word !== '').length;
    await until(() => seen.frames >= 100, 40000, 'the browser receiving frames from a game server', 200);
    assert(!seen.ticketInUrl, 'the browser put a ticket in a request URL');
    const waited = ((Date.now() - joinedAt) / 1000).toFixed(1);
    return `the built Portal's site queued Casual · Solo through the Meta API (join 200, an event stream, the ticket in its header); X left at once (slot idle, setup enabled, pool 0); queued again, the slot kept counting across a link to /guide/ (${t0}s → ${t1}s) and a reload (→ ${t2}s, re-attached, not re-joined); at the hold's end (${waited}s) the game mounted at /play/${roomId} and played on ${seen.socket} (${seen.frames} frames); the slot read [${rawTrail.join(' → ')}] (the second QUEUE_JOINING: the reload's re-attach), ${shown} faces all obeying Q3 (timer SEARCHING–FINALIZING, counter SEARCHING, X only cancellable); a \`failed\` after Let's go reopened the dialog with "${failedWords}" (= copy.ts QUEUE_ERROR)`;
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
    if (process.env.HC_SMOKE_NO_BROWSER === '1') console.log('SKIP 8 the real site (HC_SMOKE_NO_BROWSER=1)');
    else await step('8 the real site queues across pages and lands in a match', 150000, () => stepBrowser(holdMs));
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
