// THE `hc-crawlable` TRANSFORM (Story 13.1, T2; Story 13.4): one pure function
// the Vite plugin's `transformIndexHtml` calls per document, so the config
// holds only the hooks (the `hc-adsense` / `adsHead.ts` split).
//
// ONE VERSION OF EVERY PAGE (Eric 2026-11-24; amendment 3). Every served
// document carries its words, its structure and its look in the HTML the
// Portal sends:
//   - a WEBSITE page (Front, How to Play, Privacy, 404) is built whole by
//     `site/document.ts`: the site stylesheet and head set in its head, the
//     top bar, the page and the footer in its body (Story 13.4);
//   - the GAME document (`play/index.html`, interim until 13.5) keeps today's
//     home block for a scripting-off reader (`seo/homeMarkup.ts`), styled by
//     `prerenderStyle`. It is `noindex` (its own meta), so it gets no head set.
// An unlisted document is returned unchanged. Adds no `<script>` and names no
// origin but `SITE_ORIGIN`.

import { prerenderHome, type HomePrerenderOptions } from './homeMarkup.js';
import { prerenderStyle } from './prerenderStyle.js';
import { pageForHtmlPath } from './site.js';
import { isSiteDoc, siteDocument } from '../site/document.js';

export type CrawlableOptions = HomePrerenderOptions;

const BODY_OPEN_RE = /<body\b[^>]*>/i;
const HEAD_CLOSE_RE = /<\/head>/i;

/**
 * Insert `markup` right after the `<body>` open tag; unchanged without one.
 * The tag is looked for AFTER `</head>`, so a head comment that mentions
 * `<body>` is never mistaken for it.
 */
export function injectBody(html: string, markup: string): string {
  const from = Math.max(0, html.search(HEAD_CLOSE_RE));
  const m = BODY_OPEN_RE.exec(html.slice(from));
  if (m === null) return html;
  const at = from + m.index + m[0].length;
  return `${html.slice(0, at)}\n  ${markup}${html.slice(at)}`;
}

/** The game document: today's home block and its pre-JS style. */
function gameDocument(html: string, opts: CrawlableOptions): string {
  const at = html.search(HEAD_CLOSE_RE);
  const withStyle = at === -1 ? html : `${html.slice(0, at)}  ${prerenderStyle()}\n${html.slice(at)}`;
  return injectBody(withStyle, prerenderHome(opts));
}

/** The whole transform for one html entry, keyed by its absolute filename. */
export function crawlableDocument(html: string, filename: string, opts: CrawlableOptions): string {
  const page = pageForHtmlPath(filename);
  if (page === undefined) return html;
  const key = page.key;
  if (isSiteDoc(key)) return siteDocument(html, { ...page, key });
  return gameDocument(html, opts);
}
