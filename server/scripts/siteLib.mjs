// THE SITE'S PLAY FLOW, AS A SMOKE DRIVES IT (Story 13.5, R13). Since 13.5 the
// game client has no home, queue window, lobby window or class select: the
// play flow is on the site (the Portal's `/`), and the game mounts only on the
// seat, at `/play/<match id>`. Every browser step of the stack smokes and
// `client/scripts/playCheck.mjs` drives it through these helpers.
//
// STABLE HOOKS ONLY: ids and `data-*` the site writes for exactly this
// (`site/play/dialog.ts` DIALOG_IDS, `site/play/slot.ts`, `site/pages.ts`
// lobby markup, `site/picker/view.ts`). Never the words on screen — those are
// Eric's to change.
//
//   bar      #play-slot[data-state=idle|queued|lobby] > #play-button,
//            #play-queued, #play-timer, #play-queues, #play-leave;
//            #setup-button (aria-disabled while queued / in a lobby)
//   dialog   #queue-modal (lazy chunk) — tabs, kinds, size ticks, Let's go,
//            Create, the code field, Join, the reserved failure lines
//   lobby    /lobby/CODE — #lobby-code, #lobby-ready, #lobby-start, …
//   picker   #front-ship-picker (lazy chunk)
//   game     html.hc-game, a canvas in #app, the address /play/<id>

import { portalUrl } from './stackLib.mjs';

export const SLOT = '#play-slot';
export const DIALOG = '#queue-modal';
export const PICKER = '#front-ship-picker';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Wait for `fn()` in the page to be truthy; returns its value. */
export async function pageUntil(page, fn, arg, timeoutMs, label) {
  try {
    const handle = await page.waitForFunction(fn, arg, { timeout: timeoutMs, polling: 100 });
    return await handle.jsonValue();
  } catch (err) {
    throw new Error(`timed out: ${label} (${String(err?.message ?? err).split('\n')[0].slice(0, 160)})`);
  }
}

/** A fresh context (its own storage) on a site page; the site's module has run
 *  when `load` fires (module scripts run before it). */
export async function openSite(browser, path = '/', { viewport = { width: 1366, height: 768 }, page: given = null } = {}) {
  const page = given ?? (await (await browser.newContext({ viewport })).newPage());
  await page.goto(portalUrl(path), { waitUntil: 'load', timeout: 60000 });
  await page.locator(SLOT).waitFor({ state: 'visible', timeout: 15000 });
  return page;
}

/** The play slot's state (`idle` | `queued` | `lobby`). */
export const slotState = (page) => page.locator(SLOT).getAttribute('data-state');

/** Wait for the slot to read `state`. */
export async function waitSlot(page, state, timeoutMs = 15000) {
  await pageUntil(page, (s) => document.querySelector('#play-slot')?.dataset.state === s, state, timeoutMs, `the play slot reading "${state}"`);
}

/** The ship picker: open it from the setup button, set the callsign (and a
 *  ship, when given), Confirm. The bar repaints at once. */
export async function setDeploy(page, name, ship = null) {
  await page.locator('#setup-button').click();
  await page.locator(PICKER).waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('#front-ship-picker-name').fill(name);
  if (ship !== null) await page.locator(`#front-ship-picker-ship-${ship}`).click();
  await page.locator('#front-ship-picker-confirm').click();
  await page.locator(PICKER).waitFor({ state: 'detached', timeout: 5000 });
}

/** PLAY → the Play dialog (its chunk loads on the first press). */
export async function openDialog(page, tab = 'matchmaking') {
  await page.locator('#play-button').click();
  await page.locator(DIALOG).waitFor({ state: 'visible', timeout: 15000 });
  if (tab === 'lobby') await page.locator('#play-tab-lobby').click();
  else await page.locator('#play-tab-matchmaking').click();
}

/** The text of a reserved failure line ('' when it holds none). */
export async function lineText(page, id) {
  const loc = page.locator(`#${id}`);
  return (await loc.count()) === 0 ? '' : ((await loc.textContent()) ?? '').trim();
}

/**
 * Matchmaking: pick `kind` (`casual` | `vsai`), Solo ticked, Let's go. Resolves
 * once the slot reads `queued` (the dialog closed); throws the words on the
 * reserved line under Let's go when the door refused.
 */
export async function queueFor(page, kind) {
  await openDialog(page, 'matchmaking');
  await page.locator(`#queue-modal-kind button[data-kind="${kind}"]`).click();
  await pageUntil(page, (k) => document.querySelector(`#queue-modal-kind button[data-kind="${k}"]`)?.getAttribute('aria-pressed') === 'true', kind, 5000, `${kind} picked`);
  const solo = page.locator('#queue-modal-size input[data-size="solo"]');
  if (!(await solo.isChecked())) await solo.check();
  await page.locator('#queue-modal-go').click();
  const outcome = await pageUntil(
    page,
    () => {
      if (document.querySelector('#play-slot')?.dataset.state === 'queued' && document.querySelector('#queue-modal') === null) return 'queued';
      const fail = document.querySelector('#queue-modal-error')?.textContent?.trim() ?? '';
      return fail === '' ? null : `refused: ${fail}`;
    },
    undefined,
    20000,
    `Let's go (${kind}) queuing`,
  );
  if (outcome !== 'queued') throw new Error(`Let's go (${kind}) — ${outcome}`);
}

/** Private lobby → Create: resolves with the code once `/lobby/CODE` shows it. */
export async function createLobby(page) {
  await openDialog(page, 'lobby');
  await page.locator('#play-lobby-create').click();
  return await lobbyLanded(page, '#play-lobby-create-error', 'Create');
}

/** Private lobby → the code typed → Join: resolves once `/lobby/CODE` shows it. */
export async function joinLobby(page, code) {
  await openDialog(page, 'lobby');
  await page.locator('#play-lobby-code').fill(code);
  await page.locator('#play-lobby-join').click();
  return await lobbyLanded(page, '#play-lobby-error', 'Join');
}

async function lobbyLanded(page, errorSel, what) {
  const outcome = await pageUntil(
    page,
    (sel) => {
      const m = /^\/lobby\/([A-Z]+)$/.exec(location.pathname);
      const code = document.querySelector('#lobby-code')?.textContent?.trim() ?? '';
      if (m && code === m[1] && document.querySelector('#lobby-berths li.lobby-berth:not([data-state="empty"])')) return `ok:${code}`;
      const fail = document.querySelector(sel)?.textContent?.trim() ?? '';
      return fail === '' ? null : `refused: ${fail}`;
    },
    errorSel,
    20000,
    `${what} landing on the lobby page`,
  );
  if (!outcome.startsWith('ok:')) throw new Error(`${what} — ${outcome}`);
  return outcome.slice(3);
}

/** The lobby page's berths that hold a captain. */
export const aboardCount = (page) => page.locator('#lobby-berths li.lobby-berth:not([data-state="empty"])').count();

/** The game mounted on the seat: html.hc-game, a canvas in #app, /play/<id>.
 *  Resolves with the match id the address names. Fails fast, naming it, when
 *  the queue ends without a seat (the slot back to PLAY on the same page —
 *  e.g. the Meta API pushed `failed` because the game server's host answer
 *  was later than LINK_TIMING.hostTimeoutMs). */
export async function waitMounted(page, timeoutMs = 60000, label = 'the game mounting') {
  const got = await pageUntil(
    page,
    () => {
      const m = /^\/play\/([^/]+)$/.exec(location.pathname);
      if (m && document.documentElement.classList.contains('hc-game') && document.querySelector('#app canvas') && document.querySelector('.site-bar') === null) {
        return `ok:${decodeURIComponent(m[1])}`;
      }
      return document.querySelector('#play-slot')?.dataset.state === 'idle' ? 'idle' : null;
    },
    undefined,
    timeoutMs,
    label,
  );
  if (got === 'idle') throw new Error(`${label}: the queue ended without a seat — the play slot went back to PLAY on ${new URL(page.url()).pathname}`);
  return got.slice(3);
}

/** Watch a page's game sockets: `seen.socket` (the address), `seen.arena`
 *  (address/room), `seen.frames` (binary frames received). */
export function watchGame(page, gameAddresses, seen = { socket: null, arena: null, frames: 0 }) {
  page.on('websocket', (ws) => {
    const address = gameAddresses.find((a) => ws.url().startsWith(`ws://${a}/`));
    if (!address) return;
    seen.socket = address;
    seen.arena = `${address}/${new URL(ws.url()).pathname.split('/').filter(Boolean).at(-1)}`;
    ws.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') seen.frames++;
    });
  });
  return seen;
}

/** The box of every selector that exists, keyed by selector, measured with
 *  the window scrolled to the top — a page Playwright scrolled to reach a
 *  control (a short window) must not read as a moved box. */
export async function boxesOf(page, selectors) {
  return await page.evaluate((sels) => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const out = {};
    for (const s of sels) {
      const el = document.querySelector(s);
      if (el === null) continue;
      const r = el.getBoundingClientRect();
      out[s] = { x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, width: Math.round(r.width * 10) / 10, height: Math.round(r.height * 10) / 10 };
    }
    return out;
  }, selectors);
}

/** Within half a pixel: subpixel layout rounding (seen in Firefox) is not a move. */
const near = (p, q) => Math.abs(p - q) <= 0.5;
export const sameSize = (a, b) => a != null && b != null && near(a.width, b.width) && near(a.height, b.height);
export const sameBox = (a, b) => sameSize(a, b) && near(a.x, b.x) && near(a.y, b.y);

export { sleep };
