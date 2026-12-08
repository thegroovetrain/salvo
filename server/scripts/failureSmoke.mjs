// FAILURE-PATH smoke (Story 13.3): what the captains hear, and what is left
// behind, when a match cannot be formed — against real Redis, on the Compose
// TEST stack, with BOTH game servers stopped the way an operator would stop
// them (`docker compose stop`), then started again.
//
//   npm run stack:test
//   node server/scripts/failureSmoke.mjs     # stops and restarts game-1 and game-2
//   npm run stack:test:down
//
//   1. THE SERVERS GO AWAY: both are stopped; within their announcements' life
//      both Meta API copies list none. `/liveness` and `/metrics` still answer.
//   2. SOLO: `POST /play/solo` is refused as unavailable, with the existing
//      words, on both copies.
//   3. A LOBBY START FAILS FOR EVERY MEMBER: a host (copy A) and a guest (copy
//      B) ready up; at the countdown's end EACH is pushed `failed` with the
//      existing words — never a seat, never silence — and each stream ends.
//      The lobby's CODE IS RELEASED (a join by it finds no lobby) and nobody
//      is left aboard a lobby, as either copy reads it.
//   4. A QUEUE FORM FAILS FOR EVERY MEMBER: two captains, one through each
//      copy, wait out the hold; each is pushed `failed` with the existing
//      words and each stream ends; the pool reads empty on both copies and
//      their tickets are gone.
//   5. THE SERVERS COME BACK: both are started; both copies list them again.
//   6. BOTH RECOVER: a new lobby's start seats its host on a game server, and
//      a new captain in the queue is seated at the hold's end. Nothing is left
//      in the pool or aboard a lobby afterwards.
import { FORM_FAILED_ERROR, LOBBY_EVENT, LOBBY_REFUSAL, QUEUE_EVENT } from '@salvo/shared';
import { assert, board, compose, follow, get, installDevKey, joinOptions, post, run, until } from './stackLib.mjs';

installDevKey();

const COPIES = ['A', 'B'];
const OTHER = { A: 'B', B: 'A' };
const GAME_SERVICES = ['game-1', 'game-2'];
/** The queue's hold on this stack is 15 s and a lobby counts down 10 s; a host
 *  request is given up on after 5 s. Generous bounds, not the figures. */
const FORM_WAIT_MS = 45000;

let stopped = false;

async function registrySize(copy) {
  const res = await get(copy, '/dev/servers');
  assert(res.status === 200, `GET /dev/servers on copy ${copy} answered ${res.status} — is the test stack up with HC_DEV_OPTIONS=1?`);
  return res.body.servers.length;
}

const pooled = async (copy) => (await get(copy, '/dev/queue')).body.pooled;
const aboardLobbies = async (copy) => (await get(copy, '/dev/lobbies')).body.aboard;

async function nothingStranded(label) {
  await until(async () => {
    const reads = await Promise.all(COPIES.flatMap((c) => [pooled(c), aboardLobbies(c)]));
    return reads.every((n) => n === 0);
  }, 15000, `${label}: the pool and the lobbies reading empty on both copies`, 500);
}

async function stepStop() {
  assert((await registrySize('A')) === 2 && (await registrySize('B')) === 2, 'the stack does not start with both game servers announced');
  await nothingStranded('before the test');
  stopped = true;
  await compose(['stop', ...GAME_SERVICES]);
  await until(async () => (await registrySize('A')) === 0 && (await registrySize('B')) === 0, 20000, 'both copies listing no game server', 500);
  for (const copy of COPIES) {
    const live = await get(copy, '/liveness');
    const metrics = await get(copy, '/metrics');
    assert(live.status === 200 && live.body.liveGames === 0, `copy ${copy}: /liveness answered ${live.status} with no game server`);
    assert(metrics.status === 200 && metrics.body.totals.servers === 0, `copy ${copy}: /metrics answered ${metrics.status} with no game server`);
  }
  return 'both game servers stopped; both copies list none; /liveness and /metrics still answer (0 games, 0 servers)';
}

async function stepSolo() {
  for (const copy of COPIES) {
    const res = await post(copy, '/play/solo', joinOptions('SOLO'));
    assert(res.status === 503 && res.body?.kind === 'unavailable', `copy ${copy}: solo answered ${res.status} ${JSON.stringify(res.body)}`);
    assert(res.body.error === FORM_FAILED_ERROR, `copy ${copy}: solo's refusal reads "${res.body.error}"`);
  }
  return `POST /play/solo is refused 503 unavailable on both copies: "${FORM_FAILED_ERROR}"`;
}

async function enterLobby(copy, name, code) {
  const res = await post(copy, code === undefined ? '/lobby/create' : '/lobby/join', { ...joinOptions(name), ...(code === undefined ? {} : { code }) });
  assert(res.status === 200 && typeof res.body?.ticket === 'string', `${name} could not board a lobby via ${copy}: ${res.status} ${JSON.stringify(res.body)}`);
  const stream = await follow(OTHER[copy], `/lobby/stream?ticket=${res.body.ticket}`);
  assert(stream.http === 200, `${name}'s lobby stream answered ${stream.http}`);
  return { name, ticket: res.body.ticket, via: copy, stream };
}

const act = async (m, path, extra = {}) => (await post(m.via, path, { ticket: m.ticket, ...extra })).body?.applied === true;

/** Every member was told `failed` with the existing words, was never seated,
 *  and their stream ended. */
async function allFailed(members, events, label) {
  await until(() => members.every((m) => m.stream.all(events.failed).length > 0), FORM_WAIT_MS, `${label}: every member being pushed "failed"`, 200);
  await until(() => members.every((m) => m.stream.ended), 5000, `${label}: every stream ending`);
  for (const m of members) {
    const failed = m.stream.all(events.failed);
    assert(failed.length === 1, `${label}: ${m.name} was pushed ${failed.length} failures`);
    assert(failed[0].error === FORM_FAILED_ERROR, `${label}: ${m.name} was told "${failed[0].error}"`);
    assert(m.stream.all(events.seat).length === 0, `${label}: ${m.name} was pushed a seat with no game server running`);
  }
}

async function stepLobbyFails() {
  const h = await enterLobby('A', 'HOST');
  const code = (await until(() => h.stream.last(LOBBY_EVENT.state), 5000, 'the host’s first state')).code;
  const g = await enterLobby('B', 'GUEST', code);
  assert(await act(h, '/lobby/ready', { ready: true }), 'the host’s ready was not applied');
  assert(await act(g, '/lobby/ready', { ready: true }), 'the guest’s ready was not applied');
  await until(() => h.stream.last(LOBBY_EVENT.state)?.countdownEndT > 0, 5000, 'the countdown arming');
  await allFailed([h, g], LOBBY_EVENT, 'the lobby');
  for (const copy of COPIES) {
    const late = await post(copy, '/lobby/join', { ...joinOptions('LATE'), code });
    assert(late.status !== 200 && late.body?.error === LOBBY_REFUSAL.none, `copy ${copy}: the failed lobby's code answered ${late.status} ${JSON.stringify(late.body)}`);
    const again = await post(copy, '/lobby/ready', { ticket: h.ticket, ready: true });
    assert(again.body?.applied !== true, `copy ${copy}: a member of the failed lobby could still act`);
  }
  await nothingStranded('after the failed lobby');
  return `host (A) and guest (B) were each pushed one "failed" — "${FORM_FAILED_ERROR}" — no seat, both streams ended; the code then answered "${LOBBY_REFUSAL.none}" on both copies; nobody left aboard a lobby`;
}

async function enterQueue(copy, name) {
  const res = await post(copy, '/queue/join', joinOptions(name));
  assert(res.status === 200 && typeof res.body?.ticket === 'string', `${name} could not join the queue via ${copy}: ${res.status} ${JSON.stringify(res.body)}`);
  const stream = await follow(OTHER[copy], `/queue/stream?ticket=${res.body.ticket}`);
  assert(stream.http === 200, `${name}'s queue stream answered ${stream.http}`);
  return { name, ticket: res.body.ticket, via: copy, stream };
}

async function stepQueueFails() {
  const captains = [await enterQueue('A', 'FIRST'), await enterQueue('B', 'SECOND')];
  await until(async () => (await pooled('A')) === 2 && (await pooled('B')) === 2, 5000, 'both copies reading two pooled');
  await allFailed(captains, QUEUE_EVENT, 'the queue');
  await nothingStranded('after the failed queue form');
  for (const c of captains) {
    const stream = await follow(c.via, `/queue/stream?ticket=${c.ticket}`);
    const gone = stream.http !== 200 || (await until(() => stream.ended, 5000, `${c.name}'s spent ticket ending its stream`).then(() => stream.all(QUEUE_EVENT.seat).length === 0));
    stream.close();
    assert(gone, `${c.name}'s ticket still holds a place`);
  }
  return `two captains (one through each copy) were each pushed one "failed" — "${FORM_FAILED_ERROR}" — no seat, both streams ended; the pool reads 0 on both copies and the tickets are spent`;
}

async function stepStart() {
  await compose(['start', ...GAME_SERVICES]);
  await until(async () => (await registrySize('A')) === 2 && (await registrySize('B')) === 2, 60000, 'both copies listing both game servers again', 500);
  stopped = false;
  return 'both game servers started; both copies list them again';
}

async function stepRecover() {
  const h = await enterLobby('B', 'HOST');
  assert(await act(h, '/lobby/botfill', { on: true }), 'the bot fill was not applied');
  assert(await act(h, '/lobby/start'), 'the start was not applied');
  const c = await enterQueue('A', 'QUEUED');
  const lobbySeat = (await until(() => h.stream.last(LOBBY_EVENT.seat), FORM_WAIT_MS, 'the recovered lobby being seated', 200)).seat;
  const queueSeat = (await until(() => c.stream.last(QUEUE_EVENT.seat), FORM_WAIT_MS, 'the recovered queue being seated', 200)).seat;
  assert(h.stream.all(LOBBY_EVENT.failed).length === 0 && c.stream.all(QUEUE_EVENT.failed).length === 0, 'a recovered form still pushed a failure');
  const [a, b] = [await board(lobbySeat, 'the host'), await board(queueSeat, 'the queued captain')];
  await Promise.all([a.room.leave(true), b.room.leave(true)]);
  await nothingStranded('after the recovery');
  return `a new lobby's start seated its host on ${lobbySeat.publicAddress} and a new queued captain was seated on ${queueSeat.publicAddress}; both boarded; the pool and the lobbies read empty on both copies`;
}

await run(
  'FAILURE SMOKE',
  [
    ['1 the game servers go away', stepStop],
    ['2 solo is refused with the existing words', stepSolo],
    ['3 a lobby start fails for every member', stepLobbyFails],
    ['4 a queue form fails for every member', stepQueueFails],
    ['5 the game servers come back', stepStart],
    ['6 the lobby and the queue recover', stepRecover],
  ],
  async () => {
    // Never leave the stack without its game servers, whatever failed.
    if (stopped) await compose(['start', ...GAME_SERVICES]);
  },
);
