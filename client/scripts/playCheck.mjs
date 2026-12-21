#!/usr/bin/env node
// THE REAL-MATCH FREEZE CHECK (Story 11.2 follow-up 3).
//
// The bug it guards: a throw inside Pixi's own render (a live alpha-mask
// sprite's texture source destroyed under the pooled mask effect) froze the
// client on a half-drawn frame for good — the ticker never requested another
// frame, so input stopped riding the wire and the hull held its last rudder.
// It surfaced only in a REAL match, zooming / speeding across a fog raster size
// step, which no staged scene reached. So this check plays one.
//
// It plays on the Compose TEST stack (`npm run stack:test`): the built Portal
// at http://localhost:5183 (its site and its game build), the stack's Meta API
// and game servers (Story 13.5: the game client has no home any more — the
// play flow is the site's). It opens the site on START_PAGE (a page that is
// not the front page, so the way home is proved), sets the callsign in the
// ship picker, plays Vs AI · Solo from the Play dialog, waits for the game to
// mount at /play/<id> and for the buzzer, then for at least RUN_S seconds:
// presses W, holds A / D in turn, wheel-zooms out in bursts to the whole board
// and back in, works the X / Z zoom keys, pans the camera with a middle drag
// and the held arrows and snaps it home with Space (Story 11.8). Then it
// leaves the way a captain does — Esc → ABANDON MATCH (armed, then
// confirmed), the same way-out chain as RETURN TO PORT — and the page must be
// START_PAGE again with the site's bar. It FAILS (exit 1) on
//   - any `pageerror` or console error;
//   - a lost game WebGL context, an incomplete framebuffer, or a GPU allocation
//     over the GL budget (glProbe.mjs, the glBudget.mjs rules);
//   - a frozen loop: a FREEZE_MS window with no input message sent while the
//     own hull is afloat, or with no draw call;
//   - the way out not landing on START_PAGE.
// at device scale factor 2, viewports 1440×900 and 1536×850, in Chromium and —
// when Playwright's Firefox is installed — Firefox.
//
//   npm run stack:test
//   node client/scripts/playCheck.mjs
//   npm run stack:test:down
//
// env: HC_PLAY_ENGINES — comma list (default "chromium,firefox"; a missing
//      engine is reported and skipped), HC_PLAY_RUN_S — seconds of play after
//      the buzzer (default 45, floor 40), HC_PLAY_BUZZ_S — seconds from the
//      first frame to the buzzer (default 16), HC_PLAY_PORTAL — the Portal
//      (default the test stack's http://localhost:5183), HC_PLAY_START — the
//      page the captain starts from (default /guide/), HC_GL_ARGS —
//      Chromium flags (as glBudget.mjs), HC_PLAY_HEADFUL=1 — show the browser,
//      HC_PLAY_TIMEOUT_S — the hard cap on the whole run (default 900).
//
// EVERY BROWSER IT LAUNCHES IS MUTED (perfLib.mjs `launchMuted`: the engine's
// mute switch plus an init script that routes every realtime AudioContext into
// a gain-0 node — the game's audio graph still builds and runs, silently).

import { FrameDecoder } from '@salvo/shared';
import { loadPlaywright, launchMuted } from './perfLib.mjs';
import { CONSOLE_BAD, instrument, judgeGlRecord } from './glProbe.mjs';
import { assertFaces, assertTrail, followSlot, openSite, pageUntil, queueFor, setDeploy, waitMounted } from '../../server/scripts/siteLib.mjs';

const PORTAL = (process.env.HC_PLAY_PORTAL ?? 'http://localhost:5183').replace(/\/$/, '');
const START_PAGE = process.env.HC_PLAY_START ?? '/guide/';
const RUN_TIMEOUT_MS = Number(process.env.HC_PLAY_TIMEOUT_S ?? 900) * 1000;

const DPR = 2;
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1536, height: 850 },
];
const RUN_S = Math.max(40, Number(process.env.HC_PLAY_RUN_S ?? 45));
const BUZZ_S = Number(process.env.HC_PLAY_BUZZ_S ?? 16);
/** A loop that sends no input (afloat) or draws nothing for this long is frozen. */
const FREEZE_MS = 3000;
const POLL_MS = 500;

const DEFAULT_ARGS = process.platform === 'darwin'
  ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
  : ['--enable-unsafe-swiftshader'];

const ROOM_DATA_BYTES = 17; // Colyseus protocol code for sendBytes messages

/** A Colyseus ROOM_DATA_BYTES message as { type, body } (body = the raw bytes), or null. */
function msgType(buf) {
  if (!buf || buf[0] !== ROOM_DATA_BYTES) return null;
  const t = buf[1];
  if ((t & 0xe0) !== 0xa0) return null; // a fixstr type, as 'f' and 'i' are
  const len = t & 0x1f;
  return { type: String.fromCharCode(...buf.subarray(2, 2 + len)), body: buf.subarray(2 + len) };
}

function watchSockets(page, st, failures) {
  page.on('websocket', (ws) => {
    const decoder = new FrameDecoder(); // one per socket: it holds the stream's state
    ws.on('framesent', ({ payload }) => {
      if (typeof payload === 'string') return;
      if (msgType(payload)?.type === 'i') st.inputs++;
    });
    ws.on('framereceived', ({ payload }) => {
      if (typeof payload === 'string') return;
      const m = msgType(payload);
      if (m?.type !== 'f') return;
      st.frames++;
      st.firstFrameMs ??= Date.now();
      let frame;
      try {
        frame = decoder.decode(m.body);
      } catch (err) {
        failures.push(`frame did not decode: ${err.message}`);
        return;
      }
      const you = frame.you;
      st.afloat = !frame.spec && you != null && you.alive !== false && !you.sinking;
    });
  });
}

/** From START_PAGE on the site: the callsign in the ship picker, then Vs AI ·
 *  Solo from the Play dialog; resolves once the game has mounted. */
async function enterSolo(page) {
  await openSite(null, START_PAGE, { page });
  await setDeploy(page, 'playcheck');
  await queueFor(page, 'vsai');
  return await waitMounted(page, 60000, 'the game mounting on the seat');
}

/** The way out: Esc opens settings, ABANDON MATCH armed then confirmed; the
 *  page must come back to START_PAGE with the site's bar. */
async function leaveToPort(page) {
  await page.keyboard.press('Escape');
  const abandon = page.locator('#settings-abandon');
  await abandon.waitFor({ state: 'visible', timeout: 10000 });
  await abandon.click();
  await page.locator('#settings-abandon-confirm').click(); // the confirm / deny dialog (amendment 50)
  await pageUntil(
    page,
    (start) => location.pathname === start && document.querySelector('#play-slot')?.dataset.state === 'idle' && !document.documentElement.classList.contains('hc-game'),
    START_PAGE,
    20000,
    `the way out landing on ${START_PAGE}`,
  );
}

/** The play script after the buzzer: [second, label, action]. */
function timeline(page, vp) {
  const cx = Math.round(vp.width / 2);
  const cy = Math.round(vp.height / 2);
  const wheel = (dy) => page.mouse.wheel(0, dy);
  const burst = (dy, n) => page.evaluate(([d, k, x, y]) => {
    for (let i = 0; i < k; i++) window.dispatchEvent(new WheelEvent('wheel', { deltaY: d, clientX: x, clientY: y, bubbles: true }));
  }, [dy, n, cx, cy]);
  const keys = async (k, n) => { for (let i = 0; i < n; i++) { await page.keyboard.press(k); await page.waitForTimeout(30); } };
  const tl = [];
  for (let s = 0; s < RUN_S; s += 20) {
    tl.push([s, 'W x3', () => keys('KeyW', 3)]);
    tl.push([s + 1, 'D down', () => page.keyboard.down('KeyD')]);
    tl.push([s + 2, 'wheel out x5', async () => { for (let i = 0; i < 5; i++) { await wheel(120); await page.waitForTimeout(150); } }]);
    tl.push([s + 4, 'wheel burst out 40 (whole board)', () => burst(120, 40)]);
    tl.push([s + 6, 'D up, A down', async () => { await page.keyboard.up('KeyD'); await page.keyboard.down('KeyA'); }]);
    tl.push([s + 7, 'wheel burst in 40', () => burst(-120, 40)]);
    tl.push([s + 9, 'Z x40 (out)', () => keys('KeyZ', 40)]);
    tl.push([s + 12, 'X x60 (in)', () => keys('KeyX', 60)]);
    // Story 11.8: the free camera — a middle drag and held arrows pan the map
    // (the hull may leave the screen; the fog and rain must cover a panned
    // view), the wheel then zooms out and in PANNED, and Space snaps home.
    tl.push([s + 14, 'middle drag + arrows pan', async () => {
      await page.mouse.move(cx, cy);
      await page.mouse.down({ button: 'middle' });
      for (let i = 1; i <= 10; i++) { await page.mouse.move(cx - 40 * i, cy - 25 * i); await page.waitForTimeout(30); }
      await page.mouse.up({ button: 'middle' });
      await page.keyboard.down('ArrowLeft');
      await page.waitForTimeout(500);
      await page.keyboard.up('ArrowLeft');
      await page.keyboard.down('ArrowUp');
      await page.waitForTimeout(400);
      await page.keyboard.up('ArrowUp');
    }]);
    tl.push([s + 15, 'A up, D down', async () => { await page.keyboard.up('KeyA'); await page.keyboard.down('KeyD'); }]);
    tl.push([s + 16, 'wheel out x8, in x8', async () => {
      for (let i = 0; i < 8; i++) { await wheel(120); await page.waitForTimeout(100); }
      for (let i = 0; i < 8; i++) { await wheel(-120); await page.waitForTimeout(100); }
    }]);
    tl.push([s + 18, 'Space (camera home)', () => page.keyboard.press('Space')]);
    tl.push([s + 19, 'D up', () => page.keyboard.up('KeyD')]);
  }
  return tl.filter((e) => e[0] < RUN_S).sort((a, b) => a[0] - b[0]);
}

/** Sample input and draw counters; record any FREEZE_MS stall. */
async function sample(page, st, failures) {
  const draws = await page.evaluate(() => window.__glb?.draws ?? 0).catch(() => st.lastDraws);
  const now = Date.now();
  if (draws !== st.lastDraws) { st.lastDraws = draws; st.drawAt = now; }
  if (st.inputs !== st.lastInputs || !st.afloat) { st.lastInputs = st.inputs; st.inputAt = now; }
  if (now - st.drawAt > FREEZE_MS && !st.drawFrozen) {
    st.drawFrozen = true;
    failures.push(`frozen loop: no draw call for ${now - st.drawAt} ms at +${((now - st.buzzMs) / 1000).toFixed(1)} s`);
  }
  if (now - st.inputAt > FREEZE_MS && !st.inputFrozen) {
    st.inputFrozen = true;
    failures.push(`frozen loop: no input message for ${now - st.inputAt} ms while afloat at +${((now - st.buzzMs) / 1000).toFixed(1)} s`);
  }
}

async function play(page, vp, st, failures) {
  const t0 = Date.now();
  while (st.firstFrameMs === null && Date.now() - t0 < 150000) await page.waitForTimeout(500);
  if (st.firstFrameMs === null) throw new Error('no match frame within 150 s');
  st.buzzMs = st.firstFrameMs + BUZZ_S * 1000;
  while (Date.now() < st.buzzMs) await page.waitForTimeout(250);
  await page.evaluate(() => { window.__glbPhase = 'play'; });
  await page.mouse.move(Math.round(vp.width / 2) + 200, Math.round(vp.height / 2) - 150);
  st.drawAt = st.inputAt = Date.now();
  const tl = timeline(page, vp);
  const inputs0 = st.inputs;
  let nextPoll = Date.now();
  while (Date.now() - st.buzzMs < RUN_S * 1000) {
    const sec = (Date.now() - st.buzzMs) / 1000;
    while (tl.length && tl[0][0] <= sec) await tl.shift()[2]();
    if (Date.now() >= nextPoll) {
      await sample(page, st, failures);
      nextPoll = Date.now() + POLL_MS;
    }
    await page.waitForTimeout(50);
  }
  for (const k of ['KeyA', 'KeyD']) await page.keyboard.up(k).catch(() => {});
  return st.inputs - inputs0;
}

async function runOne(browser, vp, engine) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: DPR });
  const page = await ctx.newPage();
  await page.addInitScript(instrument);
  const failures = [];
  const st = { inputs: 0, frames: 0, firstFrameMs: null, afloat: false, lastDraws: -1, lastInputs: -1, drawAt: 0, inputAt: 0, buzzMs: 0 };
  page.on('pageerror', (e) => failures.push(`pageerror: ${e.message.slice(0, 300)}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || CONSOLE_BAD.test(m.text())) failures.push(`console.${m.type()}: ${m.text().slice(0, 300)}`);
  });
  page.on('crash', () => failures.push('page crashed'));
  watchSockets(page, st, failures);
  const faces = await followSlot(page);
  let sent = 0;
  let slot = '—';
  try {
    const roomId = await enterSolo(page);
    // The slot's queue states on the way (amendment 39): a solo with room —
    // the join, at most the ask, then the seat; every face per Q3.
    const trail = faces.map((f) => f.state).filter((s) => s !== null).filter((s, i, all) => s !== all[i - 1]);
    slot = trail.join(' → ');
    try {
      assertTrail(trail, ['QUEUE_JOINING?', 'WAITING_FOR_SERVER?', 'ALLOCATING_SERVER?', 'CONNECTING'], 'the Vs AI slot');
      assertFaces(faces, 'the Vs AI slot');
    } catch (err) {
      failures.push(err.message);
    }
    sent = await play(page, vp, st, failures);
    const rec = await page.evaluate(() => JSON.parse(JSON.stringify(window.__glb)));
    const gl = judgeGlRecord(rec);
    failures.push(...gl.failures);
    await leaveToPort(page);
    const after = await page.locator('#play-slot').getAttribute('data-queue-state');
    if (after !== null) failures.push(`back on the site the slot still reads queue state ${after}`);
    return { tag: `${engine} ${DPR}x ${vp.width}x${vp.height}`, failures: [...new Set(failures)], sent, frames: st.frames, afloat: st.afloat, worst: gl.worst, renderer: gl.renderer, roomId, slot, home: new URL(page.url()).pathname };
  } catch (e) {
    failures.push(`run aborted: ${String(e).slice(0, 300)}`);
    return { tag: `${engine} ${DPR}x ${vp.width}x${vp.height}`, failures: [...new Set(failures)], sent, frames: st.frames, afloat: st.afloat, worst: null, renderer: null };
  } finally {
    await ctx.close().catch(() => {});
  }
}

function launchOpts(engine) {
  const opts = { headless: process.env.HC_PLAY_HEADFUL !== '1' };
  if (engine === 'chromium') opts.args = process.env.HC_GL_ARGS ? process.env.HC_GL_ARGS.split(' ').filter(Boolean) : DEFAULT_ARGS;
  return opts;
}

function print(run) {
  const w = run.worst ? `${run.worst.kind} ${run.worst.w}x${run.worst.h}` : 'none';
  console.log(`\n[${run.tag}] renderer: ${run.renderer}`);
  console.log(`  slot states: [${run.slot ?? '—'}]`);
  console.log(`  match /play/${run.roomId ?? '?'}, frames received: ${run.frames}, inputs sent during play: ${run.sent}, afloat at end: ${run.afloat}, largest allocation: ${w}, way out landed on: ${run.home ?? '—'}`);
  if (run.failures.length === 0) console.log('  PASS');
  else {
    console.log(`  FAIL (${run.failures.length}):`);
    for (const f of run.failures.slice(0, 20)) console.log(`    - ${f}`);
  }
}

async function main() {
  const up = await fetch(`${PORTAL}/`, { signal: AbortSignal.timeout(10000) }).catch(() => null);
  if (!up?.ok) {
    console.error(`The Portal at ${PORTAL} is not answering. Bring the test stack up: npm run stack:test`);
    return 2;
  }
  const pw = await loadPlaywright();
  if (!pw) {
    console.error('playwright-core not found. Set HC_PLAYWRIGHT=/path/to/playwright-core/index.mjs');
    return 2;
  }
  const engines = (process.env.HC_PLAY_ENGINES ?? 'chromium,firefox').split(',').map((s) => s.trim()).filter(Boolean);
  console.log(`site ${PORTAL}${START_PAGE}; ${RUN_S} s of play per run`);
  let failed = 0;
  let ran = 0;
  for (const engine of engines) {
    let browser;
    try {
      browser = await launchMuted(pw, engine, launchOpts(engine)); // muted: switch + init script (perfLib)
    } catch (e) {
      console.log(`\n[${engine}] SKIPPED — not launchable here: ${String(e).split('\n')[0].slice(0, 200)}`);
      continue;
    }
    try {
      for (const vp of VIEWPORTS) {
        const run = await runOne(browser, vp, engine);
        ran++;
        if (run.failures.length > 0) failed++;
        print(run);
      }
    } finally {
      await browser.close().catch(() => {});
    }
  }
  console.log(`\nPlay check: ${ran > 0 && failed === 0 ? 'PASS' : `FAIL (${failed} of ${ran} runs)`}`);
  return ran > 0 && failed === 0 ? 0 : 1;
}

const cap = setTimeout(() => {
  console.log(`\nPlay check: FAIL — the run passed its hard cap of ${RUN_TIMEOUT_MS / 1000} s`);
  process.exit(1);
}, RUN_TIMEOUT_MS);
const code = await main();
clearTimeout(cap);
process.exit(code);
