// THE DEV KEY, IN THE BROWSER (Story 13.3, AC 19). A deployed dev stack's Meta
// API wants a shared key on every play, queue and lobby request (AC 7). A
// tester is handed ONE link ending `#key=…`; this module is everything the
// browser does with it:
//
//   READ ONCE    from the page URL's FRAGMENT at boot. A fragment is never sent
//                to any server — not the Portal's host, not a proxy, not a
//                `Referer` — which is the whole reason it is not a query.
//   KEPT         in `localStorage`, so the link is needed once per browser.
//   STRIPPED     from the address bar at once (`history.replaceState`), so it
//                is not bookmarked, shared in a screenshot or copied onward.
//   SENT         by `metaFetch` (net/meta.ts) as `Authorization: Bearer <key>`
//                on every Meta API call and stream — and NOWHERE ELSE: never to
//                a game server, never in a URL, never in a log.
//
// No UI and no words. Locally no key is set, the Meta API's door is open, and
// none of this does anything. A wrong or missing key is a refused request, and
// reads as any other failed one.
//
// FAIL OPEN, like every other `hullcracker.*` key: storage that throws
// (private mode, blocked) means the key lives for this page only.

/** localStorage key — the `hullcracker.*` family. */
export const DEV_KEY_STORAGE = 'hullcracker.devKey';

/** The fragment parameter the link carries. */
const FRAGMENT_PARAM = 'key';

/** Visible ASCII, no spaces: what an HTTP header value can carry as it is. A
 *  fragment value outside it is not a key and is never sent. */
const KEY_SHAPE = /^[\x21-\x7E]{1,256}$/;

/** The key for this page's life; `undefined` = not looked for yet. */
let held: string | null | undefined;

function isKey(v: unknown): v is string {
  return typeof v === 'string' && KEY_SHAPE.test(v);
}

function stored(): string | null {
  try {
    const v = localStorage.getItem(DEV_KEY_STORAGE);
    return isKey(v) ? v : null;
  } catch {
    return null;
  }
}

function store(key: string): void {
  try {
    localStorage.setItem(DEV_KEY_STORAGE, key);
  } catch {
    // blocked storage: the key is held for this page only
  }
}

/** The fragment's parameters; empty for a fragment that is not a parameter
 *  list. */
function fragmentParams(): URLSearchParams {
  return new URLSearchParams(location.hash.replace(/^#/, ''));
}

/** Take `key` out of the address bar, leaving the path, the query and any
 *  other fragment parameter exactly as they were. No navigation, no history
 *  entry. */
function stripFromAddressBar(params: URLSearchParams): void {
  params.delete(FRAGMENT_PARAM);
  const rest = params.toString();
  try {
    history.replaceState(history.state, '', `${location.pathname}${location.search}${rest === '' ? '' : `#${rest}`}`);
  } catch {
    // a sandboxed frame may refuse; the key is still adopted
  }
}

/**
 * Adopt the key from the page's fragment, if it carries one: remember it,
 * store it, strip it from the address bar. Called ONCE at boot (main.ts) and,
 * as a backstop, by the first `devKey()` — later calls do nothing.
 */
export function adoptDevKey(): void {
  if (held !== undefined) return;
  held = null;
  if (typeof location === 'undefined') return;
  const params = fragmentParams();
  if (!params.has(FRAGMENT_PARAM)) {
    held = stored();
    return;
  }
  const fromLink = params.get(FRAGMENT_PARAM);
  // Stripped whether or not it is a usable key: nothing named `key` stays in
  // the address bar.
  stripFromAddressBar(params);
  if (isKey(fromLink)) {
    held = fromLink;
    store(fromLink);
  } else {
    held = stored();
  }
}

/** The dev key, or null when this browser holds none. */
export function devKey(): string | null {
  adoptDevKey();
  return held ?? null;
}

/** Test-only: forget what this page adopted, so a test can boot again. */
export function __resetDevKey(): void {
  held = undefined;
}
