// A SITE PAGE'S SERVED DOCUMENT (Story 13.4, R3; AC 1): the build-time step
// that turns a page's HTML shell into the whole page. Node-safe, called by
// `seo/crawlable.ts` for every site entry.
//
// The shell (`client/index.html`, `404.html`, `lobby/index.html`, and one
// generated shell per Markdown page, `content/shells.ts`) holds a head and `<main id="page" data-page="…">`
// with nothing in it, plus the one site module. This writes:
//   - into the head: the site stylesheet (tokens + rules, `site/styles.ts`),
//     and for an indexed page its head set (canonical, Open Graph, Twitter —
//     `seo/head.ts`); Front also preloads its capture;
//   - in place of the empty `<main>`: the top bar, the `<main>` holding the
//     page's content, and the footer (`site/frame.ts`).
// One version of every page (amendment 3): this HTML is the page; the module
// only adds behavior.

import { frontPosts, servedContent } from '../content/served.js';
import { escapeHtml } from '../seo/escape.js';
import { injectHead } from '../seo/head.js';
import type { SitePage, SitePageKey } from '../seo/site.js';
import { PAGE_TITLE_SUFFIX } from './copy.js';
import { siteFrame, type FooterBuild, type Lit } from './frame.js';
import { frontContent, lobbyContent, notFoundContent } from './pages.js';
import { heroPreload, siteStyle } from './styles.js';

/** The site's page keys (the game document is not a site page). */
export type SiteDocKey = Exclude<SitePageKey, 'game'>;

/** One site page: its `data-page` name, what it lights, and its content. */
interface SiteDoc {
  page: string;
  lit: Lit;
  content: () => string;
}

/** The hand-written pages. A content page (`content`) is a Markdown file:
 *  `content/served.ts` gives its markup, lighting and head words. */
const DOCS: Readonly<Record<Exclude<SiteDocKey, 'content'>, SiteDoc>> = {
  front: { page: 'front', lit: { menu: 'home' }, content: () => frontContent(frontPosts()) },
  notFound: { page: '404', lit: {}, content: notFoundContent },
  lobby: { page: 'lobby', lit: {}, content: lobbyContent },
};

/** The shell's empty swap region. */
const MAIN_RE = /<main\s+id="page"\s+data-page="[^"]*"\s*>\s*<\/main>/i;
const TITLE_RE = /<title>[^<]*<\/title>/i;
const DESCRIPTION_RE = /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i;
const HEAD_CLOSE_RE = /<\/head>/i;

/** Whether a page key is a site page this module builds. */
export function isSiteDoc(key: SitePageKey): key is SiteDocKey {
  return key !== 'game';
}

/** The head additions for a page: the stylesheet, and Front's preload. */
function headExtras(key: SiteDocKey): string[] {
  return key === 'front' ? [heroPreload(), siteStyle()] : [siteStyle()];
}

/** Insert `extra` just before `</head>` (no head set: a non-indexed page). */
function injectPlainHead(html: string, extra: readonly string[]): string {
  const at = html.search(HEAD_CLOSE_RE);
  if (at === -1) return html;
  return `${html.slice(0, at)}  ${extra.join('\n  ')}\n${html.slice(at)}`;
}

/** A content page's head words: "{title} — Hullcracker.io" and its
 *  description, written over the generated shell's empty ones. */
function withHeadWords(html: string, title: string, description: string): string {
  return html
    .replace(TITLE_RE, () => `<title>${escapeHtml(title + PAGE_TITLE_SUFFIX)}</title>`)
    .replace(DESCRIPTION_RE, () => `<meta name="description" content="${escapeHtml(description)}">`);
}

/** What a page puts in the frame: its `data-page`, lighting, content, and
 *  (a content page) its own head words. */
function docFor(page: SitePage & { key: SiteDocKey }): { doc: SiteDoc; head?: { title: string; description: string } } {
  if (page.key !== 'content') return { doc: DOCS[page.key] };
  const c = servedContent(page.path);
  if (c === undefined) throw new Error(`no content file makes ${page.path}`);
  return { doc: { page: c.page, lit: c.lit, content: () => c.html }, head: { title: c.title, description: c.description } };
}

/**
 * The whole served document for a site page. A shell without the empty
 * `<main id="page">` is returned with its head only (a build step never
 * throws; the structure tests catch it).
 */
export function siteDocument(html: string, page: SitePage & { key: SiteDocKey }, build?: FooterBuild): string {
  const { doc, head } = docFor(page);
  const words = head === undefined ? html : withHeadWords(html, head.title, head.description);
  const extras = headExtras(page.key);
  const withHead = page.indexed ? injectHead(words, page, extras) : injectPlainHead(words, extras);
  return withHead.replace(MAIN_RE, () => siteFrame(doc.page, doc.lit, doc.content(), build));
}
