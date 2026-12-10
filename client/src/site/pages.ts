// THE SITE'S OWN PAGE CONTENT (Story 13.4, T3): Front and the 404 page, and
// the plain frame every reading page sits in. Node-safe build-time markup; it
// goes inside `<main id="page">` (`site/frame.ts`).

import { escapeHtml } from '../seo/escape.js';
import { AD_LABEL, DRAFT_MARK, FRONT, NOT_FOUND } from './copy.js';
import { HOW_TO_PLAY_HREF, MENU } from './links.js';

/**
 * Front, Layout A (1.1-front.md § Hero): the H1, the lead line, the live row
 * ("— online" until the page script has a count; Eric 2026-12-06) and "How to
 * play →". The capture and its darkening are the page's background (the
 * stylesheet's Front rules), so nothing here is decoration.
 */
export function frontContent(): string {
  const online =
    `<span class="live-online"><span class="live-n" id="live-count">${escapeHtml(FRONT.onlineUnknown)}</span> ` +
    `${escapeHtml(FRONT.onlineLabel)}</span>`;
  return (
    `<div class="front"><section class="hero">` +
    `<h1 class="h-hero">${escapeHtml(FRONT.headline)}</h1>` +
    `<p class="lead">${escapeHtml(FRONT.leadApproved)} ${DRAFT_MARK}${escapeHtml(FRONT.leadDraft)}</p>` +
    `<p class="live">${online}` +
    `<a class="link-action" href="${HOW_TO_PLAY_HREF}">${DRAFT_MARK}${escapeHtml(FRONT.howToPlay)}</a></p>` +
    `</section></div>`
  );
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
