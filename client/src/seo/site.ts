// THE SITE TABLE (Story 13.1, AC 11, 13, 14; Story 13.4) — the one origin,
// and every served document with its canonical path. The canonicals, `og:url`s
// and the sitemap are all built from this table, so they cannot disagree.
//
// Node-safe: imported by `client/vite.config.ts` through `seo/crawlable.ts`.
//
// ONE BUILD SERVES BOTH HOSTS, so the dev Portal's documents also name the
// production canonical. That is correct: the dev Portal is noindexed.
//
// `indexed` is what the sitemap lists and what gets a canonical: the website's
// built pages. The 404 page (served for any unknown path, `noindex`), the
// lobby page (`/lobby/*`, `noindex`) and the game document (`/play/`,
// `noindex`) are served but never listed. The unbuilt
// pages the frame links to (Eric ruling 1, amendment 20) are not documents at
// all until 13.7 builds them, so they are in no table.

/** The production origin — the only origin the SEO layer ever names. */
export const SITE_ORIGIN = 'https://hullcracker.io';

export type SitePageKey = 'front' | 'howToPlay' | 'privacy' | 'notFound' | 'lobby' | 'game';

/** One served document: its key, its served path (the trailing-slash form
 *  the Portal answers with 200), its Rollup entry's path under `client/`, and
 *  whether it is an indexed page (sitemap + canonical). */
export interface SitePage {
  key: SitePageKey;
  path: string;
  sourceSuffix: string;
  indexed: boolean;
}

export const SITE_PAGES: readonly SitePage[] = [
  { key: 'front', path: '/', sourceSuffix: '/client/index.html', indexed: true },
  { key: 'howToPlay', path: '/how-to-play/', sourceSuffix: '/client/how-to-play/index.html', indexed: true },
  { key: 'privacy', path: '/privacy/', sourceSuffix: '/client/privacy/index.html', indexed: true },
  { key: 'notFound', path: '/404.html', sourceSuffix: '/client/404.html', indexed: false },
  // The lobby page (Story 13.5): one document served for every `/lobby/CODE`
  // by rewrite; `noindex` (a lobby lives only until its match ends, row 25).
  { key: 'lobby', path: '/lobby/', sourceSuffix: '/client/lobby/index.html', indexed: false },
  { key: 'game', path: '/play/', sourceSuffix: '/client/play/index.html', indexed: false },
];

/** The pages the sitemap lists and that carry a canonical. */
export function indexedPages(): readonly SitePage[] {
  return SITE_PAGES.filter((p) => p.indexed);
}

/** A page's absolute canonical URL. */
export function canonicalUrl(page: SitePage): string {
  return SITE_ORIGIN + page.path;
}

/**
 * The site page an html entry's absolute filename belongs to, or `undefined`
 * (an unlisted page gets nothing — the table is an allowlist, like
 * `isServedDocumentPath`). Windows separators are normalized first.
 */
export function pageForHtmlPath(filename: string): SitePage | undefined {
  const norm = filename.replace(/\\/g, '/');
  return SITE_PAGES.find((p) => norm.endsWith(p.sourceSuffix));
}
