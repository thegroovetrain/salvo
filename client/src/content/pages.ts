// A CONTENT PAGE'S MARKUP (Story 13.7, AC 2, 3, 6, 8, 10): what goes inside
// `<main id="page">` for a guide page, a News post and a plain page, from the
// manifest (`manifest.ts`) and the rendered Markdown (`render.ts`). Build time
// only.
//
// The guide's side menu lives INSIDE the page (not in the shared frame): it
// lists every page and the OPEN page's sections (amendment 51 (4)), so it
// differs per page, and the swap's `syncLit` assumes the frame is identical
// on every page.

import { escapeHtml } from '../seo/escape.js';
import { AD_LABEL, GUIDE, NEWS_LIST_LABEL } from '../site/copy.js';
import { plainFrame } from '../site/pages.js';
import { gamePxPerU } from '../site/picker/art.js';
import { shipRowBox, shipRowInner } from '../site/picker/shipRow.js';
import { isShipPage, isShipsPage, type ContentSite, type GuidePage, type NewsPost, type PlainPage } from './manifest.js';
import { isShipId } from './placeholders.js';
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

/** The open page's sections, indented under its row. */
function sectionRows(toc: readonly TocEntry[]): string {
  if (toc.length === 0) return '';
  const rows = toc.map((t) => `<li><a class="side-row side-sub" href="#${escapeHtml(t.id)}">${escapeHtml(t.text)}</a></li>`).join('');
  return `<ul class="side-list">${rows}</ul>`;
}

/** One page's row (and, when it is the open page, its sections). */
function pageRow(page: GuidePage, open: GuidePage, toc: readonly TocEntry[], kid: boolean): string {
  const on = page.path === open.path;
  const cls = `side-row${kid ? ' side-kid' : ''}`;
  return `<li><a class="${cls}" href="${escapeHtml(page.path)}"${current(on)}>${escapeHtml(page.menu)}</a>${on ? sectionRows(toc) : ''}</li>`;
}

/** The Ships page's row; the ship pages show under it only while the Ships
 *  page or one of the ships is open (Eric 2026-12-11: "its always expanded in
 *  the side menu. just weird"). With a ship open, the Ships row reads
 *  `color-ink` (`data-up`). */
function shipsGroup(home: GuidePage, ships: readonly GuidePage[], open: GuidePage, toc: readonly TocEntry[]): string {
  const onShip = ships.some((s) => s.path === open.path);
  if (!onShip && open.path !== home.path) return pageRow(home, open, toc, false);
  const up = onShip ? ' data-up="true"' : '';
  const sections = open.path === home.path ? sectionRows(toc) : '';
  const kids = ships.map((s) => pageRow(s, open, toc, true)).join('');
  return (
    `<li><a class="side-row" href="${escapeHtml(home.path)}"${current(!onShip)}${up}>${escapeHtml(home.menu)}</a>` +
    `${sections}<ul class="side-list">${kids}</ul></li>`
  );
}

/** The side menu: every guide page in order; the ships under the Ships page. */
function sideMenu(site: ContentSite, open: GuidePage, toc: readonly TocEntry[]): string {
  const ships = site.guide.filter(isShipPage);
  const rows = site.guide
    .filter((page) => !isShipPage(page))
    .map((page) => (isShipsPage(page) ? shipsGroup(page, ships, open, toc) : pageRow(page, open, toc, false)));
  return `<nav class="guide-side" aria-label="${escapeHtml(GUIDE.sideLabel)}"><ul class="side-list">${rows.join('')}</ul></nav>`;
}

/** "Guide / {Page}" or "Guide / Ships / {Ship}" (each but the last a link). */
function crumb(page: GuidePage, site: ContentSite): string {
  const home = `<a href="/guide/">${escapeHtml(GUIDE.crumb)}</a>`;
  const ships = site.guide.find(isShipsPage);
  const mid = isShipPage(page) && ships !== undefined ? ` / <a href="${escapeHtml(ships.path)}">${escapeHtml(ships.menu)}</a>` : '';
  return `<p class="crumb">${home}${mid} / <span>${escapeHtml(page.title)}</span></p>`;
}

/** The description: the front matter's, else the first sentence. */
function describe(own: string | undefined, body: RenderedBody): string {
  return own ?? firstSentence(body.firstParagraph);
}

/** The Ships page's hulls: the size Ship Select draws them in a 1920 × 1080
 *  window (the page is built once, so it cannot read the window). */
const SHIP_LIST_PX_PER_U = gamePxPerU(1920, 1080);

/** The Ships page's buttons: Ship Select's own, wider, one per ship page in
 *  menu order, so a new ship page adds its button by itself (Eric 2026-12-22). */
function shipList(site: ContentSite): string {
  const { height, columns } = shipRowBox(SHIP_LIST_PX_PER_U);
  const rows = site.guide.map(({ ship, path, menu }) =>
    ship === undefined || !isShipId(ship)
      ? ''
      : `<a class="pk-row" href="${escapeHtml(path)}" style="height:${height}px;grid-template-columns:${columns}">` +
        `${shipRowInner(ship, escapeHtml(menu), SHIP_LIST_PX_PER_U)}</a>`,
  );
  return `<div class="ship-list">${rows.join('')}</div>`;
}

export function guideMarkup(page: GuidePage, site: ContentSite): ContentMarkup {
  const body = renderBody(page.body, page);
  const main =
    `<article class="guide-main">${crumb(page, site)}<h1 class="h-page">${escapeHtml(page.title)}</h1>` +
    `<div class="prose guide-body">${body.html}${isShipsPage(page) ? shipList(site) : ''}</div></article>`;
  return {
    html: `<div class="guide">${sideMenu(site, page, body.toc)}${main}${adColumn()}</div>`,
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
