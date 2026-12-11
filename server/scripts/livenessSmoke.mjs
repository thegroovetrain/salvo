// Liveness smoke (Story 6.6; on the Meta API since Story 13.3, AC 11): the
// acceptance proof for the public `GET /liveness` the home screen polls — on
// the Compose TEST stack, read from BOTH Meta API copies, with the numbers
// coming from where they now live: the queue and the lobbies in Redis, the
// games and players from the game servers' announcements, the home viewers
// from a presence set in Redis.
//
//   npm run stack:test
//   node server/scripts/livenessSmoke.mjs
//   npm run stack:test:down
//
//   1. IDLE — both copies answer 200, `Cache-Control: no-store`, the exact
//      documented shape and the honest zero: playersOnline 0, liveGames 0, an
//      EMITTED queue block reading pooled 0 / min / cap / deadlineAt null, both
//      mode buckets zeroed, and a `serverNow` that is a real epoch.
//   2. A QUEUED CAPTAIN — joins through copy A, streams from copy B. BOTH
//      copies read pooled 1 and playersOnline 1 while liveGames stays 0: a
//      queued captain is online, they are not a game. The stack runs the
//      queue's bot fill, so one captain arms the hold: deadlineAt is an
//      ABSOLUTE EPOCH in the future, the SAME NUMBER on both copies and on a
//      later poll. The captain leaves; the pool reads 0 and the deadline null.
//   3. A LOBBY'S CAPTAINS ARE ONLINE — one captain aboard an open lobby raises
//      playersOnline on both copies and touches neither liveGames nor a mode.
//   4. A SOLO MATCH — one human through `POST /queue/join` (kind vsai) appears, on both
//      copies, as ONE live game with ONE player in modes.soloVsAi. The
//      humans-only rule at its sharpest: a full roster of AI captains is
//      afloat in that match and none may reach a player-facing count.
//   5. THE CACHE — a poll taken right after the pool changed still reports the
//      PRE-change counts (one read serves many pollers), while `serverNow` is
//      re-stamped on that same answer. Skipped, not guessed, if the two polls
//      did not land inside the window.
//   6. THE HOME SCREEN COUNTS, ACROSS COPIES (Eric ruling 2026-08-18) —
//      `GET /liveness?c=<tab id>` is the heartbeat of a player on the home
//      screen. A polling tab raises playersOnline on the poll that introduced
//      it; the SAME tab polling the OTHER copy still counts once; a second tab
//      counts twice, read from either copy; an absent, malformed, oversized or
//      repeated `c` is served in full and never counted; and a tab that stops
//      polling ages out on its expiry with nothing to unsubscribe. RUNS LAST:
//      a recorded viewer lives for the expiry and would otherwise land inside
//      the figures the earlier steps assert (their own polls carry no `c`).
//   7. THE PUSHED STREAM (epic-13 amendment 37) — `GET /liveness/stream?c=<tab
//      id>` on copy A answers an event stream whose first event is the payload
//      in the same shape, already counting the tab; while it stays open (past
//      the presence expiry, with no request from this script) the tab stays
//      counted on both copies; a change (a queued captain) is pushed without
//      being asked for; once the stream closes the tab ages out.
import { randomUUID } from 'node:crypto';
import { CONFIG, LIVENESS_EVENT, LIVENESS_STREAM_PATH } from '@salvo/shared';
import { assert, board, follow, get, installDevKey, joinOptions, post, run, sleep, soloSeat, until } from './stackLib.mjs';

installDevKey();

const COPIES = ['A', 'B'];
/** meta/src/liveness.ts LIVENESS_CACHE_MS and PRESENCE_TTL_MS, restated: a
 *  .mjs smoke cannot import the Meta API's TypeScript without a build. */
const CACHE_MS = 2000;
const PAST_CACHE_MS = CACHE_MS + 600;
const PRESENCE_TTL_MS = 30_000;
/** A game server announces every two seconds; a count it changed is on every
 *  copy within a beat plus the cache. */
const SETTLE_MS = 20000;

const isCount = (v) => Number.isInteger(v) && v >= 0;

function assertShape(body, where) {
  assert(body && typeof body === 'object', `${where}: the body is not an object`);
  // `apiName` (epic-13 amendment 36 b) is optional: present only when the Meta API is named.
  const keys = Object.keys(body).filter((k) => k !== 'apiName').sort().join();
  assert(keys === 'liveGames,modes,playersOnline,queue,serverNow,servers', `${where}: keys are ${Object.keys(body).join(', ')}`);
  assert(body.apiName === undefined || (typeof body.apiName === 'string' && body.apiName !== ''), `${where}: apiName is ${JSON.stringify(body.apiName)}`);
  // Story 13.4: one row per live game server, labels only (epic-13 amendment 14 a).
  assert(Array.isArray(body.servers) && body.servers.every((r) => Object.keys(r).sort().join() === 'address,name,status'), `${where}: the servers rows are ${JSON.stringify(body.servers)}`);
  assert(isCount(body.playersOnline) && isCount(body.liveGames), `${where}: playersOnline / liveGames are not counts`);
  const q = body.queue;
  assert(q && Object.keys(q).sort().join() === 'cap,deadlineAt,min,pooled', `${where}: the queue block is ${JSON.stringify(q)}`);
  assert(isCount(q.pooled) && isCount(q.min) && isCount(q.cap), `${where}: the queue block's counts are not counts`);
  assert(q.deadlineAt === null || Number.isFinite(q.deadlineAt), `${where}: deadlineAt is ${q.deadlineAt}`);
  assert(Object.keys(body.modes).sort().join() === 'soloVsAi,standard', `${where}: the modes are ${Object.keys(body.modes).join(', ')}`);
  for (const mode of ['standard', 'soloVsAi']) {
    const m = body.modes[mode];
    assert(m && isCount(m.players) && isCount(m.games) && Object.keys(m).length === 2, `${where}: modes.${mode} is ${JSON.stringify(m)}`);
  }
  assert(Math.abs(body.serverNow - Date.now()) < 5000, `${where}: serverNow ${body.serverNow} is not this machine's clock`);
}

async function poll(copy, query = '') {
  const res = await get(copy, `/liveness${query}`);
  const where = `GET /liveness${query} on copy ${copy}`;
  assert(res.status === 200, `${where} answered ${res.status}`);
  assert(res.headers.get('cache-control') === 'no-store', `${where}: Cache-Control is "${res.headers.get('cache-control')}"`);
  assertShape(res.body, where);
  return res.body;
}

/** Poll both copies until each satisfies `ok`, and return what they read. */
async function bothRead(ok, label) {
  let last = null;
  await until(async () => {
    last = await Promise.all(COPIES.map((c) => poll(c)));
    return last.every(ok);
  }, SETTLE_MS, `${label} on both copies (last read: ${JSON.stringify(last)})`, 500).catch((err) => {
    throw new Error(`${err.message} — last read ${JSON.stringify(last)}`);
  });
  return last;
}

const idle = (p) => p.playersOnline === 0 && p.liveGames === 0 && p.queue.pooled === 0;

async function proveIdle() {
  const [a] = await bothRead(idle, 'an idle stack (is another smoke still running, or a browser open on the Portal?)');
  assert(a.queue.deadlineAt === null, `an empty pool published a deadline (${a.queue.deadlineAt})`);
  assert(a.queue.cap === CONFIG.map.playerCap, `queue.cap is ${a.queue.cap}, not the player cap`);
  assert(a.queue.min >= 1 && a.queue.min <= a.queue.cap, `queue.min is ${a.queue.min}`);
  for (const mode of ['standard', 'soloVsAi']) assert(a.modes[mode].players === 0 && a.modes[mode].games === 0, `idle modes.${mode} is not zero`);
  return `both copies: 200, no-store, the exact shape, playersOnline 0, liveGames 0, queue ${JSON.stringify(a.queue)}`;
}

async function queueUp(joinCopy, name) {
  const res = await post(joinCopy, '/queue/join', { ...joinOptions(name), kind: 'casual' });
  assert(res.status === 200 && typeof res.body?.ticket === 'string', `join via ${joinCopy} failed: ${res.status} ${JSON.stringify(res.body)}`);
  const stream = await follow(joinCopy === 'A' ? 'B' : 'A', '/queue/stream', res.body.ticket);
  assert(stream.http === 200, `the queue stream answered ${stream.http}`);
  return { ticket: res.body.ticket, stream, via: joinCopy };
}

async function leaveQueue(c) {
  await post(c.via, '/queue/leave', { ticket: c.ticket }).catch(() => null);
  c.stream.close();
}

const waiting = [];

async function proveQueued() {
  const c = await queueUp('A', 'POOLED');
  waiting.push(c);
  const [a, b] = await bothRead((p) => p.queue.pooled === 1, 'pooled 1');
  for (const p of [a, b]) {
    assert(p.playersOnline === 1, `a queued captain reads playersOnline ${p.playersOnline}`);
    assert(p.liveGames === 0, `a queued captain reads liveGames ${p.liveGames}`);
  }
  let deadline = 'null (the pool is under its minimum)';
  if (a.queue.pooled >= a.queue.min) {
    assert(a.queue.deadlineAt !== null && a.queue.deadlineAt > a.serverNow, `an armed pool published deadlineAt ${a.queue.deadlineAt}`);
    assert(a.queue.deadlineAt - a.serverNow <= CONFIG.match.queueTimerMs, 'the deadline is further out than the queue ever holds');
    assert(a.queue.deadlineAt === b.queue.deadlineAt, `the copies publish different deadlines (${a.queue.deadlineAt} / ${b.queue.deadlineAt})`);
    await sleep(PAST_CACHE_MS);
    const later = await poll('B');
    assert(later.queue.deadlineAt === a.queue.deadlineAt, `the deadline moved between polls (${a.queue.deadlineAt} → ${later.queue.deadlineAt})`);
    deadline = `one epoch ~${Math.round((a.queue.deadlineAt - a.serverNow) / 1000)} s out, the same on both copies and on a later poll`;
  } else {
    assert(a.queue.deadlineAt === null, 'a pool under its minimum published a deadline');
  }
  await leaveQueue(c);
  waiting.length = 0;
  const [after] = await bothRead(idle, 'the pool reading 0 after the leave');
  assert(after.queue.deadlineAt === null, 'an emptied pool still publishes a deadline');
  return `both copies read pooled 1, playersOnline 1, liveGames 0; deadlineAt ${deadline}; after the leave pooled 0 and deadlineAt null`;
}

async function proveLobby() {
  const res = await post('B', '/lobby/create', joinOptions('HOST'));
  assert(res.status === 200 && typeof res.body?.ticket === 'string', `lobby create failed: ${res.status} ${JSON.stringify(res.body)}`);
  const stream = await follow('A', '/lobby/stream', res.body.ticket);
  try {
    assert(stream.http === 200, `the lobby stream answered ${stream.http}`);
    const read = await bothRead((p) => p.playersOnline === 1, 'the lobby captain counted');
    for (const p of read) {
      assert(p.liveGames === 0 && p.queue.pooled === 0, 'a lobby captain moved liveGames or the pool');
      assert(p.modes.standard.players === 0 && p.modes.soloVsAi.players === 0, 'a lobby captain landed in a mode bucket');
    }
  } finally {
    await post('B', '/lobby/leave', { ticket: res.body.ticket }).catch(() => null);
    stream.close();
  }
  await bothRead(idle, 'the lobby captain gone');
  return 'one captain aboard an open lobby reads playersOnline 1 on both copies; liveGames, the pool and both modes untouched; gone again after the leave';
}

async function proveSolo() {
  const ctx = await board(await soloSeat('A', 'SOLO'), 'SOLO');
  await until(() => ctx.room.state.players.size === CONFIG.map.playerCap, 10000, 'the full roster of AI captains');
  const read = await bothRead((p) => p.liveGames === 1 && p.playersOnline === 1, 'one game, one player');
  for (const p of read) {
    assert(p.modes.soloVsAi.players === 1 && p.modes.soloVsAi.games === 1, `modes.soloVsAi is ${JSON.stringify(p.modes.soloVsAi)}`);
    assert(p.modes.standard.players === 0 && p.modes.standard.games === 0, `modes.standard is ${JSON.stringify(p.modes.standard)}`);
  }
  await ctx.room.leave(true);
  await bothRead(idle, 'the solo match gone');
  return `with ${CONFIG.map.playerCap - 1} AI captains afloat, both copies read liveGames 1, playersOnline 1, modes.soloVsAi 1 player / 1 game, standard 0; back to zero after the leave`;
}

async function proveCache() {
  await sleep(PAST_CACHE_MS);
  const before = await poll('A');
  const c = await queueUp('B', 'CACHED');
  waiting.push(c);
  const during = await poll('A');
  const inside = during.serverNow - before.serverNow < CACHE_MS;
  let cache = 'the two polls did not land inside the cache window — staleness not asserted';
  if (inside) {
    assert(during.queue.pooled === before.queue.pooled, `a poll inside the cache window already read the join (pooled ${during.queue.pooled})`);
    assert(during.serverNow >= before.serverNow, 'serverNow went backwards on a cached answer');
    cache = `a poll ${during.serverNow - before.serverNow} ms after the last still read pooled ${during.queue.pooled}, with serverNow re-stamped`;
  }
  await until(async () => (await poll('A')).queue.pooled === 1, SETTLE_MS, 'the join showing once the cache expired', 300);
  await leaveQueue(c);
  waiting.length = 0;
  await bothRead(idle, 'the pool empty again');
  return `${cache}; past the window the same copy read pooled 1`;
}

async function proveHomeViewers() {
  const [base] = await bothRead(idle, 'an idle stack before the viewers');
  const p0 = base.playersOnline;
  const tab1 = randomUUID();
  const tab2 = randomUUID();
  const first = await poll('A', `?c=${tab1}`);
  assert(first.playersOnline === p0 + 1, `the poll that introduced a tab read ${first.playersOnline}, expected ${p0 + 1}`);
  const again = await poll('A', `?c=${tab1}`);
  assert(again.playersOnline === p0 + 1, `one tab polling twice read ${again.playersOnline}`);
  const other = await poll('B', `?c=${tab1}`);
  assert(other.playersOnline === p0 + 1, `the same tab on the OTHER copy read ${other.playersOnline} — the copies keep separate sets`);
  const second = await poll('B', `?c=${tab2}`);
  assert(second.playersOnline === p0 + 2, `a second tab read ${second.playersOnline}, expected ${p0 + 2}`);
  const unseen = await poll('A');
  assert(unseen.playersOnline === p0 + 2, `copy A, with no id, read ${unseen.playersOnline}: it does not see the tab copy B recorded`);
  for (const bad of ['?c=short', `?c=${'x'.repeat(200)}`, '?c=has%20space%2Fslash', `?c=${randomUUID()}&c=${randomUUID()}`, '?c=']) {
    const p = await poll('B', bad);
    assert(p.playersOnline === p0 + 2, `"${bad.slice(0, 24)}" was counted (playersOnline ${p.playersOnline})`);
  }
  for (const p of [first, other, second, unseen]) assert(p.liveGames === 0 && p.queue.pooled === 0, 'a home viewer moved liveGames or the pool');
  await sleep(PRESENCE_TTL_MS + 1500);
  const aged = await Promise.all(COPIES.map((c) => poll(c)));
  for (const p of aged) assert(p.playersOnline === p0, `after the expiry a copy still reads ${p.playersOnline}, expected ${p0}`);
  return `a tab counts on the poll that introduced it; once across both copies; two tabs read 2 from either copy; five malformed ids served and never counted; both gone ${PRESENCE_TTL_MS / 1000} s after their last poll`;
}

async function proveStream() {
  const [base] = await bothRead(idle, 'an idle stack before the stream');
  const p0 = base.playersOnline;
  const tab = randomUUID();
  const s = await follow('A', `${LIVENESS_STREAM_PATH}?c=${tab}`, 'none');
  try {
    assert(s.http === 200 && s.type.includes('text/event-stream'), `the stream answered ${s.http} ${s.type}`);
    await until(() => s.all(LIVENESS_EVENT).length > 0, 5000, 'the first pushed payload', 100);
    const first = s.last(LIVENESS_EVENT);
    assertShape(first, 'the first pushed payload');
    assert(first.playersOnline === p0 + 1, `the stream's first payload read ${first.playersOnline}, expected ${p0 + 1}`);
    await sleep(PRESENCE_TTL_MS + 1500);
    const held = await Promise.all(COPIES.map((c) => poll(c)));
    for (const p of held) assert(p.playersOnline === p0 + 1, `an open stream past the expiry reads ${p.playersOnline}, expected ${p0 + 1}`);
    const pushedBefore = s.all(LIVENESS_EVENT).length;
    const c = await queueUp('B', 'PUSHED');
    waiting.push(c);
    await until(() => s.last(LIVENESS_EVENT)?.queue.pooled === 1, SETTLE_MS, 'the join pushed down the open stream', 200);
    assert(s.all(LIVENESS_EVENT).length > pushedBefore, 'nothing was pushed');
    await leaveQueue(c);
    waiting.length = 0;
  } finally {
    s.close();
  }
  await sleep(PRESENCE_TTL_MS + 1500);
  const aged = await Promise.all(COPIES.map((c) => poll(c)));
  for (const p of aged) assert(p.playersOnline === p0, `after the stream closed a copy still reads ${p.playersOnline}, expected ${p0}`);
  return `the first event is the payload counting the tab; still counted ${PRESENCE_TTL_MS / 1000} s on with no request; a join pushed unasked; gone after the close`;
}

await run(
  'LIVENESS SMOKE',
  [
    ['1 idle', proveIdle],
    ['2 a queued captain', proveQueued],
    ['3 a lobby captain is online', proveLobby],
    ['4 a solo match', proveSolo],
    ['5 the cache', proveCache],
    ['6 the home screen counts, across copies', proveHomeViewers],
    ['7 the pushed stream', proveStream],
  ],
  async () => {
    await Promise.all(waiting.map(leaveQueue));
  },
);
