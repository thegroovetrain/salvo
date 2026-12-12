// WHICH HTML DOCUMENTS GET THE AD HEAD — build time only (Story 13.7).
//
// Moved out of `ads/adsHead.ts`, which the game's browser bundle reaches
// (`game/wayOut.ts` → `ads/resultsAd.ts` → `isValidAdsClientId`): this needs
// the site table (`seo/site.ts`), and the site table reads the Markdown pages
// from disk (`content/manifest.ts`, `node:fs`), which cannot ship to a browser.
// Only `vite.config.ts` and the tests import this file.

import { pageForHtmlPath, sitePages } from '../seo/site.js';

/**
 * Whether this html file is one of the served documents (`SITE_PAGES`) — the
 * pages the loader may reach. An ALLOWLIST: a page the table does not name gets
 * no loader. Takes an absolute filename (what Vite hands `transformIndexHtml`)
 * or a path relative to `client/` (`play/index.html`, `/404.html`); Windows
 * separators are normalized first.
 */
export function isServedDocumentPath(filename: string): boolean {
  const norm = filename.replace(/\\/g, '/');
  if (pageForHtmlPath(norm) !== undefined) return true;
  const rel = norm.startsWith('/') ? norm : `/${norm}`;
  return sitePages().some((p) => p.sourceSuffix === `/client${rel}`);
}
