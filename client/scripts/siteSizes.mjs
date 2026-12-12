#!/usr/bin/env node
// THE SITE'S FIXED SIZES (Story 13.5 AC: "fixed sizes hold at 1366×768,
// 1920×1080, ~1366×480"). Nothing on the play flow resizes or shifts its
// neighbors when its state changes (design: play slot 300×52 in every state,
// setup button the same size disabled, the Play dialog one size on both tabs,
// the ship picker one size for every ship, the lobby page's boxes the same for
// host and guest and through ready / bot fill / start).
//
// On the Compose TEST stack's Portal (`npm run stack:test`), in Chromium and
// Firefox, at each window size it measures (getBoundingClientRect) and
// screenshots:
//   slot      #play-slot + #setup-button idle, queued (Casual · Solo; then X),
//             and in a lobby — position AND size must hold; and in each queue
//             state the slot can show (amendment 39): SEARCHING for real, then
//             EXPANDING_SEARCH, FINALIZING_LOBBY, MATCH_FOUND,
//             WAITING_FOR_SERVER and ALLOCATING_SERVER held on purpose by the
//             page's own answers to the queue join and stream (siteLib
//             `fakeQueue`; the stack cannot hold them still) — in every one
//             the box holds, the face obeys Q3 / j / l (the X in every state
//             before the game; the timer and count on line 2) and the word,
//             beside the X on the top line, is NOT cut (`#play-word`
//             scrollWidth <= clientWidth); QUEUE_JOINING and CONNECTING are
//             checked as they pass (followSlot): word whole, X shown
//   dialog    #queue-modal on Matchmaking (Casual, then Vs AI) and Private lobby
//   picker    #front-ship-picker with every ship picked
//   lobby     /lobby/CODE as host and as guest; host Ready, host bot fill on
//   game      Vs AI · Solo mounted (a screenshot; then ABANDON MATCH home)
// Screenshots: _bmad-output/implementation-artifacts/spec-13-5-shots/
// <engine>-<w>x<h>-<what>.png (`slot-<STATE>` per queue state). Exit 1 on any
// box that changed or any word cut.
//
//   npm run stack:test && node client/scripts/siteSizes.mjs && npm run stack:test:down
//
// env: HC_SIZE_ENGINES (default "chromium,firefox"), HC_SIZE_TIMEOUT_S (hard
//      cap on the whole run, default 900), HC_SMOKE_HEADFUL=1.
// EVERY BROWSER IS MUTED (perfLib.mjs `launchMuted`).

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO, launchMuted, loadPlaywright } from './perfLib.mjs';
import {
  assertFaces, boxesOf, createLobby, fakeQueue, followSlot, joinLobby, openDialog, openSite, pageUntil, queueFor, sameBox, sameSize, setDeploy, waitMounted,
  waitSlot, wordFits,
} from '../../server/scripts/siteLib.mjs';

const SHOTS = join(REPO, '_bmad-output', 'implementation-artifacts', 'spec-13-5-shots');
const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
  { width: 1366, height: 480 },
];
const SHIP_IDS = ['yamato', 'bismarck', 'warspite', 'iowa'];
const BAR = ['#play-slot', '#setup-button'];
const LOBBY = [
  '#lobby-left', '#lobby-right', '#lobby-code', '#lobby-copy-link', '#lobby-host-line', '#lobby-seed-box', '#lobby-bot-fill-box',
  '#lobby-start-cell', '#lobby-ready', '#lobby-leave', '#lobby-start-hint', '#lobby-count', '#lobby-countdown', '#lobby-berths',
  ...BAR,
];
const CAP_MS = Number(process.env.HC_SIZE_TIMEOUT_S ?? 900) * 1000;
/** The queue states held on purpose, each with the event the Meta API would
 *  push for it (shared/src/metaApi.ts QueueStateEvent). */
const HELD_STATES = [
  { state: 'EXPANDING_SEARCH', elapsedSeconds: 75, humanCount: 9, maxPlayers: 16 },
  { state: 'FINALIZING_LOBBY' },
  { state: 'MATCH_FOUND', matchId: 'sizes' },
  { state: 'WAITING_FOR_SERVER', queuePosition: 3 },
  { state: 'ALLOCATING_SERVER' },
];
/** Every word-fit reading, for the summary: `${tag} ${STATE}` → fits. */
const fitLog = [];

/** Compare two box sets: every selector in `a` must have the same size (and
 *  position when `pos`) in `b`. Returns the differences as text. */
function diff(label, a, b, pos = false) {
  const out = [];
  for (const [sel, box] of Object.entries(a)) {
    const other = b[sel];
    const ok = pos ? sameBox(box, other) : sameSize(box, other);
    if (!ok) out.push(`${label}: ${sel} ${JSON.stringify(box)} → ${JSON.stringify(other ?? null)}`);
  }
  return out;
}

async function newPage(browser, vp) {
  return await (await browser.newContext({ viewport: vp })).newPage();
}

async function shot(page, tag, what) {
  await page.screenshot({ path: join(SHOTS, `${tag}-${what}.png`) });
}

/** The bar idle → queued → X; the dialog's two tabs and two kinds; the picker. */
async function barDialogPicker(browser, vp, tag, fails) {
  const page = await newPage(browser, vp);
  const faces = await followSlot(page);
  try {
    await openSite(null, '/', { page });
    await setDeploy(page, 'sizes');
    const idle = await boxesOf(page, BAR);

    // the picker, every ship
    await page.locator('#setup-button').click();
    await page.locator('#front-ship-picker').waitFor({ state: 'visible', timeout: 15000 });
    let first = null;
    for (const id of SHIP_IDS) {
      await page.locator(`#front-ship-picker-ship-${id}`).click();
      const b = await boxesOf(page, ['#front-ship-picker']);
      if (first === null) first = b;
      else fails.push(...diff(`${tag} picker ${id} vs ${SHIP_IDS[0]}`, first, b, true));
      if (id === SHIP_IDS[0]) await shot(page, tag, 'picker');
    }
    await page.locator('#front-ship-picker-cancel').click();
    await page.locator('#front-ship-picker').waitFor({ state: 'detached', timeout: 5000 });

    // the dialog: Matchmaking (Casual, Vs AI) and Private lobby
    await openDialog(page, 'matchmaking');
    await page.locator('#queue-modal-kind button[data-kind="casual"]').click();
    const mm = await boxesOf(page, ['#queue-modal']);
    await shot(page, tag, 'dialog-matchmaking');
    await page.locator('#queue-modal-kind button[data-kind="vsai"]').click();
    fails.push(...diff(`${tag} dialog Vs AI vs Casual`, mm, await boxesOf(page, ['#queue-modal']), true));
    await page.locator('#queue-modal-kind button[data-kind="casual"]').click();
    await page.locator('#play-tab-lobby').click();
    fails.push(...diff(`${tag} dialog Private lobby vs Matchmaking`, mm, await boxesOf(page, ['#queue-modal']), true));
    await shot(page, tag, 'dialog-lobby');
    await page.locator('#queue-modal-close').click();
    await page.locator('#queue-modal').waitFor({ state: 'detached', timeout: 5000 });

    // the slot queued (SEARCHING, for real), then X
    await queueFor(page, 'casual');
    await pageUntil(page, () => document.querySelector('#play-slot')?.dataset.queueState === 'SEARCHING', undefined, 10000, 'the slot reading SEARCHING');
    await page.waitForTimeout(1200);
    fails.push(...diff(`${tag} bar queued vs idle`, idle, await boxesOf(page, BAR), true));
    await checkWord(page, tag, 'SEARCHING', fails);
    await shot(page, tag, 'slot-SEARCHING');
    await page.locator('#play-leave').click();
    await waitSlot(page, 'idle', 5000);
    fails.push(...diff(`${tag} bar after X vs idle`, idle, await boxesOf(page, BAR), true));

    // the states the stack cannot hold still, held by the page's own answers
    const fake = await fakeQueue(page);
    try {
      for (const ev of HELD_STATES) {
        fake.events = [['state', ev]];
        await queueFor(page, 'casual');
        await pageUntil(page, (s) => document.querySelector('#play-slot')?.dataset.queueState === s, ev.state, 10000, `the slot reading ${ev.state}`);
        await page.waitForTimeout(400);
        fails.push(...diff(`${tag} bar ${ev.state} vs idle`, idle, await boxesOf(page, BAR), true));
        await checkWord(page, tag, ev.state, fails);
        await shot(page, tag, `slot-${ev.state}`);
        fake.events = [['gone', {}]];
        await waitSlot(page, 'idle', 15000);
      }
    } finally {
      await fake.stop();
    }
    try {
      assertFaces(faces, `${tag} slot`);
    } catch (err) {
      fails.push(err.message);
    }
    for (const f of faces) {
      if (f.word !== '' && f.fits === false) fails.push(`${tag} ${f.state}: the word "${f.word}" is cut`);
    }
    return idle;
  } finally {
    await page.context().close();
  }
}

/** The slot's word in `state` is whole (scrollWidth <= clientWidth) and its
 *  face obeys amendment 39 Q3. */
async function checkWord(page, tag, state, fails) {
  const fit = await wordFits(page);
  fitLog.push(`${tag} ${state} "${fit.word}" ${fit.scrollWidth}/${fit.clientWidth} ${fit.fits ? 'fits' : 'CUT'}`);
  if (!fit.fits) fails.push(`${tag} ${state}: the word "${fit.word}" is cut (scrollWidth ${fit.scrollWidth} > clientWidth ${fit.clientWidth})`);
  const qs = await page.locator('#play-slot').getAttribute('data-queue-state');
  if (qs !== state) fails.push(`${tag}: the slot reads ${qs}, not ${state}`);
}

/** The lobby page as host and guest, through Ready and bot fill; then both leave. */
async function lobby(browser, vp, tag, idleBar, fails) {
  const host = await newPage(browser, vp);
  const guest = await newPage(browser, vp);
  try {
    await openSite(null, '/', { page: host });
    await setDeploy(host, 'sizehost');
    await openSite(null, '/', { page: guest });
    await setDeploy(guest, 'sizeguest');
    const code = await createLobby(host);
    await joinLobby(guest, code);
    await pageUntil(host, () => document.querySelectorAll('#lobby-berths li.lobby-berth:not([data-state="empty"])').length === 2, undefined, 15000, 'two aboard');
    const h0 = await boxesOf(host, LOBBY);
    const g0 = await boxesOf(guest, LOBBY);
    fails.push(...diff(`${tag} lobby guest vs host`, h0, g0, true));
    fails.push(...diff(`${tag} bar in a lobby vs idle`, idleBar, await boxesOf(host, BAR), true));
    await shot(host, tag, 'lobby-host');
    await shot(guest, tag, 'lobby-guest');
    await host.locator('#lobby-ready').click();
    await pageUntil(guest, () => document.querySelector('#lobby-berths li.lobby-berth[data-state="ready"]') !== null, undefined, 10000, 'the host reading ready');
    fails.push(...diff(`${tag} lobby host after Ready`, h0, await boxesOf(host, LOBBY), true));
    fails.push(...diff(`${tag} lobby guest after host Ready`, g0, await boxesOf(guest, LOBBY), true));
    await host.locator('#lobby-bot-fill').click();
    await pageUntil(guest, () => document.querySelector('#lobby-bot-fill')?.getAttribute('aria-checked') === 'true', undefined, 10000, 'bot fill reaching the guest');
    fails.push(...diff(`${tag} lobby host after bot fill`, h0, await boxesOf(host, LOBBY), true));
    fails.push(...diff(`${tag} lobby guest after bot fill`, g0, await boxesOf(guest, LOBBY), true));
    for (const p of [guest, host]) {
      await p.locator('#lobby-leave').click();
      await pageUntil(p, () => !location.pathname.startsWith('/lobby/'), undefined, 10000, 'Leave leaving the lobby page');
    }
  } finally {
    await host.context().close();
    await guest.context().close();
  }
}

/** Vs AI · Solo mounted: a screenshot, then ABANDON MATCH home. */
async function game(browser, vp, tag, fails) {
  const page = await newPage(browser, vp);
  const faces = await followSlot(page);
  try {
    await openSite(null, '/', { page });
    await setDeploy(page, 'sizegame');
    await queueFor(page, 'vsai');
    await waitMounted(page, 60000);
    // The words passed on the way (QUEUE_JOINING, CONNECTING): never cut, and
    // the X shown (amendment 39 j: CONNECTING too — it aborts the load).
    try {
      assertFaces(faces, `${tag} slot on the way to the game`);
    } catch (err) {
      fails.push(err.message);
    }
    for (const f of faces) {
      if (f.word === '') continue;
      if (f.fits === false) fails.push(`${tag} ${f.state}: the word "${f.word}" is cut`);
      if (['QUEUE_JOINING', 'CONNECTING'].includes(f.state) && !fitLog.some((l) => l.startsWith(`${tag} ${f.state} `))) fitLog.push(`${tag} ${f.state} "${f.word}" ${f.fits ? 'fits' : 'CUT'} (in passing)`);
    }
    await page.waitForTimeout(4000);
    await shot(page, tag, 'game-mounted');
    await page.keyboard.press('Escape');
    const abandon = page.locator('#settings-abandon');
    await abandon.waitFor({ state: 'visible', timeout: 10000 });
    await abandon.click();
    await page.locator('#settings-abandon-confirm').click(); // the confirm / deny dialog (amendment 50)
    await pageUntil(page, () => location.pathname === '/' && document.querySelector('#play-slot') !== null, undefined, 20000, 'abandon landing home');
  } finally {
    await page.context().close();
  }
}

async function main() {
  const pw = await loadPlaywright();
  if (!pw) throw new Error('playwright-core not found');
  mkdirSync(SHOTS, { recursive: true });
  const engines = (process.env.HC_SIZE_ENGINES ?? 'chromium,firefox').split(',').map((s) => s.trim()).filter(Boolean);
  let failed = 0;
  for (const engine of engines) {
    const browser = await launchMuted(pw, engine, { headless: process.env.HC_SMOKE_HEADFUL !== '1' });
    try {
      for (const vp of SIZES) {
        const tag = `${engine}-${vp.width}x${vp.height}`;
        const fails = [];
        try {
          const idle = await barDialogPicker(browser, vp, tag, fails);
          await lobby(browser, vp, tag, idle, fails);
          await game(browser, vp, tag, fails);
        } catch (err) {
          fails.push(`${tag} aborted: ${String(err?.message ?? err).split('\n')[0].slice(0, 300)}`);
        }
        if (fails.length === 0) console.log(`PASS ${tag} — bar idle/queued/after X/in a lobby and in SEARCHING + ${HELD_STATES.map((h) => h.state).join(', ')} (box held, word whole, face per Q3), dialog both tabs + both kinds, picker × ${SHIP_IDS.length} ships, lobby host = guest through Ready and bot fill: no box changed; game mounted`);
        else {
          failed++;
          console.log(`FAIL ${tag}`);
          for (const f of fails) console.log(`  - ${f}`);
        }
      }
    } finally {
      await browser.close().catch(() => {});
    }
  }
  console.log('Word fit (#play-word scrollWidth/clientWidth):');
  for (const l of fitLog) console.log(`  ${l}`);
  console.log(`Fixed sizes: ${failed === 0 ? 'PASS' : `FAIL (${failed} runs)`}; screenshots in ${SHOTS}`);
  return failed === 0 ? 0 : 1;
}

const cap = setTimeout(() => {
  console.log(`Fixed sizes: FAIL — the run passed its hard cap of ${CAP_MS / 1000} s`);
  process.exit(1);
}, CAP_MS);
const code = await main().catch((err) => {
  console.log(`Fixed sizes could not run: ${err?.message ?? err}`);
  return 2;
});
clearTimeout(cap);
process.exit(code);
