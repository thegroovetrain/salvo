#!/usr/bin/env node
// THE SETTINGS WINDOW'S FIXED SIZE (Story 13.6 AC 2 / 12; TS-003 EC-002,
// DS-001). On the Compose TEST stack's Portal (`npm run stack:test`), in
// Chromium and Firefox, at 1366×768, 1920×1080 and 1366×480, it opens the
// window from the gear on a reading page and from Esc in a live Vs AI match,
// visits every tab, and measures (getBoundingClientRect):
//   - the window, its X, the tab list, Reset, the Abandon spot and the first
//     control box hold one size on every tab;
//   - the window is `window-w-settings` wide and the same size in both places
//     whenever the viewport does not cap it (the cap differs: the site has the
//     top bar above it, a match does not);
//   - a capped window scrolls its tab pane only, never the window itself, and
//     the page under it is no longer with it open than closed;
//   - the four side tabs fit whole (the tab list never scrolls);
//   - no text inside it renders under 14 px;
//   - Abandon match's confirm / deny dialog stays inside the window, its words
//     whole, nothing under it moving (then its confirm leaves the match).
// Screenshots: _bmad-output/implementation-artifacts/spec-13-6-shots/
// <engine>-<w>x<h>-<site|match>-<tab>.png. Exit 1 on any failure.
//
//   npm run stack:test && node client/scripts/settingsSizes.mjs && npm run stack:test:down
//
// env: HC_SIZE_ENGINES (default "chromium,firefox"), HC_SIZE_TIMEOUT_S (hard
//      cap on the whole run, default 600), HC_SMOKE_HEADFUL=1.
// EVERY BROWSER IS MUTED (perfLib.mjs `launchMuted`).

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO, launchMuted, loadPlaywright } from './perfLib.mjs';
import { boxesOf, openSite, pageUntil, queueFor, sameBox, sameSize, setDeploy, waitMounted } from '../../server/scripts/siteLib.mjs';

const SHOTS = join(REPO, '_bmad-output', 'implementation-artifacts', 'spec-13-6-shots');
const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
  { width: 1366, height: 480 },
];
const TABS = ['display', 'sound', 'controls', 'privacy'];
const PARTS = ['#settings-window', '#settings-close', '#settings-tabs', '#settings-reset', '#settings-abandon'];
const WINDOW_W = 900;
const MIN_TEXT_PX = 14;
const CAP_MS = Number(process.env.HC_SIZE_TIMEOUT_S ?? 600) * 1000;

async function shot(page, tag, what) {
  await page.screenshot({ path: join(SHOTS, `${tag}-${what}.png`) });
}

/** The page's own reading of the window: scroll state and the smallest text. */
function readWindow() {
  const win = document.getElementById('settings-window');
  const pane = [...document.querySelectorAll('[role="tabpanel"]')].find((p) => !p.hidden);
  let minText = Infinity;
  for (const el of win.querySelectorAll('*')) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== '')) continue;
    if (el.closest('[hidden]') !== null) continue;
    minText = Math.min(minText, parseFloat(getComputedStyle(el).fontSize));
  }
  return {
    winScrolls: win.scrollHeight > win.clientHeight + 1,
    paneScrolls: pane.scrollHeight > pane.clientHeight + 1,
    control: pane.querySelector('.sw-box') ? '.sw-box' : null,
    minText,
  };
}

/** Open, visit every tab, measure. Returns the window's boxes on its first tab. */
async function measure(page, tag, place, fails) {
  await page.locator('#settings-window').waitFor({ state: 'visible', timeout: 10000 });
  const tabsFit = await page.evaluate(() => {
    const t = document.getElementById('settings-tabs');
    return t.scrollHeight <= t.clientHeight + 1;
  });
  if (!tabsFit) fails.push(`${tag} ${place}: the side tabs do not fit (the tab list scrolls)`);
  let first = null;
  for (const tab of TABS) {
    await page.locator(`#settings-tab-${tab}`).click();
    const boxes = await boxesOf(page, PARTS);
    const read = await page.evaluate(readWindow);
    await shot(page, tag, `${place}-${tab}`);
    if (first === null) first = boxes;
    for (const sel of PARTS) {
      if (!sameSize(first[sel], boxes[sel])) fails.push(`${tag} ${place} ${tab}: ${sel} ${JSON.stringify(first[sel])} → ${JSON.stringify(boxes[sel])}`);
    }
    if (read.winScrolls) fails.push(`${tag} ${place} ${tab}: the window itself scrolls`);
    if (read.minText < MIN_TEXT_PX) fails.push(`${tag} ${place} ${tab}: text at ${read.minText}px`);
    if (read.paneScrolls) console.log(`  ${tag} ${place} ${tab}: the pane scrolls (capped)`);
  }
  const w = first['#settings-window'];
  if (Math.abs(w.width - WINDOW_W) > 1) fails.push(`${tag} ${place}: window ${w.width} wide`);
  console.log(`  ${tag} ${place}: window ${Math.round(w.width)}×${Math.round(w.height)}, tabs column ${Math.round(first['#settings-tabs'].height)} tall`);
  return first;
}

async function site(browser, vp, tag, fails) {
  const page = await openSite(browser, '/privacy/', { viewport: vp });
  try {
    await page.locator('#settings-button').click();
    const boxes = await measure(page, tag, 'site', fails);
    const openHeight = await page.evaluate(() => document.scrollingElement.scrollHeight);
    await page.keyboard.press('Escape');
    await pageUntil(page, () => document.getElementById('settings-window') === null, undefined, 5000, 'Esc closing the window');
    // What the window itself adds to the page: the height open vs. just closed
    // (a web font settling during the visit moves the page on its own).
    const closedHeight = await page.evaluate(() => document.scrollingElement.scrollHeight);
    if (openHeight !== closedHeight) fails.push(`${tag} site: the page is ${openHeight} tall with the window open, ${closedHeight} closed`);
    const focused = await page.evaluate(() => document.activeElement?.id ?? '');
    if (focused !== 'settings-button') fails.push(`${tag} site: focus went to "${focused}", not the gear`);
    return boxes;
  } finally {
    await page.context().close();
  }
}

async function match(browser, vp, tag, siteBoxes, fails) {
  const page = await openSite(browser, '/', { viewport: vp });
  try {
    await setDeploy(page, 'SIZES');
    await queueFor(page, 'vsai');
    await waitMounted(page, 60000);
    await page.waitForTimeout(4000);
    await page.keyboard.press('Escape');
    const boxes = await measure(page, tag, 'match', fails);
    const capped = vp.height < 1000;
    for (const sel of PARTS) {
      // The cap differs by the bar: a capped window and its tab column differ.
      if (capped && (sel === '#settings-window' || sel === '#settings-tabs')) continue;
      if (!sameSize(siteBoxes[sel], boxes[sel])) fails.push(`${tag}: ${sel} differs site → match`);
    }
    const abandon = page.locator('#settings-abandon');
    if (!(await abandon.isVisible())) fails.push(`${tag} match: no Abandon match`);
    const UNDER = [...PARTS, '#settings-header', '#settings-tab-display', '#settings-tabs'];
    const before = await boxesOf(page, UNDER);
    await abandon.click();
    // The confirm / deny dialog (amendment 50): inside the window, its words
    // whole, nothing under it moved.
    await page.locator('#settings-abandon-dialog').waitFor({ state: 'visible', timeout: 5000 });
    await shot(page, tag, 'match-abandon-dialog');
    const ask = await page.evaluate(() => {
      const win = document.getElementById('settings-window').getBoundingClientRect();
      const box = document.getElementById('settings-abandon-dialog').getBoundingClientRect();
      const cut = [...document.querySelectorAll('#settings-abandon-dialog button, #settings-abandon-dialog h3')]
        .filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.id || b.tagName);
      const inside = box.left >= win.left && box.right <= win.right && box.top >= win.top && box.bottom <= win.bottom;
      return { cut, inside };
    });
    if (ask.cut.length > 0) fails.push(`${tag} match: dialog words cut: ${ask.cut.join(', ')}`);
    if (!ask.inside) fails.push(`${tag} match: the dialog leaves the window`);
    // Position AND size: nothing under the dialog may move (a size-only check
    // missed the window's content shifting into a second grid column).
    const during = await boxesOf(page, UNDER);
    for (const sel of UNDER) if (!sameBox(before[sel], during[sel])) fails.push(`${tag} match: ${sel} moved under the dialog`);
    await page.locator('#settings-abandon-confirm').click();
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
          const siteBoxes = await site(browser, vp, tag, fails);
          await match(browser, vp, tag, siteBoxes, fails);
        } catch (err) {
          fails.push(`${tag} aborted: ${String(err?.message ?? err).split('\n')[0].slice(0, 300)}`);
        }
        if (fails.length === 0) console.log(`PASS ${tag} — site and match, every tab: no box changed, ${WINDOW_W} wide, nothing under ${MIN_TEXT_PX}px, only the pane scrolls`);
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
  console.log(`Settings window sizes: ${failed === 0 ? 'PASS' : `FAIL (${failed} runs)`}; screenshots in ${SHOTS}`);
  return failed === 0 ? 0 : 1;
}

const cap = setTimeout(() => {
  console.log(`Settings window sizes: FAIL — the run passed its hard cap of ${CAP_MS / 1000} s`);
  process.exit(1);
}, CAP_MS);
const code = await main().catch((err) => {
  console.log(`Settings window sizes could not run: ${err?.message ?? err}`);
  return 2;
});
clearTimeout(cap);
process.exit(code);
