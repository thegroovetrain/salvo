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
//   bar      #play-slot[data-state=idle|queued|starting|lobby]
//            [data-queue-state=<QUEUE_STATE>] > #play-button, #play-queued,
//            #play-word, #play-timer, #play-queues, #play-leave;
//            #setup-button (aria-disabled while queued / in a lobby)
//   dialog   #queue-modal (lazy chunk) — tabs, kinds, size ticks, Let's go,
//            Create, the code field, Join, the reserved failure lines
//   lobby    /lobby/CODE — #lobby-code, #lobby-ready, #lobby-start, …
//   picker   #front-ship-picker (lazy chunk)
//   game     html.hc-game, a canvas in #app, the address /play/<id>

import { readFile } from 'node:fs/promises';
import { QUEUE_CANCELLABLE, QUEUE_EVENT } from '@salvo/shared';
import { REPO, portalUrl } from './stackLib.mjs';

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
 * once the slot reads `queued` (the dialog closed) or the page is already in the
 * match (a Vs AI on a stocked map is there in a blink); throws the words on the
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
      if (location.pathname.startsWith('/play/')) return 'queued';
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

// --- the queue's state machine (epic-13 amendment 39) ---------------------------

/** The site's own words (`client/src/site/copy.ts`, Node-safe: a type import
 *  only), transpiled and imported as they are built — a smoke compares the
 *  screen with these, never with a literal of its own. */
export async function siteCopy() {
  const { transform } = await import('esbuild');
  const source = await readFile(`${REPO}/client/src/site/copy.ts`, 'utf8');
  const { code } = await transform(source, { loader: 'ts', format: 'esm' });
  return await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

/** A queue stream's trail: each `state` event's name, then `seat` / `failed`
 *  / `gone` — consecutive repeats folded (a SEARCHING whose count changed is
 *  still SEARCHING). `events` are `{ event, data }`. */
export function stateTrail(events) {
  const out = [];
  for (const e of events) {
    const name = e.event === QUEUE_EVENT.state ? e.data.state : e.event;
    if (name !== QUEUE_EVENT.status && out.at(-1) !== name) out.push(name);
  }
  return out;
}

/** Whether `trail` reads `pattern` exactly: names in order, a trailing `?`
 *  marks one that may be missing. */
export function trailReads(trail, pattern) {
  const re = pattern.map((t) => (t.endsWith('?') ? `(?:${t.slice(0, -1)} )?` : `${t} `)).join('');
  // A server that announced room may still refuse (`link.host.refused full`),
  // so (WAITING_FOR_SERVER → ALLOCATING_SERVER) may repeat any number of times:
  // each round followed by another WAITING_FOR_SERVER is folded away.
  const flat = trail.map((t) => `${t} `).join('').replace(/(?:WAITING_FOR_SERVER ALLOCATING_SERVER )+(?=WAITING_FOR_SERVER )/g, '');
  return new RegExp(`^${re}$`).test(flat);
}

/** Throw unless `trail` reads `pattern` (see trailReads). */
export function assertTrail(trail, pattern, label) {
  if (!trailReads(trail, pattern)) throw new Error(`${label}: the queue states read [${trail.join(' → ')}], expected [${pattern.join(' → ')}]`);
}

/**
 * Follow the play slot's `data-queue-state` across every document the page
 * loads (an init script + a MutationObserver; a page swap or a reload
 * re-installs it). Each change lands in the returned array as
 * `{ state, word, fits, timer, queues, leave }` — what the slot showed with
 * it (`leave`: the X's computed visibility; `fits`: `#play-word` not cut —
 * scrollWidth <= clientWidth; `word`: '' for a state only passed
 * through inside one paint, whose face nobody saw). `state` null = no queue
 * state shows.
 */
export async function followSlot(page) {
  const seen = [];
  await page.exposeFunction('__hcSlotState', (snap) => {
    if (seen.at(-1)?.state !== snap.state || snap.word !== '') seen.push(snap);
  });
  await page.addInitScript(() => {
    // The X's own click marks the slot as leaving (see clickLeave): the client
    // hides the X while the leave answers are in flight, so faces recorded
    // from the click until the slot goes idle are exempt from the X rule.
    document.addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('#play-leave')) window.__hcLeaving = true;
    }, true);
    // A document that opens with a stored queue re-attaches to it: the client
    // keeps the X hidden until the stream's first `state` (queueClient
    // runningMayLeave), so its QUEUE_JOINING face is exempt from the X rule.
    let reattached = false;
    try {
      reattached = sessionStorage.getItem('hullcracker.queue') !== null;
    } catch {
      reattached = false;
    }
    const read = () => {
      const slot = document.querySelector('#play-slot');
      if (slot?.dataset.queueState === undefined) window.__hcLeaving = false;
      // Line 2 reads "00:42 · 3/12" (amendment 39 l): a separator dot,
      // whichever element carries it, is not part of the timer or the count.
      const text = (id) => (document.querySelector(id)?.textContent ?? '').replace(/^[\s·]+|[\s·]+$/g, '');
      const leave = document.querySelector('#play-leave');
      const word = document.querySelector('#play-word');
      return {
        state: slot?.dataset.queueState ?? null,
        fits: word === null ? null : word.scrollWidth <= word.clientWidth,
        word: text('#play-word'),
        timer: text('#play-timer'),
        queues: text('#play-queues'),
        leave: leave === null ? null : getComputedStyle(leave).visibility,
        leaving: window.__hcLeaving === true || (reattached && slot?.dataset.queueState === 'QUEUE_JOINING'),
      };
    };
    const watch = () => {
      const slot = document.querySelector('#play-slot');
      if (slot === null) return;
      new MutationObserver((records) => {
        // States passed through inside one batch: each record's old value is
        // the state before it; the batch's last is the slot as it stands.
        for (const r of records.slice(1)) window.__hcSlotState({ state: r.oldValue, word: '', timer: '', queues: '', leave: null });
        window.__hcSlotState(read());
      }).observe(slot, { attributes: true, attributeFilter: ['data-queue-state'], attributeOldValue: true });
      window.__hcSlotState(read());
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch);
    else watch();
  });
  return seen;
}

/**
 * Answer the page's queue join and queue stream itself (Playwright routes), so
 * a slot state the stack cannot hold still — MATCH_FOUND, ALLOCATING_SERVER,
 * a `failed` — can be shown on purpose. The join hands back a made-up ticket
 * (the real pool is never touched); every stream request is answered with the
 * events of `fake.events` (`[[event, data], …]`), the body then ending — the
 * page re-opens it, so a lone `state` simply holds. `fake.stop()` removes the
 * routes. The answers carry the Meta API's CORS headers for the Portal.
 */
export async function fakeQueue(page) {
  const { randomBytes } = await import('node:crypto');
  const origin = new URL(portalUrl('/')).origin;
  const cors = {
    'access-control-allow-origin': origin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': '*, authorization, content-type, x-hc-ticket',
    'access-control-max-age': '0',
    'cache-control': 'no-store',
  };
  const fake = { events: [], streams: 0, ticket: randomBytes(24).toString('base64url') };
  const preflight = (route) => route.request().method() === 'OPTIONS' && (route.fulfill({ status: 204, headers: cors }), true);
  const join = (route) => preflight(route) || route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ ticket: fake.ticket }) });
  const stream = (route) => {
    if (preflight(route)) return;
    fake.streams++;
    const body = fake.events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('');
    route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body });
  };
  await page.route('**/queue/join', join);
  await page.route('**/queue/stream', stream);
  fake.stop = async () => {
    await page.unroute('**/queue/join', join);
    await page.unroute('**/queue/stream', stream);
  };
  return fake;
}

/** Whether `#play-word` shows its words whole (not cut with …): its content
 *  is no wider than its box. The top line holds only the words and the X
 *  (amendment 39 l — the timer moved to line 2), and the X shows in every
 *  state before the game (39 j), so this is the words beside the X. */
export async function wordFits(page) {
  return await page.evaluate(() => {
    const el = document.querySelector('#play-word');
    if (el === null) return { fits: false, word: null, scrollWidth: 0, clientWidth: 0 };
    return { fits: el.scrollWidth <= el.clientWidth, word: (el.textContent ?? '').trim(), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
  });
}

/** A line-2 part as the slot shows it (`#play-timer`, `#play-queues`), the
 *  separator dot of "00:42 · 3/12" (amendment 39 l) stripped. */
export const slotText = (text) => (text ?? '').replace(/^[\s·]+|[\s·]+$/g, '');
/** The counter (`humanCount/maxPlayers`) and the timer (MM:SS), stripped. */
export const COUNT_RE = /^\d+\/\d+$/;
export const TIMER_RE = /^\d\d:\d\d$/;

/** The face rules of amendment 39 Q3 (+ j, l), on every face the slot showed:
 *  the timer only SEARCHING → FINALIZING_LOBBY, the counter only SEARCHING /
 *  EXPANDING_SEARCH (both on line 2), the X visible exactly in
 *  QUEUE_CANCELLABLE — every state before the game starts, CONNECTING
 *  included (39 j). */
export function assertFaces(faces, label) {
  const TIMED = ['SEARCHING', 'EXPANDING_SEARCH', 'FINALIZING_LOBBY'];
  const COUNTED = ['SEARCHING', 'EXPANDING_SEARCH'];
  for (const f of faces) {
    if (f.state === null || f.word === '') continue;
    const at = `${label}, ${f.state}`;
    if (!TIMED.includes(f.state) && f.timer !== '') throw new Error(`${at}: the timer shows "${f.timer}"`);
    if (COUNTED.includes(f.state) ? !COUNT_RE.test(f.queues) : f.queues !== '') throw new Error(`${at}: the counter reads "${f.queues}"`);
    const visible = f.leave === 'visible';
    if (f.leaving === true) continue; // after the X click, the X is hidden while the leave is in flight
    if (visible !== QUEUE_CANCELLABLE.includes(f.state)) throw new Error(`${at}: the X is ${f.leave}`);
  }
}

export { sleep };
