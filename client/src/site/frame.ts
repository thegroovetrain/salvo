// THE SITE FRAME (Story 13.4, T2; AC 2): the top bar and the footer every site
// page wears, as build-time markup. Node-safe; written into the served HTML by
// `site/document.ts`, so the frame works with scripting off.
//
// Structure (top-bar.md, footer.md; the picked mocks' order):
//   <header class="site-bar">  wordmark · <nav aria-label="Main"> · (auto margin) ·
//     setup button · PLAY · server icon (+ tooltip) | person · gear
//   <main id="page" data-page="…">   ← the swap region (spec R4), the page's own
//   <footer class="site-footer"><nav aria-label="Site">
//
// The current section and page are lit at BUILD time: `aria-current="page"`
// on the item, which the stylesheet paints `color-ink`.
//
// THE HOOKS THE PAGE SCRIPT USES (B2) are these element ids and data
// attributes: guide-menu, guide-ships (both take `data-open`), guide-toggle,
// setup-button (`data-class`), setup-callsign, setup-ship, server-slot,
// server-tip, server-rows, account-button, settings-button, play-slot;
// nothing else in this markup is addressed by script.

import { faChevronDown, faGear, faServer, faUser } from '@fortawesome/free-solid-svg-icons';
import { DEFAULT_CLASS_ID } from '@salvo/shared';
import { escapeHtml } from '../seo/escape.js';
import { faIconSvg } from '../seo/socialIcons.js';
import { BAR, DRAFT_MARK, WORDMARK } from './copy.js';
import { hullSvg } from './hullArt.js';
import {
  FOOTER,
  GUIDE_TOPIC_NAMES,
  MENU,
  PLAY_HREF,
  SHIPS,
  SHIPS_TOPIC,
  shipHref,
  topicHref,
  type FooterKey,
  type MenuKey,
  type SiteLink,
} from './links.js';

/** What a page lights: its menu section and/or its footer page. */
export interface Lit {
  menu?: MenuKey;
  footer?: FooterKey;
}

/** The top-bar icon glyph size (tokens.md `size-icon-bar`: glyph 22). */
const ICON_PX = 22;
/** The Guide disclosure chevron — the smallest glyph on the site, 14 like the
 *  smallest text. */
const CHEVRON_PX = 14;

function current(on: boolean): string {
  return on ? ' aria-current="page"' : '';
}

function anchor(link: SiteLink, cls: string, lit = false, extra = ''): string {
  return `<a class="${cls}" href="${escapeHtml(link.href)}"${current(lit)}${extra}>${escapeHtml(link.label)}</a>`;
}

/** The Guide dropdown: the ten topics; "Ships" carries the four ships beside it. */
function guideTopics(): string {
  const item = (name: string): string => {
    const link = anchor({ label: name, href: topicHref(name) }, 'pop-item', false, ' role="menuitem"');
    if (name !== SHIPS_TOPIC) return `<li role="none">${link}</li>`;
    const ships = SHIPS.map(
      (s) => `<li role="none">${anchor({ label: s.name, href: shipHref(s) }, 'pop-item', false, ' role="menuitem"')}</li>`,
    ).join('');
    return (
      `<li role="none" class="pop-sub" id="guide-ships">${link}` +
      `<div class="pop-anchor pop-anchor-side"><div class="pop pop-side">` +
      `<ul class="pop-panel" role="menu" id="guide-ships-list" aria-label="${escapeHtml(SHIPS_TOPIC)}">${ships}</ul>` +
      `</div></div></li>`
    );
  };
  return (
    `<div class="pop-anchor"><div class="pop pop-below">` +
    `<ul class="pop-panel" role="menu" id="guide-topics" aria-label="${escapeHtml(MENU.guide.label)}">` +
    `${GUIDE_TOPIC_NAMES.map(item).join('')}</ul></div></div>`
  );
}

/** Home · Guide (link + disclosure + dropdown) · News. */
function mainMenu(lit: Lit): string {
  const guideHead =
    `<div class="guide-head">${anchor(MENU.guide, 'menu-item', lit.menu === 'guide')}` +
    `<button type="button" class="guide-toggle" id="guide-toggle" aria-expanded="false" aria-controls="guide-topics" ` +
    `aria-label="${escapeHtml(BAR.guideMenu)}">${faIconSvg(faChevronDown, CHEVRON_PX)}</button>${DRAFT_MARK}</div>`;
  return (
    `<nav aria-label="Main" class="menu"><ul class="menu-list">` +
    `<li>${anchor(MENU.home, 'menu-item', lit.menu === 'home')}</li>` +
    `<li class="guide" id="guide-menu">${guideHead}${guideTopics()}</li>` +
    `<li>${anchor(MENU.news, 'menu-item', lit.menu === 'news')}</li>` +
    `${DRAFT_MARK}</ul></nav>`
  );
}

/** The setup button (setup-button.md; ruling 3: a link to the game client
 *  until 13.5). Every ship's silhouette is served; `data-class` shows one. The
 *  served words are today's defaults; the page script writes the saved ones. */
function setupButton(): string {
  const ship = SHIPS.find((s) => s.id === DEFAULT_CLASS_ID) ?? SHIPS[0];
  return (
    `<a class="setup" id="setup-button" href="${PLAY_HREF}" data-class="${ship.id}">` +
    `<span class="setup-hull">${SHIPS.map((s) => hullSvg(s.id)).join('')}</span>` +
    `<span class="setup-text"><span class="setup-callsign" id="setup-callsign">${escapeHtml(BAR.callsignUnset)}</span>${DRAFT_MARK}` +
    `<span class="setup-ship" id="setup-ship">${escapeHtml(ship.name)}</span></span></a>`
  );
}

/** The server icon and its tooltip (server-status.md): a title over an empty
 *  row list the page script fills (one row per game server). */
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

/** The right group: setup · PLAY · server | person · gear. The person icon and
 *  the gear are inert on site pages (ruling 2; AC 8). */
function barRight(): string {
  return (
    `<div class="bar-right">${setupButton()}` +
    `<a class="play" id="play-slot" href="${PLAY_HREF}">${escapeHtml(BAR.play)}</a>` +
    `${serverSlot()}<span class="bar-sep" aria-hidden="true"></span>` +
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
  return `<header class="site-bar">${wordmark}${mainMenu(lit)}${barRight()}</header>`;
}

/** The footer: About · Contact · Privacy · Terms. */
export function siteFooter(lit: Lit): string {
  const items = (Object.keys(FOOTER) as FooterKey[])
    // `data-label` feeds the invisible bold copy that reserves the lit (600) width,
    // so lighting a link never widens it or moves its neighbors (AC 2).
    .map((k) => `<li>${anchor(FOOTER[k], 'footer-item', lit.footer === k, ` data-label="${escapeHtml(FOOTER[k].label)}"`)}</li>`)
    .join('');
  return `<footer class="site-footer"><nav aria-label="Site"><ul class="footer-list">${items}</ul>${DRAFT_MARK}</nav></footer>`;
}

/** The whole frame around a page's content: bar, the swap region, footer. */
export function siteFrame(page: string, lit: Lit, content: string): string {
  return `${topBar(lit)}\n  <main id="page" data-page="${escapeHtml(page)}">${content}</main>\n  ${siteFooter(lit)}`;
}
