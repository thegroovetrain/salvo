// SOLO VS AI smoke (Story 6.5; through the Meta API since Story 13.3): the
// queue-free door, over real sockets, on the Compose TEST stack — two Meta API
// copies, two game servers, Redis between them.
//
//   npm run stack:test
//   node server/scripts/soloSmoke.mjs
//   npm run stack:test:down
//
// PHASE A — THE DOOR A REAL PLAYER USES: `POST /queue/join` (kind vsai) on the Meta API
// answers a ticket, the seat is pushed down that ticket's stream (epic-13
// amendment 15), then a socket straight to the game server the seat names.
//   A1. THE VERSION GATE RUNS FIRST, on both copies: a stale `pv` is refused
//       as a version refusal, and a body that is not a request at all is
//       refused too. Neither creates a match.
//   A2. solo is admitted, and the room comes up with a FULL ROSTER:
//       CONFIG.map.playerCap rows (the captain + playerCap-1 AI captains),
//       every one carrying a real callsign, never a duplicate. The countdown
//       ARMS WITH ONE HUMAN and the match reaches `active` with every hull
//       afloat, frames arriving, the storm timeline anchored and the first
//       SUPPLY DROP set charted on the public schema (a set is charted at
//       each ring cycle's start, cycle 0 = activation).
//   A3. EVERY SOLO IS ITS OWN MATCH: a second captain asking the OTHER copy
//       while the first is still afloat gets a different arena.
//
// PHASE B — THE HONEST END OF ONE. A solo match is a full battle royale and
// its real end is a 16-minute storm, so this half shrinks the clocks through
// a game server's DEV DOOR (HC_DEV_OPTIONS=1 on the test stack's game servers;
// nothing about the solo path itself is dev-gated — only the storm clock is).
//   B1. RESULTS BROADCAST, with a dense 1..playerCap placement partition over
//       captain AND AI rows, and a winner that may legitimately be either.
//   B2. THE RESULT REACHES THE META API ONCE: the game server hands the
//       MatchRecord over the link, and exactly ONE `match.result` line for it
//       is logged across the two copies — counts only.
import { Client } from '@colyseus/sdk';
import { CONFIG, MSG, PROTOCOL_VERSION } from '@salvo/shared';
import {
  GAME, assert, board, installDevKey, joinOptions, logLines, phaseOf, post, rosterOf, run, sayLoaded, sleep, soloSeat, until, within,
} from './stackLib.mjs';

installDevKey();

const CAP = CONFIG.map.playerCap;
const BOTS = CAP - 1;

// A whole battle royale in ~a minute: 4 beats per group, 3 geometric groups
// plus the sudden-death collapse = 16 beats. suddenDeath MUST be set
// explicitly — omitting it forks the group COUNT, not just the magnitudes.
const ZONE_OVERRIDE = { beatMs: 1000, ringSteps: [1 / 3, 2 / 3], offsetCap: 0, terminalSightFactor: 0.05, suddenDeath: true };
const MATCH_OVERRIDE = { countdownMs: 500, resultsMs: 2000 };

// --- PHASE A -----------------------------------------------------------------------

async function proveVersionGate() {
  for (const copy of ['A', 'B']) {
    const stale = await post(copy, '/queue/join', { ...joinOptions('STALE'), kind: 'vsai', pv: PROTOCOL_VERSION + 1 });
    assert(stale.status >= 400 && stale.status < 500, `copy ${copy}: a stale client was answered ${stale.status}`);
    assert(stale.body?.kind === 'version', `copy ${copy}: a stale client's refusal is kind "${stale.body?.kind}", not a version refusal`);
    assert(typeof stale.body.error === 'string' && stale.body.error.length > 0, `copy ${copy}: the version refusal carries no words`);
    assert(stale.body.seat === undefined && stale.body.ticket === undefined, `copy ${copy}: a stale client was given a ticket`);
    const junk = await post(copy, '/queue/join', ['not', 'a', 'request']);
    assert(junk.status >= 400 && junk.status < 500 && junk.body?.ticket === undefined, `copy ${copy}: a non-request was answered ${junk.status}`);
  }
  return 'a stale pv is a version refusal and a non-request is refused, on both copies; neither is given a ticket';
}

async function soloVia(copy, name) {
  return await board(await soloSeat(copy, name, { cls: 'yamato' }), name);
}

function proveFullRoster(ctx) {
  const rows = rosterOf(ctx);
  assert(rows.length === CAP, `roster has ${rows.length} rows, expected ${CAP} (1 captain + ${BOTS} AI captains)`);
  const botRows = rows.filter((r) => r.id.startsWith('bot-'));
  assert(botRows.length === BOTS, `expected ${BOTS} AI rows, got ${botRows.length}`);
  assert(rows.some((r) => r.id === ctx.room.sessionId), 'the human captain has no roster row');
  for (const r of rows) assert(r.name.length > 0, `roster row ${r.id} has an EMPTY callsign`);
  const names = new Set(rows.map((r) => r.name.toUpperCase()));
  assert(names.size === CAP, `callsigns collide: ${names.size} distinct across ${CAP} hulls`);
  const afloat = rows.filter((r) => r.alive).length;
  assert(afloat === CAP, `${afloat} AFLOAT, expected ${CAP}`);
  return `${CAP} rows (${BOTS} AI captains), ${names.size} distinct callsigns, ${CAP} afloat`;
}

let first = null;

async function proveSoloDoor() {
  const a = await soloVia('A', 'ERIC');
  first = a;
  // The countdown must arm with ONE human aboard — nobody else is coming.
  await until(() => phaseOf(a) === 'countdown' || phaseOf(a) === 'active', 15000, 'the countdown arming without a second captain');
  await until(() => a.room.state.players.size === CAP, 10000, 'the full roster');
  const roster = proveFullRoster(a);
  await until(() => phaseOf(a) === 'active', CONFIG.match.countdown + 30000, 'activation');
  let supply = 0;
  await until(() => {
    supply = Math.max(supply, a.room.state.supplyCount ?? 0);
    return a.frames > 0 && supply > 0;
  }, 15000, 'frames and the first charted supply drops');
  assert(a.room.state.zoneState !== 'idle', 'the storm timeline is not anchored at activation');
  return `seat on ${a.seat.publicAddress}; the countdown armed with ONE captain; roster ${roster}; active with zone=${a.room.state.zoneState}, ${a.frames} frames, ${supply} supply drops charted`;
}

async function proveOwnMatchEach() {
  const b = await soloVia('B', 'ADA');
  assert(first.leftCode === null, 'the first captain was put off their match');
  const same = b.seat.publicAddress === first.seat.publicAddress && b.seat.roomId === first.seat.roomId;
  assert(!same, 'a second solo was seated in the FIRST captain’s arena');
  await until(() => b.room.state.players.size === CAP, 10000, 'the second arena’s full roster');
  const humans = rosterOf(b).filter((r) => !r.id.startsWith('bot-'));
  assert(humans.length === 1, `the second arena holds ${humans.length} humans, expected 1`);
  await within(Promise.all([first.room.leave(true), b.room.leave(true)]), 5000, 'leaving both matches');
  return `a second solo through copy B got its own arena (${b.seat.publicAddress}/${b.seat.roomId} beside ${first.seat.publicAddress}/${first.seat.roomId}), one human in each`;
}

// --- PHASE B -----------------------------------------------------------------------

function proveResults(ctx) {
  const res = ctx.results;
  const ids = res.rows.map((r) => r.id);
  assert(res.rows.length === CAP, `results carried ${res.rows.length} rows, expected ${CAP}`);
  const botRows = res.rows.filter((r) => r.id.startsWith('bot-'));
  assert(botRows.length === BOTS, `results carried ${botRows.length} AI rows, expected ${BOTS}`);
  assert(ids.includes(ctx.room.sessionId), 'the human captain has no results row');
  for (const r of res.rows) assert(r.name.length > 0, `results row ${r.id} has an EMPTY callsign`);
  const places = res.rows.map((r) => r.placement).sort((x, y) => x - y);
  assert(places.every((p, i) => p === i + 1), `placements are not the dense range 1..${CAP}: ${places.join(',')}`);
  // An AI captain may legitimately win, and a same-tick wipe is the draw.
  assert(res.winnerId === '' || ids.includes(res.winnerId), `winnerId=${res.winnerId} is neither a participant nor the draw`);
  const winner = res.rows.find((r) => r.id === res.winnerId);
  return `${CAP} rows, dense 1..${CAP}, winner=${winner ? (winner.id.startsWith('bot-') ? 'an AI captain' : 'the human') : 'a draw'}`;
}

const META_SERVICES = ['meta-a', 'meta-b'];
let before = [];
let ended = null;

async function proveResultsBroadcast() {
  before = (await logLines(META_SERVICES, 'match.result')).map((l) => l.matchId);
  const room = await within(
    new Client(`ws://${GAME[0]}`).create('arena', { ...joinOptions('ERIC'), solo: true, matchOverride: MATCH_OVERRIDE, zoneOverride: ZONE_OVERRIDE }),
    15000,
    `the dev door on ${GAME[0]}`,
  );
  const ctx = { room, results: null, leftCode: null };
  sayLoaded(room); // a solo room is a formed one-captain cohort
  room.onMessage(MSG.results, (m) => (ctx.results = m));
  room.onMessage('*', () => undefined);
  room.onLeave((code) => (ctx.leftCode = code));
  await until(() => phaseOf(ctx) === 'active', 20000, 'activation (fast countdown)');
  // The ocean closes on its own clock; the field goes down; the last hull
  // afloat takes it. stormDps is never overridable, so this budget is hull HP
  // over the storm's damage plus every sinking window.
  await until(() => ctx.results !== null, 240000, 'the results broadcast', 100);
  const results = proveResults(ctx);
  await until(() => ctx.leftCode !== null, MATCH_OVERRIDE.resultsMs + 15000, 'the room closing after results');
  ended = ctx;
  return `results: ${results}; the room then let the captain go (code ${ctx.leftCode})`;
}

async function proveResultTakenOnce() {
  const fresh = await until(async () => {
    const lines = (await logLines(META_SERVICES, 'match.result')).filter((l) => !before.includes(l.matchId));
    return lines.length > 0 ? lines : null;
  }, 20000, 'a match.result line on a Meta API copy', 1000);
  // Give a second copy every chance to log the same match again.
  await sleep(3000);
  const lines = (await logLines(META_SERVICES, 'match.result')).filter((l) => !before.includes(l.matchId));
  assert(lines.length === 1, `expected ONE new match.result line across both copies, found ${lines.length} (first seen: ${fresh.length})`);
  const [line] = lines;
  assert(line.participants === CAP, `the line counts ${line.participants} participants, expected ${CAP}`);
  assert(Object.keys(line).sort().join() === 'durationS,matchId,mode,participants,serverId', `the line carries more than counts: ${Object.keys(line).join(', ')}`);
  const names = ended.results.rows.map((r) => r.name);
  assert(!names.some((n) => JSON.stringify(line).includes(n)), 'the line names a captain');
  return `one match.result line across both copies: mode ${line.mode}, ${line.participants} participants, ${line.durationS}s — counts only`;
}

await run('SOLO SMOKE', [
  ['A1 the version gate runs first', proveVersionGate],
  ['A2 the solo door, through the Meta API', proveSoloDoor],
  ['A3 every solo is its own match', proveOwnMatchEach],
  ['B1 a solo match runs to its results', proveResultsBroadcast],
  ['B2 its result reaches the Meta API once', proveResultTakenOnce],
]);
