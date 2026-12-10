// THE SITE FRAME'S BEHAVIOR (Story 13.4, T2 / T5; AC 2, 6) — the Guide
// dropdown's keyboard and pointer paths, the server tooltip, Front's live
// count and the setup button, on the REAL served Front document. Behavior and
// structure only: no copy, token, size, interval or ruled number is pinned.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LivenessPayload, LivenessServer } from '@salvo/shared';
import { DEFAULT_CLASS_ID, SHIP_CLASS_IDS } from '@salvo/shared';
import { crawlableDocument } from '../seo/crawlable.js';
import { SITE_PAGES } from '../seo/site.js';
import { guideEls, startGuideMenu } from '../site/guideMenu.js';
import { serverTipEls, startServerTip, type PingDeps } from '../site/serverTip.js';
import { rememberLiveness, startFront } from '../site/live.js';
import { paintSetupButton } from '../site/setup.js';
import { SHIPS } from '../site/links.js';
import { PING_UNKNOWN } from '../site/copy.js';
import { CLASS_KEY, NAME_KEY } from '../util/savedSetup.js';

function loadFront(): void {
  const page = SITE_PAGES.find((p) => p.key === 'front');
  if (page === undefined) throw new Error('front');
  const abs = join(process.cwd(), page.sourceSuffix.replace(/^\/client\//, ''));
  const doc = new DOMParser().parseFromString(crawlableDocument(readFileSync(abs, 'utf8'), abs, { version: '9.9.9', community: [] }), 'text/html');
  document.body.replaceWith(document.importNode(doc.body, true));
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

beforeEach(() => {
  loadFront();
  rememberLiveness(null);
  localStorage.clear();
});

afterEach(() => {
  for (const t of teardown) t();
  teardown = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// --- the Guide dropdown -------------------------------------------------------

describe('the Guide dropdown', () => {
  function start(): NonNullable<ReturnType<typeof guideEls>> {
    const els = guideEls();
    if (els === null) throw new Error('the frame has no Guide dropdown hooks');
    teardown.push(startGuideMenu(els));
    return els;
  }
  const key = (el: Element, k: string): void => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const topics = (els: ReturnType<typeof start>): HTMLElement[] =>
    [...els.topics.children].map((li) => li.querySelector<HTMLElement>(':scope > [role="menuitem"]') as HTMLElement);
  const ships = (els: ReturnType<typeof start>): HTMLElement[] => [...els.shipsList.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const isOpen = (el: HTMLElement): boolean => el.dataset.open === 'true';

  it('starts closed, its items out of the Tab order', () => {
    const els = start();
    expect(isOpen(els.menu)).toBe(false);
    expect(els.toggle.getAttribute('aria-expanded')).toBe('false');
    for (const a of [...topics(els), ...ships(els)]) expect(a.tabIndex).toBe(-1);
  });

  it.each(['ArrowDown', 'Enter', ' '])('%s on the toggle opens it and focuses the first topic', (k) => {
    const els = start();
    els.toggle.focus();
    key(els.toggle, k);
    expect(isOpen(els.menu)).toBe(true);
    expect(els.toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(topics(els)[0]);
  });

  it('Up / Down move through the topics and wrap', () => {
    const els = start();
    const list = topics(els);
    els.toggle.focus();
    key(els.toggle, 'ArrowDown');
    key(document.activeElement as Element, 'ArrowDown');
    expect(document.activeElement).toBe(list[1]);
    key(document.activeElement as Element, 'ArrowUp');
    key(document.activeElement as Element, 'ArrowUp');
    expect(document.activeElement).toBe(list[list.length - 1]);
    key(document.activeElement as Element, 'ArrowDown');
    expect(document.activeElement).toBe(list[0]);
  });

  it('Right on Ships opens the ships and focuses the first; Left goes back to Ships', () => {
    const els = start();
    const shipsItem = els.ships.querySelector<HTMLElement>(':scope > [role="menuitem"]') as HTMLElement;
    els.toggle.focus();
    key(els.toggle, 'ArrowDown');
    while (document.activeElement !== shipsItem) key(document.activeElement as Element, 'ArrowDown');
    expect(isOpen(els.ships)).toBe(false);
    key(shipsItem, 'ArrowRight');
    expect(isOpen(els.ships)).toBe(true);
    expect(document.activeElement).toBe(ships(els)[0]);
    key(document.activeElement as Element, 'ArrowUp');
    expect(document.activeElement).toBe(ships(els)[ships(els).length - 1]);
    key(document.activeElement as Element, 'ArrowLeft');
    expect(isOpen(els.ships)).toBe(false);
    expect(document.activeElement).toBe(shipsItem);
  });

  it('Esc closes everything and returns focus to the toggle', () => {
    const els = start();
    els.toggle.focus();
    key(els.toggle, 'ArrowDown');
    const shipsItem = els.ships.querySelector<HTMLElement>(':scope > [role="menuitem"]') as HTMLElement;
    shipsItem.focus();
    key(shipsItem, 'ArrowRight');
    key(document.activeElement as Element, 'Escape');
    expect(isOpen(els.menu)).toBe(false);
    expect(isOpen(els.ships)).toBe(false);
    expect(els.toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(els.toggle);
  });

  it('opens on hover and closes when the pointer leaves; a pick closes it', () => {
    const els = start();
    els.menu.dispatchEvent(new Event('pointerenter'));
    expect(isOpen(els.menu)).toBe(true);
    els.menu.dispatchEvent(new Event('pointerleave'));
    expect(isOpen(els.menu)).toBe(false);
    els.menu.dispatchEvent(new Event('pointerenter'));
    topics(els)[1].addEventListener('click', (e) => e.preventDefault(), { once: true });
    topics(els)[1].click();
    expect(isOpen(els.menu)).toBe(false);
  });

  it('closes when focus leaves it', () => {
    const els = start();
    els.toggle.focus();
    key(els.toggle, 'ArrowDown');
    const outside = document.querySelector<HTMLElement>('#play-slot') as HTMLElement;
    outside.focus();
    expect(isOpen(els.menu)).toBe(false);
  });
});

// --- the server tooltip ---------------------------------------------------------

describe('the server tooltip', () => {
  function start(read: () => Promise<LivenessPayload | null>, ping: PingDeps): NonNullable<ReturnType<typeof serverTipEls>> {
    const els = serverTipEls();
    if (els === null) throw new Error('the frame has no server tooltip hooks');
    teardown.push(startServerTip(els, { readLiveness: read, ping }));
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

  it('opens on a click with aria-expanded, and draws one row per server with a status and a ping', async () => {
    const servers = [server('A', 'good.example:2567'), server('B', 'bad.example:2567', 'down')];
    const els = start(async () => payload(servers), okPing());
    expect(els.button.getAttribute('aria-controls')).toBe(els.tip.id);
    els.button.click();
    expect(els.button.getAttribute('aria-expanded')).toBe('true');
    expect(els.slot.dataset.open).toBe('true');
    await flush();
    const drawn = rows(els);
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

  it('shows one "cannot be read" row when the read fails or lists no server', async () => {
    for (const answer of [null, payload([])]) {
      const els = start(async () => answer, okPing());
      els.button.click();
      await flush();
      expect(rows(els)).toHaveLength(1);
      expect(rows(els)[0].querySelector('.tip-status')).toBeNull();
      expect(rows(els)[0].textContent).not.toBe('');
      els.button.click();
      for (const t of teardown.splice(0)) t();
    }
  });

  it("reuses Front's fresh answer instead of reading again", async () => {
    rememberLiveness(payload([server('A', 'good.example')]));
    const read = vi.fn(async () => payload([]));
    const els = start(read, okPing());
    els.slot.dispatchEvent(new Event('pointerenter'));
    await flush();
    expect(read).not.toHaveBeenCalled();
    expect(rows(els)).toHaveLength(1);
    expect(rows(els)[0].querySelector('.tip-status')).not.toBeNull();
  });

  it('closes on Esc, on pointer-leave and on a second click; pings stop while closed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const ping = okPing();
    const els = start(async () => payload([server('A', 'good.example')]), ping);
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
    const els = start(async () => payload([server('A', 'good.example')]), okPing());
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

  it('re-measures the pings while open', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const ping = okPing();
    const els = start(async () => payload([server('A', 'good.example')]), ping);
    els.button.click();
    await flush();
    const first = (ping.fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls.length;
    vi.advanceTimersByTime(60_000);
    await flush();
    expect((ping.fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(first);
  });
});

// --- Front's live count -----------------------------------------------------------

describe("Front's live count", () => {
  const count = (): string => document.getElementById('live-count')?.textContent ?? '';

  it('has no link to how-to-play in the hero, and the live row holds only the count', () => {
    const hero = document.querySelector('.hero') as HTMLElement;
    expect(hero.querySelector('a')).toBeNull();
    expect(document.querySelector('.live')?.children).toHaveLength(1);
    expect(document.querySelector('.live')?.firstElementChild?.contains(document.getElementById('live-count'))).toBe(true);
  });

  it('serves a lead with no draft marker inside it', () => {
    expect(document.querySelector('.lead')?.innerHTML).not.toContain('<!--');
  });

  it('shows the number on a good read and the unknown mark on a failed one', async () => {
    const served = count();
    const answers: (LivenessPayload | null)[] = [payload([], 42), null];
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const stop = startFront(document.getElementById('page') as HTMLElement, { fetchOnce: async () => answers.shift() ?? null });
    teardown.push(stop);
    await flush();
    expect(count()).toBe('42');
    vi.advanceTimersByTime(60_000);
    await flush();
    expect(count()).toBe(served);
  });

  it('stops polling when stopped', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const fetchOnce = vi.fn(async () => payload([]));
    const stop = startFront(document.getElementById('page') as HTMLElement, { fetchOnce });
    await flush();
    stop();
    const calls = fetchOnce.mock.calls.length;
    vi.advanceTimersByTime(120_000);
    await flush();
    expect(fetchOnce.mock.calls.length).toBe(calls);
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
