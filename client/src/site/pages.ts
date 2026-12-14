// THE SITE'S OWN PAGE CONTENT (Story 13.4, T3): Front and the 404 page, and
// the plain frame every reading page sits in. Node-safe build-time markup; it
// goes inside `<main id="page">` (`site/frame.ts`).

import { faLink } from '@fortawesome/free-solid-svg-icons';
import { BOT_DIFFICULTIES } from '@salvo/shared/metaApi';
import { escapeHtml } from '../seo/escape.js';
import { faIconSvg } from '../seo/socialIcons.js';
import { LOBBY_RULES } from '../net/lobbyApi.js';
import {
  AD_LABEL,
  DRAFT_MARK,
  FRONT_GAME,
  FRONT_UPDATES_ALL,
  FRONT_UPDATES_LABEL,
  LOBBY_PAGE,
  NOT_FOUND,
  PLAY_DIALOG,
  TITLE_WORDMARK,
} from './copy.js';
import { MENU } from './links.js';

/** Front's "How to play →" link: the guide's home (Story 13.7). */
const HOW_TO_PLAY_PATH = '/guide/';

/** One News post as Front's latest-updates section lists it. */
export interface UpdatePost {
  date: string;
  /** The build it shipped in, when the post names one. */
  version?: string;
  title: string;
  firstLine: string;
  href: string;
}


/**
 * The title screen (1.1-front.md § Title screen; Eric 2026-12-10, "1 · Title
 * screen"): the big wordmark (the H1), the tagline's reserved line (the page
 * script writes a random one from the game's pool; served empty so nothing
 * moves when it lands). The live count moved to the top bar (amendment 29).
 * The capture is the section's background.
 */
function titleScreen(): string {
  return (
    `<section class="title-screen">` +
    `<h1 class="title-mark">${escapeHtml(TITLE_WORDMARK.name)}<span class="title-tld">${escapeHtml(TITLE_WORDMARK.tld)}</span></h1>` +
    `<p class="tagline" id="front-tagline"></p>` +
    `</section>`
  );
}

/** The game section (epic-13 amendment 28, in the section's original styling):
 *  the label, the H2, Eric's lines, then a link to How to Play. */
function gameSection(): string {
  const lines = FRONT_GAME.lines.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
  return (
    `<section class="front-section front-game"><p class="sec-label">${escapeHtml(FRONT_GAME.label)}</p>` +
    `<h2>${escapeHtml(FRONT_GAME.heading)}</h2>${lines}` +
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
        `<li><a href="${escapeHtml(p.href)}"><span class="up-meta">${escapeHtml(p.date)}${p.version === undefined ? '' : ` · <b>${escapeHtml(p.version)}</b>`}</span>` +
        `<span class="up-title">${escapeHtml(p.title)}</span><span class="up-body">${escapeHtml(p.firstLine)}</span></a></li>`,
    )
    .join('');
  return (
    `<section class="front-section front-updates">${DRAFT_MARK}<p class="sec-label">${escapeHtml(FRONT_UPDATES_LABEL)}</p>` +
    `<ul class="updates">${items}</ul><a class="all-news" href="${MENU.news.href}">${escapeHtml(FRONT_UPDATES_ALL)}</a></section>`
  );
}

/** Front (1.1-front.md, the scrolling title screen): the title screen, then
 *  the game section and the latest updates in one centered column. `posts`
 *  are the newest published News posts (`content/served.ts` `frontPosts`);
 *  with none the updates section is left out. */
export function frontContent(posts: readonly UpdatePost[] = []): string {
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

/** The Copy invite link glyph (links.md `link-copy`). */
const LINK_GLYPH_PX = 16;

/** One berth: the dot, the callsign (or the empty mark), the "(Host)" slot
 *  right after it, the bot's tier box, the ship's box on the right
 *  (amendment 47) and the × box at the end. Every box is served for every
 *  viewer, so no state moves anything (Eric 2026-12-14). */
function berth(slot: number): string {
  return (
    `<li class="lobby-berth" data-slot="${slot}" data-state="empty"><span class="berth-dot" aria-hidden="true"></span>` +
    `<span class="berth-name">${escapeHtml(LOBBY_PAGE.emptyBerth)}</span><span class="berth-host"></span>` +
    `<span class="berth-tier"></span><span class="berth-ship" aria-hidden="true"></span><span class="berth-x"></span></li>`
  );
}

/** "Autofill with bots": Easy / Normal / Hard. Served `inert` (hidden, its
 *  space kept); the page script wakes the row for the host. */
function autofillRow(): string {
  const buttons = BOT_DIFFICULTIES.map(
    (d) => `<button type="button" class="btn btn-choice" data-tier="${d}">${escapeHtml(PLAY_DIALOG.difficulties[d])}</button>`,
  ).join('');
  return (
    `<p class="lab lab-autofill" id="lobby-autofill-label">${escapeHtml(LOBBY_PAGE.autofill)}</p>` +
    `<div class="difficulty-row" id="lobby-autofill" role="group" aria-labelledby="lobby-autofill-label" inert>${buttons}</div>`
  );
}

/** The left column (3.4 § Left column): code, Copy invite link, the host
 *  line, map seed, Autofill with bots, Start now / Ready / Leave, the start hint. The
 *  host-only boxes are served empty; the page script fills each with the
 *  host's control or the read-only value, so every box is there for everyone. */
function lobbyLeft(): string {
  return (
    `<section class="lobby-left" id="lobby-left">${DRAFT_MARK}` +
    `<p class="lab">${escapeHtml(LOBBY_PAGE.codeLabel)}</p>` +
    `<h1 class="lobby-h"><button type="button" class="lobby-code" id="lobby-code" aria-label="${escapeHtml(LOBBY_PAGE.copyCode)}"></button></h1>` +
    `<button type="button" class="link-copy" id="lobby-copy-link">${faIconSvg(faLink, LINK_GLYPH_PX)}` +
    `<span>${escapeHtml(LOBBY_PAGE.copyLink)}</span></button>` +
    `<p class="reserved reserved-fail" id="lobby-host-line" aria-live="polite"></p>` +
    `<p class="lab" id="lobby-seed-label">${escapeHtml(LOBBY_PAGE.seedLabel)}</p>` +
    `<div class="field-box" id="lobby-seed-box"></div>` +
    autofillRow() +
    `<div class="lobby-btns"><div class="btn-cell" id="lobby-start-cell"></div>` +
    `<button type="button" class="btn btn-white btn-full" id="lobby-ready">${escapeHtml(LOBBY_PAGE.ready)}</button>` +
    `<button type="button" class="btn btn-outline btn-full" id="lobby-leave">${escapeHtml(LOBBY_PAGE.leave)}</button></div>` +
    `<p class="reserved reserved-hint" id="lobby-start-hint"></p></section>`
  );
}

/** The right column (3.4 § Right column): the count, the countdown, sixteen
 *  berths in two columns of eight. */
function lobbyRight(): string {
  const berths = Array.from({ length: LOBBY_RULES.berths }, (_, i) => berth(i)).join('');
  return (
    `<section class="lobby-right" id="lobby-right"><div class="lobby-head">` +
    `<span class="lobby-count" id="lobby-count"></span><span class="lobby-countdown" id="lobby-countdown" role="status"></span></div>` +
    `<ul class="lobby-berths" id="lobby-berths" role="list" aria-label="${escapeHtml(LOBBY_PAGE.berths)}">${berths}</ul></section>`
  );
}

/** The lobby page (3.4-lobby.md, the picked two-column mock): one document
 *  for every `/lobby/CODE`; the page script reads the code off the address. */
export function lobbyContent(): string {
  return `<div class="lobby">${lobbyLeft()}${lobbyRight()}</div>`;
}
