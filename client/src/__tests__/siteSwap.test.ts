// THE PAGE SWAP (Story 13.4, T4; AC 7) — behavior only. The pages swapped are
// the REAL served documents (the build's own `crawlableDocument` over each
// site shell), so the swap is tested against what a fetch would return.
// Nothing here pins copy, a token, a size or a ruled number.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crawlableDocument } from '../seo/crawlable.js';
import { SITE_PAGES, type SitePageKey } from '../seo/site.js';
import { anchorTarget, startSwap, swapTarget, type Swapper } from '../site/swap.js';
import { runPage, stopPage, type Starters } from '../site/starters.js';
import { analytics } from '../analytics/index.js';

const OPTS = { version: '9.9.9', community: [] };

function served(key: SitePageKey): string {
  const page = SITE_PAGES.find((p) => p.key === key);
  if (page === undefined) throw new Error(key);
  const abs = join(process.cwd(), page.sourceSuffix.replace(/^\/client\//, ''));
  return crawlableDocument(readFileSync(abs, 'utf8'), abs, OPTS);
}

const PAGES = {
  front: served('front'),
  privacy: served('privacy'),
  howToPlay: served('howToPlay'),
  notFound: served('notFound'),
};

/** Load a served document into the live one (head and body). */
function load(html: string): void {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  document.head.replaceWith(document.importNode(doc.head, true));
  document.body.replaceWith(document.importNode(doc.body, true));
  document.title = doc.title;
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};

function anchor(href: string, attrs: Record<string, string> = {}): HTMLAnchorElement {
  const a = document.createElement('a');
  a.setAttribute('href', href);
  for (const [k, v] of Object.entries(attrs)) a.setAttribute(k, v);
  document.body.appendChild(a);
  return a;
}

function click(target: Element, init: MouseEventInit = {}): MouseEvent {
  const ev = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });
  target.dispatchEvent(ev);
  return ev;
}

const lit = (): string[] => [...document.querySelectorAll('[aria-current="page"]')].map((a) => a.getAttribute('href') ?? '');

let swapper: Swapper | null = null;

beforeEach(() => {
  history.replaceState(null, '', '/');
  load(PAGES.front);
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterEach(() => {
  swapper?.destroy();
  swapper = null;
  stopPage();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('which clicks the swap takes', () => {
  const here = (): URL => new URL(location.href);

  it('takes a plain same-origin page link', () => {
    expect(anchorTarget(anchor('/privacy/'), here())?.pathname).toBe('/privacy/');
  });

  it('leaves a link with a target or a download to the browser', () => {
    expect(anchorTarget(anchor('/privacy/', { target: '_blank' }), here())).toBeNull();
    expect(anchorTarget(anchor('/privacy/', { download: '' }), here())).toBeNull();
  });

  it('leaves other origins and non-http(s) URLs to the browser', () => {
    expect(anchorTarget(anchor('https://example.com/'), here())).toBeNull();
    expect(anchorTarget(anchor('mailto:someone@example.com'), here())).toBeNull();
    expect(anchorTarget(anchor('javascript:void(0)'), here())).toBeNull();
  });

  it('leaves the game to a real navigation', () => {
    for (const href of ['/play/', '/play', '/game/abc/index.html']) expect(anchorTarget(anchor(href), here()), href).toBeNull();
  });

  it('leaves a fragment of the same page to the browser, but takes a fragment of another page', () => {
    expect(anchorTarget(anchor('#top'), here())).toBeNull();
    expect(anchorTarget(anchor('/#top'), here())).toBeNull();
    expect(anchorTarget(anchor('/privacy/#cookies'), here())?.hash).toBe('#cookies');
  });

  it('leaves modified, non-primary and already-handled clicks alone', () => {
    const a = anchor('/privacy/');
    const ev = (init: MouseEventInit): MouseEvent => {
      const e = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });
      Object.defineProperty(e, 'target', { value: a });
      return e;
    };
    expect(swapTarget(ev({}), here())).not.toBeNull();
    for (const init of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
      expect(swapTarget(ev(init), here()), JSON.stringify(init)).toBeNull();
    }
    const handled = ev({});
    handled.preventDefault();
    expect(swapTarget(handled, here())).toBeNull();
  });

  it('finds the link from a click on something inside it', () => {
    const a = anchor('/privacy/');
    const inner = document.createElement('span');
    a.appendChild(inner);
    const e = new MouseEvent('click', { button: 0 });
    Object.defineProperty(e, 'target', { value: inner });
    expect(swapTarget(e, new URL(location.href))?.pathname).toBe('/privacy/');
  });
});

describe('the swap', () => {
  it('replaces the page region and the head, moves the lit item, and keeps the bar and footer nodes', async () => {
    const header = document.querySelector('header');
    const footer = document.querySelector('footer');
    const oldMain = document.getElementById('page');
    const fetchImpl = vi.fn(async () => htmlResponse(PAGES.privacy));
    swapper = startSwap({ starters: {}, fetchImpl, navigate: vi.fn() });
    const before = { title: document.title, lit: lit(), length: history.length };
    const target = new DOMParser().parseFromString(PAGES.privacy, 'text/html');

    const link = [...document.querySelectorAll<HTMLAnchorElement>('footer a')].find((a) => a.getAttribute('href') === '/privacy/');
    expect(link).toBeDefined();
    const ev = click(link as HTMLAnchorElement);
    expect(ev.defaultPrevented).toBe(true);
    await flush();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(location.pathname).toBe('/privacy/');
    expect(history.length).toBe(before.length + 1);
    expect(document.querySelector('header')).toBe(header);
    expect(document.querySelector('footer')).toBe(footer);
    const main = document.getElementById('page');
    expect(main).not.toBe(oldMain);
    expect(main?.dataset.page).toBe(target.getElementById('page')?.dataset.page);
    expect(document.querySelectorAll('#page')).toHaveLength(1);
    expect(document.title).toBe(target.title);
    expect(document.title).not.toBe(before.title);
    const headOf = (d: Document, sel: string, attr: string): string | null => d.head.querySelector(sel)?.getAttribute(attr) ?? null;
    for (const [sel, attr] of [['meta[name="description"]', 'content'], ['link[rel="canonical"]', 'href'], ['meta[name="robots"]', 'content']]) {
      expect(headOf(document, sel, attr), sel).toBe(headOf(target, sel, attr));
    }
    const targetLit = [...target.querySelectorAll('[aria-current="page"]')].map((a) => a.getAttribute('href'));
    expect(lit()).toEqual(targetLit);
    expect(lit()).not.toEqual(before.lit);
    expect(document.activeElement).toBe(main?.querySelector('h1'));
  });

  it('adds and removes the head tags a page has or lacks (into the 404 page and back out)', async () => {
    const answers = [htmlResponse(PAGES.notFound, 404), htmlResponse(PAGES.howToPlay)];
    swapper = startSwap({ starters: {}, fetchImpl: vi.fn(async () => answers.shift() as Response), navigate: vi.fn() });
    const nf = new DOMParser().parseFromString(PAGES.notFound, 'text/html');
    const htp = new DOMParser().parseFromString(PAGES.howToPlay, 'text/html');

    await swapper.go(new URL('/about', location.href), true);
    expect(document.getElementById('page')?.dataset.page).toBe(nf.getElementById('page')?.dataset.page);
    expect(location.pathname).toBe('/about');
    expect(document.head.querySelector('meta[name="robots"]') !== null).toBe(nf.head.querySelector('meta[name="robots"]') !== null);
    expect(document.head.querySelector('link[rel="canonical"]') !== null).toBe(nf.head.querySelector('link[rel="canonical"]') !== null);

    await swapper.go(new URL('/how-to-play/', location.href), true);
    expect(document.getElementById('page')?.dataset.page).toBe(htp.getElementById('page')?.dataset.page);
    expect(document.head.querySelector('meta[name="robots"]') !== null).toBe(htp.head.querySelector('meta[name="robots"]') !== null);
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      htp.head.querySelector('link[rel="canonical"]')?.getAttribute('href'),
    );
    expect(document.head.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
  });

  it('falls back to a real navigation on a non-HTML answer, another status, or a network failure', async () => {
    const cases: (() => Promise<Response>)[] = [
      async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }),
      async () => htmlResponse('<p>oops</p>', 500),
      async () => {
        throw new TypeError('network');
      },
      async () => htmlResponse('<html><body><p>no page region</p></body></html>'),
    ];
    for (const answer of cases) {
      const navigate = vi.fn();
      const oldMain = document.getElementById('page');
      const s = startSwap({ starters: {}, fetchImpl: vi.fn(answer), navigate });
      await s.go(new URL('/privacy/', location.href), true);
      s.destroy();
      expect(navigate).toHaveBeenCalledWith(new URL('/privacy/', location.href).href, false);
      expect(document.getElementById('page')).toBe(oldMain);
      expect(location.pathname).toBe('/');
    }
  });

  it('Back / Forward swaps without pushing a history entry', async () => {
    const fetchImpl = vi.fn(async () => htmlResponse(PAGES.howToPlay));
    swapper = startSwap({ starters: {}, fetchImpl, navigate: vi.fn() });
    const length = history.length;
    history.replaceState(null, '', '/how-to-play/');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await flush();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(history.length).toBe(length);
    expect(document.getElementById('page')?.dataset.page).toBe(
      new DOMParser().parseFromString(PAGES.howToPlay, 'text/html').getElementById('page')?.dataset.page,
    );
  });

  it('a Back / Forward within the page shown (a fragment) fetches nothing', async () => {
    const fetchImpl = vi.fn(async () => htmlResponse(PAGES.front));
    swapper = startSwap({ starters: {}, fetchImpl, navigate: vi.fn() });
    history.replaceState(null, '', '/#somewhere');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await flush();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('drops a stale answer: the newer navigation wins', async () => {
    let releaseFirst: (r: Response) => void = () => undefined;
    const first = new Promise<Response>((r) => (releaseFirst = r));
    const fetchImpl = vi.fn((url: string | URL | Request) =>
      String(url).includes('privacy') ? first : Promise.resolve(htmlResponse(PAGES.howToPlay)),
    );
    swapper = startSwap({ starters: {}, fetchImpl: fetchImpl as unknown as typeof fetch, navigate: vi.fn() });
    const older = swapper.go(new URL('/privacy/', location.href), true);
    await swapper.go(new URL('/how-to-play/', location.href), true);
    releaseFirst(htmlResponse(PAGES.privacy));
    await older;
    await flush();
    expect(location.pathname).toBe('/how-to-play/');
    expect(document.getElementById('page')?.dataset.page).toBe(
      new DOMParser().parseFromString(PAGES.howToPlay, 'text/html').getElementById('page')?.dataset.page,
    );
  });

  it("stops the old page's behavior before the new page starts: no timer survives its page", async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const events: string[] = [];
    let ticks = 0;
    let keys = 0;
    const onKey = (): void => void keys++;
    const starters: Starters = {
      front: () => {
        const id = setInterval(() => void ticks++, 1000);
        document.addEventListener('keydown', onKey);
        events.push('front:start');
        return () => {
          clearInterval(id);
          document.removeEventListener('keydown', onKey);
          events.push('front:stop');
        };
      },
      privacy: () => {
        events.push('privacy:start');
        return () => undefined;
      },
    };
    runPage(document.getElementById('page'), starters);
    vi.advanceTimersByTime(3000);
    expect(ticks).toBeGreaterThan(0);
    swapper = startSwap({ starters, fetchImpl: vi.fn(async () => htmlResponse(PAGES.privacy)), navigate: vi.fn() });
    await swapper.go(new URL('/privacy/', location.href), true);
    expect(events).toEqual(['front:start', 'front:stop', 'privacy:start']);
    const [ticked, keyed] = [ticks, keys];
    vi.advanceTimersByTime(10_000);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(ticks).toBe(ticked);
    expect(keys).toBe(keyed);
  });

  it('takes a malformed fragment without throwing (scrolls to the top)', async () => {
    swapper = startSwap({ starters: {}, fetchImpl: vi.fn(async () => htmlResponse(PAGES.privacy)), navigate: vi.fn() });
    await expect(swapper.go(new URL('/privacy/#%', location.href), true)).resolves.toBeUndefined();
    expect(location.pathname).toBe('/privacy/');
    expect(document.getElementById('page')?.dataset.page).toBe(
      new DOMParser().parseFromString(PAGES.privacy, 'text/html').getElementById('page')?.dataset.page,
    );
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
  });

  it("Back restores the scroll position the page had when it was left", async () => {
    const answers: Record<string, string> = { '/': PAGES.front, '/privacy/': PAGES.privacy };
    const fetchImpl = vi.fn(async (url: string | URL | Request) => htmlResponse(answers[new URL(String(url)).pathname]));
    swapper = startSwap({ starters: {}, fetchImpl: fetchImpl as unknown as typeof fetch, navigate: vi.fn() });
    const left = 432;
    Object.defineProperty(window, 'scrollY', { configurable: true, value: left });
    await swapper.go(new URL('/privacy/', location.href), true);
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);

    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    history.back();
    await new Promise<void>((r) => window.addEventListener('popstate', () => r(), { once: true }));
    await flush();
    expect(location.pathname).toBe('/');
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, left);
  });
});

// Site pages count visits (Eric 2026-12-10): one page view per page SHOWN. The
// swap counts the page it puts in; a fallback navigation counts nothing here
// (the page it lands on counts itself on its cold load).
describe('the swap counts the page it shows', () => {
  it("a swap sends one page view, after the URL and the title are the new page's", async () => {
    const seen: { path: string; title: string }[] = [];
    vi.spyOn(analytics, 'pageView').mockImplementation(() => {
      seen.push({ path: location.pathname, title: document.title });
    });
    swapper = startSwap({ starters: {}, fetchImpl: vi.fn(async () => htmlResponse(PAGES.privacy)), navigate: vi.fn() });
    await swapper.go(new URL('/privacy/', location.href), true);
    const target = new DOMParser().parseFromString(PAGES.privacy, 'text/html');
    expect(seen).toEqual([{ path: '/privacy/', title: target.title }]);
  });

  it('each swap counts once, Back / Forward included', async () => {
    const spy = vi.spyOn(analytics, 'pageView').mockImplementation(() => undefined);
    const answers: Record<string, string> = { '/': PAGES.front, '/privacy/': PAGES.privacy, '/how-to-play/': PAGES.howToPlay };
    const fetchImpl = vi.fn(async (url: string | URL | Request) => htmlResponse(answers[new URL(String(url)).pathname]));
    swapper = startSwap({ starters: {}, fetchImpl: fetchImpl as unknown as typeof fetch, navigate: vi.fn() });
    await swapper.go(new URL('/privacy/', location.href), true);
    await swapper.go(new URL('/how-to-play/', location.href), true);
    expect(spy).toHaveBeenCalledTimes(2);
    history.back();
    await new Promise<void>((r) => window.addEventListener('popstate', () => r(), { once: true }));
    await flush();
    expect(location.pathname).toBe('/privacy/');
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('a fallback to a real navigation counts nothing, and neither does a stale answer', async () => {
    const spy = vi.spyOn(analytics, 'pageView').mockImplementation(() => undefined);
    const s = startSwap({ starters: {}, fetchImpl: vi.fn(async () => htmlResponse('<p>oops</p>', 500)), navigate: vi.fn() });
    await s.go(new URL('/privacy/', location.href), true);
    s.destroy();
    expect(spy).not.toHaveBeenCalled();

    let releaseFirst: (r: Response) => void = () => undefined;
    const first = new Promise<Response>((r) => (releaseFirst = r));
    const fetchImpl = vi.fn((url: string | URL | Request) =>
      String(url).includes('privacy') ? first : Promise.resolve(htmlResponse(PAGES.howToPlay)),
    );
    swapper = startSwap({ starters: {}, fetchImpl: fetchImpl as unknown as typeof fetch, navigate: vi.fn() });
    const older = swapper.go(new URL('/privacy/', location.href), true);
    await swapper.go(new URL('/how-to-play/', location.href), true);
    releaseFirst(htmlResponse(PAGES.privacy));
    await older;
    await flush();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
