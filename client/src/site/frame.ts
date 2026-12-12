// THE SITE FRAME (Story 13.4, T2; AC 2): the top bar and the footer every site
// page wears, as build-time markup. Node-safe; written into the served HTML by
// `site/document.ts`, so the frame works with scripting off.
//
// Structure (top-bar.md, main-menu.md, footer.md; the picked mocks' order —
// the menu button left of the wordmark, Eric 2026-12-10, amendment 25):
//   <header class="site-bar">  menu button (+ its panel: <nav aria-label="Main">
//     Home · Guide (+ topics, + ships beside "Ships") · News) · wordmark ·
//     (auto margin) · setup button · PLAY · server icon (+ tooltip) | person · gear
//   <main id="page" data-page="…">   ← the swap region (spec R4), the page's own
//   <footer class="site-footer"><nav aria-label="Site">
//
// The current section and page are lit at BUILD time: `aria-current="page"`
// on the row, which the stylesheet paints `color-ink` on `tint-row`.
//
// THE HOOKS THE PAGE SCRIPT USES (B2) are these element ids and data
// attributes: main-menu, guide-menu, guide-ships (all take `data-open`),
// menu-button, main-menu-panel, guide-row, guide-topics, ships-row,
// guide-ships-list, setup-button (`data-class`), setup-callsign, setup-ship,
// server-slot, server-tip, server-rows, account-button, settings-button,
// and the play slot (Story 13.5): play-slot (`data-state`,
// `data-queue-state`), play-button, play-queued, play-word, play-timer,
// play-sep (line 2's dot), play-queues (the count), play-leave; nothing else in this
// markup is addressed by script.

import { faBars, faChevronRight, faGear, faServer, faUser, faXmark } from '@fortawesome/free-solid-svg-icons';
import { DEFAULT_CLASS_ID } from '@salvo/shared';
import { escapeHtml } from '../seo/escape.js';
import { faIconSvg, socialIconSvg } from '../seo/socialIcons.js';
import type { CommunityLink } from '../ui/communityLinks.js';
import { hullSvg } from './hullArt.js';
import { isShipPage, isShipsPage, loadContent, type GuidePage } from '../content/manifest.js';
import { BAR, COPYRIGHT_HOLDER, DRAFT_MARK, FRONT, PLAY_SLOT, WORDMARK } from './copy.js';
import { FOOTER, MENU, SHIPS, type FooterKey, type MenuKey, type SiteLink } from './links.js';

/** What a page lights: its menu section and/or its footer page. */
export interface Lit {
  menu?: MenuKey;
  footer?: FooterKey;
}

/** The top-bar icon glyph size (tokens.md `size-icon-bar`: glyph 22). */
const ICON_PX = 22;
/** The "more beside" chevron on the Guide and Ships rows — the smallest glyph
 *  on the site, 14 like the smallest text. */
const CHEVRON_PX = 14;

function current(on: boolean): string {
  return on ? ' aria-current="page"' : '';
}

function anchor(link: SiteLink, cls: string, lit = false, extra = ''): string {
  return `<a class="${cls}" href="${escapeHtml(link.href)}"${current(lit)}${extra}>${escapeHtml(link.label)}</a>`;
}

/** A row that opens a level beside it: the right chevron after its words.
 *  Guide's is a link (to the guide's home); "Ships" is only a label
 *  (amendment 51 (2)), a button that opens its level and goes nowhere. Its
 *  disclosure state (`aria-expanded`) is the page script's to write: served
 *  without one, since with scripting off the stylesheet opens the level and
 *  nothing would keep a served value true. */
function opener(link: SiteLink | string, id: string, controls: string, lit: boolean, role = ''): string {
  const inner = `<span>${escapeHtml(typeof link === 'string' ? link : link.label)}</span>${faIconSvg(faChevronRight, CHEVRON_PX)}`;
  const attrs = `id="${id}"${role} aria-haspopup="menu" aria-controls="${controls}"`;
  if (typeof link === 'string') return `<button type="button" class="pop-item" ${attrs}>${inner}</button>`;
  return `<a class="pop-item" ${attrs} href="${escapeHtml(link.href)}"${current(lit)}>${inner}</a>`;
}

/** A level beside its row: a zero-size anchor holding a floating list. `lift`
 *  takes it out of a scrolling parent's clip (see styles.ts). */
function sideLevel(id: string, label: string, items: string, lift: boolean): string {
  return (
    `<div class="pop-anchor"><div class="pop pop-side${lift ? ' pop-lift' : ''}">` +
    `<ul class="pop-panel pop-level" role="menu" id="${id}" aria-label="${escapeHtml(label)}">${items}</ul></div></div>`
  );
}

/** One guide page in a dropdown level. */
function guideItem(page: GuidePage): string {
  return `<li role="none">${anchor({ label: page.menu, href: page.path }, 'pop-item', false, ' role="menuitem"')}</li>`;
}

/** The guide's pages (the Markdown files, in menu order); "Ships" sits where
 *  its first ship sorts and opens the ship pages beside it. */
function guideTopics(): string {
  const guide = loadContent().guide;
  const ships = guide.filter(isShipPage);
  const items = guide
    .filter((page) => !isShipPage(page))
    .map((page) => {
      if (!isShipsPage(page)) return guideItem(page);
      const link = { label: page.menu, href: page.path };
      return (
        `<li role="none" class="pop-sub" id="guide-ships">${opener(link, 'ships-row', 'guide-ships-list', false, ' role="menuitem"')}` +
        `${sideLevel('guide-ships-list', page.menu, ships.map(guideItem).join(''), true)}</li>`
      );
    });
  return sideLevel('guide-topics', MENU.guide.label, items.join(''), false);
}

/** The menu button and its panel (main-menu.md): Home · Guide (+ its levels) ·
 *  News, under the three-line icon. */
function mainMenu(lit: Lit): string {
  const panel =
    `<nav aria-label="Main" class="pop-panel" id="main-menu-panel"><ul class="pop-list">` +
    `<li>${anchor(MENU.home, 'pop-item', lit.menu === 'home')}</li>` +
    `<li class="pop-sub" id="guide-menu">${opener(MENU.guide, 'guide-row', 'guide-topics', lit.menu === 'guide')}${guideTopics()}</li>` +
    `<li>${anchor(MENU.news, 'pop-item', lit.menu === 'news')}</li>` +
    `</ul>${DRAFT_MARK}</nav>`;
  return (
    `<div class="menu-wrap" id="main-menu">` +
    `<button type="button" class="icon-slot icon-menu" id="menu-button" aria-label="${escapeHtml(BAR.menu)}" ` +
    `aria-controls="main-menu-panel">${faIconSvg(faBars, ICON_PX)}</button>${DRAFT_MARK}` +
    `<div class="pop-anchor"><div class="pop menu-pop">${panel}</div></div></div>`
  );
}

/** The setup button (setup-button.md): a button that opens the ship picker
 *  (Story 13.5; the picker's lazy chunk wires its click). Every ship's
 *  silhouette is served; `data-class` shows one. The served words are today's
 *  defaults; the page script writes the saved ones. */
function setupButton(): string {
  const ship = SHIPS.find((s) => s.id === DEFAULT_CLASS_ID) ?? SHIPS[0];
  return (
    `<button type="button" class="setup" id="setup-button" data-class="${ship.id}">` +
    `<span class="setup-hull">${SHIPS.map((s) => hullSvg(s.id)).join('')}</span>` +
    `<span class="setup-text"><span class="setup-callsign" id="setup-callsign"></span>` +
    `<span class="setup-ship" id="setup-ship">${escapeHtml(ship.name)}</span></span></button>`
  );
}

/** The X's glyph size inside the play slot (play-slot.md: glyph 18). */
const LEAVE_GLYPH_PX = 18;

/** The play slot (play-slot.md; Story 13.5): one 300 × 52 box holding PLAY
 *  (idle; disabled in a lobby) and the queued display (the queue state's words
 *  over line 2 — the MM:SS wait · the count, amendment 39 l — and the X), one
 *  shown at a time by `data-state`. PLAY opens the Play dialog, which needs the page script; with
 *  scripting off it is an inert button (the game cannot run without it). */
function playSlot(): string {
  return (
    `<div class="play-slot" id="play-slot" data-state="idle">` +
    `<button type="button" class="play" id="play-button">${escapeHtml(BAR.play)}</button>` +
    `<div class="play-queued" id="play-queued" role="status">` +
    `<span class="pq-text"><span class="pq-word" id="play-word"></span><span class="pq-line2">` +
    `<span class="pq-timer" id="play-timer"></span><span class="pq-sep" id="play-sep"></span>` +
    `<span class="pq-queues" id="play-queues"></span></span></span>` +
    `<button type="button" class="pq-leave" id="play-leave" aria-label="${escapeHtml(PLAY_SLOT.leave)}">` +
    `${faIconSvg(faXmark, LEAVE_GLYPH_PX)}</button></div>${DRAFT_MARK}</div>`
  );
}

/** The server icon and its tooltip (server-status.md): a title over an empty
 *  row list the page script fills (the API row, then one row per game server). */
function serverSlot(): string {
  return (
    `<div class="icon-anchor" id="server-slot">` +
    `<button type="button" class="icon-slot icon-server" id="server-button" aria-label="${escapeHtml(BAR.serverStatus)}" ` +
    `aria-describedby="server-tip">${faIconSvg(faServer, ICON_PX)}</button>` +
    `<div class="tip-anchor"><div class="tip" id="server-tip" role="tooltip">` +
    `<p class="tip-title">${escapeHtml(BAR.serverTitle)}</p>${DRAFT_MARK}<div class="tip-rows" id="server-rows"></div>` +
    `</div></div></div>`
  );
}

/** The play block: setup · PLAY · "{n} online", centered in the space between
 *  the wordmark and the icons (Eric 2026-12-10, amendment 30). */
function playBlock(): string {
  return (
    `<div class="bar-mid">${setupButton()}${playSlot()}${liveCount()}</div>`
  );
}

/** The right group: server | person · gear. The person icon is inert on site
 *  pages (ruling 2); the gear opens the settings window (Story 13.6,
 *  `settingsGear.ts`). */
function barRight(): string {
  return (
    `<div class="bar-right">${serverSlot()}<span class="bar-sep" aria-hidden="true"></span>` +
    `<button type="button" class="icon-slot icon-account" id="account-button" aria-label="${escapeHtml(BAR.signIn)}">` +
    `${faIconSvg(faUser, ICON_PX)}</button>` +
    `<button type="button" class="icon-slot icon-settings" id="settings-button" aria-label="${escapeHtml(BAR.settings)}">` +
    `${faIconSvg(faGear, ICON_PX)}</button>${DRAFT_MARK}</div>`
  );
}

/** The top bar. */
export function topBar(lit: Lit): string {
  const wordmark =
    `<a class="wordmark" href="${MENU.home.href}">${escapeHtml(WORDMARK.name)}` +
    `<span class="wordmark-tld">${escapeHtml(WORDMARK.tld)}</span></a>`;
  return (
    `<header class="site-bar"><div class="bar-left">${mainMenu(lit)}${wordmark}</div>${playBlock()}${barRight()}</header>`
  );
}

/** "{n} online", right of PLAY in the play block (Eric 2026-12-10,
 *  amendments 29-30). "—" until a count arrives (Eric 2026-12-06); its number
 *  box is reserved so a count never moves the label. */
function liveCount(): string {
  return (
    `<p class="live"><span class="live-n" id="live-count">${escapeHtml(FRONT.onlineUnknown)}</span> ` +
    `${escapeHtml(FRONT.onlineLabel)}</p>`
  );
}

/** What the build writes into the footer: the game version (root package.json)
 *  and the community links (`VITE_DISCORD_INVITE` / `VITE_SUBREDDIT`). */
export interface FooterBuild {
  version?: string;
  community?: readonly CommunityLink[];
}

/** The footer: About · Contact · Privacy · Terms on the left, the Discord and
 *  Reddit icons in the center (Eric 2026-12-11; none when the build sets none),
 *  "© year holder · vX.Y.Z" on the right. */
export function siteFooter(lit: Lit, build: FooterBuild = {}): string {
  const items = (Object.keys(FOOTER) as FooterKey[])
    // `data-label` feeds the invisible bold copy that reserves the lit (600) width,
    // so lighting a link never widens it or moves its neighbors (AC 2).
    .map((k) => `<li>${anchor(FOOTER[k], 'footer-item', lit.footer === k, ` data-label="${escapeHtml(FOOTER[k].label)}"`)}</li>`)
    .join('');
  return (
    `<footer class="site-footer"><nav aria-label="Site"><ul class="footer-list">${items}</ul>${DRAFT_MARK}</nav>` +
    `<div class="footer-social">${(build.community ?? []).map(socialAnchor).join('')}</div>` +
    `<p class="footer-copy">© ${new Date().getFullYear()} ${escapeHtml(COPYRIGHT_HOLDER)}${versionTag(build.version)}</p></footer>`
  );
}

/** Off-site, icon-only: a new tab with no handle back; the service name is
 *  the accessible name (as the old home's bottom bar had it). */
function socialAnchor(link: CommunityLink): string {
  return (
    `<a class="footer-social-link" href="${escapeHtml(link.href)}" target="_blank" rel="noopener noreferrer" ` +
    `aria-label="${escapeHtml(link.name)}">${socialIconSvg(link.service)}</a>`
  );
}

/** " · vX.Y.Z" after the copyright, or nothing when the build gave no version. */
function versionTag(version?: string): string {
  return version ? ` · <span class="footer-version">v${escapeHtml(version)}</span>` : '';
}

/** The whole frame around a page's content: bar, the swap region, footer. */
export function siteFrame(page: string, lit: Lit, content: string, build?: FooterBuild): string {
  return `${topBar(lit)}\n  <main id="page" data-page="${escapeHtml(page)}">${content}</main>\n  ${siteFooter(lit, build)}`;
}
