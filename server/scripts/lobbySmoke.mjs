#!/usr/bin/env node
// THE PRIVATE-LOBBY SMOKE (cycle 167; rewritten by Story 13.3) — private
// lobbies end to end on the Compose TEST stack, through the Meta API, with BOTH
// Meta API copies taking requests. A lobby is no longer a room on a game
// server: it is HTTP actions plus one pushed stream per member, its state is in
// Redis, and a member's stream and their POSTs land on DIFFERENT copies. This
// is the proof no unit test can give: real Redis scripts, two real copies, a
// real game server issuing the seats.
//
//   npm run stack:test                       # Redis, two Meta APIs, two game servers, the Portal
//   node server/scripts/lobbySmoke.mjs       # this script
//   npm run stack:test:down
//
// THE STEPS (one PASS / FAIL line each; the first FAIL ends the run)
//   0. THE DOORS — on each copy: a create and a join with no `pv` are refused
//      with the "refresh" sentence; a code that names no lobby (and one that is
//      no code) is refused as the join window words it; a malformed ticket is a
//      bad request; a ticket that names nobody gets no stream.
//   1. CREATE ON A, JOIN BY CODE ON B — the host's stream (on B) carries a
//      six-letter code and the host in slot 0; a guest joins on B with the code
//      typed in lowercase and streams from A; both streams show both captains,
//      host slot 0, guest slot 1. A second lobby holds a different code.
//   2. THE CONTROLS, FROM DIFFERENT COPIES — a guest's seed / bot fill / start
//      are ignored; ready + ready arms the countdown; an unready clears it; the
//      host's seed text is pushed to the guest; ready again re-arms.
//   3. THE START — no seat before the countdown ends; then each member is
//      pushed their own seat, and the code answers "match started" while it
//      lingers. Both board ONE arena holding exactly the two captains (bot fill
//      off), on the map the host's seed text names.
//   4. A LONE HOST, BOT AUTOFILL, START NOW — the host's autofill (POSTed to
//      the other copy) puts a bot in every empty berth, START NOW arms a forced countdown (never an instant start), a
//      seat when it ends, an arena filled to the cap.
//   5. THE LAST SEAT, UNDER A RUSH — cap + 2 captains join one lobby through
//      both copies at the same instant: the lobby holds exactly the cap, and
//      everyone else is told it is full.
//   6. A LEAVER, A NEW HOST, A DROPPED TAB — a member's leave (POSTed to the
//      copy that does not hold their stream) ends their stream and every other
//      member sees them go; the host leaves and the longest-present captain is
//      host; a member whose stream closes stays aboard inside the grace and is
//      gone after it; the last captains leave and the code names no lobby.
//   7. THE REAL SCREENS — the built Portal's site (Story 13.5) in headless,
//      MUTED Chromium contexts: one creates a lobby from the Play dialog and
//      lands on /lobby/CODE (Copy invite link copies <origin>/lobby/CODE),
//      another joins with the code typed in lowercase, a third opens the
//      invite link cold; a reload keeps the berth; all Ready, the countdown
//      runs, and all three mount the game in ONE match. A dead invite
//      (/lobby/ZZZZZZ) goes to the front page with the dialog on Private
//      lobby, the code kept and the answer on its line.
//
// It reaches the stack only the way a browser or an operator could: HTTP to the
// Meta APIs, WebSockets to the game servers, the Portal's page — never Redis.
// Every wait is bounded; the whole run takes about a minute and a half.
//
// env: HC_SMOKE_HEADFUL=1 — show the browser; HC_SMOKE_NO_BROWSER=1 — skip step 7.

import { Client } from '@colyseus/sdk';
import {
  CONFIG,
  DEFAULT_CLASS_ID,
  DEFAULT_SHIFT,
  LOBBY_EVENT,
  LOBBY_REFUSAL,
  MSG,
  PROTOCOL_VERSION,
  TICKET_HEADER,
  drainSse,
  hashSeedText,
} from '@salvo/shared';
import { launchMuted, loadPlaywright } from '../../client/scripts/perfLib.mjs';
import { holdGates, installDevKey, portalUrl, sayLoaded } from './stackLib.mjs';
import { aboardCount, createLobby, joinLobby, openSite, pageUntil, setDeploy, slotState, waitMounted, watchGame } from './siteLib.mjs';

// With HC_DEV_KEY set (a stack brought up behind the door) every request to a
// Meta API below carries it, and the browser gets it in the page's fragment.
installDevKey();

const META = { A: 'http://localhost:2580', B: 'http://localhost:2581' };
const OTHER = { A: 'B', B: 'A' };
const GAME = ['localhost:2577', 'localhost:2578'];
const PORTAL = 'http://localhost:5183';

const CAP = CONFIG.map.playerCap;
const COUNT_MS = CONFIG.lobby.countdownMs;
/** The lobbies' presence grace (meta/src/lobbyService.ts — the queue's own).
 *  Restated here only to time the dropped-tab step. */
const GRACE_MS = 10000;
const SEED_TEXT = 'bananas';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function until(fn, timeoutMs, label, everyMs = 50) {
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

/** How many captains are aboard open lobbies, as one copy reads it (dev route). */
async function aboard(copy) {
  const res = await fetch(`${META[copy]}/dev/lobbies`, { signal: AbortSignal.timeout(15000) });
  assert(res.status === 200, `GET /dev/lobbies on copy ${copy} answered ${res.status} — is the test stack up with HC_DEV_OPTIONS=1?`);
  return (await res.json()).aboard;
}

const options = (name) => ({ pv: PROTOCOL_VERSION, name, cls: DEFAULT_CLASS_ID, horn: 'standard', shift: DEFAULT_SHIFT });

/** Every captain this run boarded, for the teardown. */
const everyone = [];

function member(name, copy, entered) {
  const m = { name, ticket: entered.ticket, you: entered.you, via: copy, stream: null, room: null, welcome: null };
  everyone.push(m);
  return m;
}

async function create(copy, name) {
  const res = await post(copy, '/lobby/create', options(name));
  assert(res.status === 200 && typeof res.body?.ticket === 'string', `create via ${copy} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return member(name, copy, res.body);
}

/** Join by code through `copy`: the member, or the refusal. */
async function join(copy, code, name) {
  const res = await post(copy, '/lobby/join', { ...options(name), code });
  if (res.status !== 200) return { refused: res };
  return member(name, copy, res.body);
}

/** Open a member's stream on `copy` and read it the way the browser does. */
async function follow(m, copy) {
  const ctrl = new AbortController();
  const res = await fetch(`${META[copy]}/lobby/stream`, { headers: { [TICKET_HEADER]: m.ticket }, signal: ctrl.signal });
  const stream = { copy, http: res.status, states: [], seats: [], seatAt: 0, failed: [], gone: 0, ended: false, close: () => ctrl.abort() };
  m.stream = stream;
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
  if (e.event === LOBBY_EVENT.state) stream.states.push(data);
  else if (e.event === LOBBY_EVENT.seat) {
    stream.seats.push(data.seat);
    stream.seatAt = Date.now();
  } else if (e.event === LOBBY_EVENT.failed) stream.failed.push(data);
  else if (e.event === LOBBY_EVENT.gone) stream.gone++;
}

const state = (m) => m.stream?.states.at(-1) ?? null;
const seatOf = (m) => m.stream?.seats[0] ?? null;
/** Wait for a pushed state satisfying `test` on every listed member's stream. */
const allSee = (members, test, label, ms = 5000) =>
  until(() => members.every((m) => state(m) !== null && test(state(m))), ms, label);

/** Every berth held: the captains plus the bots make the cap, on distinct slots. */
const fillsEveryBerth = (s) =>
  Array.isArray(s.bots) &&
  s.players.length + s.bots.length === CAP &&
  new Set([...s.players, ...s.bots].map((x) => x.slot)).size === CAP;

/** POST one control as `m` through `copy`; resolves whether it was applied. */
async function act(copy, path, m, extra = {}) {
  const res = await post(copy, path, { ticket: m.ticket, ...extra });
  assert(res.status === 200 && typeof res.body?.applied === 'boolean', `${path} as ${m.name} via ${copy} answered ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.applied;
}

/** A lobby created through `copy`, its host streaming from the other copy. */
async function host(copy, name) {
  const h = await create(copy, name);
  await follow(h, OTHER[copy]);
  assert(h.stream.http === 200, `${name}: the stream on copy ${OTHER[copy]} answered ${h.stream.http}`);
  const first = await until(() => state(h), 3000, `${name}'s first state`);
  return { h, code: first.code };
}

// --- a scripted captain aboard a game server -------------------------------------

async function board(m) {
  const seat = seatOf(m);
  assert(GAME.includes(seat.publicAddress), `${m.name}: the seat names "${seat.publicAddress}", not one of this stack's game servers`);
  const room = await within(new Client(`ws://${seat.publicAddress}`).consumeSeatReservation(seat), 10000, `${m.name} consuming the seat`);
  m.room = room;
  sayLoaded(room);
  room.onMessage(MSG.welcome, (w) => { m.welcome = w; });
  room.onMessage(MSG.ping, (p) => room.send(MSG.ping, { n: p.n }));
  room.onMessage('*', () => {});
  return m;
}

const roster = (m) => m.room?.state?.players?.size ?? 0;

async function leaveQuietly(m) {
  if (!m.room) return;
  await within(m.room.leave(), 2000, 'leave').catch(() => {});
  m.room = null;
}

/** When the pushed seat landed against the countdown's own end (ms; both read
 *  off this machine's clock, the stack's Redis being on the same machine). */
const seatLag = (m, endT) => m.stream.seatAt - endT;

// --- the steps -------------------------------------------------------------------

async function stepDoors() {
  for (const copy of ['A', 'B']) {
    for (const path of ['/lobby/create', '/lobby/join']) {
      const stale = await post(copy, path, { name: 'STALE', code: 'ABCDEF' }); // no pv on purpose
      assert(stale.status === 409 && stale.body?.kind === 'version', `copy ${copy}: a pv-less ${path} answered ${stale.status} ${JSON.stringify(stale.body)}`);
      assert(/refresh/.test(stale.body.error ?? ''), `copy ${copy}: the pv refusal lacks the refresh sentence (got: ${stale.body.error})`);
    }
    for (const code of ['ZZZZZZ', 'abc']) {
      const none = await post(copy, '/lobby/join', { ...options('NOBODY'), code });
      assert(none.status === 404 && none.body?.error === LOBBY_REFUSAL.none, `copy ${copy}: joining "${code}" answered ${none.status} ${JSON.stringify(none.body)}`);
    }
    const malformed = await post(copy, '/lobby/ready', { ticket: 'nope', ready: true });
    assert(malformed.status === 400, `copy ${copy}: a malformed ticket answered ${malformed.status}`);
    const nobody = await fetch(`${META[copy]}/lobby/stream`, { headers: { [TICKET_HEADER]: '0'.repeat(32) }, signal: AbortSignal.timeout(15000) });
    assert(nobody.status === 404, `copy ${copy}: a stream for a ticket that names nobody answered ${nobody.status}`);
    await nobody.body?.cancel();
  }
  return `both copies refuse a pv-less create and join with the refresh sentence, an unknown and a malformed code ("${LOBBY_REFUSAL.none}", 404), a malformed ticket (400) and a stream for a ticket that names nobody (404)`;
}

async function stepCreateAndJoin() {
  const { h, code } = await host('A', 'ALPHA');
  assert(new RegExp(`^[A-Z]{${CONFIG.lobby.codeLength}}$`).test(code), `the code reads "${code}"`);
  assert(state(h).hostId === h.you && state(h).you === h.you, 'the creator is not the host of their own lobby');
  const other = await host('B', 'OTHER');
  assert(other.code !== code, 'two lobbies hold the same code');
  await post('A', '/lobby/leave', { ticket: other.h.ticket });

  const g = await join('B', code.toLowerCase(), 'BRAVO');
  assert(!g.refused, `joining "${code.toLowerCase()}" via B was refused: ${JSON.stringify(g.refused?.body)}`);
  await follow(g, 'A');
  await allSee([h, g], (s) => s.players.length === 2, 'both streams showing two captains');
  for (const m of [h, g]) {
    const s = state(m);
    const slots = Object.fromEntries(s.players.map((p) => [p.id, p.slot]));
    assert(slots[h.you] === 0 && slots[g.you] === 1, `${m.name} sees slots host=${slots[h.you]} guest=${slots[g.you]} (want 0/1)`);
    assert(s.hostId === h.you && s.you === m.you && s.code === code, `${m.name}'s state names the wrong host, captain or code`);
  }
  await until(async () => (await aboard('A')) === 2 && (await aboard('B')) === 2, 5000, 'both copies counting two captains aboard');
  return { h, g, code, line: `created on A (stream on B): code ${code}, creator host in slot 0; a second lobby held a different code (${other.code}); '${code.toLowerCase()}' joined on B (stream on A): both streams show 2/${CAP}, host slot 0 + guest slot 1; both copies count 2 aboard` };
}

async function stepControls({ h, g }) {
  const before = JSON.stringify(state(h));
  const ignored = [
    await act('A', '/lobby/seed', g, { text: 'mine' }),
    await act('B', '/lobby/bot/fill', g, { tier: 'normal' }),
    await act('A', '/lobby/start', g),
  ];
  assert(ignored.every((x) => x === false), `a guest's host-only controls were applied: ${ignored}`);
  await sleep(1200);
  assert(JSON.stringify(state(h)) === before, 'a guest’s host-only control changed the lobby');

  assert(await act('A', '/lobby/ready', h, { ready: true }), 'the host’s ready was not applied');
  assert(await act('B', '/lobby/ready', g, { ready: true }), 'the guest’s ready was not applied');
  await allSee([h, g], (s) => s.countdownEndT > 0, 'the countdown arming');
  const armed = state(h).countdownEndT - Date.now();
  assert(armed > 0 && armed <= COUNT_MS + 1000, `the countdown ends ${armed}ms out`);
  assert(state(h).forced === false, 'an all-ready countdown reads as forced');
  await act('A', '/lobby/ready', g, { ready: false });
  await allSee([h, g], (s) => s.countdownEndT === 0, 'the unready clearing the countdown');
  assert(await act('B', '/lobby/seed', h, { text: `  ${SEED_TEXT}  ` }), 'the host’s seed was not applied');
  await allSee([h, g], (s) => s.seedText === SEED_TEXT, 'the seed text reaching both streams');
  assert(seatOf(h) === null && seatOf(g) === null, 'a seat arrived although the countdown was cleared');
  await act('B', '/lobby/ready', g, { ready: true });
  await allSee([h, g], (s) => s.countdownEndT > 0, 'the countdown re-arming');
  return `a guest's seed / bot fill / start were ignored on both copies; ready (A) + ready (B) armed ~${Math.round(armed / 1000)} s; an unready (A) cleared it; the host's seed "${SEED_TEXT}" (B) reached the guest's stream; ready again re-armed`;
}

async function stepStart({ h, g, code }) {
  const endT = state(h).countdownEndT;
  await sleep(Math.max(0, endT - Date.now() - 1500));
  assert(seatOf(h) === null && seatOf(g) === null, 'a seat arrived before the countdown ended');
  await until(() => seatOf(h) && seatOf(g), 12000, 'both members being pushed a seat');
  await until(() => h.stream.ended && g.stream.ended, 3000, 'both streams ending once the seat was pushed');
  assert(h.stream.seats.length === 1 && g.stream.seats.length === 1, 'a member was pushed more than one seat');
  assert(state(h).phase === 'started', 'the members were not told the match formed');
  const [sh, sg] = [seatOf(h), seatOf(g)];
  assert(sh.roomId === sg.roomId && sh.publicAddress === sg.publicAddress, 'the two members were seated in different arenas');
  assert(sh.sessionId !== sg.sessionId, 'the two members hold the same seat');
  for (const copy of ['A', 'B']) {
    const late = await join(copy, code, 'LATE');
    assert(late.refused?.status === 409 && late.refused.body?.error === LOBBY_REFUSAL.started, `the started lobby's code answered ${JSON.stringify(late.refused ?? 'a seat')} on copy ${copy}`);
  }
  await Promise.all([board(h), board(g)]);
  await until(() => h.welcome && g.welcome, 10000, 'both welcomes');
  await until(() => roster(h) === 2, 10000, 'the arena’s roster reading two');
  await sleep(2000);
  assert(roster(h) === 2, `the arena holds ${roster(h)} ships — bot fill was off`);
  const seeds = [SEED_TEXT, ...Array.from({ length: 10 }, (_v, i) => `${SEED_TEXT}${i}`)].map(hashSeedText);
  assert(h.welcome.mapSeed === g.welcome.mapSeed, 'the two captains were welcomed onto different maps');
  assert(seeds.includes(h.welcome.mapSeed), `the map seed ${h.welcome.mapSeed} is not the one "${SEED_TEXT}" names`);
  const lags = [seatLag(h, endT), seatLag(g, endT)];
  await Promise.all([leaveQuietly(h), leaveQuietly(g)]);
  return `no seat before the countdown ended; seats pushed ${lags[0]} / ${lags[1]}ms after it; the code then answered "${LOBBY_REFUSAL.started}" on both copies; both boarded ONE arena ${sh.publicAddress}/${sh.roomId} holding exactly 2 ships (bot fill off) on the map "${SEED_TEXT}" names (seed ${h.welcome.mapSeed})`;
}

async function stepLoneHost() {
  const { h } = await host('B', 'SOLO');
  assert((await act('B', '/lobby/start', h)) === false, 'a lone host with bot fill off could start');
  assert(await act('A', '/lobby/bot/fill', h, { tier: 'normal' }), 'the bot autofill was not applied');
  assert(await act('B', '/lobby/start', h), 'START NOW was not applied');
  const s = await until(() => (state(h).countdownEndT > 0 ? state(h) : null), 3000, 'START NOW arming the countdown');
  assert(s.forced === true, 'the forced countdown is missing from the pushed state');
  assert(fillsEveryBerth(s), `the autofill left berths empty: ${s.players.length} captains + ${s.bots?.length} bots`);
  const endT = s.countdownEndT;
  const armedMs = endT - Date.now();
  assert(armedMs > COUNT_MS - 2000, `START NOW armed only ${armedMs}ms — it must be the full countdown, never an instant start`);
  await sleep(Math.max(0, endT - Date.now() - 1500));
  assert(seatOf(h) === null, 'the seat arrived before the forced countdown ended');
  await until(() => seatOf(h), 12000, 'the lone host being pushed a seat');
  await board(h);
  await until(() => h.welcome, 10000, 'the welcome');
  await until(() => roster(h) === CAP, 15000, `the arena's roster reaching ${CAP}`);
  const lag = seatLag(h, endT);
  await leaveQuietly(h);
  return `a lone host could not start with no bots; an autofill (A) to the cap + START NOW (B) armed a forced ~${Math.round(armedMs / 1000)} s countdown; the seat came ${lag}ms after it; the arena held ${CAP} (one captain + ${CAP - 1} bots)`;
}

async function stepRush() {
  const { h, code } = await host('A', 'HOST');
  const results = await Promise.all(
    Array.from({ length: CAP + 1 }, (_v, i) => join(i % 2 === 0 ? 'A' : 'B', code, `RUSH-${i + 1}`)),
  );
  const inside = results.filter((r) => !r.refused);
  const refused = results.filter((r) => r.refused);
  assert(inside.length === CAP - 1, `${inside.length} captains joined a lobby with ${CAP - 1} free seats`);
  assert(refused.every((r) => r.refused.status === 409 && r.refused.body?.error === LOBBY_REFUSAL.full), `a captain beyond the cap was answered ${JSON.stringify(refused.map((r) => r.refused.body))}`);
  await Promise.all(inside.map((m) => follow(m, OTHER[m.via])));
  await allSee([h, ...inside], (s) => s.players.length === CAP, `every stream showing ${CAP} captains`);
  // The rush's joins land in whatever order the copies took them, not array
  // order. With no leave before it, slot order IS join order: sort by it so
  // members[1] really is the longest-present captain after the host.
  const slotOf = new Map(state(h).players.map((p) => [p.id, p.slot]));
  const members = [h, ...inside.sort((a, b) => slotOf.get(a.you) - slotOf.get(b.you))];
  const slots = new Set(state(h).players.map((p) => p.slot));
  assert(slots.size === CAP, `${CAP} captains hold only ${slots.size} different slots`);
  assert(new Set(members.map((m) => m.you)).size === CAP, 'two captains were given the same id');
  return { h, members, code, line: `${CAP + 1} captains joined one lobby through A and B at the same instant: exactly ${CAP - 1} boarded (${CAP}/${CAP}, ${CAP} different slots) and the other ${refused.length} were told "${LOBBY_REFUSAL.full}"` };
}

async function stepLeaveAndDrop({ h, members, code }) {
  const leaver = members[1]; // the longest-present captain after the host
  const next = members[2];
  const left = await post(leaver.stream.copy === 'A' ? 'B' : 'A', '/lobby/leave', { ticket: leaver.ticket });
  assert(left.status === 200 && left.body.left === true, `the leave answered ${left.status} ${JSON.stringify(left.body)}`);
  await until(() => leaver.stream.gone === 1 && leaver.stream.ended, 3000, 'the leaver’s stream ending with `gone`');
  let staying = members.filter((m) => m !== leaver);
  await allSee(staying, (s) => s.players.length === CAP - 1 && !s.players.some((p) => p.id === leaver.you), 'every other member seeing the leaver go');

  await post('B', '/lobby/leave', { ticket: h.ticket });
  staying = staying.filter((m) => m !== h);
  await allSee(staying, (s) => s.hostId === next.you, 'the longest-present captain becoming host');
  assert((await act('A', '/lobby/bot/fill', staying[1], { tier: 'normal' })) === false, 'a captain who is not the new host could autofill bots');
  assert(await act('A', '/lobby/bot/fill', next, { tier: 'normal' }), 'the new host’s control was not applied');
  await allSee(staying, fillsEveryBerth, 'every member seeing the new host’s bots fill the empty berths');

  const ghost = staying.at(-1);
  ghost.stream.close(); // the tab is gone: no leave, just a closed stream
  const closedAt = Date.now();
  const watchers = staying.filter((m) => m !== ghost);
  await sleep(GRACE_MS - 3000);
  assert(state(next).players.some((p) => p.id === ghost.you), `a member was dropped ${Date.now() - closedAt}ms after their stream closed — INSIDE the grace`);
  await allSee(watchers, (s) => !s.players.some((p) => p.id === ghost.you), 'the absent member leaving after the grace', 7000);
  const droppedAfter = Date.now() - closedAt;
  const back = await follow(ghost, 'A');
  assert(back.http === 404, `the dropped member's ticket still opens a stream (${back.http})`);

  await Promise.all(watchers.map((m) => post(m.via, '/lobby/leave', { ticket: m.ticket })));
  await until(async () => (await join('B', code, 'LATE')).refused?.body?.error === LOBBY_REFUSAL.none, 5000, 'the emptied lobby’s code naming no lobby');
  await until(async () => (await aboard('A')) === 0 && (await aboard('B')) === 0, 5000, 'both copies counting nobody aboard');
  return `a leave POSTed to the copy not holding the stream ended it with \`gone\` and all ${CAP - 1} others saw it; the host left and the longest-present captain became host (their autofill applied, another captain's ignored); a closed stream stayed aboard ${GRACE_MS - 3000}ms into the ${GRACE_MS}ms grace and was gone by ${droppedAfter}ms (ticket: 404); once the rest left, the code named no lobby and both copies counted 0 aboard`;
}

// --- the real screens ------------------------------------------------------------

/** A site page (its own context) with a callsign set through the ship picker,
 *  every lobby request and game socket watched. */
async function captainPage(browser, name, seen, path = '/') {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  page.on('response', (res) => {
    const url = new URL(res.url());
    if (url.port !== '5183' && url.pathname.startsWith('/lobby/')) seen.calls.push(`${url.pathname} ${res.status()}`);
  });
  watchGame(page, GAME, seen);
  await openSite(null, '/', { page });
  await setDeploy(page, name);
  if (path !== '/') await page.goto(portalUrl(path), { waitUntil: 'load', timeout: 60000 });
  return page;
}

/** The lobby page as one captain sees it: the code, the filled berths, and
 *  whether this captain holds the host's Start now. */
async function lobbyView(page) {
  return {
    path: new URL(page.url()).pathname,
    code: ((await page.locator('#lobby-code').textContent()) ?? '').trim(),
    aboard: await aboardCount(page),
    start: await page.locator('#lobby-start').count(),
    slot: await slotState(page),
  };
}

async function allAboard(pages, n, code, label) {
  for (const page of pages) {
    await pageUntil(
      page,
      ([want, c]) => location.pathname === `/lobby/${c}` && document.querySelectorAll('#lobby-berths li.lobby-berth:not([data-state="empty"])').length === want,
      [n, code],
      15000,
      `${label}: ${n} aboard`,
    );
  }
}

async function stepBrowser() {
  const pw = await loadPlaywright();
  assert(pw, 'playwright-core is not installed (npm install; npx playwright-core install chromium)');
  const browser = await launchMuted(pw, 'chromium', { headless: process.env.HC_SMOKE_HEADFUL !== '1' });
  try {
    const seenA = { calls: [], arena: null, frames: 0 };
    const seenB = { calls: [], arena: null, frames: 0 };
    const seenC = { calls: [], arena: null, frames: 0 };
    const hostPage = await captainPage(browser, 'hostsmoke', seenA);
    const guestPage = await captainPage(browser, 'guestsmoke', seenB);

    // CREATE: the Play dialog's Private lobby tab → the lobby page.
    const code = await createLobby(hostPage);
    const host = await lobbyView(hostPage);
    assert(host.aboard === 1 && host.start === 1 && host.slot === 'lobby', `the host's lobby page reads ${JSON.stringify(host)}`);
    assert((await hostPage.locator('#setup-button').getAttribute('aria-disabled')) === null, 'the setup button is disabled in an open lobby (a captain may change ship there)');
    await hostPage.locator('#lobby-copy-link').click();
    const copied = await hostPage.evaluate(() => navigator.clipboard.readText()).catch(() => null);
    assert(copied === `${PORTAL}/lobby/${code}`, `Copy invite link copied "${copied}", not ${PORTAL}/lobby/${code}`);

    // JOIN BY CODE (typed in lowercase), and THE INVITE LINK opened cold.
    const joined = await joinLobby(guestPage, code.toLowerCase());
    assert(joined === code, `the guest landed on /lobby/${joined}, not /lobby/${code}`);
    const linkPage = await captainPage(browser, 'linksmoke', seenC, `/lobby/${code}`);
    await allAboard([hostPage, guestPage, linkPage], 3, code, 'create, join by code and the invite link');
    for (const [who, page] of [['guest', guestPage], ['invited', linkPage]]) {
      const v = await lobbyView(page);
      assert(v.code === code && v.start === 0 && v.slot === 'lobby', `the ${who}'s lobby page reads ${JSON.stringify(v)}`);
      assert((await page.locator('#lobby-start-cell').count()) === 1, `the ${who}'s page lost the host's Start box`);
    }

    // A RELOAD KEEPS THE BERTH (R5): the stored ticket re-attaches.
    const berthOf = (page, name) => page.locator('#lobby-berths li.lobby-berth:not([data-state="empty"])').evaluateAll((lis, n) => lis.find((li) => li.querySelector('.berth-name')?.textContent?.trim().toLowerCase() === n)?.dataset.slot ?? null, name);
    const slotBefore = await berthOf(hostPage, 'guestsmoke');
    await guestPage.reload({ waitUntil: 'load', timeout: 30000 });
    await allAboard([hostPage, guestPage, linkPage], 3, code, 'after the guest reloaded');
    const slotAfter = await berthOf(hostPage, 'guestsmoke');
    assert(slotBefore !== null && slotAfter === slotBefore, `the guest's berth moved from ${slotBefore} to ${slotAfter} across a reload`);
    assert(seenA.arena === null && seenB.arena === null && seenC.arena === null, 'a browser reached a game server before the lobby started');

    // READY ×3 → the countdown → each mounts the game in ONE match.
    for (const page of [hostPage, guestPage, linkPage]) await page.locator('#lobby-ready').click();
    for (const page of [hostPage, guestPage, linkPage]) {
      await pageUntil(page, () => /\d:\d\d/.test(document.querySelector('#lobby-countdown')?.textContent ?? ''), undefined, 8000, 'the lobby countdown showing');
    }
    const rooms = [];
    for (const page of [hostPage, guestPage, linkPage]) rooms.push(await waitMounted(page, COUNT_MS + 40000, 'the game mounting on the lobby seat'));
    await until(() => seenA.frames >= 60 && seenB.frames >= 60 && seenC.frames >= 60, 40000, 'every browser receiving frames from a game server', 200);
    assert(new Set(rooms).size === 1 && seenA.arena === seenB.arena && seenB.arena === seenC.arena, `the browsers are in different matches: ${rooms.join(', ')} / ${seenA.arena} ${seenB.arena} ${seenC.arena}`);
    const bad = [...seenA.calls, ...seenB.calls, ...seenC.calls].filter((c) => !c.endsWith(' 200'));
    assert(bad.length === 0, `a lobby request from the real screens did not answer 200: ${bad.join(', ')}`);

    // A DEAD INVITE (38 b): /lobby/<a code no lobby holds> → the front page,
    // the Play dialog open on Private lobby, the code kept, the answer shown.
    const dead = await captainPage(browser, 'deadsmoke', { calls: [], arena: null, frames: 0 }, '/lobby/ZZZZZZ');
    const answer = await pageUntil(
      dead,
      () => location.pathname === '/' && document.querySelector('#play-tab-lobby')?.getAttribute('aria-selected') === 'true'
        ? (document.querySelector('#play-lobby-error')?.textContent ?? '').trim() || null
        : null,
      undefined,
      15000,
      'the dead invite going to the front page with the answer on Private lobby',
    );
    const kept = await dead.locator('#play-lobby-code').inputValue();
    assert(kept === 'ZZZZZZ', `the dead invite's code field reads "${kept}"`);
    const routes = (seen) => [...new Set(seen.calls.map((c) => c.split(' ')[0]))].join(' ');
    return `three browser contexts on the built Portal's site: Create (Play dialog → Private lobby) landed the host on /lobby/${code}, Copy invite link copied ${PORTAL}/lobby/${code}; Join with the code typed in lowercase and the invite link opened cold put 3 aboard on every page (Start only on the host's); a guest reload kept berth ${slotAfter}; Ready ×3 → the countdown → all three mounted /play/${rooms[0]}, ONE match ${seenA.arena} (${seenA.frames} / ${seenB.frames} / ${seenC.frames} frames); /lobby/ZZZZZZ went to / with the dialog on Private lobby, the code kept and "${answer}" shown. host: ${routes(seenA)}; guest: ${routes(seenB)}`;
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
  const [a, b] = await Promise.all([aboard('A'), aboard('B')]);
  assert(a === 0 && b === 0, `lobbies are in use (aboard ${a}/${b}) — this smoke needs none`);
}

async function teardown() {
  for (const m of everyone) m.stream?.close();
  await Promise.all(everyone.map((m) => post(m.via, '/lobby/leave', { ticket: m.ticket }).catch(() => null)));
  await Promise.all(everyone.map(leaveQuietly));
  await holdGates(null);
}

async function main() {
  await preflight();
  await holdGates(0); // a flow smoke: the admission gates stay open (stackLib.mjs)
  const done = [];
  let current = '';
  const step = async (title, budgetMs, fn) => {
    current = title;
    const result = await within(fn(), budgetMs, `step "${title}"`);
    console.log(`PASS ${title} — ${typeof result === 'string' ? result : result.line}`);
    done.push(title);
    return result;
  };
  try {
    await step('0 the doors', 30000, stepDoors);
    const lobby = await step('1 create on A, join by code on B', 30000, stepCreateAndJoin);
    await step('2 the controls, from different copies', 30000, () => stepControls(lobby));
    await step('3 the start: one arena, the lobby’s seed, no bots', 60000, () => stepStart(lobby));
    await step('4 a lone host, bot fill, START NOW', 60000, stepLoneHost);
    const full = await step('5 the last seat, under a rush on both copies', 30000, stepRush);
    await step('6 a leaver, a new host, a dropped tab', 60000, () => stepLeaveAndDrop(full));
    if (process.env.HC_SMOKE_NO_BROWSER === '1') console.log('SKIP 7 the real screens (HC_SMOKE_NO_BROWSER=1)');
    else await step('7 the real screens: create, join by code, one match', 150000, stepBrowser);
    console.log(`LOBBY SMOKE OK: ${done.length} steps`);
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
    console.error(`lobbySmoke could not run: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  },
);
