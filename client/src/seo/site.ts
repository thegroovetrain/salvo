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
// `noindex`) are served but never listed. Since Story 13.7 every reading page
// is a Markdown file (`client/content/`), listed here from the manifest; a
// link to a page that is not built (News with no post) is in no table.

import { contentPages, loadContent } from '../content/manifest.js';

/** `/news/`: the reader opened on the newest post. */
export const NEWS_PATH = '/news/';

/** The production origin — the only origin the SEO layer ever names. */
export const SITE_ORIGIN = 'https://hullcracker.io';

export type SitePageKey = 'front' | 'notFound' | 'lobby' | 'game' | 'content';

/** One served document: its key, its served path (the trailing-slash form
 *  the Portal answers with 200), its Rollup entry's path under `client/`, and
 *  whether it is an indexed page (canonical + head set). A page whose
 *  `canonicalPath` names another page (`/news/` → the newest post) carries
 *  that canonical and is left out of the sitemap. */
export interface SitePage {
  key: SitePageKey;
  path: string;
  sourceSuffix: string;
  indexed: boolean;
  canonicalPath?: string;
}

/** The hand-written documents. */
const STATIC_PAGES: readonly SitePage[] = [
  { key: 'front', path: '/', sourceSuffix: '/client/index.html', indexed: true },
  { key: 'notFound', path: '/404.html', sourceSuffix: '/client/404.html', indexed: false },
  // The lobby page (Story 13.5): one document served for every `/lobby/CODE`
  // by rewrite; `noindex` (a lobby lives only until its match ends, row 25).
  { key: 'lobby', path: '/lobby/', sourceSuffix: '/client/lobby/index.html', indexed: false },
  { key: 'game', path: '/play/', sourceSuffix: '/client/play/index.html', indexed: false },
];

/** The Rollup entry (a generated shell, `content/shells.ts`) of a content
 *  page at `path`. */
export function shellSuffix(path: string): string {
  return `/client${path}index.html`;
}

/** Every content page (Story 13.7): the guide, the published posts and
 *  `/news/` (when there is one), the plain pages. */
function contentSitePages(): SitePage[] {
  const site = loadContent();
  const pages: SitePage[] = contentPages(site).map((p) => ({ key: 'content', path: p.path, sourceSuffix: shellSuffix(p.path), indexed: true }));
  const newest = site.posts[0];
  if (newest !== undefined) pages.push({ key: 'content', path: NEWS_PATH, sourceSuffix: shellSuffix(NEWS_PATH), indexed: true, canonicalPath: newest.path });
  return pages;
}

/** Every served document. Read on every call (content pages come from the
 *  Markdown files, which a dev server may see change). */
export function sitePages(): SitePage[] {
  return [...STATIC_PAGES, ...contentSitePages()];
}

/** The pages the sitemap lists: indexed, and their own canonical. */
export function indexedPages(): SitePage[] {
  return sitePages().filter((p) => p.indexed && p.canonicalPath === undefined);
}

/** A page's absolute canonical URL. */
export function canonicalUrl(page: SitePage): string {
  return SITE_ORIGIN + (page.canonicalPath ?? page.path);
}

/**
 * The site page an html entry's absolute filename belongs to, or `undefined`
 * (an unlisted page gets nothing — the table is an allowlist, like
 * `isServedDocumentPath`). Windows separators are normalized first.
 */
export function pageForHtmlPath(filename: string): SitePage | undefined {
  const norm = filename.replace(/\\/g, '/');
  return sitePages().find((p) => norm.endsWith(p.sourceSuffix));
}
