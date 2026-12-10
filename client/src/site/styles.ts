// THE WEBSITE'S STYLESHEET (Story 13.4, T2; AC 2, 3, 4, 11) — one served
// `<style>`, written into every site page's head at build time, so a page is
// fully styled before (and without) any script.
//
// Every value is a token (`var(--…)`, published by `site/tokens.ts`) or a
// page-specific layout number the specs give (the plain frame's 720 column and
// 80 gap, the hero's 760 max width). No color literal: `tokens.test.ts` scans
// this folder.
//
// FLOW LAYOUT ONLY (Eric: "absolute positioning is the devil"; spec R10). The
// top bar is `position: sticky` — in the flow, pinned while reading pages
// scroll under it. The Guide dropdown and the server tooltip float WITHOUT
// absolute positioning: each sits in a zero-size anchor box placed in the flow
// right where it attaches (under the Guide item; under the server icon's right
// edge, via `justify-content: flex-end`), and overflows it. A zero-size box
// adds nothing to its parent's size, so the float never pushes or resizes
// anything, and it paints above the page because the bar is a stacking context
// above `<main>`. The dropdown opens on hover and keyboard focus with CSS
// alone (scripting off still works); the page script may force it with
// `data-open="true" | "false"` on `#guide-menu` / `#guide-ships`.
//
// Front (`main[data-page="front"]`) carries the capture and its see-through
// bars (Eric ruling 4); every other page is the solid frame. The page swap
// replaces `<main>`, and `:has()` follows it.

import { SHIPS } from './links.js';
import { siteTokenCss } from './tokens.js';

const FRONT = 'body:has(> main[data-page="front"])';

/** The hero capture: WebP, with the JPEG for a browser without it. */
const HERO_WEBP = '/site/hero.webp';
const HERO_JPEG = '/site/hero.jpg';

const BASE = [
  '*,*::before,*::after{box-sizing:border-box}',
  'html{background:var(--color-bg)}',
  'body{margin:0;min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;background:var(--color-page);' +
    'color:var(--color-ink);font:400 var(--text-md)/1.5 var(--font-sans);-webkit-font-smoothing:antialiased}',
  'button{font:inherit;color:inherit}',
  ':focus-visible{outline:2px solid var(--color-ink);outline-offset:2px}',
  '.menu-list,.footer-list,.pop-panel{list-style:none;margin:0;padding:0}',
  'main{flex:1 0 auto;display:flex;flex-direction:column}',
];

const BAR = [
  '.site-bar{position:sticky;top:0;z-index:10;flex:none;display:flex;align-items:center;' +
    'gap:calc(var(--space-xl) + var(--space-2xs));height:var(--bar-h);padding:0 var(--page-margin);' +
    'background:var(--color-bar);border-bottom:1px solid var(--color-line-1)}',
  '.wordmark{flex:none;font-size:var(--text-2xl);font-weight:800;letter-spacing:.01em;color:var(--color-ink);' +
    'text-decoration:none;white-space:nowrap}',
  '.wordmark-tld{color:var(--color-phosphor)}',
  '.menu{align-self:stretch;flex:none}',
  '.menu-list{display:flex;gap:var(--space-xl);height:100%}',
  '.menu-list>li{display:flex;align-items:center}',
  '.menu-item{font-size:var(--text-lg);font-weight:600;color:var(--color-ink-2);text-decoration:none;white-space:nowrap}',
  '.menu-item:hover,.menu-item[aria-current="page"]{color:var(--color-ink)}',
  '.bar-right{flex:none;display:flex;align-items:center;gap:var(--space-sm);margin-left:auto}',
  '.bar-sep{flex:none;width:1px;height:28px;background:var(--rule-separator)}',
];

/** The Guide item and its two-level dropdown (main-menu.md; design log row 57:
 *  the anchored-panel look, equal rows, hovered row `tint-row`). */
const GUIDE = [
  '.menu-list>li.guide{flex-direction:column;align-items:flex-start}',
  '.guide-head{flex:1;display:flex;align-items:center;gap:var(--space-3xs)}',
  '.guide-toggle{display:grid;place-items:center;width:var(--space-md);height:24px;padding:0;border:0;' +
    'border-radius:var(--radius-sm);background:none;color:var(--color-ink-2);cursor:pointer}',
  '.guide-toggle:hover{color:var(--color-ink)}',
  '.pop-anchor{flex:none;width:0;height:0}',
  '.pop{display:none;width:max-content}',
  '.pop-below{padding-top:var(--space-xs)}',
  '.pop-panel{background:var(--color-surface-2);border:1px solid var(--color-edge-window);' +
    'border-radius:var(--radius-md);padding:var(--space-xs) 0}',
  '.pop-item{display:flex;align-items:center;height:40px;padding:0 var(--space-md);font-size:var(--text-md);' +
    'color:var(--color-ink-2);text-decoration:none;white-space:nowrap;outline-offset:-2px}',
  '.pop-item:hover,.pop-item:focus-visible{background:var(--tint-row);color:var(--color-ink)}',
  // A short window: each panel scrolls inside itself rather than running
  // below the fold (no taller than the window under the bar).
  '.pop-panel{max-height:calc(100vh - var(--bar-h) - 2 * var(--space-xs));overflow-y:auto;overscroll-behavior:contain}',
  '.pop-sub{display:flex;align-items:flex-start}',
  '.pop-sub>.pop-item{flex:1}',
  // The ships panel sits inside the topics panel, which now scrolls and so
  // clips what overflows it: `position: fixed` with no offsets keeps the panel
  // at its place in the flow (beside "Ships") but lifts it out of that clip
  // (spec R10: the floats are placed by flow / fixed positioning).
  '.pop-side{position:fixed;padding-left:var(--space-2xs);margin-top:calc(-1px - var(--space-xs))}',
  '.guide:hover .pop-below,.guide:focus-within .pop-below,.guide[data-open="true"] .pop-below{display:block}',
  '.guide[data-open="false"] .pop-below{display:none}',
  '.pop-sub:hover .pop-side,.pop-sub:focus-within .pop-side,.pop-sub[data-open="true"] .pop-side{display:block}',
  '.pop-sub[data-open="false"] .pop-side{display:none}',
];

/**
 * The setup button (setup-button.md, mock B) and PLAY (play-slot.md, Idle).
 *
 * THE CALLSIGN IS `text-md` MONO WITH NO TRACKING, not the spec's `text-lg`
 * at 0.1em: Geist Mono advances 0.6em, so a 14-letter callsign (AC 2: it must
 * fit) needs 176px at the spec's setting and the 240 box leaves it 134 (240 −
 * padding, edges, the 56 hull, the gap). At 16px with no tracking it is
 * exactly 134. A deviation for Eric to settle (spec-13-4 § Record).
 */
function setupAndPlay(): string[] {
  const hullRules = SHIPS.map((s) => `.setup[data-class="${s.id}"] .hull[data-hull="${s.id}"]{display:block}`);
  return [
    '.setup{flex:none;display:flex;align-items:center;gap:var(--space-sm);width:var(--size-setup-w);height:var(--size-setup-h);' +
      'padding:0 calc(var(--space-sm) + var(--space-3xs));background:var(--tint-ghost);border:1px solid var(--edge-outline);' +
      'border-radius:var(--radius-sm);color:var(--color-ink);text-decoration:none;overflow:hidden}',
    '.setup:hover,.setup:focus-visible{border-color:var(--color-ink)}',
    '.setup-hull{flex:none;display:block;width:56px;height:16px;color:var(--color-phosphor)}',
    '.setup-hull .hull{display:none;width:100%;height:100%}',
    ...hullRules,
    '.hull .turrets{fill:var(--color-line-1)}',
    '.setup-text{display:flex;flex-direction:column;min-width:0;line-height:1.2}',
    '.setup-callsign{font:500 var(--text-md)/1.2 var(--font-mono);text-transform:uppercase;' +
      'white-space:nowrap;overflow:hidden;text-overflow:clip}',
    '.setup-ship{font-size:var(--text-xs);font-weight:600;color:var(--color-ink-2);white-space:nowrap;overflow:hidden}',
    '.play{flex:none;display:grid;place-items:center;width:var(--size-play-w);height:var(--size-play-h);' +
      'background:var(--color-phosphor);color:var(--color-on-phosphor);border-radius:var(--radius-sm);' +
      'font-size:var(--text-xl);font-weight:800;letter-spacing:.06em;text-decoration:none}',
    '.play:hover{background:var(--color-phosphor-hover)}',
  ];
}

/** The 44 × 44 icon slots and the server tooltip (icon-button.md,
 *  server-status.md, anchored-panel.md). */
const ICONS = [
  '.icon-slot{flex:none;display:grid;place-items:center;width:var(--size-icon-bar);height:var(--size-icon-bar);padding:0;' +
    'border:0;border-radius:var(--radius-sm);background:none;cursor:pointer}',
  '.icon-slot:hover{background:var(--tint-hover)}',
  '.icon-slot svg{display:block;height:var(--size-icon-glyph);width:auto}',
  '.icon-server,.icon-settings{color:var(--color-phosphor)}',
  '.icon-account{color:var(--color-amber)}',
  '.icon-anchor{flex:none;display:flex;flex-direction:column;width:var(--size-icon-bar)}',
  '.tip-anchor{height:0;display:flex;justify-content:flex-end;align-items:flex-start}',
  '.tip{display:none;flex:none;width:340px;margin-top:calc((var(--bar-h) - var(--size-icon-bar)) / 2 + var(--space-xs));' +
    'padding:var(--space-sm) var(--space-md);background:var(--color-surface-2);border:1px solid var(--color-edge-window);' +
    'border-radius:var(--radius-md);pointer-events:none}',
  '.icon-anchor:hover .tip,.icon-anchor:focus-within .tip,.icon-anchor[data-open="true"] .tip{display:block}',
  '.icon-anchor[data-open="false"] .tip{display:none}',
  '.tip-title{margin:0 0 var(--space-xs);font-size:var(--text-sm);font-weight:600;color:var(--color-ink-3)}',
  '.tip-row{display:grid;grid-template-columns:1fr auto 70px;gap:14px;align-items:center;padding:6px 0;' +
    'font-size:var(--text-md);border-top:1px solid var(--color-line-1)}',
  '.tip-row:first-child{border-top:0}',
  '.tip-unreadable>.tip-name{grid-column:1/-1}',
  '.tip-status{display:flex;align-items:center;gap:var(--space-xs);font-weight:600;white-space:nowrap}',
  '.tip-dot{flex:none;width:9px;height:9px;border-radius:50%;background:currentColor}',
  '.tip-status[data-status="online"]{color:var(--color-phosphor)}',
  '.tip-status[data-status="maintenance"]{color:var(--color-amber)}',
  '.tip-status[data-status="down"]{color:var(--color-red)}',
  '.tip-ping{font-family:var(--font-mono);font-variant-numeric:tabular-nums;text-align:right;color:var(--color-ink-2);white-space:nowrap}',
];

const FOOTER = [
  '.site-footer{flex:none;display:flex;align-items:center;height:var(--footer-h);padding:0 var(--page-margin);' +
    'background:var(--color-bar);border-top:1px solid var(--color-line-1)}',
  '.footer-list{display:flex;gap:calc(var(--space-xl) - var(--space-2xs))}',
  '.footer-item{display:inline-flex;flex-direction:column;font-size:var(--text-sm);color:var(--color-ink-3);text-decoration:none}',
  // The bold width is reserved up front (AC 2: lighting a link moves nothing).
  '.footer-item::after{content:attr(data-label);font-weight:600;height:0;overflow:hidden;visibility:hidden}',
  '.footer-item:hover{color:var(--color-ink)}',
  '.footer-item[aria-current="page"]{color:var(--color-ink);font-weight:600}',
];

/** Front, Layout A (1.1-front.md): the capture under both bars, the hero
 *  centered between them. */
const FRONT_RULES = [
  `${FRONT}{background-color:var(--color-bar);background-image:var(--gradient-capture),url(${HERO_JPEG});` +
    `background-image:var(--gradient-capture),image-set(url(${HERO_WEBP}) type("image/webp"),url(${HERO_JPEG}) type("image/jpeg"));` +
    'background-size:cover;background-position:center right;background-repeat:no-repeat}',
  `${FRONT} .site-bar{background:var(--bar-fade-front);border-bottom-color:transparent}`,
  `${FRONT} .site-footer{background:var(--footer-front);border-top-color:transparent}`,
  '.front{flex:1;display:flex;flex-direction:column;justify-content:center;padding:0 var(--page-margin)}',
  '.hero{display:flex;flex-direction:column;gap:var(--space-lg);max-width:760px}',
  '.h-hero{margin:0;font-size:var(--text-hero);font-weight:800;letter-spacing:-.03em;line-height:1}',
  '.lead{margin:0;font-size:var(--text-xl);line-height:1.45;color:var(--color-ink-2)}',
  '.live{margin:0;display:flex;align-items:center;gap:calc(var(--space-xl) - var(--space-2xs));font-size:var(--text-lg);color:var(--color-ink-2)}',
  '.live-online{flex:none;width:6em;white-space:nowrap}',
  '.live-n{font-family:var(--font-mono);font-weight:600;font-variant-numeric:tabular-nums;color:var(--color-phosphor)}',
  '.link-action{color:var(--color-ink);font-weight:600;text-decoration:none;white-space:nowrap}',
];

/** The plain frame (plain-pages.md § Frame) and its text styles — reading
 *  pages on `color-page`. */
const PLAIN = [
  '.plain{flex:1;display:grid;grid-template-columns:720px var(--size-ad-w);column-gap:80px;justify-content:center;' +
    'align-items:start;padding:var(--page-margin) var(--page-margin) var(--space-3xl)}',
  '.plain-text{min-width:0}',
  '.ad-gutter{width:var(--size-ad-w);height:var(--size-ad-h)}',
  '.h-page{margin:0;font-size:var(--title-page);font-weight:800;letter-spacing:-.02em;line-height:1.05;color:var(--color-ink)}',
  '.plain-text h2{margin:28px 0 var(--space-xs);font-size:var(--text-2xl);font-weight:700;letter-spacing:-.02em;line-height:1.1;color:var(--color-ink)}',
  '.plain-text p,.plain-text ul{margin:0 0 14px;font-size:var(--text-lg);line-height:1.65;color:var(--color-ink-2)}',
  '.plain-text .h-page+p{margin-top:var(--space-lg)}',
  '.plain-text .plain-date{margin:10px 0 28px;font-size:var(--text-sm);line-height:1.5;color:var(--color-ink-3)}',
  '.plain-text ul{padding-left:22px}',
  '.plain-text a{color:var(--color-ink);text-decoration:underline;text-underline-offset:2px}',
  '.plain-text code{font:500 .9em var(--font-mono);color:var(--color-ink)}',
];

/** How to Play's own blocks in the plain frame: entry names with their glyph,
 *  keycaps, stat tables (the guide mock's table look, `guide-pages.html`). */
const HOW_TO_PLAY = [
  '.plain-text .entry{display:flex;align-items:center;gap:var(--space-sm);margin:var(--space-lg) 0 6px;' +
    'font-size:var(--text-xl);font-weight:800;line-height:1.2;color:var(--color-ink)}',
  '.plain-text .entry svg{flex:none;color:var(--color-phosphor)}',
  '.keys{border-collapse:collapse;width:100%;margin:0 0 14px}',
  '.keys td{padding:5px 0;vertical-align:top;font-size:var(--text-lg);line-height:1.65;color:var(--color-ink-2)}',
  '.keys .keys-caps{width:1%;white-space:nowrap;padding-right:var(--space-md)}',
  'kbd{display:inline-flex;align-items:center;justify-content:center;min-width:28px;height:28px;padding:0 6px;margin-right:6px;' +
    'border:1px solid var(--color-line-3);border-radius:var(--radius-sm);font:500 var(--text-xs) var(--font-mono);' +
    'color:var(--color-ink);vertical-align:middle}',
  '.table-wrap{max-width:100%;overflow-x:auto;margin:0 0 14px}',
  '.stats{border-collapse:collapse;font-size:var(--text-sm);font-variant-numeric:tabular-nums}',
  '.stats th,.stats td{padding:6px 12px;white-space:nowrap}',
  '.stats thead th{font:500 var(--text-xs) var(--font-mono);color:var(--color-ink-3);text-align:right;border-bottom:1px solid var(--color-line-2)}',
  '.stats tbody th{text-align:left;font-weight:600;color:var(--color-ink-2)}',
  '.stats td{text-align:right;font-family:var(--font-mono);color:var(--color-ink)}',
  '.stats tbody tr+tr>*{border-top:1px solid var(--color-line-1)}',
];

/** The whole stylesheet: tokens first, then every rule. */
export function siteCss(): string {
  return [
    siteTokenCss(),
    ...BASE,
    ...BAR,
    ...GUIDE,
    ...setupAndPlay(),
    ...ICONS,
    ...FOOTER,
    ...FRONT_RULES,
    ...PLAIN,
    ...HOW_TO_PLAY,
  ].join('\n');
}

/** The id of the site stylesheet in every site page's head. */
export const SITE_STYLE_ID = 'hc-site';

/** The `<style>` element a site page's head carries. */
export function siteStyle(): string {
  return `<style id="${SITE_STYLE_ID}">\n${siteCss()}\n</style>`;
}

/** The hero preload Front's head carries (the capture is its first paint). */
export function heroPreload(): string {
  return `<link rel="preload" as="image" href="${HERO_WEBP}" type="image/webp" fetchpriority="high">`;
}
