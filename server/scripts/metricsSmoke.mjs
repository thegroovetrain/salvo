// Metrics + results smoke (Story 0.3; on the Meta API since Story 13.3, AC 11 /
// AC 12): the operator's view of the whole stack, on the Compose TEST stack.
//
//   npm run stack:test
//   node server/scripts/metricsSmoke.mjs
//   npm run stack:test:down
//
//   1. `GET /metrics` WHILE IDLE, on both Meta API copies: 200, no-store, ONE
//      ENTRY PER LIVE GAME SERVER (the same servers the registry lists) and a
//      totals block that is the entries added up — counts and timings only:
//      the exact key set, so nothing else can ride in, and no address.
//      `/health` beside it is still exactly {ok, version, build}.
//   2. DURING A LIVE MATCH: two scripted captains are hosted on a NAMED game
//      server and board it; once it is active, both copies show that server
//      holding 1 match and 2 players with a tick that has been measured, the
//      other server holding none, and totals to match.
//   3. THE MATCH ENDS FOR REAL by the most deterministic route the win logic
//      allows: captain A leaves while active, which leaves B the only captain
//      afloat, so the match finishes with B the winner. No combat, no storm.
//      The game server logs exactly one `match.end` and one `match.record`.
//   4. THE RESULT IS TAKEN ONCE (AC 12): exactly ONE `match.result` line for
//      that match is logged across the two Meta API copies — counts only, no
//      callsign — and the server's entry in `/metrics` is back to no match.
import { CONFIG } from '@salvo/shared';
import { assert, board, get, installDevKey, logLines, phaseOf, post, run, sleep, until, within } from './stackLib.mjs';

installDevKey();

const COPIES = ['A', 'B'];
const META_SERVICES = ['meta-a', 'meta-b'];
const GAME_SERVICES = ['game-1', 'game-2'];
const SETTLE_MS = 12000;

const isCount = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const keys = (o) => Object.keys(o).sort().join();

function assertShape(body, where) {
  assert(body && keys(body) === 'servers,totals', `${where}: keys are ${body && Object.keys(body).join(', ')}`);
  assert(Array.isArray(body.servers), `${where}: servers is not a list`);
  for (const s of body.servers) {
    assert(keys(s) === 'build,capacity,id,matches,players,region,tick,version', `${where}: a server entry carries ${Object.keys(s).join(', ')}`);
    assert(isCount(s.capacity) && isCount(s.matches) && isCount(s.players), `${where}: ${s.id}'s counts are not counts`);
    assert(keys(s.tick) === 'max,p50,p95' && Object.values(s.tick).every(isCount), `${where}: ${s.id}'s tick is ${JSON.stringify(s.tick)}`);
  }
  const t = body.totals;
  assert(keys(t) === 'capacity,matches,players,servers,tick', `${where}: totals carries ${Object.keys(t).join(', ')}`);
  assert(keys(t.tick) === 'max,p95' && Object.values(t.tick).every(isCount), `${where}: the totals tick is ${JSON.stringify(t.tick)}`);
  const sum = (f) => body.servers.reduce((n, s) => n + s[f], 0);
  assert(t.servers === body.servers.length, `${where}: totals.servers is ${t.servers} for ${body.servers.length} entries`);
  for (const f of ['capacity', 'matches', 'players']) assert(t[f] === sum(f), `${where}: totals.${f} is ${t[f]}, the entries add up to ${sum(f)}`);
  assert(t.tick.max === Math.max(0, ...body.servers.map((s) => s.tick.max)), `${where}: totals.tick.max is not the worst server's`);
}

async function metrics(copy) {
  const res = await get(copy, '/metrics');
  const where = `GET /metrics on copy ${copy}`;
  assert(res.status === 200, `${where} answered ${res.status}`);
  assert(res.headers.get('cache-control') === 'no-store', `${where}: Cache-Control is "${res.headers.get('cache-control')}"`);
  assertShape(res.body, where);
  return res.body;
}

async function bothRead(ok, label) {
  let last = null;
  await until(async () => {
    last = await Promise.all(COPIES.map(metrics));
    return last.every(ok);
  }, SETTLE_MS, label, 500).catch((err) => {
    throw new Error(`${err.message} — last read ${JSON.stringify(last?.map((m) => m.totals))}`);
  });
  return last;
}

let servers = [];

async function proveIdle() {
  const registry = (await get('A', '/dev/servers')).body.servers;
  assert(registry.length === 2, `the registry lists ${registry.length} game servers, expected this stack's 2`);
  const [a, b] = await bothRead((m) => m.servers.length === 2 && m.totals.matches === 0 && m.totals.players === 0, 'an idle stack with both game servers listed');
  for (const m of [a, b]) {
    assert(m.servers.map((s) => s.id).sort().join() === registry.map((s) => s.id).sort().join(), 'the entries are not the registry’s servers');
    const text = JSON.stringify(m);
    for (const s of registry) assert(!text.includes(s.address), `the metrics carry a game server's address (${s.address})`);
  }
  servers = registry;
  for (const copy of COPIES) {
    const health = await get(copy, '/health');
    assert(health.status === 200 && keys(health.body) === 'build,ok,version' && health.body.ok === true, `copy ${copy}: /health is ${JSON.stringify(health.body)}`);
  }
  return `both copies: one entry per live game server (${a.servers.length}), totals = the entries added up (capacity ${a.totals.capacity}, 0 matches, 0 players); the exact key set, no address; /health still {ok, version, build}`;
}

const captains = [];
let hosted = null;

async function proveLive() {
  const target = servers[0];
  const res = await post('B', '/dev/host', { captains: 2, mode: 'standard', server: target.id });
  assert(res.status === 200 && res.body?.ok, `host on ${target.id} via copy B failed: ${res.status} ${JSON.stringify(res.body)}`);
  hosted = res.body;
  for (const [i, seat] of hosted.seats.entries()) captains.push(await board(seat, `captain ${i + 1}`));
  await until(() => captains.every((c) => phaseOf(c) === 'active'), CONFIG.match.countdown + 40000, 'the match going active');
  const mine = (m) => m.servers.find((s) => s.id === target.id);
  const read = await bothRead((m) => mine(m)?.matches === 1 && mine(m)?.players === 2 && mine(m).tick.max > 0, `${target.id} holding 1 match and 2 players`);
  for (const m of read) {
    const other = m.servers.find((s) => s.id !== target.id);
    assert(other.matches === 0 && other.players === 0, `the other server reads ${other.matches} matches / ${other.players} players`);
    assert(m.totals.matches === 1 && m.totals.players === 2, `totals read ${m.totals.matches} matches / ${m.totals.players} players`);
    assert(mine(m).tick.p50 > 0 && mine(m).tick.p95 >= mine(m).tick.p50 && mine(m).tick.max >= mine(m).tick.p95, `the tick is ${JSON.stringify(mine(m).tick)}`);
  }
  const t = mine(read[0]).tick;
  return `both copies: ${target.id} holds 1 match, 2 players, tick p50 ${t.p50} / p95 ${t.p95} / max ${t.max} ms; the other server holds none; totals 1 match, 2 players`;
}

let before = { result: [], end: [], record: [] };
let matchId = null;

const idsOf = async (services, event) => (await logLines(services, event)).map((l) => l.matchId);

async function proveEnd() {
  before = {
    result: await idsOf(META_SERVICES, 'match.result'),
    end: await idsOf(GAME_SERVICES, 'match.end'),
    record: await idsOf(GAME_SERVICES, 'match.record'),
  };
  const [a, b] = captains;
  await within(a.room.leave(true), 5000, 'captain 1 leaving');
  await until(() => b.results !== null, 20000, 'the results reaching the captain still afloat');
  assert(b.results.winnerId === b.room.sessionId, `the winner is "${b.results.winnerId}", not the captain still afloat`);
  await sleep(1500);
  const ends = (await logLines(GAME_SERVICES, 'match.end')).filter((l) => !before.end.includes(l.matchId));
  assert(ends.length === 1, `expected ONE new match.end line on the game servers, found ${ends.length}`);
  matchId = ends[0].matchId;
  const records = (await idsOf(GAME_SERVICES, 'match.record')).filter((id) => id === matchId);
  assert(records.length === 1, `expected ONE match.record line for ${matchId}, found ${records.length}`);
  return `captain 1 left, captain 2 won; the game server logged one match.end (roster ${ends[0].rosterSize}, ${ends[0].durationS}s) and one match.record`;
}

async function proveResultOnce() {
  await until(async () => (await idsOf(META_SERVICES, 'match.result')).includes(matchId), 20000, 'the match.result line on a Meta API copy', 1000);
  // Give the other copy every chance to log the same match again.
  await sleep(3000);
  const perCopy = await Promise.all(META_SERVICES.map(async (s) => (await logLines([s], 'match.result')).filter((l) => l.matchId === matchId)));
  const lines = perCopy.flat();
  assert(lines.length === 1, `expected ONE match.result line for the match across both copies, found ${lines.length}`);
  const [line] = lines;
  assert(keys(line) === 'durationS,matchId,mode,participants,serverId', `the line carries more than counts: ${Object.keys(line).join(', ')}`);
  assert(line.participants === 2 && line.serverId === hosted.serverId, `the line reads ${JSON.stringify(line)}`);
  for (const row of captains[1].results.rows) assert(!JSON.stringify(line).includes(row.name), 'the line names a captain');
  const others = (await idsOf(META_SERVICES, 'match.result')).filter((id) => !before.result.includes(id) && id !== matchId);
  assert(others.length === 0, `${others.length} other match.result lines appeared`);
  await within(captains[1].room.leave(true), 5000, 'captain 2 leaving');
  await bothRead((m) => m.totals.matches === 0 && m.totals.players === 0, 'the server back to no match');
  const taker = META_SERVICES[perCopy.findIndex((l) => l.length === 1)];
  return `exactly one match.result line across both copies (taken by ${taker}): mode ${line.mode}, ${line.participants} participants, ${line.durationS}s — counts only; /metrics back to 0 matches, 0 players`;
}

await run('METRICS SMOKE', [
  ['1 /metrics while idle', proveIdle],
  ['2 /metrics during a live match', proveLive],
  ['3 the match ends', proveEnd],
  ['4 the result is taken once', proveResultOnce],
]);
