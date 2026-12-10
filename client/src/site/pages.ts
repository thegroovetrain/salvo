// THE SITE'S OWN PAGE CONTENT (Story 13.4, T3): Front and the 404 page, and
// the plain frame every reading page sits in. Node-safe build-time markup; it
// goes inside `<main id="page">` (`site/frame.ts`).

import { escapeHtml } from '../seo/escape.js';
import {
  AD_LABEL,
  DRAFT_MARK,
  FRONT,
  FRONT_GAME,
  FRONT_UPDATES_ALL,
  FRONT_UPDATES_LABEL,
  NOT_FOUND,
  TITLE_WORDMARK,
} from './copy.js';
import { MENU } from './links.js';

const HOW_TO_PLAY_PATH = '/how-to-play/';

/** One News post as Front's latest-updates section lists it. */
export interface UpdatePost {
  date: string;
  version: string;
  title: string;
  firstLine: string;
  href: string;
}

/** The newest posts Front lists. There are no News posts yet (13.7 builds
 *  News); with none the section is left out (1.1-front.md agent default). */
export const FRONT_POSTS: readonly UpdatePost[] = [];

/**
 * The title screen (1.1-front.md § Title screen; Eric 2026-12-10, "1 · Title
 * screen"): the big wordmark (the H1), the tagline's reserved line (the page
 * script writes a random one from the game's pool; served empty so nothing
 * moves when it lands), and "{n} online" ("—" until a count arrives; Eric
 * 2026-12-06). The capture is the section's background.
 */
function titleScreen(): string {
  return (
    `<section class="title-screen">` +
    `<h1 class="title-mark">${escapeHtml(TITLE_WORDMARK.name)}<span class="title-tld">${escapeHtml(TITLE_WORDMARK.tld)}</span></h1>` +
    `<p class="tagline" id="front-tagline"></p>` +
    `<p class="live"><span class="live-n" id="live-count">${escapeHtml(FRONT.onlineUnknown)}</span> ${escapeHtml(FRONT.onlineLabel)}</p>` +
    `</section>`
  );
}

/** The game section (epic-13 amendment 28, in the section's original styling):
 *  the label "What is Hullcracker?", the H2 "Naval battle royale in your
 *  browser.", Eric's line, then a link to How to Play. */
function gameSection(): string {
  const lines = FRONT_GAME.lines.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
  return (
    `<section class="front-section front-game"><p class="sec-label">${escapeHtml(FRONT_GAME.label)}</p>` +
    `<h2>${escapeHtml(FRONT.headline)}</h2>${lines}` +
    `<a class="front-link" href="${HOW_TO_PLAY_PATH}">${escapeHtml(FRONT_GAME.howToPlay)}</a></section>`
  );
}

/** The latest-updates section: one entry per post, then "All news". Nothing
 *  at all when there are no posts. */
export function updatesSection(posts: readonly UpdatePost[]): string {
  if (posts.length === 0) return '';
  const items = posts
    .map(
      (p) =>
        `<li><a href="${escapeHtml(p.href)}"><span class="up-meta">${escapeHtml(p.date)} · <b>${escapeHtml(p.version)}</b></span>` +
        `<span class="up-title">${escapeHtml(p.title)}</span><span class="up-body">${escapeHtml(p.firstLine)}</span></a></li>`,
    )
    .join('');
  return (
    `<section class="front-section front-updates">${DRAFT_MARK}<p class="sec-label">${escapeHtml(FRONT_UPDATES_LABEL)}</p>` +
    `<ul class="updates">${items}</ul><a class="all-news" href="${MENU.news.href}">${escapeHtml(FRONT_UPDATES_ALL)}</a></section>`
  );
}

/** Front (1.1-front.md, the scrolling title screen): the title screen, then
 *  the game section and the latest updates in one centered column. */
export function frontContent(posts: readonly UpdatePost[] = FRONT_POSTS): string {
  return `<div class="front">${titleScreen()}<div class="front-below">${gameSection()}${updatesSection(posts)}</div></div>`;
}

/**
 * The plain frame (plain-pages.md § Frame): the page's text column beside the
 * reserved, empty ad gutter, centered. `article` is the page's own markup —
 * its single H1 first.
 */
export function plainFrame(article: string): string {
  return (
    `<div class="plain"><article class="plain-text">${article}</article>` +
    `<aside class="ad-gutter" aria-label="${escapeHtml(AD_LABEL)}"></aside></div>`
  );
}

/** The 404 page: a title, one line, and the way back — Home and the Guide
 *  (design log row 35). All its words are drafts. */
export function notFoundContent(): string {
  const links =
    `<a href="${MENU.home.href}">${escapeHtml(NOT_FOUND.home)}</a> · ` +
    `<a href="${MENU.guide.href}">${escapeHtml(NOT_FOUND.guide)}</a>`;
  return plainFrame(
    `${DRAFT_MARK}<h1 class="h-page">${escapeHtml(NOT_FOUND.title)}</h1>` +
      `<p>${escapeHtml(NOT_FOUND.line)}</p><p>${links}</p>`,
  );
}
