// NO-GAME-SERVER smoke (Story 13.3; rewritten by epic-13 amendment 15): what
// the captains see, and what is left behind, when a match is READY and there
// is no game server to take it — against real Redis, on the Compose TEST
// stack, with BOTH game servers stopped the way an operator would stop them
// (`docker compose stop`), then started again.
//
// A READY MATCH WAITS FOR ROOM. It is not a failure: nobody is pushed `failed`,
// every stream stays open, and the match is seated when a game server can take
// it. (A REAL failure — a game server that answers and says it could not make
// the match, or does not answer in time — still fails with the existing words;
// that is proven in the Meta API's unit tests, where a server can be made to
// answer so.)
//
//   npm run stack:test
//   node server/scripts/failureSmoke.mjs     # stops and restarts game-1 and game-2
//   npm run stack:test:down
//
//   1. THE SERVERS GO AWAY: both are stopped; within their announcements' life
//      both Meta API copies list none. `/liveness` still answers.
//   2. SOLO WAITS: `POST /queue/join` (kind vsai) still answers a ticket on both copies; the
//      stream stays open and reads WAITING_FOR_SERVER (a solo is shown no
//      count; amendment 39).
//   3. A STARTED LOBBY WAITS: a host (copy A) and a guest (copy B) ready up; at
//      the countdown's end the lobby is `started` on both streams, nobody is
//      seated, nobody is failed.
//   4. A QUEUE COHORT WAITS: two captains, one through each copy, wait out the
//      hold; each stream reads SEARCHING → FINALIZING_LOBBY → MATCH_FOUND →
//      WAITING_FOR_SERVER, and stays open.
//   5. STILL WAITING: well past the time a host request is given up on, every
//      stream is open, none carries `failed` or a seat, and both copies read
//      the same matches in line.
//   6. WAITING CAPTAINS LEAVE (a leave is never refused, amendment 39 i–k):
//      SECOND leaves the queue cohort waiting for a server — answered `left`,
//      told `gone`, their stream ends; FIRST is told SEARCHING again (back to
//      matchmaking, join time kept) and forms again, back to
//      WAITING_FOR_SERVER. A waiting solo leaves too; their stream ends with
//      `gone`. The line is one shorter.
//   7. THE SERVERS COME BACK: both are started; both copies list them again.
//   8. EVERYONE STILL WAITING IS SEATED: the solo, both lobby members (one
//      arena) and FIRST (the re-formed cohort) are each pushed one seat and
//      board it; the captains who left are not. The solo's stream read
//      WAITING_FOR_SERVER → ALLOCATING_SERVER → seat, FIRST's SEARCHING →
//      FINALIZING_LOBBY → MATCH_FOUND → WAITING_FOR_SERVER → SEARCHING →
//      (FINALIZING_LOBBY) → MATCH_FOUND → WAITING_FOR_SERVER →
//      ALLOCATING_SERVER → seat. Nothing is left in the line, the pool or
//      aboard a lobby.
//
// A leave during ALLOCATING_SERVER (39 k: the leaver gets no seat, the match
// goes ahead) is not driven here: the window is one host request long and
// this stack cannot hold it open; the Meta API's unit tests prove it.
//   9. NO GHOST: a pooled captain whose stream requests are all abandoned
//      mid-connect is dropped at the presence grace — no copy keeps vouching
//      for a connection that is gone.
import { LINK_TIMING, LOBBY_EVENT, QUEUE_EVENT } from '@salvo/shared';
import { askStream, assert, board, compose, follow, get, installDevKey, joinOptions, post, run, sleep, soloTicket, until } from './stackLib.mjs';
import { assertTrail, stateTrail } from './siteLib.mjs';

installDevKey();

const COPIES = ['A', 'B'];
const OTHER = { A: 'B', B: 'A' };
const GAME_SERVICES = ['game-1', 'game-2'];
/** The queue's hold on this stack is 15 s and a lobby counts down 10 s.
 *  Generous bounds, not the figures. */
const READY_WAIT_MS = 45000;
const SEAT_WAIT_MS = 45000;
/** How long everyone is left waiting with no game server: comfortably past the
 *  time a host request would have been given up on, had one been sent. */
const HOLD_MS = LINK_TIMING.hostTimeoutMs * 2 + 2000;

let stopped = false;

async function registrySize(copy) {
  const res = await get(copy, '/dev/servers');
  assert(res.status === 200, `GET /dev/servers on copy ${copy} answered ${res.status} — is the test stack up with HC_DEV_OPTIONS=1?`);
  return res.body.servers.length;
}

const pooled = async (copy) => (await get(copy, '/dev/queue')).body.pooled;
const aboardLobbies = async (copy) => (await get(copy, '/dev/lobbies')).body.aboard;
const inLine = async (copy) => (await get(copy, '/dev/line')).body.held;

async function lineReads(n, label) {
  await until(async () => (await Promise.all(COPIES.map(inLine))).every((held) => held === n), 10000, `${label}: both copies reading ${n} in line`, 250);
}

async function nothingStranded(label) {
  await until(async () => {
    const reads = await Promise.all(COPIES.flatMap((c) => [pooled(c), aboardLobbies(c), inLine(c)]));
    return reads.every((n) => n === 0);
  }, 30000, `${label}: the pool, the lobbies and the line reading empty on both copies`, 500);
}

async function stepStop() {
  assert((await registrySize('A')) === 2 && (await registrySize('B')) === 2, 'the stack does not start with both game servers announced');
  await nothingStranded('before the test');
  stopped = true;
  await compose(['stop', ...GAME_SERVICES]);
  await until(async () => (await registrySize('A')) === 0 && (await registrySize('B')) === 0, 20000, 'both copies listing no game server', 500);
  for (const copy of COPIES) {
    const live = await get(copy, '/liveness');
    assert(live.status === 200 && live.body.liveGames === 0, `copy ${copy}: /liveness answered ${live.status} with no game server`);
  }
  return 'both game servers stopped; both copies list none; /liveness still answers (0 games)';
}

// --- who is waiting -----------------------------------------------------------------

const solos = [];
const lobby = [];
const queued = [];
let canceller = null;
/** SECOND, once it has left the cohort (step 6). */
let leaver = null;

/** A captain whose ready match waits for room (amendment 39). */
const waitingForRoom = (c) => c.stream.last(QUEUE_EVENT.state)?.state === 'WAITING_FOR_SERVER';
const trailOf = (c) => stateTrail(c.stream.events);
/** A solo / a padded queue cohort, from the ticket to the seat, with no game
 *  server: an ask may be told before the line learns there is no room. */
const SOLO_WAITED = ['ALLOCATING_SERVER?', 'WAITING_FOR_SERVER', 'ALLOCATING_SERVER', 'seat'];
const QUEUE_WAITED = ['SEARCHING', 'FINALIZING_LOBBY', 'MATCH_FOUND', 'ALLOCATING_SERVER?', 'WAITING_FOR_SERVER', 'ALLOCATING_SERVER', 'seat'];
/** FIRST, whose cohort partner left while it waited (step 6): back to
 *  SEARCHING, formed again (its join time kept, the hold long past — the
 *  padding may be told or not), waiting again, then seated. */
const QUEUE_REGROUPED = [
  'SEARCHING', 'FINALIZING_LOBBY', 'MATCH_FOUND', 'ALLOCATING_SERVER?', 'WAITING_FOR_SERVER',
  'SEARCHING', 'FINALIZING_LOBBY?', 'MATCH_FOUND', 'ALLOCATING_SERVER?', 'WAITING_FOR_SERVER', 'ALLOCATING_SERVER', 'seat',
];
const lobbyPhase = (m) => m.stream.last(LOBBY_EVENT.state)?.phase ?? null;

async function stepSoloWaits() {
  for (const copy of COPIES) solos.push(await soloTicket(copy, `SOLO-${copy}`));
  await lineReads(2, 'two solos');
  await until(() => solos.every(waitingForRoom), 5000, 'both solos told WAITING_FOR_SERVER');
  await sleep(2000);
  for (const s of solos) {
    assert(!s.stream.ended, `${s.name}'s stream ended`);
    assertTrail(trailOf(s), SOLO_WAITED.slice(0, 2), `the waiting ${s.name}`);
  }
  const told = trailOf(solos[0]).join(' → ');
  canceller = solos.pop();
  return `POST /queue/join (kind vsai) answered a ticket on both copies with no game server; both streams stay open and read [${told}] (no count); both copies read 2 in line`;
}

async function enterLobby(copy, name, code) {
  const res = await post(copy, code === undefined ? '/lobby/create' : '/lobby/join', { ...joinOptions(name), ...(code === undefined ? {} : { code }) });
  assert(res.status === 200 && typeof res.body?.ticket === 'string', `${name} could not board a lobby via ${copy}: ${res.status} ${JSON.stringify(res.body)}`);
  const stream = await follow(OTHER[copy], '/lobby/stream', res.body.ticket);
  assert(stream.http === 200, `${name}'s lobby stream answered ${stream.http}`);
  return { name, ticket: res.body.ticket, via: copy, stream };
}

const act = async (m, path, extra = {}) => (await post(m.via, path, { ticket: m.ticket, ...extra })).body?.applied === true;

async function stepLobbyWaits() {
  const h = await enterLobby('A', 'HOST');
  const code = (await until(() => h.stream.last(LOBBY_EVENT.state), 5000, 'the host’s first state')).code;
  const g = await enterLobby('B', 'GUEST', code);
  lobby.push(h, g);
  assert(await act(h, '/lobby/ready', { ready: true }), 'the host’s ready was not applied');
  assert(await act(g, '/lobby/ready', { ready: true }), 'the guest’s ready was not applied');
  await until(() => h.stream.last(LOBBY_EVENT.state)?.countdownEndT > 0, 5000, 'the countdown arming');
  await until(() => lobby.every((m) => lobbyPhase(m) === 'started'), READY_WAIT_MS, 'both members being told the lobby started', 200);
  await lineReads(3, 'two solos and a lobby');
  return 'host (A) and guest (B) readied; at the countdown’s end both streams read phase "started" — the lobby is in line behind the solos';
}

async function enterQueue(copy, name) {
  const res = await post(copy, '/queue/join', { ...joinOptions(name), kind: 'casual' });
  assert(res.status === 200 && typeof res.body?.ticket === 'string', `${name} could not join the queue via ${copy}: ${res.status} ${JSON.stringify(res.body)}`);
  const stream = await follow(OTHER[copy], '/queue/stream', res.body.ticket);
  assert(stream.http === 200, `${name}'s queue stream answered ${stream.http}`);
  return { name, ticket: res.body.ticket, via: copy, stream };
}

async function stepQueueWaits() {
  queued.push(await enterQueue('A', 'FIRST'), await enterQueue('B', 'SECOND'));
  await until(() => queued.every((c) => c.stream.last(QUEUE_EVENT.state)?.humanCount === 2), 5000, 'both queued captains told SEARCHING 2');
  await until(() => queued.every(waitingForRoom), READY_WAIT_MS, 'the cohort told WAITING_FOR_SERVER at the hold’s end', 200);
  for (const c of queued) assertTrail(trailOf(c), QUEUE_WAITED.slice(0, 5), `the queued ${c.name}`);
  assert((await pooled('A')) === 0 && (await pooled('B')) === 0, 'the cohort is still pooled after it was taken');
  await lineReads(4, 'two solos, a lobby and a queue cohort');
  return `two captains (one through each copy) read [${trailOf(queued[0]).join(' → ')}] at the hold’s end; the pool reads 0 and both copies read 4 in line`;
}

function assertStillWaiting(label) {
  for (const c of [...solos, canceller, ...queued].filter(Boolean)) {
    assert(c.stream.all(QUEUE_EVENT.failed).length === 0, `${label}: ${c.name} was pushed "failed" — a match with nowhere to go must wait`);
    assert(c.stream.all(QUEUE_EVENT.seat).length === 0, `${label}: ${c.name} was pushed a seat with no game server running`);
    assert(!c.stream.ended, `${label}: ${c.name}'s stream ended`);
  }
  for (const m of lobby) {
    assert(m.stream.all(LOBBY_EVENT.failed).length === 0, `${label}: ${m.name} was pushed "failed" — a started lobby with nowhere to go must wait`);
    assert(m.stream.all(LOBBY_EVENT.seat).length === 0, `${label}: ${m.name} was pushed a seat with no game server running`);
    assert(!m.stream.ended && lobbyPhase(m) === 'started', `${label}: ${m.name}'s lobby is no longer waiting`);
  }
}

async function stepStillWaiting() {
  await sleep(HOLD_MS);
  assertStillWaiting(`${HOLD_MS}ms on`);
  await lineReads(4, 'after the wait');
  return `${HOLD_MS}ms on (a host request is given up on after ${LINK_TIMING.hostTimeoutMs}ms): every stream open, no "failed", no seat; both copies still read 4 in line`;
}

/** Whether `c` was told SEARCHING after it was told WAITING_FOR_SERVER. */
const searchingAgain = (c) => {
  const trail = trailOf(c);
  return trail.indexOf('SEARCHING', trail.indexOf('WAITING_FOR_SERVER') + 1) > 0;
};

async function stepCancel() {
  // A captain of the cohort waiting for a server leaves (39 i/k: no server is
  // building it yet): out, told `gone`; the other goes back to matchmaking.
  const [first, second] = queued;
  const out = await post(OTHER[second.via], '/queue/leave', { ticket: second.ticket });
  assert(out.status === 200 && out.body?.left === true, `a leave from a cohort waiting for a server answered ${out.status} ${JSON.stringify(out.body)}`);
  await until(() => second.stream.ended, 5000, `${second.name}'s stream ending`);
  assert(second.stream.all(QUEUE_EVENT.gone).length === 1 && second.stream.all(QUEUE_EVENT.seat).length === 0, `${second.name} was not simply told \`gone\`: [${trailOf(second).join(' → ')}]`);
  leaver = queued.pop();
  await until(() => searchingAgain(first), 10000, `${first.name} told SEARCHING again`, 100);
  assert(!first.stream.ended && first.stream.all(QUEUE_EVENT.gone).length === 0, `${first.name} was taken out with the leaver`);
  await until(() => waitingForRoom(first), READY_WAIT_MS, `${first.name}'s cohort formed again and waiting for a server`, 200);
  assertTrail(trailOf(first), QUEUE_REGROUPED.slice(0, 10), `${first.name}, left behind`);
  const regrouped = trailOf(first).join(' → ');
  await lineReads(4, 'the cohort back in line');
  const left = await post(OTHER[canceller.via], '/queue/leave', { ticket: canceller.ticket });
  assert(left.status === 200 && left.body?.left === true, `the waiting solo's cancel answered ${left.status} ${JSON.stringify(left.body)}`);
  await until(() => canceller.stream.ended, 5000, 'the cancelled solo’s stream ending');
  assert(canceller.stream.all(QUEUE_EVENT.gone).length === 1, 'the cancelled solo was not told `gone`');
  await lineReads(3, 'after the cancel');
  return `${leaver.name} left the cohort waiting for a server: answered left, told \`gone\`, its stream ended; ${first.name} went back to SEARCHING and formed again [${regrouped}]; a waiting solo cancelled through the other copy: left, told \`gone\`, its stream ended; both copies read 3 in line`;
}

async function stepStart() {
  await compose(['start', ...GAME_SERVICES]);
  await until(async () => (await registrySize('A')) === 2 && (await registrySize('B')) === 2, 60000, 'both copies listing both game servers again', 500);
  stopped = false;
  return 'both game servers started; both copies list them again';
}

const arenaOf = (seat) => `${seat.publicAddress}/${seat.roomId}`;

async function stepSeated() {
  const [solo] = solos;
  const soloSeat = (await until(() => solo.stream.last(QUEUE_EVENT.seat), SEAT_WAIT_MS, 'the waiting solo being seated', 200)).seat;
  const lobbySeats = await until(() => (lobby.every((m) => m.stream.last(LOBBY_EVENT.seat)) ? lobby.map((m) => m.stream.last(LOBBY_EVENT.seat).seat) : null), SEAT_WAIT_MS, 'both lobby members being seated', 200);
  const [first] = queued;
  const firstSeat = (await until(() => first.stream.last(QUEUE_EVENT.seat), SEAT_WAIT_MS, `${first.name} (the re-formed cohort) being seated`, 200)).seat;
  assert(arenaOf(lobbySeats[0]) === arenaOf(lobbySeats[1]), 'the lobby’s two members were seated in different arenas');
  assert(new Set([arenaOf(soloSeat), arenaOf(lobbySeats[0]), arenaOf(firstSeat)]).size === 3, 'two of the three waiting matches share an arena');
  for (const c of [solo, ...queued]) {
    assert(c.stream.all(QUEUE_EVENT.seat).length === 1 && c.stream.all(QUEUE_EVENT.failed).length === 0, `${c.name} was pushed ${c.stream.all(QUEUE_EVENT.seat).length} seats / ${c.stream.all(QUEUE_EVENT.failed).length} failures`);
  }
  for (const m of lobby) {
    assert(m.stream.all(LOBBY_EVENT.seat).length === 1 && m.stream.all(LOBBY_EVENT.failed).length === 0, `${m.name} was pushed ${m.stream.all(LOBBY_EVENT.seat).length} seats / ${m.stream.all(LOBBY_EVENT.failed).length} failures`);
  }
  for (const c of [canceller, leaver]) assert(c.stream.all(QUEUE_EVENT.seat).length === 0, `${c.name}, who left, was seated`);
  assertTrail(trailOf(solo), SOLO_WAITED, 'the solo');
  assertTrail(trailOf(first), QUEUE_REGROUPED, `the queued ${first.name}`);
  const aboard = [];
  for (const [seat, name] of [[soloSeat, 'the solo'], [lobbySeats[0], 'the host'], [lobbySeats[1], 'the guest'], [firstSeat, first.name]]) aboard.push(await board(seat, name));
  await Promise.all(aboard.map((a) => a.room.leave(true)));
  await nothingStranded('after the recovery');
  return `the solo (${soloSeat.publicAddress}), the lobby's two members (one arena on ${lobbySeats[0].publicAddress}) and ${first.name}, left behind by ${leaver.name} (${firstSeat.publicAddress}), were each pushed ONE seat, no failure, and boarded; the captains who left were not seated; the solo read [${trailOf(solo).join(' → ')}], ${first.name} [${trailOf(first).join(' → ')}]; the line, the pool and the lobbies read empty on both copies`;
}

/** The queue's hold on this stack (compose.test.yml HC_QUEUE_BOT_FILL), and
 *  the presence grace (meta/src/queueService.ts presenceGraceMs), restated: a
 *  .mjs smoke cannot import the Meta API's TypeScript. A dropped captain
 *  leaves the pool before the hold; a ghost stays pooled until it. */
const QUEUE_HOLD_MS = 15_000;
const PRESENCE_GRACE_MS = 10_000;

async function stepNoGhost() {
  const res = await post('A', '/queue/join', { ...joinOptions('GHOST'), kind: 'casual' });
  const joinedAt = Date.now();
  assert(res.status === 200 && typeof res.body?.ticket === 'string', `the queue join answered ${res.status}`);
  const { ticket } = res.body;
  // A browser that leaves while its stream is being opened, again and again,
  // at every moment of the request — some land between the route's read of
  // the ticket and the stream opening.
  for (let i = 0; i < 40; i++) {
    const ctrl = new AbortController();
    const asked = askStream('B', '/queue/stream', ticket, { signal: ctrl.signal }).catch(() => null);
    setTimeout(() => ctrl.abort(), i % 20);
    const answered = await asked;
    await answered?.body?.cancel().catch(() => undefined);
    ctrl.abort();
  }
  const lastTry = Date.now();
  assert(lastTry - joinedAt + PRESENCE_GRACE_MS < QUEUE_HOLD_MS - 1500, `the abandoned requests took ${lastTry - joinedAt}ms — too long to tell a drop from the hold`);
  // With no stream open the captain is dropped at the grace's end — BEFORE
  // the queue's hold (a ghost would sit pooled until the hold took it). Read
  // through /dev/queue: asking for the ticket's stream would vouch for it.
  await until(async () => (await Promise.all(COPIES.map(pooled))).every((n) => n === 0), QUEUE_HOLD_MS - (Date.now() - joinedAt) - 500, 'the captain whose every stream was abandoned leaving the pool before the hold', 250);
  const droppedIn = Date.now() - lastTry;
  const back = await askStream('A', '/queue/stream', ticket, { signal: AbortSignal.timeout(5000) });
  await back.body?.cancel().catch(() => undefined);
  assert(back.status === 404, `the dropped captain's ticket answered ${back.status}, not 404`);
  await nothingStranded('after the abandoned streams');
  return `40 stream requests abandoned mid-connect: the captain left the pool ${droppedIn}ms after the last one (grace ${PRESENCE_GRACE_MS}ms, before the ${QUEUE_HOLD_MS}ms hold) and its ticket names nobody; nothing left pooled or in line on either copy`;
}

await run(
  'NO-GAME-SERVER SMOKE',
  [
    ['1 the game servers go away', stepStop],
    ['2 solo waits', stepSoloWaits],
    ['3 a started lobby waits', stepLobbyWaits],
    ['4 a queue cohort waits', stepQueueWaits],
    ['5 nobody is failed while they wait', stepStillWaiting],
    ['6 a waiting captain cancels', stepCancel],
    ['7 the game servers come back', stepStart],
    ['8 everyone still waiting is seated', stepSeated],
    ['9 a stream abandoned mid-connect leaves no ghost', stepNoGhost],
  ],
  async () => {
    for (const c of [...solos, canceller, leaver, ...queued].filter(Boolean)) {
      c.stream.close();
      await post(c.via, '/queue/leave', { ticket: c.ticket }).catch(() => null);
    }
    for (const m of lobby) {
      m.stream.close();
      await post(m.via, '/lobby/leave', { ticket: m.ticket }).catch(() => null);
    }
    // Never leave the stack without its game servers, whatever failed.
    if (stopped) await compose(['start', ...GAME_SERVICES]);
  },
);
