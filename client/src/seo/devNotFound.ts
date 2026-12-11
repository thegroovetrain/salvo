// THE LOCAL SERVERS' 404 (Story 13.4, R7). Production answers an unknown page
// path with status 404 and the 404 page; `vite` (dev) and `vite preview` must
// do the same, or every check of a mistyped link runs against Front. This is
// the one decision, pure: given a request URL and a way to ask "is this a
// file?", is it an unknown PAGE (answer the 404 page) or something the
// servers' own handlers own (their files, Vite's internals, the game, an
// asset — a missing asset is a plain 404, not the page)?

/** Vite's own paths in dev: modules, its virtual ids, dependencies. */
const INTERNAL_PREFIXES = ['/src/', '/@', '/__', '/node_modules/'] as const;

/** Paths served by their own documents, never the site's 404: the game's, and
 *  (Story 13.5, R4) the lobby page, which answers every `/lobby/<code>`. */
const GAME_DIRS = ['/play', '/game', '/lobby'] as const;

/** The URL's path, query and fragment dropped, decoded when it decodes. */
function pathOf(url: string): string {
  const raw = url.split(/[?#]/, 1)[0] || '/';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function isInternal(path: string): boolean {
  return INTERNAL_PREFIXES.some((p) => path.startsWith(p));
}

function isGame(path: string): boolean {
  return GAME_DIRS.some((d) => path === d || path.startsWith(`${d}/`));
}

/** A last segment with an extension (other than `.html`) names an asset. */
function isAsset(path: string): boolean {
  const last = path.slice(path.lastIndexOf('/') + 1);
  return /\.[A-Za-z0-9]+$/.test(last) && !last.endsWith('.html');
}

/** A file, or a directory holding an `index.html` (an HTML entry). */
function isServed(path: string, isFile: (path: string) => boolean): boolean {
  if (isFile(path)) return true;
  const dir = path.endsWith('/') ? path : `${path}/`;
  return isFile(`${dir}index.html`);
}

/**
 * Whether the local server should answer this request with status 404 and
 * the 404 page. `isFile` answers for a URL path (`/privacy/index.html`)
 * against whatever that server serves from.
 */
export function isUnknownPage(url: string, isFile: (path: string) => boolean): boolean {
  const path = pathOf(url);
  if (isInternal(path) || isGame(path) || isAsset(path)) return false;
  return !isServed(path, isFile);
}
