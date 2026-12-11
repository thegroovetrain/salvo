// THE PAGE AS GA MAY SEE IT (Story 13.5 review, F4). A leaf: no imports.
//
// gtag.js stamps EVERY hit with the document's URL and title unless told
// otherwise, and two of this site's addresses carry a secret in the path: a
// match is `/play/<room id>` and a private lobby `/lobby/<code>` — the code IS
// the key to the lobby. Neither may ever reach the property ("no room id, no
// match id … ever", analytics/index.ts). So every page parameter this layer
// sends — on the config, on a `set` ahead of every event, and on the site's
// page view — comes from here: those two prefixes collapse to the bare
// directory (query and fragment dropped, the segment cut out of the title);
// every other page goes as it is, without its fragment.

/** The directories whose next path segment is a secret. */
const SECRET_DIRS = ['/play/', '/lobby/'] as const;

/** GA4's page parameters, made safe. */
export interface PageParams {
  page_location: string;
  page_path: string;
  page_title: string;
}

/** The directory a path's secret lives under, or null. */
function secretDir(pathname: string): string | null {
  return SECRET_DIRS.find((d) => pathname.startsWith(d)) ?? null;
}

/** Cut every spelling of the secret segment out of a title. */
function titleWithout(title: string, segment: string): string {
  const spellings = new Set([segment]);
  try {
    spellings.add(decodeURIComponent(segment));
  } catch {
    // a malformed escape: the raw spelling is still cut
  }
  let out = title;
  for (const s of spellings) {
    if (s === '') continue;
    out = out.replace(new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '');
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}

/** The page parameters for a location and title, with no secret in them. */
export function safePageParams(loc: Pick<Location, 'origin' | 'pathname' | 'search'>, title: string): PageParams {
  const dir = secretDir(loc.pathname);
  if (dir === null) {
    return { page_location: `${loc.origin}${loc.pathname}${loc.search}`, page_path: loc.pathname, page_title: title };
  }
  const segment = loc.pathname.slice(dir.length).split('/', 1)[0] ?? '';
  return { page_location: `${loc.origin}${dir}`, page_path: dir, page_title: titleWithout(title, segment) };
}

/** The document's page parameters as they stand now, made safe. */
export function currentPageParams(): PageParams {
  return safePageParams(location, document.title);
}
