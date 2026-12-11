// THE `hc-crawlable` TRANSFORM (Story 13.1, T2; Story 13.4): one pure function
// the Vite plugin's `transformIndexHtml` calls per document, so the config
// holds only the hooks (the `hc-adsense` / `adsHead.ts` split).
//
// ONE VERSION OF EVERY PAGE (Eric 2026-11-24; amendment 3). Every served
// WEBSITE document (Front, How to Play, Privacy, Lobby, 404) carries its words,
// its structure and its look in the HTML the Portal sends: it is built whole by
// `site/document.ts` — the site stylesheet and head set in its head, the top
// bar, the page and the footer in its body (Story 13.4).
//
// The GAME document (`play/index.html`) is returned unchanged: since Story
// 13.5 it has no home (R3), so there is nothing to serve a scripting-off
// reader. Its title and `noindex` are in its own source; the AdSense head is
// the separate `hc-adsense` plugin's. An unlisted document is returned
// unchanged too. Adds no `<script>` and names no origin but `SITE_ORIGIN`.

import { pageForHtmlPath } from './site.js';
import { isSiteDoc, siteDocument } from '../site/document.js';
import type { CommunityLink } from '../ui/communityLinks.js';

/** What the build passes in: the game version and the community links, both
 *  written into every site page's footer (Eric 2026-12-11). */
export interface CrawlableOptions {
  version: string;
  community: readonly CommunityLink[];
}

/** The whole transform for one html entry, keyed by its absolute filename. */
export function crawlableDocument(html: string, filename: string, opts?: CrawlableOptions): string {
  const page = pageForHtmlPath(filename);
  if (page === undefined) return html;
  const key = page.key;
  return isSiteDoc(key) ? siteDocument(html, { ...page, key }, opts) : html;
}
