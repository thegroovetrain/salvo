// RECONNECT SMOKE (story 0.2; through the Meta API since Story 13.3) — the
// reconnect mechanism over real sockets, on the Compose TEST stack, reached the
// way a browser reaches it: the seat comes from the META API (the standard
// queue), the captain connects straight to the game server the seat names, and
// a resume goes straight back to THAT address — never through the Meta API.
//
//   npm run stack:test
//   node server/scripts/reconnectSmoke.mjs
//   npm run stack:test:down
//
// THE STEPS (one PASS / FAIL line each; the first FAIL ends the run)
//   0. THE pv GATE: a queue join WITHOUT `pv` is refused by the Meta API with
//      the human-readable "refresh" sentence (a real captain's gate is the
//      Meta API's door now; the game server has no public door).
//   1. TWO CAPTAINS, ONE MATCH: A joins the queue through copy A, B through
//      copy B; when the hold ends each is pushed a seat for the SAME arena on
//      one game server (the stack's bot fill fills the rest), both board it and
//      the match reaches `active`.
//   2. DROP + HOLD: A steers onto an island-clear straight course at full
//      throttle, its SDK auto-reconnect is disabled, and its raw websocket is
//      terminated (abnormal close — no room.leave). For several seconds A's
//      ship persists: B's roster keeps A's row with alive=true, the match
//      stays 'active'.
//   3. WRONG SERVER + FORGED TOKEN: A's real token sent to the OTHER game
//      server is refused, and a doctored token sent to the right one is
//      refused; A's ship is untouched (still in B's roster).
//   4. RESUME: `reconnect(realToken)` on the REMEMBERED game server address
//      lands on the SAME sessionId; the first frames show the ship moved a
//      straight-line distance during the outage — it kept sailing under its
//      last stored input while pilotless.
//   5. CONTROL: a fresh input (seq continuing past the pre-drop counter — the
//      input store survived the drop) with hard rudder visibly turns the ship.
//   6. REPLAYED TOKEN: the ORIGINAL token — consumed by step 4's resume (a
//      resume rotates the token) — is refused on replay, so a captured token
//      cannot walk a second client onto the same seat.
// Grace-EXPIRY teardown is deliberately NOT smoke-tested (60 s is too slow for
// a smoke) — server/src/__tests__/reconnect.test.ts covers it.
//
// The match is a real one (no dev overrides — the seat came from the Meta
// API): the queue's hold on the test stack (HC_QUEUE_BOT_FILL) and the real
// countdown come first, so a run takes about a minute.

import { Client } from '@colyseus/sdk';
import { CONFIG, FrameDecoder, MSG, QUEUE_EVENT, angleDiff, bearing, encodeInput, generateMap, segPolygonHit } from '@salvo/shared';
import {
  GAME, assert, follow, installDevKey, joinOptions, post, run, sayLoaded, sleep, until, within,
} from './stackLib.mjs';

installDevKey();

/** How long the ship sails pilotless before we resume (well inside the 60s grace). */
const OUTAGE_MS = 3500;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** What the steps hand each other. */
const s = { a: null, b: null, address: null, token: null, preDropPos: null, seqAtDrop: 0, a2: null, streams: [] };

// --- a captain -------------------------------------------------------------------

/** Queue through `copy` and follow the stream from the same copy. */
async function queueCaptain(copy, name) {
  const joined = await post(copy, '/queue/join', { ...joinOptions(name), kind: 'casual' });
  assert(joined.status === 200 && typeof joined.body?.ticket === 'string', `${name}: POST /queue/join on copy ${copy} answered ${joined.status} ${JSON.stringify(joined.body)}`);
  const stream = await follow(copy, '/queue/stream', joined.body.ticket);
  assert(stream.http === 200, `${name}: the queue stream answered ${stream.http}`);
  s.streams.push(stream);
  return stream;
}

/** Consume a seat on the game server it names, binding what this smoke reads. */
async function boardCaptain(seat, name) {
  assert(GAME.includes(seat.publicAddress), `${name}: the seat names "${seat.publicAddress}", not one of this stack's game servers`);
  const room = await within(new Client(`ws://${seat.publicAddress}`).consumeSeatReservation(seat), 15000, `${name} boarding`);
  sayLoaded(room);
  return bind({ name, room, welcome: null, you: null, seq: 0, islands: [], mapRadius: 0 });
}

function bind(ctx) {
  const frames = new FrameDecoder(); // one per room: it holds the stream's state
  ctx.room.onMessage(MSG.welcome, (m) => {
    ctx.welcome = m;
    ctx.mapRadius = m.mapRadius;
    ctx.islands = generateMap(m.mapSeed).islands;
  });
  ctx.room.onMessage(MSG.frame, (m) => { const f = frames.decode(m); if (f.you) ctx.you = f.you; });
  ctx.room.onMessage('*', () => undefined);
  return ctx;
}

function sendInput(ctx, { throttle = 0, rudder = 0, aim = 0 }) {
  ctx.room.sendBytes(MSG.input, encodeInput({
    seq: ++ctx.seq, throttle, rudder, aim, fireSeq: 0, aimDist: 0, slot: 0, fireT: 0, actSeq: 0, act: 0, hornSeq: 0, held: false, sec: false,
  }));
}

const phase = (ctx) => ctx.room.state?.matchPhase ?? 'unknown';

async function runUntil(tick, done, timeoutMs, label) {
  const start = Date.now();
  while (!done()) {
    tick();
    if (Date.now() - start > timeoutMs) throw new Error(`timed out: ${label}`);
    await sleep(CONFIG.tick.simDtMs);
  }
}

/** True when a 500u ray from `pos` along `brg` crosses no island and stays in the map. */
function corridorClear(ctx, pos, brg) {
  const end = { x: pos.x + Math.cos(brg) * 500, y: pos.y + Math.sin(brg) * 500 };
  if (Math.hypot(end.x, end.y) > ctx.mapRadius - 40) return false;
  // A NAVIGATION clearance test with a 20u pad, against the real coastlines.
  return ctx.islands.every((isle) => segPolygonHit(pos, end, isle.poly, 20) === null);
}

/** A bearing with 500u of clear water (center-ward bias from the spawn ring). */
function clearBearing(ctx) {
  const inward = bearing(ctx.you, { x: 0, y: 0 });
  for (let off = 0; off < Math.PI; off += 0.2) {
    for (const brg of off === 0 ? [inward] : [inward + off, inward - off]) {
      if (corridorClear(ctx, ctx.you, brg)) return brg;
    }
  }
  throw new Error('no island-clear corridor found from spawn');
}

async function refused(promise) {
  try {
    await promise;
    return null;
  } catch (e) {
    return e;
  }
}

// --- the steps ---------------------------------------------------------------------

async function provePvGate() {
  for (const copy of ['A', 'B']) {
    const stale = await post(copy, '/queue/join', { kind: 'casual', name: 'STALE' }); // no pv on purpose
    assert(stale.status >= 400 && stale.status < 500, `copy ${copy}: a pv-less join answered ${stale.status}`);
    assert(/refresh/.test(stale.body?.error ?? ''), `copy ${copy}: the pv refusal lacks the refresh sentence (got ${JSON.stringify(stale.body)})`);
  }
  return 'both Meta API copies refuse a pv-less queue join with the refresh sentence';
}

async function proveOneMatch() {
  const [sa, sb] = [await queueCaptain('A', 'CAPT-A'), await queueCaptain('B', 'CAPT-B')];
  await until(() => sa.last(QUEUE_EVENT.seat) && sb.last(QUEUE_EVENT.seat), 60000, 'both seats pushed when the hold ends');
  const seatA = sa.last(QUEUE_EVENT.seat).seat;
  const seatB = sb.last(QUEUE_EVENT.seat).seat;
  assert(seatA.roomId === seatB.roomId && seatA.publicAddress === seatB.publicAddress, 'the two captains were seated in different arenas');
  s.address = seatA.publicAddress;
  s.a = await boardCaptain(seatA, 'CAPT-A');
  s.b = await boardCaptain(seatB, 'CAPT-B');
  await runUntil(() => sendInput(s.a, {}), () => phase(s.a) === 'active', 60000, 'activation');
  return `both seats named ${s.address}/${seatA.roomId}; the match is active`;
}

/** Steer A onto an island-clear straight course at full throttle, then cut its socket. */
async function proveDropAndHold() {
  const a = s.a;
  await runUntil(() => sendInput(a, {}), () => a.you !== null && a.islands.length > 0, 8000, 'first frame with you');
  const course = clearBearing(a);
  await runUntil(
    () => sendInput(a, { throttle: 1, aim: course, rudder: clamp(angleDiff(a.you.heading, course) * 3, -1, 1) }),
    () => Math.abs(angleDiff(a.you.heading, course)) < 0.08 && a.you.speed > 15,
    20000,
    'A aligned on a clear course at speed',
  );
  sendInput(a, { throttle: 1, aim: course, rudder: 0 }); // the ghost sails straight
  await sleep(120);
  s.preDropPos = { x: a.you.x, y: a.you.y };
  s.seqAtDrop = a.seq;
  s.token = a.room.reconnectionToken;
  assert(typeof s.token === 'string' && s.token.includes(':'), 'no reconnectionToken exposed');
  a.room.reconnection.enabled = false;
  // UNDOCUMENTED SDK INTERNAL (@colyseus/sdk 0.18.2): the only way to simulate
  // an abnormal drop (1006) — room.leave() would be a consented 4000 that skips
  // onDrop. `terminate()` exists only on the Node `ws` socket.
  const ws = a.room.connection.transport.ws;
  if (typeof ws.terminate === 'function') ws.terminate();
  else ws.close();

  const start = Date.now();
  let checks = 0;
  while (Date.now() - start < OUTAGE_MS) {
    const meta = s.b.room.state.players.get(a.room.sessionId);
    assert(meta !== undefined, `A vanished from B's roster ${Date.now() - start}ms after the drop`);
    assert(meta.alive === true, 'A no longer alive in the roster during grace');
    assert(phase(s.b) === 'active', `match phase left 'active' during grace (${phase(s.b)})`);
    checks += 1;
    await sleep(250);
  }
  return `A's socket cut abnormally; A stayed in B's roster, alive, through ${checks} checks over ${OUTAGE_MS}ms`;
}

async function proveWrongServerAndForged() {
  const other = GAME.find((g) => g !== s.address);
  const wrong = await refused(within(new Client(`ws://${other}`).reconnect(s.token), 10000, 'a resume on the other server'));
  assert(wrong, `A's real token was ACCEPTED by the other game server (${other})`);
  const [roomId] = s.token.split(':');
  const forged = await refused(within(new Client(`ws://${s.address}`).reconnect(`${roomId}:FORGED0000`), 10000, 'a forged resume'));
  assert(forged, 'a forged reconnection token was NOT refused');
  await sleep(300);
  const meta = s.b.room.state.players.get(s.a.room.sessionId);
  assert(meta?.alive === true, 'a refused resume disturbed A');
  return `the real token on ${other} refused ("${wrong.message}"); a forged token on ${s.address} refused ("${forged.message}"); A untouched`;
}

async function proveResume() {
  const room = await within(new Client(`ws://${s.address}`).reconnect(s.token), 10000, 'the resume');
  assert(room.sessionId === s.a.room.sessionId, `resumed sessionId ${room.sessionId} !== ${s.a.room.sessionId}`);
  s.a2 = bind({ name: 'A2', room, welcome: null, you: null, seq: s.seqAtDrop, islands: [], mapRadius: 0 });
  await runUntil(() => {}, () => s.a2.you !== null, 8000, 'frames resume after reconnect');
  const sailed = dist(s.a2.you, s.preDropPos);
  assert(sailed > 40, `the ship only moved ${sailed.toFixed(1)}u while pilotless — it was not simulated`);
  return `resumed on ${s.address} as the same session; the ship sailed ${sailed.toFixed(0)}u during the outage`;
}

async function proveControl() {
  const a2 = s.a2;
  const h0 = a2.you.heading;
  await runUntil(
    () => sendInput(a2, { throttle: 1, rudder: 1, aim: a2.you.heading }),
    () => Math.abs(angleDiff(h0, a2.you.heading)) > 0.4,
    10000,
    'fresh input turns the resumed ship',
  );
  return `post-resume input (seq ${a2.seq}) turned the ship ${Math.abs(angleDiff(h0, a2.you.heading)).toFixed(2)}rad`;
}

async function proveReplayedToken() {
  const replay = await refused(within(new Client(`ws://${s.address}`).reconnect(s.token), 10000, 'a replayed resume'));
  assert(replay, 'the REPLAYED (already-consumed) reconnection token was NOT refused');
  return `the consumed token refused on replay ("${replay.message}")`;
}

async function teardown() {
  for (const stream of s.streams) stream.close();
  for (const ctx of [s.a2, s.b]) {
    if (ctx) await within(ctx.room.leave(true), 3000, 'leave').catch(() => undefined);
  }
}

await run('reconnectSmoke', [
  ['0 the pv gate, at the Meta API', provePvGate],
  ['1 two captains, one match, through the Meta API', proveOneMatch],
  ['2 drop + hold', proveDropAndHold],
  ['3 the wrong server and a forged token are refused', proveWrongServerAndForged],
  ['4 resume on the remembered game server', proveResume],
  ['5 control after the resume', proveControl],
  ['6 a replayed token is refused', proveReplayedToken],
], teardown);
