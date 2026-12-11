// THE SITE FRAME'S BEHAVIOR (Story 13.4, T2 / T5; AC 2, 6; amendment 25) —
// the menu's keyboard and pointer paths, Front's bar on scroll, the server
// tooltip, Front's title screen and live count and the setup button, on the
// REAL served Front document. Behavior and structure only: no copy, token,
// size, interval or ruled number is pinned.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LivenessPayload, LivenessServer } from '@salvo/shared';
import { DEFAULT_CLASS_ID, SHIP_CLASS_IDS } from '@salvo/shared';
import { crawlableDocument } from '../seo/crawlable.js';
import { SITE_PAGES } from '../seo/site.js';
import { LEAVE_GRACE_MS, menuEls, startBarScroll, startMenu } from '../site/menu.js';
import { startSwap } from '../site/swap.js';
import { updatesSection } from '../site/pages.js';
import { serverTipEls, startServerTip, type PingDeps } from '../site/serverTip.js';
import { forgetApiName, rememberLiveness, startFront, startLiveCount, type OpenLiveStream } from '../site/live.js';
import { paintSetupButton } from '../site/setup.js';
import { SHIPS } from '../site/links.js';
import { API_ROW_NAME, PING_UNKNOWN } from '../site/copy.js';
import { serverHealth } from '../site/serverHealth.js';
import { CLASS_KEY, NAME_KEY } from '../util/savedSetup.js';
import { HOME_TAGLINES } from '../ui/taglines.js';

function frontHtml(): string {
  const page = SITE_PAGES.find((p) => p.key === 'front');
  if (page === undefined) throw new Error('front');
  const abs = join(process.cwd(), page.sourceSuffix.replace(/^\/client\//, ''));
  return crawlableDocument(readFileSync(abs, 'utf8'), abs, { version: '9.9.9', community: [] });
}

function loadFront(): void {
  const doc = new DOMParser().parseFromString(frontHtml(), 'text/html');
  document.body.replaceWith(document.importNode(doc.body, true));
}

/** Swap to the served Front with the real page swap, as Back / Forward does. */
async function swapToFront(): Promise<void> {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  const html = frontHtml();
  const swapper = startSwap({
    starters: {},
    fetchImpl: (async () => new Response(html, { status: 200, headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch,
    navigate: () => {
      throw new Error('the swap fell back to a navigation');
    },
  });
  teardown.push(() => swapper.destroy());
  await swapper.go(new URL('/', location.href), false);
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

const server = (name: string, address: string, status: LivenessServer['status'] = 'online'): LivenessServer => ({ name, address, status });

function payload(servers: LivenessServer[], playersOnline = 3): LivenessPayload {
  return {
    playersOnline,
    liveGames: 1,
    serverNow: Date.now(),
    queue: null,
    modes: { standard: { players: 0, games: 0 }, soloVsAi: { players: 0, games: 0 } },
    servers,
  } as LivenessPayload;
}

let teardown: (() => void)[] = [];

/** A stand-in for the live stream (pushed, never polled — amendment 37):
 *  `push` delivers what the Meta API would; null = the stream dropped. */
interface FakeLive {
  open: OpenLiveStream;
  push(payload: LivenessPayload | null): void;
  stopped: boolean;
}
function fakeLive(): FakeLive {
  let deliver: (payload: LivenessPayload | null) => void = () => undefined;
  const live: FakeLive = {
    stopped: false,
    push: (payload) => deliver(payload),
    open: (on) => {
      deliver = on;
      return { stop: () => void (live.stopped = true) };
    },
  };
  return live;
}

beforeEach(() => {
  loadFront();
  rememberLiveness(null);
  forgetApiName();
  localStorage.clear();
});

afterEach(() => {
  for (const t of teardown) t();
  teardown = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// --- the menu -------------------------------------------------------------------

describe('the menu', () => {
  type Els = NonNullable<ReturnType<typeof menuEls>>;
  function start(): Els {
    const els = menuEls();
    if (els === null) throw new Error('the frame has no menu hooks');
    teardown.push(startMenu(els));
    return els;
  }
  const key = (el: Element, k: string): void => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const links = (list: HTMLElement): HTMLElement[] => [...list.children].map((li) => li.querySelector<HTMLElement>(':scope > a') as HTMLElement);
  const rows = (els: Els): HTMLElement[] => links(els.panel.querySelector('ul') as HTMLElement);
  const isOpen = (el: HTMLElement): boolean => el.dataset.open === 'true';
  /** Open the panel from the keyboard: focus lands on its first row. */
  const keyOpen = (els: Els): void => {
    els.button.focus();
    key(els.button, 'ArrowDown');
  };

  it('is a real button with aria-expanded, first in the bar, controlling a Main nav panel', () => {
    const served = menuEls() as Els;
    // Served without a disclosure state (with scripting off CSS opens things
    // and nothing would update it); the script writes it at start.
    for (const opener of [served.button, served.guideRow, served.shipsRow]) expect(opener.hasAttribute('aria-expanded')).toBe(false);
    const els = start();
    for (const opener of [els.button, els.guideRow, els.shipsRow]) expect(opener.getAttribute('aria-expanded')).toBe('false');
    expect(els.button.tagName).toBe('BUTTON');
    expect(els.button.getAttribute('aria-label')).toBeTruthy();
    expect(els.button.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById(els.button.getAttribute('aria-controls') ?? '')).toBe(els.panel);
    expect(els.panel.matches('nav[aria-label="Main"]')).toBe(true);
    expect(document.querySelector('.site-bar a, .site-bar button')).toBe(els.button);
    for (const list of [els.topics, els.shipsList]) expect(list.getAttribute('role')).toBe('menu');
  });

  it('starts closed, its level items out of the Tab order', () => {
    const els = start();
    expect(isOpen(els.wrap)).toBe(false);
    for (const a of [...links(els.topics), ...links(els.shipsList)]) expect(a.tabIndex).toBe(-1);
  });

  it('opens on a click and closes on a second click', () => {
    const els = start();
    els.button.click();
    expect(isOpen(els.wrap)).toBe(true);
    expect(els.button.getAttribute('aria-expanded')).toBe('true');
    els.button.click();
    expect(isOpen(els.wrap)).toBe(false);
    expect(els.button.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes on a press outside it, and not on a press inside it', () => {
    const els = start();
    els.button.click();
    els.panel.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(isOpen(els.wrap)).toBe(true);
    document.getElementById('page')?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(isOpen(els.wrap)).toBe(false);
  });

  it('closes on Esc, returning focus to the button when it was inside', () => {
    const els = start();
    els.button.click();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(isOpen(els.wrap)).toBe(false);
    keyOpen(els);
    expect(document.activeElement).toBe(rows(els)[0]);
    key(document.activeElement as Element, 'Escape');
    expect(isOpen(els.wrap)).toBe(false);
    expect(document.activeElement).toBe(els.button);
  });

  it('a pick closes it', () => {
    const els = start();
    els.button.click();
    const pick = rows(els)[rows(els).length - 1];
    pick.addEventListener('click', (e) => e.preventDefault(), { once: true });
    pick.click();
    expect(isOpen(els.wrap)).toBe(false);
  });

  it('a pick from the keyboard moves focus to the button before the panel hides', () => {
    const els = start();
    keyOpen(els);
    const pick = rows(els)[rows(els).length - 1];
    pick.focus();
    pick.addEventListener('click', (e) => e.preventDefault(), { once: true });
    pick.click(); // Enter on a link arrives as its click
    expect(isOpen(els.wrap)).toBe(false);
    expect(document.activeElement).toBe(els.button);
  });

  it('Up / Down move through the rows and wrap', () => {
    const els = start();
    const list = rows(els);
    keyOpen(els);
    key(document.activeElement as Element, 'ArrowUp');
    expect(document.activeElement).toBe(list[list.length - 1]);
    key(document.activeElement as Element, 'ArrowDown');
    expect(document.activeElement).toBe(list[0]);
  });

  it('Guide opens its topics on hover and on focus, and closes them when left', () => {
    vi.useFakeTimers();
    const els = start();
    els.button.click();
    els.guide.dispatchEvent(new Event('pointerenter'));
    expect(isOpen(els.guide)).toBe(true);
    expect(els.guideRow.getAttribute('aria-expanded')).toBe('true');
    els.guide.dispatchEvent(new Event('pointerleave'));
    vi.advanceTimersByTime(LEAVE_GRACE_MS);
    expect(isOpen(els.guide)).toBe(false);
    keyOpen(els);
    while (document.activeElement !== els.guideRow) key(document.activeElement as Element, 'ArrowDown');
    expect(isOpen(els.guide)).toBe(true);
    key(els.guideRow, 'ArrowDown');
    expect(isOpen(els.guide)).toBe(false);
  });

  it('Right on Guide and on Ships opens each level and focuses its first item; Left closes it and goes back', () => {
    const els = start();
    keyOpen(els);
    els.guideRow.focus();
    key(els.guideRow, 'ArrowRight');
    expect(document.activeElement).toBe(links(els.topics)[0]);
    els.shipsRow.focus();
    expect(isOpen(els.ships)).toBe(true);
    key(els.shipsRow, 'ArrowRight');
    expect(document.activeElement).toBe(links(els.shipsList)[0]);
    key(document.activeElement as Element, 'ArrowUp');
    expect(document.activeElement).toBe(links(els.shipsList)[links(els.shipsList).length - 1]);
    key(document.activeElement as Element, 'ArrowLeft');
    expect(isOpen(els.ships)).toBe(false);
    expect(document.activeElement).toBe(els.shipsRow);
    key(els.shipsRow, 'ArrowLeft');
    expect(isOpen(els.guide)).toBe(false);
    expect(document.activeElement).toBe(els.guideRow);
    expect(isOpen(els.wrap)).toBe(true);
  });

  it('Esc from a level closes everything', () => {
    const els = start();
    keyOpen(els);
    els.guideRow.focus();
    key(els.guideRow, 'ArrowRight');
    els.shipsRow.focus();
    key(els.shipsRow, 'ArrowRight');
    key(document.activeElement as Element, 'Escape');
    for (const el of [els.wrap, els.guide, els.ships]) expect(isOpen(el)).toBe(false);
    expect(document.activeElement).toBe(els.button);
  });

  it('closes when focus leaves it', () => {
    const els = start();
    keyOpen(els);
    (document.querySelector<HTMLElement>('#play-slot') as HTMLElement).focus();
    expect(isOpen(els.wrap)).toBe(false);
  });

  // A straight move from a row to a lower item of its level crosses the rows
  // under the row first, so the pointer leaves the row's item before it
  // reaches the level (which is inside that item).
  it.each([
    ['Guide', (els: Els) => els.guide],
    ['Ships', (els: Els) => els.ships],
  ])('%s stays open while the pointer crosses the rows under it to its level, and closes once it stays away', (_name, itemOf) => {
    vi.useFakeTimers();
    const els = start();
    els.button.click();
    els.guide.dispatchEvent(new Event('pointerenter'));
    const item = itemOf(els);
    item.dispatchEvent(new Event('pointerenter'));
    item.dispatchEvent(new Event('pointerleave')); // over the next row
    vi.advanceTimersByTime(LEAVE_GRACE_MS / 2);
    expect(isOpen(item)).toBe(true);
    item.dispatchEvent(new Event('pointerenter')); // into the level
    vi.advanceTimersByTime(LEAVE_GRACE_MS * 3);
    expect(isOpen(item)).toBe(true);
    item.dispatchEvent(new Event('pointerleave')); // and away for good
    vi.advanceTimersByTime(LEAVE_GRACE_MS);
    expect(isOpen(item)).toBe(false);
    expect(isOpen(els.wrap)).toBe(true);
  });

  it('keeps the ships level beside "Ships" when the topics list is scrolled', () => {
    const els = start();
    els.button.click();
    els.guide.dispatchEvent(new Event('pointerenter'));
    let scrolled = 60;
    Object.defineProperty(els.topics, 'scrollTop', { configurable: true, get: () => scrolled });
    els.ships.dispatchEvent(new Event('pointerenter'));
    const lift = els.ships.querySelector<HTMLElement>('.pop-lift') as HTMLElement;
    const shift = (): string => lift.style.getPropertyValue('--lift-y');
    expect(shift()).toBe(`${-60}px`);
    scrolled = 20;
    els.topics.dispatchEvent(new Event('scroll'));
    expect(shift()).toBe(`${-20}px`);
  });

  it('a press inside it does not read as focus leaving (a clicked link that takes no focus)', () => {
    const els = start();
    keyOpen(els);
    const row = rows(els)[rows(els).length - 1];
    row.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    row.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    expect(isOpen(els.wrap)).toBe(true);
    document.dispatchEvent(new Event('pointerup'));
    rows(els)[0].focus();
    rows(els)[0].dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    expect(isOpen(els.wrap)).toBe(false);
  });

  it('a page swap closes it and its levels (Back / Forward too)', async () => {
    const els = start();
    // Opened with the pointer, focus outside it (a press on the button takes
    // none), so the swap moving focus to the new heading is no focus leave.
    (document.querySelector<HTMLElement>('#play-slot') as HTMLElement).focus();
    els.button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    els.guide.dispatchEvent(new Event('pointerenter'));
    els.ships.dispatchEvent(new Event('pointerenter'));
    expect(isOpen(els.wrap)).toBe(true);
    await swapToFront();
    for (const el of [els.wrap, els.guide, els.ships]) expect(isOpen(el)).toBe(false);
    expect(els.button.getAttribute('aria-expanded')).toBe('false');
  });
});

// --- Front's bar on scroll ------------------------------------------------------

describe("Front's top bar on scroll", () => {
  it('is served in its top state and marks itself scrolled once the page leaves its top', () => {
    const bar = document.querySelector<HTMLElement>('.site-bar') as HTMLElement;
    expect(bar.hasAttribute('data-scrolled')).toBe(false);
    const y = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(0);
    teardown.push(startBarScroll(bar));
    expect(bar.hasAttribute('data-scrolled')).toBe(false);
    y.mockReturnValue(300);
    window.dispatchEvent(new Event('scroll'));
    expect(bar.hasAttribute('data-scrolled')).toBe(true);
    y.mockReturnValue(0);
    window.dispatchEvent(new Event('scroll'));
    expect(bar.hasAttribute('data-scrolled')).toBe(false);
  });

  it('reads the position again when a page swap commits, with no scroll event', async () => {
    const bar = document.querySelector<HTMLElement>('.site-bar') as HTMLElement;
    const y = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(0);
    teardown.push(startBarScroll(bar));
    y.mockReturnValue(300); // the entry's restored position
    await swapToFront();
    expect(bar.hasAttribute('data-scrolled')).toBe(true);
  });
});

// --- the server tooltip ---------------------------------------------------------

describe('the server tooltip', () => {
  const API_HEALTH = 'https://api.example/health';
  /** The tooltip over `latest` as the stream's latest payload. */
  function start(
    latest: LivenessPayload | null,
    ping: PingDeps,
    apiHealth: string | null = API_HEALTH,
  ): NonNullable<ReturnType<typeof serverTipEls>> {
    const els = serverTipEls();
    if (els === null) throw new Error('the frame has no server tooltip hooks');
    rememberLiveness(latest);
    teardown.push(startServerTip(els, { ping, apiHealth }));
    return els;
  }
  let clock = 0;
  const okPing = (): PingDeps => ({
    now: () => (clock += 5),
    fetchImpl: vi.fn(async (url: string | URL | Request) => {
      if (String(url).includes('bad.example')) throw new TypeError('refused');
      return new Response('ok', { status: 200 });
    }) as unknown as typeof fetch,
  });
  const rows = (els: ReturnType<typeof start>): HTMLElement[] => [...els.rows.children] as HTMLElement[];
  /** The rows after the API row. */
  const gameRows = (els: ReturnType<typeof start>): HTMLElement[] => rows(els).slice(1);
  const statusOf = (row: HTMLElement): string | null => row.querySelector('.tip-status')?.getAttribute('data-status') ?? null;

  it('opens on a click with aria-expanded, and draws one row per server with a status and a ping', async () => {
    const servers = [server('A', 'good.example:2567'), server('B', 'bad.example:2567', 'down')];
    const els = start(payload(servers), okPing());
    expect(els.button.getAttribute('aria-controls')).toBe(els.tip.id);
    els.button.click();
    expect(els.button.getAttribute('aria-expanded')).toBe('true');
    expect(els.slot.dataset.open).toBe('true');
    await flush();
    const drawn = gameRows(els);
    expect(drawn).toHaveLength(servers.length);
    drawn.forEach((row, i) => {
      expect(row.querySelector('.tip-name')?.textContent).toBe(servers[i].name);
      expect(row.querySelector('.tip-status')?.getAttribute('data-status')).toBe(servers[i].status);
    });
    const [good, bad] = drawn.map((r) => r.querySelector('.tip-ping')?.textContent ?? '');
    expect(good).toMatch(/\d/);
    expect(bad).not.toMatch(/\d/);
    expect(bad).toBe(PING_UNKNOWN);
  });

  it('the API row comes first: Online with its ping when the list was read, Down when the read failed', async () => {
    for (const [answer, status] of [
      [payload([server('A', 'good.example')]), 'online'],
      [payload([]), 'online'],
      [null, 'down'],
    ] as const) {
      const els = start(answer, okPing());
      els.button.click();
      await flush();
      const [api] = rows(els);
      expect(api.querySelector('.tip-name')?.textContent).toBe(API_ROW_NAME);
      expect(statusOf(api)).toBe(status);
      // Timed against the Meta API's own health URL, like the game rows.
      expect(api.querySelector('.tip-ping')?.textContent).toMatch(/\d/);
      els.button.click();
      for (const t of teardown.splice(0)) t();
    }
    // No Meta API to time: the API row's ping is the unknown mark.
    const els = start(payload([server('A', 'good.example')]), okPing(), null);
    els.button.click();
    await flush();
    expect(rows(els)[0].querySelector('.tip-ping')?.textContent).toBe(PING_UNKNOWN);
  });

  it('names the API row by the Meta API’s own name, keeps the last known name while Down, and the fallback before any', async () => {
    const els = start(null, okPing());
    els.button.click();
    await flush();
    const api = (): HTMLElement => rows(els)[0];
    expect(api().querySelector('.tip-name')?.textContent).toBe(API_ROW_NAME);
    rememberLiveness({ ...payload([server('A', 'good.example')]), apiName: 'meta-own-name' });
    expect(api().querySelector('.tip-name')?.textContent).toBe('meta-own-name');
    rememberLiveness(null);
    expect(api().querySelector('.tip-name')?.textContent).toBe('meta-own-name');
    expect(statusOf(api())).toBe('down');
  });

  it('shows one "cannot be read" row after the API row when the read fails or lists no server', async () => {
    for (const answer of [null, payload([])]) {
      const els = start(answer, okPing());
      els.button.click();
      await flush();
      expect(gameRows(els)).toHaveLength(1);
      expect(gameRows(els)[0].querySelector('.tip-status')).toBeNull();
      expect(gameRows(els)[0].textContent).not.toBe('');
      els.button.click();
      for (const t of teardown.splice(0)) t();
    }
  });

  it('makes no read of its own: it draws the latest pushed payload and re-draws on the next push, pinging only the new row', async () => {
    const ping = okPing();
    const els = start(payload([server('A', 'good.example')]), ping);
    els.slot.dispatchEvent(new Event('pointerenter'));
    await flush();
    const asked = (): string[] => (ping.fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls.map(([u]) => String(u));
    expect(asked().every((u) => u.endsWith('/health'))).toBe(true);
    expect(gameRows(els)).toHaveLength(1);
    const before = asked().length;
    rememberLiveness(payload([server('A', 'good.example'), server('B', 'other.example')]));
    await flush();
    expect(gameRows(els)).toHaveLength(2);
    const added = asked().slice(before);
    expect(added.length).toBeGreaterThan(0);
    expect(added.every((u) => u.includes('other.example'))).toBe(true);
  });

  it('closes on Esc, on pointer-leave and on a second click; pings stop while closed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const ping = okPing();
    const els = start(payload([server('A', 'good.example')]), ping);
    els.button.click();
    await flush();
    const pinged = (ping.fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls.length;
    expect(pinged).toBeGreaterThan(0);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(els.slot.dataset.open).toBe('false');
    expect(els.button.getAttribute('aria-expanded')).toBe('false');
    vi.advanceTimersByTime(60_000);
    await flush();
    expect((ping.fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(pinged);

    els.slot.dispatchEvent(new Event('pointerenter'));
    expect(els.slot.dataset.open).toBe('true');
    els.slot.dispatchEvent(new Event('pointerleave'));
    expect(els.slot.dataset.open).toBe('false');
    els.button.click();
    els.button.click();
    expect(els.slot.dataset.open).toBe('false');
  });

  it('a click pins it open after hover or focus already showed it; a second click closes; Esc closes and keeps focus', async () => {
    const els = start(payload([server('A', 'good.example')]), okPing());
    const isOpen = (): boolean => els.slot.dataset.open === 'true' && els.button.getAttribute('aria-expanded') === 'true';
    const isClosed = (): boolean => els.slot.dataset.open === 'false' && els.button.getAttribute('aria-expanded') === 'false';

    // focus, then the activating click (keyboard Enter / Space fire the same click on a button)
    els.button.focus();
    expect(isOpen()).toBe(true);
    els.button.click();
    expect(isOpen()).toBe(true);
    // a second click closes it, even with focus still on the button
    els.button.click();
    expect(isClosed()).toBe(true);
    expect(document.activeElement).toBe(els.button);
    els.button.blur();
    expect(isClosed()).toBe(true);

    // hover, then click: stays open, and stays open after the pointer leaves (a tap)
    els.slot.dispatchEvent(new Event('pointerenter'));
    expect(isOpen()).toBe(true);
    els.button.click();
    expect(isOpen()).toBe(true);
    els.slot.dispatchEvent(new Event('pointerleave'));
    expect(isOpen()).toBe(true);

    // Esc closes it and leaves focus where it is
    els.button.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(isClosed()).toBe(true);
    expect(document.activeElement).toBe(els.button);
    // once focus has left, focusing again shows it again
    els.button.blur();
    els.button.focus();
    expect(isOpen()).toBe(true);
    els.button.blur();
    expect(isClosed()).toBe(true);

    // a click outside unpins it
    els.button.click();
    expect(isOpen()).toBe(true);
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(isClosed()).toBe(true);
    await flush();
  });

  it('tints the icon from what it read, so the icon and the rows it opens agree', async () => {
    const els = start(payload([server('A', 'good.example', 'maintenance')]), okPing());
    els.button.click();
    await flush();
    expect(els.button.dataset.health).toBe('maintenance');
  });

  it('measures the pings once when it opens, never on a timer; a new opening measures again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const ping = okPing();
    const calls = (): number => (ping.fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls.length;
    const els = start(payload([server('A', 'good.example')]), ping);
    els.button.click();
    await flush();
    const first = calls();
    expect(first).toBeGreaterThan(0);
    vi.advanceTimersByTime(10 * 60_000);
    await flush();
    expect(calls()).toBe(first);
    els.button.click();
    els.button.click();
    await flush();
    expect(calls()).toBeGreaterThan(first);
  });
});

describe('the icon and an open tooltip show one latest read', () => {
  const bar = (): HTMLElement => document.querySelector('.site-bar') as HTMLElement;
  const ping: PingDeps = { now: () => 0, fetchImpl: (async () => new Response('ok', { status: 200 })) as unknown as typeof fetch };
  function tip(): NonNullable<ReturnType<typeof serverTipEls>> {
    const els = serverTipEls();
    if (els === null) throw new Error('the frame has no server tooltip hooks');
    teardown.push(startServerTip(els, { ping, apiHealth: null }));
    return els;
  }
  /** The API row's status and the icon's tint, read together. */
  const shown = (els: ReturnType<typeof tip>): [string | null, string | undefined] => [
    els.rows.firstElementChild?.querySelector('.tip-status')?.getAttribute('data-status') ?? null,
    els.button.dataset.health,
  ];
  function stream(): FakeLive {
    const live = fakeLive();
    teardown.push(startLiveCount(bar(), live.open));
    return live;
  }

  it('a dropped stream turns both the open rows and the icon Down', async () => {
    const live = stream();
    live.push(payload([server('A', 'a.example')]));
    const els = tip();
    els.button.click();
    await flush();
    expect(shown(els)).toEqual(['online', 'online']);
    live.push(null);
    await flush();
    expect(shown(els)).toEqual(['down', 'down']);
  });

  it('a recovering stream re-renders the open rows', async () => {
    const live = stream();
    live.push(null);
    const els = tip();
    els.button.click();
    await flush();
    expect(shown(els)).toEqual(['down', 'down']);
    live.push(payload([server('A', 'a.example')]));
    await flush();
    expect(shown(els)).toEqual(['online', 'online']);
    expect(els.rows.querySelector('.tip-unreadable')).toBeNull();
  });
});

describe("the server icon's tint", () => {
  it('all online is online; any maintenance (none down) is maintenance; any down, or an unreadable list, is down', () => {
    const up = server('A', 'a.example');
    expect(serverHealth(payload([up, server('B', 'b.example')]))).toBe('online');
    expect(serverHealth(payload([up, server('B', 'b.example', 'maintenance')]))).toBe('maintenance');
    expect(serverHealth(payload([server('C', 'c.example', 'maintenance'), server('B', 'b.example', 'down')]))).toBe('down');
    expect(serverHealth(null)).toBe('down');
    expect(serverHealth(payload([]))).toBe('down');
  });
});

// --- Front's live count -----------------------------------------------------------

describe("Front's title screen and the bar's live count", () => {
  const count = (): string => document.getElementById('live-count')?.textContent ?? '';

  it('the title screen holds the H1, then the tagline line, and no link', () => {
    const title = document.querySelector('.title-screen') as HTMLElement;
    expect([...title.children].map((c) => c.tagName)).toEqual(['H1', 'P']);
    expect(title.querySelector('a')).toBeNull();
  });

  it('the play block (setup, PLAY, then the count) sits between the left group and the right group', () => {
    const bar = document.querySelector('.site-bar') as HTMLElement;
    const kids = [...bar.children].map((c) => c.className);
    expect(kids).toEqual(['bar-left', 'bar-mid', 'bar-right']);
    const block = bar.querySelector('.bar-mid') as HTMLElement;
    const ids = [...block.children].map((c) => c.id || c.className);
    expect(ids.indexOf('play-slot')).toBeLessThan(ids.indexOf('live'));
    expect(block.querySelector('#setup-button')).not.toBeNull();
  });

  it('serves the tagline line empty and the page script fills it from the pool', () => {
    const tagline = document.getElementById('front-tagline') as HTMLElement;
    expect(tagline.textContent).toBe('');
    teardown.push(startFront(document.getElementById('page') as HTMLElement));
    expect(HOME_TAGLINES).toContain(tagline.textContent);
  });

  it('the sections follow the title screen; the game section opens with an H2', () => {
    const below = document.querySelector('.title-screen + .front-below') as HTMLElement;
    expect(below.querySelector('section h2')).not.toBeNull();
  });

  it('the latest-updates markup is nothing with no posts, and one link per post otherwise', () => {
    expect(updatesSection([])).toBe('');
    const post = { date: 'd', version: 'v', title: 't', firstLine: 'f', href: '/news/x' };
    const host = document.createElement('div');
    host.innerHTML = updatesSection([post, { ...post, href: '/news/y' }]);
    expect(host.querySelectorAll('li a')).toHaveLength(2);
  });

  it('shows each pushed number, and the unknown mark while the stream is down', () => {
    const served = count();
    const live = fakeLive();
    teardown.push(startLiveCount(document.querySelector('.site-bar') as HTMLElement, live.open));
    live.push(payload([], 42));
    expect(count()).toBe('42');
    live.push(null);
    expect(count()).toBe(served);
    live.push(payload([], 43));
    expect(count()).toBe('43');
  });

  it("the bar's stream tints the server icon with the tooltip closed: trouble shows, and clears", async () => {
    const icon = document.getElementById('server-button') as HTMLElement;
    const slot = document.getElementById('server-slot') as HTMLElement;
    // The served page carries no tint: the icon is phosphor until a read says otherwise.
    expect(icon.dataset.health).toBeUndefined();
    const answers: (LivenessPayload | null)[] = [
      payload([server('A', 'a.example'), server('B', 'b.example', 'down')]),
      payload([server('A', 'a.example')]),
      null,
    ];
    const live = fakeLive();
    teardown.push(startLiveCount(document.querySelector('.site-bar') as HTMLElement, live.open));
    const seen: (string | undefined)[] = [];
    for (const answer of answers) {
      live.push(answer);
      seen.push(icon.dataset.health);
    }
    expect(seen).toEqual(['down', 'online', 'down']);
    expect(slot.dataset.open).not.toBe('true');
  });

  it('closes its stream when stopped', () => {
    const live = fakeLive();
    const stop = startLiveCount(document.querySelector('.site-bar') as HTMLElement, live.open);
    expect(live.stopped).toBe(false);
    stop();
    expect(live.stopped).toBe(true);
  });
});

// --- the setup button ---------------------------------------------------------------

describe('the setup button', () => {
  const button = (): HTMLElement => document.getElementById('setup-button') as HTMLElement;
  const text = (id: string): string => document.getElementById(id)?.textContent ?? '';

  it('shows the saved callsign, the saved ship and its silhouette', () => {
    const ship = SHIPS.find((s) => s.id !== DEFAULT_CLASS_ID) ?? SHIPS[0];
    localStorage.setItem(NAME_KEY, 'Rory');
    localStorage.setItem(CLASS_KEY, ship.id);
    paintSetupButton();
    expect(text('setup-callsign')).toBe('Rory');
    expect(text('setup-ship')).toBe(ship.name);
    expect(button().dataset.class).toBe(ship.id);
    expect(button().getAttribute('href')).toBe(document.getElementById('play-slot')?.getAttribute('href'));
  });

  it("lists exactly the game's ship classes (so an unknown saved class keeps the served default, as the home's sanitizer does)", () => {
    expect([...SHIPS.map((s) => s.id)].sort()).toEqual([...SHIP_CLASS_IDS].sort());
  });

  it("serves no word in the callsign slot with no saved callsign, and shows today's default ship for an unknown class", () => {
    const slot = document.getElementById('setup-callsign') as HTMLElement;
    expect(slot.textContent).toBe('');
    expect(slot.parentElement?.contains(document.getElementById('setup-ship'))).toBe(true);
    localStorage.setItem(CLASS_KEY, 'not-a-ship');
    paintSetupButton();
    expect(text('setup-callsign')).toBe('');
    expect(button().dataset.class).toBe(DEFAULT_CLASS_ID);
    expect(text('setup-ship')).toBe(SHIPS.find((s) => s.id === DEFAULT_CLASS_ID)?.name);
  });

  it('keeps the same structure when a callsign is later saved (the slot is filled, nothing is added)', () => {
    const before = button().querySelectorAll('*').length;
    localStorage.setItem(NAME_KEY, 'Rory');
    paintSetupButton();
    expect(button().querySelectorAll('*').length).toBe(before);
    expect(text('setup-callsign')).toBe('Rory');
  });
});
