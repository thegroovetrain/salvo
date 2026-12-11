// A SITE PAGE'S SERVED DOCUMENT (Story 13.4, R3; AC 1): the build-time step
// that turns a page's HTML shell into the whole page. Node-safe, called by
// `seo/crawlable.ts` for every site entry.
//
// The shell (`client/index.html`, `404.html`, `privacy/index.html`,
// `how-to-play/index.html`, `lobby/index.html`) holds a head and `<main id="page" data-page="…">`
// with nothing in it, plus the one site module. This writes:
//   - into the head: the site stylesheet (tokens + rules, `site/styles.ts`),
//     and for an indexed page its head set (canonical, Open Graph, Twitter —
//     `seo/head.ts`); Front also preloads its capture;
//   - in place of the empty `<main>`: the top bar, the `<main>` holding the
//     page's content, and the footer (`site/frame.ts`).
// One version of every page (amendment 3): this HTML is the page; the module
// only adds behavior.

import { injectHead } from '../seo/head.js';
import type { SitePage, SitePageKey } from '../seo/site.js';
import { howToPlayMarkup } from '../how-to-play/pageMarkup.js';
import { privacyMarkup } from '../privacy/pageMarkup.js';
import { siteFrame, type FooterBuild, type Lit } from './frame.js';
import { frontContent, lobbyContent, notFoundContent, plainFrame } from './pages.js';
import { heroPreload, siteStyle } from './styles.js';

/** The site's page keys (the game document is not a site page). */
export type SiteDocKey = Exclude<SitePageKey, 'game'>;

/** One site page: its `data-page` name, what it lights, and its content. */
interface SiteDoc {
  page: string;
  lit: Lit;
  content: () => string;
}

const DOCS: Readonly<Record<SiteDocKey, SiteDoc>> = {
  front: { page: 'front', lit: { menu: 'home' }, content: frontContent },
  howToPlay: { page: 'how-to-play', lit: {}, content: () => plainFrame(howToPlayMarkup()) },
  privacy: { page: 'privacy', lit: { footer: 'privacy' }, content: () => plainFrame(privacyMarkup()) },
  notFound: { page: '404', lit: {}, content: notFoundContent },
  lobby: { page: 'lobby', lit: {}, content: lobbyContent },
};

/** The shell's empty swap region. */
const MAIN_RE = /<main\s+id="page"\s+data-page="[^"]*"\s*>\s*<\/main>/i;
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

/**
 * The whole served document for a site page. A shell without the empty
 * `<main id="page">` is returned with its head only (a build step never
 * throws; the structure tests catch it).
 */
export function siteDocument(html: string, page: SitePage & { key: SiteDocKey }, build?: FooterBuild): string {
  const doc = DOCS[page.key];
  const extras = headExtras(page.key);
  const withHead = page.indexed ? injectHead(html, page, extras) : injectPlainHead(html, extras);
  return withHead.replace(MAIN_RE, () => siteFrame(doc.page, doc.lit, doc.content(), build));
}
