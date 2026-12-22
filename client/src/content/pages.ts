// A CONTENT PAGE'S MARKUP (Story 13.7, AC 2, 3, 6, 8, 10): what goes inside
// `<main id="page">` for a guide page, a News post and a plain page, from the
// manifest (`manifest.ts`) and the rendered Markdown (`render.ts`). Build time
// only.
//
// The guide's side menu lives INSIDE the page (not in the shared frame): it
// lists every page and its sections, the open page's header open (an
// accordion, Eric 2026-12-22, amendment 72), so it differs per page, and the swap's `syncLit` assumes the frame is identical
// on every page.

import { faChevronRight } from '@fortawesome/free-solid-svg-icons';
import { escapeHtml } from '../seo/escape.js';
import { faIconSvg } from '../seo/socialIcons.js';
import { AD_LABEL, GUIDE, NEWS_LIST_LABEL } from '../site/copy.js';
import { plainFrame } from '../site/pages.js';
import { isShipPage, type ContentSite, type GuidePage, type NewsPost, type PlainPage } from './manifest.js';
import { firstSentence, renderBody, type RenderedBody, type TocEntry } from './render.js';

/** A content page as served: its `<main>` content and its head words. */
export interface ContentMarkup {
  html: string;
  title: string;
  description: string;
}

function current(on: boolean): string {
  return on ? ' aria-current="page"' : '';
}

/** The reserved, empty ad column (amendment 51 (5), (6): 160 × 600). */
function adColumn(): string {
  return `<aside class="ad-gutter" aria-label="${escapeHtml(AD_LABEL)}"></aside>`;
}

/** The browser's own accordion: `<details>` of one name, one open at a time. */
const ACCORDION = 'guide-menu';
/** The arrow after a header's words; it turns down while the header is open. */
const ARROW = `<span class="side-arrow">${faIconSvg(faChevronRight, 14)}</span>`;

/** Every guide page's sections (its `##` headings), read once per page. */
const tocs = new WeakMap<GuidePage, TocEntry[]>();
function tocOf(page: GuidePage): TocEntry[] {
  const toc = tocs.get(page) ?? renderBody(page.body, page).toc;
  tocs.set(page, toc);
  return toc;
}

/** One link row of the side menu. */
function row(href: string, label: string, cls = '', on = false): string {
  return `<a class="side-row${cls}" href="${escapeHtml(href)}"${current(on)}>${escapeHtml(label)}</a>`;
}

/** A header that opens and closes: its words and arrow, then its rows. */
function group(head: string, rows: readonly string[], open: boolean): string {
  return (
    `<li><details name="${ACCORDION}"${open ? ' open' : ''}><summary class="side-head">${head}${ARROW}</summary>` +
    `<ul class="side-list">${rows.map((r) => `<li>${r}</li>`).join('')}</ul></details></li>`
  );
}

/** A page's header: its name is the link, its arrow shows its sections. A
 *  section of the open page is a `#fragment`, of another page its full address.
 *  A page without sections is a plain row. */
function pageGroup(page: GuidePage, open: GuidePage): string {
  const on = page.path === open.path;
  const head = row(page.path, page.menu, '', on);
  const toc = tocOf(page);
  if (toc.length === 0) return `<li>${head}</li>`;
  return group(head, toc.map((t) => row(`${on ? '' : page.path}#${t.id}`, t.text, ' side-sub')), on);
}

/** The Ships header: no page of its own (Eric 2026-12-22), so its whole row
 *  opens and closes it. `data-up` while one of its ships is the open page. */
function shipsGroup(ships: readonly GuidePage[], open: GuidePage): string {
  const on = isShipPage(open);
  const head = `<span class="side-row"${on ? ' data-up="true"' : ''}>${escapeHtml(GUIDE.ships)}</span>`;
  return group(head, ships.map((s) => row(s.path, s.menu, ' side-kid', s.path === open.path)), on);
}

/** The side menu, an accordion: every guide page in order, the ships under one
 *  header where the first of them sorts. The open page's header is open. */
function sideMenu(site: ContentSite, open: GuidePage): string {
  const ships = site.guide.filter(isShipPage);
  const rows = site.guide.map((page) => {
    if (!isShipPage(page)) return pageGroup(page, open);
    return page === ships[0] ? shipsGroup(ships, open) : '';
  });
  return `<nav class="guide-side" aria-label="${escapeHtml(GUIDE.sideLabel)}"><ul class="side-list">${rows.join('')}</ul></nav>`;
}

/** "Guide / {Page}" or "Guide / Ships / {Ship}" (only Guide is a link). */
function crumb(page: GuidePage): string {
  const mid = isShipPage(page) ? ` / ${escapeHtml(GUIDE.ships)}` : '';
  return `<p class="crumb"><a href="/guide/">${escapeHtml(GUIDE.crumb)}</a>${mid} / <span>${escapeHtml(page.title)}</span></p>`;
}

/** The description: the front matter's, else the first sentence. */
function describe(own: string | undefined, body: RenderedBody): string {
  return own ?? firstSentence(body.firstParagraph);
}

export function guideMarkup(page: GuidePage, site: ContentSite): ContentMarkup {
  const body = renderBody(page.body, page);
  const main =
    `<article class="guide-main">${crumb(page)}<h1 class="h-page">${escapeHtml(page.title)}</h1>` +
    `<div class="prose guide-body">${body.html}</div></article>`;
  return {
    html: `<div class="guide">${sideMenu(site, page)}${main}${adColumn()}</div>`,
    title: page.title,
    description: describe(page.description, body),
  };
}

/** "date · version" (the version in phosphor; the date alone without one). */
function postMeta(post: NewsPost): string {
  const v = post.version === undefined ? '' : ` · <b>${escapeHtml(post.version)}</b>`;
  return `${escapeHtml(post.date)}${v}`;
}

/** The post list: every published post, newest first, the open one marked. */
function newsList(posts: readonly NewsPost[], open: NewsPost): string {
  const items = posts
    .map(
      (p) =>
        `<li><a class="side-row news-item" href="${escapeHtml(p.path)}"${current(p.path === open.path)}>` +
        `<span class="news-title">${escapeHtml(p.title)}</span><span class="news-meta">${postMeta(p)}</span></a></li>`,
    )
    .join('');
  return `<nav class="news-list" aria-label="${escapeHtml(NEWS_LIST_LABEL)}"><ul class="side-list">${items}</ul></nav>`;
}

/** The News reader with `post` open (`/news/` opens the newest). */
export function postMarkup(post: NewsPost, site: ContentSite): ContentMarkup {
  const body = renderBody(post.body, post);
  const article =
    `<article class="news-post"><p class="news-post-meta">${postMeta(post)}</p>` +
    `<h1 class="h-post">${escapeHtml(post.title)}</h1><div class="prose">${body.html}</div></article>`;
  return {
    html: `<div class="news">${newsList(site.posts, post)}${article}${adColumn()}</div>`,
    title: post.title,
    description: describe(post.description, body),
  };
}

/** About, Contact, Privacy, Terms in the plain frame. */
export function plainMarkup(page: PlainPage): ContentMarkup {
  const body = renderBody(page.body, page);
  const date = page.updated === undefined ? '' : `<p class="plain-date">${escapeHtml(page.updated)}</p>`;
  return {
    html: plainFrame(`<h1 class="h-page">${escapeHtml(page.title)}</h1>${date}<div class="prose">${body.html}</div>`),
    title: page.title,
    description: describe(page.description, body),
  };
}

/** The first sentence of a post (Front's latest-updates line). */
export function postFirstLine(post: NewsPost): string {
  return firstSentence(renderBody(post.body, post).firstParagraph);
}
