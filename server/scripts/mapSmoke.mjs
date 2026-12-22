// THE MAP MAKER, end to end, against the Compose TEST stack (compose.test.yml):
// the game servers make no map — they take a finished one from the map maker's
// stock, or ask it for one — and a formed match's countdown waits for every
// captain to say their game is built.
//
//   npm run stack:test
//   node server/scripts/mapSmoke.mjs
//   npm run stack:test:down
//
//   1. FROM THE STOCK   a Vs AI start is hosted on a map taken from the stock:
//      the game server's `map.ready` line says so, with the seed the captain
//      was welcomed onto, and the countdown arms as soon as the captain says
//      loaded.
//   2. A SEED TEXT      a private lobby's seed text gives the map the same text
//      gives when it is resolved right here (hash, then text0, text1, … past
//      any seed that does not generate): the map maker made it, and the
//      welcome names its seed.
//   3. SEVERAL AT ONCE  several Vs AI starts asked for together all begin.
//   4. A SLOW CAPTAIN   a captain who never says loaded still starts: the
//      countdown arms about `slowCaptainMs` after boarding, not sooner and
//      not at the boarding grace.

import {
  CONFIG, LOBBY_EVENT, MAP_STOCK_TIMING, MapGenerationError, QUEUE_EVENT, generateMap, resolveSeedText,
} from '@salvo/shared';
import {
  assert, board, follow, installDevKey, joinOptions, logLines, phaseOf, post, run, soloSeat, soloTicket, until, within,
} from './stackLib.mjs';

installDevKey();

const GAME_SERVICES = ['game-1', 'game-2'];
const SEED_TEXT = 'map smoke';
const AT_ONCE = 6;
const SLOW_MS = MAP_STOCK_TIMING.slowCaptainMs;

const counting = (ctx) => phaseOf(ctx) === 'countdown' || phaseOf(ctx) === 'active';
const leave = (ctx) => within(ctx.room.leave(true), 3000, 'leaving').catch(() => undefined);

/** The `map.ready` line of the match a captain was welcomed onto. */
async function readyLineFor(ctx) {
  return await until(
    async () => (await logLines(GAME_SERVICES, 'map.ready')).find((l) => l.seed === ctx.welcome.mapSeed) ?? null,
    10000,
    `a map.ready line for seed ${ctx.welcome.mapSeed}`,
    500,
  );
}

async function proveFromStock() {
  // The stock has been filled at least once since the stack came up.
  await until(async () => (await logLines(['maps'], 'maps.filled')).length > 0, 240000, 'the map maker filling its stock', 2000);
  const asked = Date.now();
  const ctx = await board(await soloSeat('A', 'STOCK'), 'STOCK');
  const welcomed = Date.now();
  await until(() => counting(ctx), 5000, 'the countdown arming once the captain has loaded');
  const armed = Date.now() - welcomed;
  const line = await readyLineFor(ctx);
  assert(line.source === 'stock', `the match's map came from "${line.source}", not the stock (waited ${line.waitMs} ms)`);
  for (const key of ['waitMs', 'buildMs', 'draws', 'unpackMs']) assert(typeof line[key] === 'number', `map.ready carries no ${key}`);
  await leave(ctx);
  return `a Vs AI start was welcomed ${welcomed - asked} ms after it was asked, on a stocked map (seed ${line.seed}: taken in ${line.waitMs} ms, unpacked in ${line.unpackMs} ms, made earlier in ${line.buildMs} ms over ${line.draws} draw(s)); the countdown armed ${armed} ms after the welcome`;
}

/** The seed a text names, resolved here with the real generator. */
function localSeedOf(text) {
  return resolveSeedText(text, (seed) => {
    try {
      generateMap(seed);
      return true;
    } catch (err) {
      if (err instanceof MapGenerationError) return false;
      throw err;
    }
  }).seed;
}

async function proveSeedText() {
  const created = await post('A', '/lobby/create', joinOptions('SEEDED'));
  assert(created.status === 200 && typeof created.body?.ticket === 'string', `POST /lobby/create answered ${created.status} ${JSON.stringify(created.body)}`);
  const ticket = created.body.ticket;
  const stream = await follow('B', '/lobby/stream', ticket);
  assert(stream.http === 200, `the lobby stream answered ${stream.http}`);
  await until(() => stream.last(LOBBY_EVENT.state), 5000, 'the lobby\'s first state');
  const act = async (path, extra = {}) => {
    const res = await post('A', path, { ticket, ...extra });
    assert(res.status === 200 && res.body?.applied === true, `${path} answered ${res.status} ${JSON.stringify(res.body)}`);
  };
  await act('/lobby/seed', { text: SEED_TEXT });
  await act('/lobby/bot/fill', { tier: 'normal' });
  await act('/lobby/start');
  const pushed = await until(
    () => stream.last(LOBBY_EVENT.seat) ?? stream.last(LOBBY_EVENT.failed),
    CONFIG.lobby.countdownMs + 20000,
    'the lobby\'s seat',
  );
  assert(pushed.seat, `the lobby was told ${JSON.stringify(pushed)} instead of a seat`);
  // The map maker makes this one on request: the welcome waits for it.
  const ctx = await board(pushed.seat, 'SEEDED');
  stream.close();
  const local = localSeedOf(SEED_TEXT);
  assert(ctx.welcome.mapSeed === local, `"${SEED_TEXT}" was hosted on seed ${ctx.welcome.mapSeed}; resolved here it names ${local}`);
  const line = await readyLineFor(ctx);
  assert(line.source === 'made', `a seed text's map came from "${line.source}": it must be asked for, never taken from the stock`);
  await until(() => counting(ctx), 5000, 'the seeded match\'s countdown');
  await leave(ctx);
  return `the seed text "${SEED_TEXT}" was hosted on seed ${ctx.welcome.mapSeed}, the one it names when resolved here; the map maker made it on request (${line.waitMs} ms wait, ${line.buildMs} ms build)${ctx.loading ? `; the captain was told the seed ${ctx.loading.mapSeed} before the welcome` : ''}`;
}

async function proveSeveralAtOnce() {
  const names = Array.from({ length: AT_ONCE }, (_v, i) => `ATONCE${i + 1}`);
  const asked = Date.now();
  const tickets = await Promise.all(names.map((name, i) => soloTicket(i % 2 === 0 ? 'A' : 'B', name)));
  const captains = await Promise.all(tickets.map(async (solo) => {
    const pushed = await until(() => solo.stream.last(QUEUE_EVENT.seat) ?? solo.stream.last(QUEUE_EVENT.failed), 30000, `${solo.name}'s seat`);
    assert(pushed.seat, `${solo.name} was told ${JSON.stringify(pushed)} instead of a seat`);
    const ctx = await board(pushed.seat, solo.name);
    await until(() => counting(ctx), 5000, `${solo.name}'s countdown`);
    solo.stream.close();
    return ctx;
  }));
  const took = Date.now() - asked;
  const rooms = new Set(captains.map((c) => `${c.seat.publicAddress}/${c.seat.roomId}`));
  assert(rooms.size === AT_ONCE, `${AT_ONCE} starts landed in ${rooms.size} arenas`);
  const sources = await Promise.all(captains.map(async (c) => (await readyLineFor(c)).source));
  await Promise.all(captains.map(leave));
  return `${AT_ONCE} Vs AI starts asked together all reached their countdown, each in its own arena, within ${took} ms (maps: ${sources.join(', ')})`;
}

async function proveSlowCaptain() {
  const ctx = await board(await soloSeat('B', 'SLOW'), 'SLOW', { loaded: false });
  const boarded = Date.now();
  // Well short of the wait: still boarding.
  await new Promise((r) => setTimeout(r, SLOW_MS / 2));
  assert(phaseOf(ctx) === 'waiting', `the countdown armed ${SLOW_MS / 2} ms in without the captain saying loaded (phase ${phaseOf(ctx)})`);
  assert(ctx.leftCode === null, 'the slow captain was put off the match');
  await until(() => counting(ctx), SLOW_MS, 'the countdown arming without the slow captain');
  const waited = Date.now() - boarded;
  assert(waited >= SLOW_MS - 1500, `the countdown armed after only ${waited} ms`);
  assert(waited <= SLOW_MS + 3000, `the countdown armed after ${waited} ms — that is the boarding grace, not the slow-captain wait`);
  assert(ctx.leftCode === null, 'the slow captain was put off the match');
  await leave(ctx);
  return `a captain who never said loaded stayed seated, and the countdown armed ${waited} ms after boarding (the wait is ${SLOW_MS} ms)`;
}

await run('mapSmoke', [
  ['a Vs AI start is served from the stock', proveFromStock],
  ['a private lobby seed text gives the map it names', proveSeedText],
  ['several starts at once all begin', proveSeveralAtOnce],
  ['a captain who never says loaded still starts', proveSlowCaptain],
]);
