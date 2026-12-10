// THE PAGE SWAP (Story 13.4, T4; AC 7; spec R4). An in-site link click fetches
// the URL's SERVED HTML — the same document a cold load gets, never a template
// or JSON, so there is one version of every page — and swaps it in under the
// top bar:
//   - `<main id="page">` is replaced whole (it carries the new `data-page`, and
//     the stylesheet's Front look follows it through `:has()`);
//   - the head's `<title>`, description, canonical and robots follow the
//     fetched page (added or removed as it has them);
//   - the lit menu / footer item (`aria-current`) is copied from the fetched
//     page's own header and footer;
//   - the bar and the footer ELEMENTS are never replaced (13.5's queue rides
//     on the bar's module staying up).
// Then history, scroll (Back / Forward restore the position noted when the
// entry was left), focus (the new H1), the page's own behavior
// (`starters.ts`), and one `page_view` for the page now shown (Eric
// 2026-12-10; a fallback to a real navigation is counted by that page's own
// cold load, never here). Anything the swap cannot take — a network error, a status
// other than 200 / 404, an answer that is not HTML or holds no `#page` — is a
// real navigation instead. With scripting off none of this exists and every
// link is an ordinary link.

import { analytics } from '../analytics/index.js';
import { runPage, type Starters } from './starters.js';

/** The game's own paths: never swapped, always a real navigation. */
function isGamePath(path: string): boolean {
  return path === '/play' || path.startsWith('/play/') || path === '/game' || path.startsWith('/game/');
}

/** The part of a URL that names a document (the fragment does not). */
function docKey(url: URL): string {
  return `${url.pathname}${url.search}`;
}

/** An href resolved against the page, if it is an http(s) URL. */
function webUrl(href: string, here: URL): URL | null {
  try {
    const url = new URL(href, here);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/** Where an `<a>` would take the swap, or null when it is not ours to take:
 *  a `target` or `download`, a non-http(s) or other-origin URL, the game, or a
 *  `#fragment` on this same page. */
export function anchorTarget(a: HTMLAnchorElement, here: URL): URL | null {
  if (a.hasAttribute('target') || a.hasAttribute('download')) return null;
  const url = webUrl(a.getAttribute('href') ?? '', here);
  if (url === null) return null;
  if (url.origin !== here.origin || isGamePath(url.pathname)) return null;
  if (url.hash !== '' && docKey(url) === docKey(here)) return null;
  return url;
}

/** Whether a click is a plain primary click (no modifier, not handled). */
function plainClick(ev: MouseEvent): boolean {
  return !ev.defaultPrevented && ev.button === 0 && !ev.metaKey && !ev.ctrlKey && !ev.shiftKey && !ev.altKey;
}

/** The swap's URL for a click, or null when the browser should have it. */
export function swapTarget(ev: MouseEvent, here: URL): URL | null {
  if (!plainClick(ev)) return null;
  const target = ev.target as Element | null;
  const a = typeof target?.closest === 'function' ? target.closest('a[href]') : null;
  if (!(a instanceof HTMLAnchorElement)) return null;
  return anchorTarget(a, here);
}

// --- the swap itself (DOM in, DOM out) ---------------------------------------

const HEAD_TAGS = ['meta[name="description"]', 'link[rel="canonical"]', 'meta[name="robots"]'] as const;

/** Make the live head's tag match the fetched one: replace, add or remove. */
function syncHeadTag(selector: string, from: Document): void {
  const next = from.head.querySelector(selector);
  const live = document.head.querySelector(selector);
  if (next === null) {
    live?.remove();
    return;
  }
  const copy = document.importNode(next, true);
  if (live === null) document.head.appendChild(copy);
  else live.replaceWith(copy);
}

/** The frame's links in document order (the bar's, then the footer's). */
function frameLinks(root: ParentNode): HTMLAnchorElement[] {
  return [...root.querySelectorAll<HTMLAnchorElement>('.site-bar a[href], .site-footer a[href]')];
}

/** Copy the lit state from the fetched frame onto the live one, link by link
 *  (the frame is the same build markup on every page, so position and href
 *  name the same link). */
function syncLit(from: Document): void {
  const next = frameLinks(from);
  frameLinks(document).forEach((a, i) => {
    const n = next[i];
    const lit = n !== undefined && n.getAttribute('href') === a.getAttribute('href') ? n.getAttribute('aria-current') : null;
    if (lit === null) a.removeAttribute('aria-current');
    else a.setAttribute('aria-current', lit);
  });
}

/** Put the fetched page in: the swap region, the head, the lit state. Returns
 *  the new `<main>`, or null when either side has no swap region. */
export function applyDocument(from: Document): HTMLElement | null {
  const next = from.getElementById('page');
  const live = document.getElementById('page');
  if (next === null || live === null) return null;
  const main = document.importNode(next, true) as HTMLElement;
  live.replaceWith(main);
  document.title = from.title;
  for (const sel of HEAD_TAGS) syncHeadTag(sel, from);
  syncLit(from);
  return main;
}

/** The fragment's element id; the raw fragment when it does not decode
 *  (`#%`), so a malformed hash never throws. */
function fragmentId(url: URL): string {
  const raw = url.hash.slice(1);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** The scroll position a history entry recorded when it was left, if any. */
function savedScroll(state: unknown): number | null {
  const y = (state as { scrollY?: unknown } | null)?.scrollY;
  return typeof y === 'number' && Number.isFinite(y) ? y : null;
}

/** Back / Forward: the entry's recorded position. Otherwise the URL's
 *  fragment target, or the top. */
function scrollFor(url: URL, restore: number | null): void {
  if (restore !== null) {
    window.scrollTo(0, restore);
    return;
  }
  const id = fragmentId(url);
  const target = id === '' ? null : document.getElementById(id);
  if (target !== null) target.scrollIntoView();
  else window.scrollTo(0, 0);
}

/** Record the current entry's scroll position on it (its other state kept),
 *  so Back to it can put the reader where they were. */
function rememberScroll(): void {
  const state = (history.state ?? {}) as Record<string, unknown>;
  history.replaceState({ ...state, scrollY: window.scrollY }, '', location.href);
}

/** Move focus to the new page's H1 (made focusable for it if need be). */
function focusHeading(main: HTMLElement): void {
  const h1 = main.querySelector<HTMLElement>('h1');
  if (h1 === null) return;
  if (!h1.hasAttribute('tabindex')) h1.setAttribute('tabindex', '-1');
  h1.focus({ preventScroll: true });
}

// --- navigation ----------------------------------------------------------------

export interface SwapOptions {
  starters: Starters;
  /** Injected in tests. */
  fetchImpl?: typeof fetch;
  /** The real navigation a failed swap falls back to (`replace` on Back /
   *  Forward: the history entry already names the URL). Injected in tests. */
  navigate?: (url: string, replace: boolean) => void;
}

export interface Swapper {
  /** Swap to `url`; `push` adds a history entry. */
  go(url: URL, push: boolean): Promise<void>;
  /** Remove the click and popstate listeners. */
  destroy(): void;
}

function realNavigate(url: string, replace: boolean): void {
  if (replace) location.replace(url);
  else location.assign(url);
}

/** A swappable answer: the page (200) or the 404 page (404), as HTML. */
function swappable(res: Response): boolean {
  const type = res.headers.get('content-type') ?? '';
  return (res.status === 200 || res.status === 404) && type.includes('text/html');
}

/** Fetch and parse a page; null for anything the swap cannot take. Rejects
 *  only on an abort (a newer navigation took over). */
async function fetchPage(url: URL, fetchImpl: typeof fetch, signal: AbortSignal): Promise<{ doc: Document; url: URL } | null> {
  let res: Response;
  try {
    res = await fetchImpl(url.href, { credentials: 'same-origin', signal, headers: { Accept: 'text/html' } });
    if (!swappable(res)) return null;
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    if (doc.getElementById('page') === null) return null;
    // A redirect (`/privacy` → `/privacy/`) is recorded at the URL it landed on.
    const landed = res.url !== '' ? new URL(res.url) : new URL(url.href);
    landed.hash = url.hash;
    return { doc, url: landed };
  } catch (e) {
    if (signal.aborted) throw e;
    return null;
  }
}

/** Fired on `document` once a swap has committed (the new page is in, its
 *  scroll and focus set): the persistent bar's behaviors (the menu, Front's
 *  bar on scroll) follow the page that is now shown. */
export const SITE_SWAPPED = 'site:swapped';

/** Record the URL (a click pushes, after noting the scroll position on the
 *  entry it leaves; Back / Forward only corrects a redirect), put the page in,
 *  count it (after the URL and title are the new page's), start it, scroll
 *  (Back / Forward: to the entry's noted position), focus its H1, and tell the
 *  bar (`SITE_SWAPPED`). */
function showPage(doc: Document, url: URL, push: boolean, starters: Starters): void {
  const restore = push ? null : savedScroll(history.state);
  if (push) rememberScroll();
  if (url.href !== location.href) {
    if (push) history.pushState(null, '', url.href);
    else history.replaceState(history.state, '', url.href);
  }
  const main = applyDocument(doc);
  if (main !== null) analytics.pageView();
  runPage(main, starters);
  scrollFor(url, restore);
  if (main !== null) focusHeading(main);
  document.dispatchEvent(new Event(SITE_SWAPPED));
}

/** Wire the swap onto the document: in-site clicks and Back / Forward. */
export function startSwap(opts: SwapOptions): Swapper {
  const fetchImpl = opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const navigate = opts.navigate ?? realNavigate;
  let inFlight: AbortController | null = null;
  /** The document the page shows (Back / Forward to a fragment of it swaps nothing). */
  let shown = docKey(new URL(location.href));

  const go = async (url: URL, push: boolean): Promise<void> => {
    inFlight?.abort();
    const mine = new AbortController();
    inFlight = mine;
    let page: Awaited<ReturnType<typeof fetchPage>>;
    try {
      page = await fetchPage(url, fetchImpl, mine.signal);
    } catch {
      return; // a newer navigation won
    }
    if (inFlight !== mine) return;
    inFlight = null;
    if (page === null) {
      navigate(url.href, !push);
      return;
    }
    shown = docKey(page.url);
    showPage(page.doc, page.url, push, opts.starters);
  };

  const onClick = (ev: MouseEvent): void => {
    const url = swapTarget(ev, new URL(location.href));
    if (url === null) return;
    ev.preventDefault();
    void go(url, true);
  };
  const onPop = (): void => {
    const url = new URL(location.href);
    if (docKey(url) === shown) return; // a fragment of the page already shown
    void go(url, false);
  };
  document.addEventListener('click', onClick);
  window.addEventListener('popstate', onPop);
  return {
    go,
    destroy(): void {
      document.removeEventListener('click', onClick);
      window.removeEventListener('popstate', onPop);
      inFlight?.abort();
    },
  };
}
