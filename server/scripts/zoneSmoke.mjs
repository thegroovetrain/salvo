// Storm-circle smoke (phased timeline, Story 3.1): self-boots the colyseus
// server, joins two live @colyseus/sdk clients with a DEV zoneOverride that
// compresses the beat rhythm, and proves the phased storm end to end:
//   1. Zone starts when the 2nd ship joins (sandbox wiring). The schema walks
//      the four-beat rhythm in order — clear -> supply -> reveal -> closing —
//      and during the pre-close beats NEITHER ship takes storm damage while
//      inside the full-map ring.
//   2. REVEAL GATING (amendment 10): while zoneState is clear/supply the
//      zoneNext* schema fields are ZEROED; from the reveal beat they carry a
//      real ring that is strictly smaller than — and fully contained in — the
//      current ring. When the close completes, that revealed ring BECOMES the
//      current ring (zoneCur*) and zoneNext* zeroes again.
//   3. OUTSIDE ship (A): parks near the map boundary -> the closing ring
//      leaves it behind -> HP decays at CONFIG.zone.stormDps (the ladder for the current close) ->
//      eventually SUNK with NO killer (its own `sunk` event carries
//      by=undefined, and no roster kill is credited to anyone).
//   4. INSIDE ship (B): chases the LIVE ring center read off the schema
//      (rings are OFFSET-center — the map origin is not the safe point) ->
//      stays inside the safe ring -> takes ZERO storm damage.
//   5. SUDDEN DEATH — THE FINAL COLLAPSE (Eric ruling 2026-08-14): the FOURTH
//      ring group runs the same four-beat rhythm off the terminal ring, and
//      over a real socket the wire proves the design's central claim — the
//      collapse ring is NEVER transmitted. zoneNext* stays ZEROED through the
//      collapse group's reveal and close (it IS the unrevealed sentinel), the
//      client re-synthesizes the ring from the terminal ring it already holds
//      via the shared zoneLiveState, the center never drifts, and at closure
//      the schema's zoneCurR is exactly 0 with B — safely on the ring center
//      all match — finally taking storm damage like everyone else.
// Then kills the server and frees the port.
//
// zoneOverride is a dev tool — matchmaking / the real client never set it (the
// client derives its ring phases from CONFIG.zone). Run: node server/scripts/zoneSmoke.mjs
import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Client } from '@colyseus/sdk';
import { CONFIG, DEFAULT_CLASS_ID, FrameDecoder, encodeInput, PROTOCOL_VERSION, ZONE_FORMULA_UNIT_U, bearing, angleDiff, effectiveStats, isOutside, zoneLiveState } from '@salvo/shared';

/** Both clients join with no class option -> DEFAULT_CLASS_ID (Story 10.4:
 *  Bismarck); its full hull from the same fold the server runs. */
const FULL_HP = effectiveStats(CONFIG.shipClasses[DEFAULT_CLASS_ID], []).maxHp;

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 2599; // never the dev server's 2567 — this smoke self-boots
const endpoint = `ws://localhost:${PORT}`;
// Compressed phased rhythm: 8s beats — reveal at 16s, first close at 24-32s,
// the terminal ring reached at 96s. offsetCap 0.3 keeps the rolled rings
// genuinely OFFSET (the containment + follow-the-center assertions bite) while
// bounding the first ring's center within ~250u of the origin so B's sail-in
// from the spawn ring comfortably beats close 1. Terminal stays the production
// 2 x the formula unit (`ZONE_FORMULA_UNIT_U`, 500 u — it was truesight until
// Story 11.2 moved sight to 200 hm; the terminal ring stays 1000 u).
//
// suddenDeath is ON so the smoke covers the SHIPPED shape: a fourth ring group
// runs 96-128s (reveal at 112s, collapse close 120-128s, full closure at 128s).
// It is the one dev-only override in the repo that sets the flag — every other
// smoke and test literal leaves it absent, which is exactly the compatibility
// property the ruling promised.
const ZONE_OVERRIDE = { beatMs: 8000, ringSteps: [1 / 3, 2 / 3], offsetCap: 0.3, terminalSightFactor: 2, suddenDeath: true };
/** The four in-group beats, in wire order (zoneState values). */
const BEAT_ORDER = ['clear', 'supply', 'reveal', 'closing'];
/** 0-based index of the sudden-death COLLAPSE group (three geometric groups). */
const COLLAPSE_GROUP = ZONE_OVERRIDE.ringSteps.length + 1;
const GROUP_MS = 4 * ZONE_OVERRIDE.beatMs;

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- server lifecycle --------------------------------------------------------

function bootServer() {
  const tsx = path.join(REPO, 'node_modules/.bin/tsx');
  // cwd = server/ so tsx picks up server/tsconfig.json (experimentalDecorators +
  // useDefineForClassFields:false — required for @colyseus/schema v4), exactly
  // like `npm run dev -w server`.
  const proc = spawn(tsx, ['src/index.ts'], {
    cwd: path.join(REPO, 'server'),
    detached: true, // own process group, so we can kill tsx + its node child
    // HC_DEV_OPTIONS=1 is required for the room to honor matchOverride/
    // zoneOverride at all (see server/src/rooms/roomOptions.ts) — without it
    // they're silently stripped and this smoke's assertions would fail.
    env: { ...process.env, NODE_ENV: 'development', PORT: String(PORT), HC_DEV_OPTIONS: '1' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  return proc;
}

function portOpen(port) {
  return new Promise((resolve) => {
    const sock = net.connect(port, '127.0.0.1');
    sock.once('connect', () => { sock.destroy(); resolve(true); });
    sock.once('error', () => resolve(false));
  });
}

async function waitForServer(timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await portOpen(PORT)) return;
    await sleep(200);
  }
  throw new Error('server did not open the port in time');
}

function killServer(proc) {
  try {
    process.kill(-proc.pid, 'SIGTERM'); // whole group
  } catch {
    // already gone
  }
}

// --- client harness ----------------------------------------------------------

async function joinClient(name) {
  const client = new Client(endpoint);
  const room = await client.joinOrCreate('arena', { name, pv: PROTOCOL_VERSION, zoneOverride: ZONE_OVERRIDE, matchOverride: { sandbox: true } });
  const ctx = {
    name, room, welcome: null, you: null, seq: 0, lastT: 0,
    goal: { mode: 'idle' },
    minHp: Infinity, sunkBy: 'UNSET', sunkSeen: false,
    outsideSamples: [], // {t, hp} while alive AND outside the CURRENT ring
    firstOutsideLiveT: null, // first frame t strictly outside the LIVE interpolated ring
    firstDamageT: null, // first frame t with hp below full
    outsideLiveFrames: 0, // frames spent outside the live ring (B pins this at 0)
  };
  const frames = new FrameDecoder(); // one per room: it holds the stream's state
  room.onMessage('w', (m) => (ctx.welcome = m));
  room.onMessage('f', (m) => onFrame(ctx, frames.decode(m)));
  return ctx;
}

/** The schema's current ring (ring g as of the last boundary), or null pre-sync.
 *  ABSENCE-gated, not value-gated (sudden death): a fully collapsed ring is a
 *  legal r=0 ring, and reading it as "no data" is the exact inversion the
 *  client-side `|| mapRadius` bug was. */
function curRing(ctx) {
  const s = ctx.room.state;
  return s && typeof s.zoneCurR === 'number' && s.zoneState !== 'idle'
    ? { cx: s.zoneCurCx, cy: s.zoneCurCy, r: s.zoneCurR }
    : null;
}

/** The schema's revealed next ring, or null while zeroed (unrevealed). */
function nextRing(ctx) {
  const s = ctx.room.state;
  return s && typeof s.zoneNextR === 'number' && s.zoneNextR > 0
    ? { cx: s.zoneNextCx, cy: s.zoneNextCy, r: s.zoneNextR }
    : null;
}

/** The LIVE interpolated ring, derived from the schema exactly like a real
 *  client (shared zoneLiveState over the revealed prefix + zoneStartT), with
 *  THIS smoke's override as the timeline cfg. Null pre-start/pre-sync. */
function liveRing(ctx, t) {
  const s = ctx.room.state;
  const cur = curRing(ctx);
  if (!s || s.zoneState === 'idle' || !cur) return null;
  return zoneLiveState(t, s.zoneStartT, cur, nextRing(ctx), ZONE_OVERRIDE).current;
}

function onFrame(ctx, f) {
  ctx.lastT = f.t; // the server-clock stamp the collapse watcher derives its group from
  if (f.you) {
    ctx.you = f.you;
    ctx.minHp = Math.min(ctx.minHp, f.you.hp);
    // Sample while strictly outside the CURRENT (boundary) ring: the live ring
    // is always contained in it, so these samples are unambiguously in-storm.
    const ring = curRing(ctx);
    if (f.you.alive && ring && isOutside(f.you, ring.cx, ring.cy, ring.r)) {
      ctx.outsideSamples.push({ t: f.t, hp: f.you.hp });
    }
    // LIVE-boundary bookkeeping (review FIX 6): storm damage must begin when
    // the hull crosses the INTERPOLATED ring mid-close, not only once the
    // boundary ring is promoted at the beat edge.
    const live = liveRing(ctx, f.t);
    if (live && f.you.alive && isOutside(f.you, live.cx, live.cy, live.r)) {
      if (ctx.firstOutsideLiveT === null) ctx.firstOutsideLiveT = f.t;
      ctx.outsideLiveFrames += 1;
    }
    if (ctx.firstDamageT === null && f.you.hp < FULL_HP) {
      ctx.firstDamageT = f.t;
    }
  }
  for (const e of f.events) {
    if (e.k === 'dmg' && e.id === ctx.room.sessionId) (ctx.dmgSeen ??= []).push({ t: f.t, amount: e.amount, src: e.src ?? e.s });
    if (e.k === 'sunk' && e.id === ctx.room.sessionId) {
      ctx.sunkSeen = true;
      ctx.sunkBy = e.by; // undefined for a storm kill
    }
  }
}

function control(ctx) {
  const inp = { seq: ++ctx.seq, throttle: 0, rudder: 0, aim: 0, fireSeq: 0, aimDist: 0, slot: 0, fireT: 0, actSeq: 0, act: 0, hornSeq: 0, held: false, sec: false };
  const g = ctx.goal;
  if (g.mode === 'goto') steerToward(ctx, inp, g.target, 1);
  ctx.room.sendBytes('i', encodeInput(inp));
}

function steerToward(ctx, inp, target, throttle) {
  if (!ctx.you || !target) return;
  const want = bearing(ctx.you, target);
  inp.rudder = clamp(angleDiff(ctx.you.heading, want) * 3, -1, 1);
  inp.throttle = throttle;
}

function roster(room, id) {
  return room.state.players.get(id);
}

async function pilotUntil(clients, tickFn, done, timeoutMs, label) {
  const start = Date.now();
  while (!done()) {
    for (const c of clients) control(c);
    tickFn?.();
    if (Date.now() - start > timeoutMs) throw new Error(`timeout: ${label}`);
    await sleep(CONFIG.tick.simDtMs);
  }
}

/** Average storm dps across a client's contiguous outside-window samples. */
function measuredDps(samples) {
  if (samples.length < 10) return null;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const secs = (last.t - first.t) / 1000;
  if (secs <= 0) return null;
  return (first.hp - last.hp) / secs;
}

/** circle b fully inside circle a (with a float epsilon)? */
function contained(a, b) {
  return Math.hypot(a.cx - b.cx, a.cy - b.cy) + b.r <= a.r + 1e-3;
}

async function main() {
  const server = bootServer();
  const log = [];
  const fullHp = FULL_HP; // both clients join the default class
  try {
    await waitForServer(15000);
    const a = await joinClient('ZONE-OUT'); // parks near the boundary
    const b = await joinClient('ZONE-IN'); // chases the live ring center
    assert(a.room.roomId === b.room.roomId, 'clients joined different rooms');
    await sleep(400);
    assert(a.welcome && b.welcome, 'missing welcome');

    const mapR = a.welcome.mapRadius;
    // A steers OUTWARD toward the boundary; B chases the CURRENT ring center
    // read off the schema (offset rings — the origin is not the safe point).
    const setGoals = () => {
      const len = a.you ? Math.hypot(a.you.x, a.you.y) || 1 : 1;
      a.goal = { mode: 'goto', target: a.you ? { x: (a.you.x / len) * mapR * 1.5, y: (a.you.y / len) * mapR * 1.5 } : null };
      const ring = curRing(b);
      b.goal = { mode: 'goto', target: ring ? { x: ring.cx, y: ring.cy } : { x: 0, y: 0 } };
    };

    // --- 1+2. beat rhythm + reveal gating across group 0 ---------------------
    const phasesSeen = [];
    let revealedRing = null; // the zoneNext* ring captured during reveal
    const watchZone = () => {
      const state = a.room.state?.zoneState ?? 'idle';
      if (state !== 'idle' && phasesSeen[phasesSeen.length - 1] !== state) phasesSeen.push(state);
      const next = nextRing(a);
      if ((state === 'clear' || state === 'supply') && phasesSeen.length <= 2) {
        assert(next === null, `zoneNext* populated during ${state} (unrevealed geometry leaked)`);
      }
      if (state === 'reveal' && next !== null && revealedRing === null) {
        revealedRing = next;
        const cur = curRing(a);
        assert(cur !== null, 'reveal with no current ring on the schema');
        assert(next.r < cur.r, `revealed ring not smaller (${next.r} vs ${cur.r})`);
        assert(contained(cur, next), 'revealed ring not contained in the current ring');
      }
    };
    await pilotUntil([a, b], () => { setGoals(); watchZone(); },
      () => phasesSeen.includes('closing'), 40000, 'clear->supply->reveal->closing');
    assert(
      JSON.stringify(phasesSeen.slice(0, 4)) === JSON.stringify(BEAT_ORDER),
      `beat order was [${phasesSeen.join(',')}], expected [${BEAT_ORDER.join(',')}]`,
    );
    assert(revealedRing !== null, 'the reveal beat never populated zoneNext*');
    assert(a.minHp === fullHp && b.minHp === fullHp, `storm damage during the pre-close beats (min hp A ${a.minHp} / B ${b.minHp} of ${fullHp}; A dmg ${JSON.stringify(a.dmgSeen ?? [])} B dmg ${JSON.stringify(b.dmgSeen ?? [])})`);
    log.push(`rhythm: ${phasesSeen.slice(0, 4).join(' -> ')}; reveal gated (next zeroed pre-reveal, contained after)`);

    // --- 2b. close completion: the revealed ring becomes the current ring ----
    await pilotUntil([a, b], setGoals, () => {
      const cur = curRing(a);
      return cur !== null && Math.abs(cur.r - revealedRing.r) < 1e-3;
    }, 15000, 'revealed ring becoming current after close 1');
    const cur1 = curRing(a);
    assert(Math.abs(cur1.cx - revealedRing.cx) < 1e-3 && Math.abs(cur1.cy - revealedRing.cy) < 1e-3,
      'close 1 completed onto a different center than the revealed ring');
    assert(nextRing(a) === null, 'zoneNext* not zeroed after the close completed');
    log.push(`close 1: current ring is now the revealed ring (r=${cur1.r.toFixed(0)}u, offset ${Math.hypot(cur1.cx, cur1.cy).toFixed(0)}u)`);

    // --- 3. A storm-dies outside; no killer, no kill credit ------------------
    a.outsideSamples = [];
    b.outsideSamples = [];
    // 150 s (was 90 s): at the 5/10/15/20/25 hp/s ladder (Eric 2026-12-12) a
    // 1000 hp hull parked at the edge sinks at ~t=122 s on 8 s beats — the old
    // 90 s window (to ~t=122 s) had no margin left.
    await pilotUntil([a, b], setGoals, () => a.sunkSeen, 150000, 'A storm death');
    // The sunk EVENT rides the frame message; the roster (kills/deaths) rides
    // the schema patch stream (~50ms cadence). Let the patch land before the
    // roster asserts below — without this they race and flake.
    await sleep(300);

    const dps = measuredDps(a.outsideSamples);
    assert(dps !== null, 'A never logged a contiguous outside window');
    // THE RAMP (Story 9.1, 2026-10-07): the bite is CONFIG.zone.stormDps[k-1] hp/s by close, so
    // a window that straddles a close averages between two rungs — accept any
    // rate inside the ladder's range (the ramp itself is pinned in zone.test).
    const ladder = CONFIG.zone.stormDps;
    const lo = Math.min(...ladder);
    const hi = Math.max(...ladder);
    assert(dps >= lo - 1.0 && dps <= hi + 1.0, `A storm dps ${dps?.toFixed(2)} outside the ramp [${lo}, ${hi}]`);
    // LIVE-boundary honesty (review FIX 6): A's damage must begin when it
    // crossed the INTERPOLATED ring (mid-close), never before it, and not
    // only after the beat-edge ring promotion. Small slop covers the 20Hz
    // frame quantization + a schema patch landing between frames.
    assert(a.firstOutsideLiveT !== null, 'A never observed itself outside the live ring');
    assert(a.firstDamageT !== null, 'A never observed storm damage');
    assert(a.firstDamageT >= a.firstOutsideLiveT - 150,
      `A damaged ${a.firstOutsideLiveT - a.firstDamageT}ms BEFORE crossing the live ring`);
    assert(a.firstDamageT - a.firstOutsideLiveT <= 1500,
      `A's damage began ${a.firstDamageT - a.firstOutsideLiveT}ms after crossing the live ring (late-start regression)`);
    log.push(`live boundary: A crossed at t=${a.firstOutsideLiveT}, first damage at t=${a.firstDamageT} (+${a.firstDamageT - a.firstOutsideLiveT}ms)`);
    assert(a.sunkBy === undefined, `A sunk attributed to ${a.sunkBy} (expected undefined)`);
    assert(roster(a.room, a.room.sessionId).deaths >= 1, 'A death not on roster');
    assert(roster(a.room, a.room.sessionId).kills === 0 && roster(b.room, b.room.sessionId).kills === 0, 'a kill was credited for a storm death');
    log.push(`outside: A decayed ${dps.toFixed(2)} HP/s, sunk by=undefined, no kill credited`);

    // --- 4. B chased the live ring center and never bled ---------------------
    assert(b.minHp === fullHp, `inside ship B lost HP (minHp=${b.minHp})`);
    assert(b.outsideSamples.length === 0, `inside ship B was outside the ring ${b.outsideSamples.length}x`);
    assert(b.outsideLiveFrames === 0, `inside ship B was outside the LIVE ring ${b.outsideLiveFrames} frame(s)`);
    const ringB = curRing(b);
    log.push(`inside: B held the ring center at full HP (cur r=${ringB.r.toFixed(0)}u, center ${Math.hypot(ringB.cx, ringB.cy).toFixed(0)}u off-origin)`);

    // --- 5. SUDDEN DEATH: the final collapse ---------------------------------
    // The claim under test is that the collapse ring's RADIUS never rides the
    // wire: through the whole collapse group zoneNextR stays 0 — the unrevealed
    // sentinel — and the client re-derives the ring from the terminal ring it
    // already holds. Stated precisely, because "nothing new rides the wire" is
    // too strong: at the collapse group's reveal beat syncZoneGeometry does
    // write zoneNextCx/Cy, moving them from ZERO_RING's {0,0} to the terminal
    // ring's centre, which is a schema patch that did not exist before. It
    // discloses NOTHING — that centre is the current ring the client has been
    // holding since 11:00 — and it adds no FIELD, which is what "no new schema
    // field" means. The radius is the channel that would have collided with the
    // sentinel, and it is the one asserted here.
    let terminal = null; // the terminal ring (terminalSightFactor × the formula unit) the collapse group opens on
    // RAW schema read, deliberately NOT through nextRing(): that decoder maps
    // any r <= 0 to null, so asserting it stayed null would be vacuous for a
    // ring whose radius is 0 by construction — it would test the decoder, not
    // the wire.
    //
    // The assertion is keyed to the SERVER's own mirrored phase, not to a group
    // index derived from the client's clock estimate. Sampling by derived group
    // races the boundary: the client's stamp can cross into the collapse group
    // while the server is still finishing the previous group's closing beat,
    // where the terminal ring is legitimately advertised as the next ring.
    //
    // A REVEAL BEAT CARRYING A ZEROED NEXT IS THE DISTINGUISHING OBSERVATION.
    // Every ordinary reveal beat advertises a real radius; only the collapse
    // group's reveal has nothing to advertise, because its next ring IS the
    // zero-radius sentinel and the client rebuilds it instead.
    let zeroedReveals = 0; // reveal-beat frames whose zoneNextR was 0 (must be > 0)
    let maxDrift = 0; // how far the derived live center wandered off it (must be 0)
    let minLiveR = Infinity;
    let hpAtCollapseClose = null;
    let closedCurR = null;
    const watchCollapse = () => {
      const s = b.room.state;
      if (!s || s.zoneState === 'idle' || !b.lastT) return;
      if (Math.floor((b.lastT - s.zoneStartT) / GROUP_MS) < COLLAPSE_GROUP) return;
      const cur = curRing(b);
      if (terminal === null && cur !== null && s.zoneState === 'clear') terminal = { ...cur };
      if (s.zoneState === 'reveal' && (s.zoneNextR ?? 0) === 0) zeroedReveals += 1;
      const live = liveRing(b, b.lastT);
      if (live !== null && terminal !== null) {
        maxDrift = Math.max(maxDrift, Math.hypot(live.cx - terminal.cx, live.cy - terminal.cy));
        if (s.zoneState === 'closing' || s.zoneState === 'closed') minLiveR = Math.min(minLiveR, live.r);
      }
      if (hpAtCollapseClose === null && s.zoneState === 'closing' && b.you) hpAtCollapseClose = b.you.hp;
      if (closedCurR === null && s.zoneState === 'closed') closedCurR = s.zoneCurR;
    };
    await pilotUntil([a, b], () => { setGoals(); watchCollapse(); },
      () => closedCurR !== null, 140000, 'the final collapse');

    assert(terminal !== null, 'never observed the collapse group opening on the terminal ring');
    // The override's own terminal (terminalSightFactor × the shared formula
    // unit — the ringSteps path the dev override still drives), never a
    // literal. (It read `CONFIG.vision.sight` until Story 11.2: sight is a
    // hectometer fact now and no longer sizes the ring.)
    const expectedTerminalR = ZONE_OVERRIDE.terminalSightFactor * ZONE_FORMULA_UNIT_U;
    assert(Math.abs(terminal.r - expectedTerminalR) < 1e-3,
      `the collapse group opened on r=${terminal.r} (expected the ${expectedTerminalR}u terminal ring)`);
    assert(zeroedReveals > 0,
      'never observed a reveal beat with zoneNextR === 0 — the collapse ring must ride as the ZEROED sentinel');
    assert(maxDrift < 1e-6, `the collapse drifted ${maxDrift.toFixed(3)}u off the terminal center (it must be CONCENTRIC)`);
    assert(minLiveR < 1, `the derived live ring only reached r=${minLiveR.toFixed(1)} (it must close to 0)`);
    assert(closedCurR === 0, `schema zoneCurR at full closure was ${closedCurR}, expected exactly 0`);
    assert(hpAtCollapseClose === fullHp,
      `B was already damaged (${hpAtCollapseClose} HP) when the collapse close began — it held the ring center all match`);
    log.push(`collapse: group ${COLLAPSE_GROUP} opened on r=${terminal.r.toFixed(0)}u, next stayed zeroed, drift ${maxDrift.toExponential(1)}u, closed at zoneCurR=${closedCurR}`);

    // ...and with nowhere left to float, even the ship that held the ring
    // center all match takes the storm.
    await pilotUntil([a, b], setGoals, () => b.minHp < fullHp, 15000, 'B bleeding in the fully collapsed storm');
    assert(b.minHp < fullHp, 'B survived a 100% storm map');
    log.push(`all storm: B (on the collapse point, untouched for the whole match) is down to ${b.minHp.toFixed(1)} HP`);

    console.log('ZONE SMOKE OK:', { room: a.room.roomId, seed: a.welcome.mapSeed, trace: log });
    await a.room.leave();
    await b.room.leave();
  } finally {
    killServer(server);
    await sleep(300);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('ZONE SMOKE FAILED:', err.message);
  process.exit(1);
});
