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
// scroll under it. The menu panel, its Guide levels and the server tooltip
// float WITHOUT absolute positioning: each sits in a zero-size anchor box
// placed in the flow right where it attaches (under the menu button; at the
// right edge of the Guide / Ships row; under the server icon's right edge, via
// `justify-content: flex-end`), and overflows it. A zero-size box adds nothing
// to its parent's size, so the float never pushes or resizes anything, and it
// paints above the page because the bar is a stacking context above `<main>`.
// With scripting off the menu opens on hover and keyboard focus (`:hover`,
// `:focus-within`) with CSS alone, so every link stays reachable; once the
// page script runs it owns the state through `data-open="true" | "false"` on
// `#main-menu`, `#guide-menu` and `#guide-ships` (the panel then opens on a
// click; the levels on hover / focus).
//
// Front (`main[data-page="front"]`) runs its title screen up under a
// see-through top bar (Eric ruling 4), which turns solid once the page is
// scrolled (`data-scrolled` on the bar, set by the page script; the served
// page is the top state). Every other page is the solid frame. The page swap
// replaces `<main>`, and `:has()` follows it.

import { SHIPS } from './links.js';
import { STAT_BLOCK_CSS } from './picker/statBlock.js';
import { CONTROL_RULES, LOBBY_RULES_CSS, MODAL_RULES, PLAY_SLOT_RULES } from './playStyles.js';
import { siteTokenCss } from './tokens.js';

const FRONT = 'body:has(> main[data-page="front"])';

/** The hero capture: WebP, with the JPEG for a browser without it. */
const HERO_WEBP = '/site/hero.webp';
const HERO_JPEG = '/site/hero.jpg';

const BASE = [
  '*,*::before,*::after{box-sizing:border-box}',
  // The bar and the footer are pinned (Eric 2026-12-21): a jump to an anchor lands clear of both.
  'html{background:var(--color-bg);scroll-padding-top:var(--bar-h);scroll-padding-bottom:var(--footer-h)}',
  'body{margin:0;min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;background:var(--color-page);' +
    'color:var(--color-ink);font:400 var(--text-md)/1.5 var(--font-sans);-webkit-font-smoothing:antialiased}',
  'button{font:inherit;color:inherit}',
  ':focus-visible{outline:2px solid var(--color-ink);outline-offset:2px}',
  '.pop-list,.footer-list,.pop-panel,.updates{list-style:none;margin:0;padding:0}',
  'main{flex:1 0 auto;display:flex;flex-direction:column}',
];

const BAR = [
  '.site-bar{position:sticky;top:0;z-index:10;flex:none;display:flex;align-items:center;' +
    'gap:calc(var(--space-xl) + var(--space-2xs));height:var(--bar-h);padding:0 var(--page-margin);' +
    'background:var(--color-bar);border-bottom:1px solid var(--color-line-1)}',
  '.wordmark{flex:none;font-size:var(--text-2xl);font-weight:800;letter-spacing:.01em;color:var(--color-ink);' +
    'text-decoration:none;white-space:nowrap}',
  '.wordmark-tld{color:var(--color-phosphor)}',
  '.bar-left{flex:none;display:flex;align-items:center;gap:var(--space-sm)}',
  '.bar-mid{flex:1 1 0;min-width:0;display:flex;align-items:center;justify-content:center;gap:var(--space-sm)}',
  '.bar-right{flex:none;display:flex;align-items:center;gap:var(--space-sm)}',
  '.bar-sep{flex:none;width:1px;height:28px;background:var(--rule-separator)}',
];

/** The menu button, its panel and the Guide levels beside it (main-menu.md;
 *  the anchored-panel look, equal 40px rows, hovered row `tint-row`). */
const MENU = [
  '.menu-wrap{--menu-row:40px;flex:none;display:flex;flex-direction:column;height:var(--size-icon-bar)}',
  '.icon-menu{color:var(--color-phosphor)}',
  '.pop-anchor{flex:none;width:0;height:0}',
  '.pop{display:none;width:max-content}',
  // The panel's top sits `space-xs` under the icon (the picked frame,
  // `front-revisit/menu-front-open.html`); the gap is padding, so the pointer
  // never leaves the menu on its way down.
  '.menu-pop{padding-top:var(--space-xs)}',
  '.pop-panel{display:block;min-width:200px;background:var(--color-surface-2);border:1px solid var(--color-edge-window);' +
    'border-radius:var(--radius-md);padding:var(--space-xs) 0}',
  '.pop-item{display:flex;align-items:center;justify-content:space-between;gap:var(--space-lg);height:var(--menu-row);' +
    'padding:0 var(--space-md);font-size:var(--text-md);color:var(--color-ink-2);text-decoration:none;white-space:nowrap;outline-offset:-2px}',
  '.pop-item svg{flex:none;display:block}',
  '.pop-item:hover,.pop-item:focus-visible,.pop-item[aria-expanded="true"],.pop-item[aria-current="page"]{background:var(--tint-row);color:var(--color-ink)}',
  // A row that is only a label (Ships) is a button: none of the browser's own look.
  'button.pop-item{border:0;background-color:transparent;font-family:inherit;text-align:left;cursor:default}',
  '.pop-sub{display:flex;align-items:flex-start}',
  '.pop-sub>.pop-item{flex:1}',
  // Each level starts level with the row that opens it (its panel's edge and
  // padding pulled up), a hairline beside the panel it hangs off.
  '.pop-side{padding-left:calc(1px + var(--space-2xs));margin-top:calc(-1px - var(--space-xs))}',
  // A short window: a level scrolls inside itself rather than running below
  // the fold (the topics start one row under the panel's top, which is the
  // icon's bottom edge plus `space-xs`).
  '.pop-level{max-height:calc(100vh - (var(--bar-h) + var(--size-icon-bar)) / 2 - var(--menu-row) - 3 * var(--space-xs));' +
    'overflow-y:auto;overscroll-behavior:contain}',
  // The ships level sits inside the topics level, which scrolls and so clips
  // what overflows it: `position: fixed` with no offsets keeps the level at
  // its place in the flow (beside "Ships") but lifts it out of that clip
  // (spec R10: the floats are placed by flow / fixed positioning).
  // Lifted, it no longer moves with the topics list's scroll: the page script
  // shifts it by that scroll (`--lift-y`), so it stays level with "Ships".
  '.pop-lift{position:fixed;translate:0 var(--lift-y,0px)}',
  '.menu-wrap:hover>.pop-anchor>.pop,.menu-wrap:focus-within>.pop-anchor>.pop,.menu-wrap[data-open="true"]>.pop-anchor>.pop{display:block}',
  '.menu-wrap[data-open="false"]>.pop-anchor>.pop{display:none}',
  '.pop-sub:hover>.pop-anchor>.pop,.pop-sub:focus-within>.pop-anchor>.pop,.pop-sub[data-open="true"]>.pop-anchor>.pop{display:block}',
  '.pop-sub[data-open="false"]>.pop-anchor>.pop{display:none}',
  // With scripting off (no `data-open` on the wrap yet) a float stays shown a
  // moment after the pointer leaves, so a straight move to a lower item of a
  // level may cross the rows between; it opens at once. Visibility, not
  // display: a float in a display transition is drawn but takes no pointer.
  // The floats are in zero-size anchors, so laid out while hidden they still
  // move nothing. The script then owns that grace (menu.ts) and every close
  // is immediate.
  '.menu-wrap:not([data-open]) .pop{display:block;visibility:hidden;transition:visibility 0s .3s}',
  '.menu-wrap:not([data-open]):hover>.pop-anchor>.pop,.menu-wrap:not([data-open]):focus-within>.pop-anchor>.pop,' +
    '.menu-wrap:not([data-open]) .pop-sub:hover>.pop-anchor>.pop,.menu-wrap:not([data-open]) .pop-sub:focus-within>.pop-anchor>.pop' +
    '{visibility:visible;transition-delay:0s}',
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
    '.setup-hull{flex:none;display:flex;align-items:center;justify-content:center;width:56px;height:16px}',
    '.setup-hull .hull{display:none;flex:none}',
    ...hullRules,
    '.setup-text{display:flex;flex-direction:column;min-width:0;line-height:1.2}',
    '.setup-callsign{min-height:1.2em;font:500 var(--text-md)/1.2 var(--font-mono);text-transform:uppercase;' +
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
  // The server icon shows trouble (amendment 36): only its color changes.
  '.icon-server[data-health="maintenance"]{color:var(--color-amber)}',
  '.icon-server[data-health="down"]{color:var(--color-red)}',
  '.icon-account{color:var(--color-amber)}',
  '.icon-anchor{flex:none;display:flex;flex-direction:column;width:var(--size-icon-bar)}',
  '.tip-anchor{height:0;display:flex;justify-content:flex-end;align-items:flex-start}',
  '.tip{display:none;flex:none;width:460px;margin-top:calc((var(--bar-h) - var(--size-icon-bar)) / 2 + var(--space-xs));' +
    'padding:var(--space-sm) var(--space-md);background:var(--color-surface-2);border:1px solid var(--color-edge-window);' +
    'border-radius:var(--radius-md);pointer-events:none}',
  '.icon-anchor:hover .tip,.icon-anchor:focus-within .tip,.icon-anchor[data-open="true"] .tip{display:block}',
  '.icon-anchor[data-open="false"] .tip{display:none}',
  '.tip-title{margin:0 0 var(--space-xs);font-size:var(--text-sm);font-weight:600;color:var(--color-ink-3)}',
  // 460 wide (amendment 36's rows; the component said 340): the longest Render
  // service name, "Maintenance" and the ping column fit on one line, so a row
  // never wraps and never changes height between states.
  '.tip-row{display:grid;grid-template-columns:minmax(0,1fr) auto 70px;gap:14px;align-items:center;padding:6px 0;' +
    'font-size:var(--text-md);border-top:1px solid var(--color-line-1)}',
  '.tip-row:first-child{border-top:0}',
  '.tip-row:not(.tip-unreadable)>.tip-name{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
  '.tip-unreadable>.tip-name{grid-column:1/-1}',
  '.tip-status{display:flex;align-items:center;gap:var(--space-xs);font-weight:600;white-space:nowrap}',
  '.tip-dot{flex:none;width:9px;height:9px;border-radius:50%;background:currentColor}',
  '.tip-status[data-status="online"]{color:var(--color-phosphor)}',
  '.tip-status[data-status="maintenance"]{color:var(--color-amber)}',
  '.tip-status[data-status="down"]{color:var(--color-red)}',
  '.tip-ping{font-family:var(--font-mono);font-variant-numeric:tabular-nums;text-align:right;color:var(--color-ink-2);white-space:nowrap}',
];

const FOOTER = [
  // Three columns so the social icons sit at the true center whatever the
  // widths of the links and the copyright line (no absolute positioning).
  // PINNED to the window's bottom (Eric 2026-12-21): sticky, in flow — never absolute.
  '.site-footer{position:sticky;bottom:0;z-index:10;flex:none;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;height:var(--footer-h);padding:0 var(--page-margin);' +
    'background:var(--color-bar);border-top:1px solid var(--color-line-1)}',
  '.footer-list{display:flex;gap:calc(var(--space-xl) - var(--space-2xs))}',
  '.footer-copy{margin:0;justify-self:end;font-size:var(--text-sm);color:var(--color-ink-3);white-space:nowrap}',
  '.footer-social{display:flex;align-items:center;gap:var(--space-lg)}',
  '.footer-social-link{display:inline-flex;color:var(--color-ink-3)}',
  '.footer-social-link:hover{color:var(--color-ink)}',
  '.footer-item{display:inline-flex;flex-direction:column;font-size:var(--text-sm);color:var(--color-ink-3);text-decoration:none}',
  // The bold width is reserved up front (AC 2: lighting a link moves nothing).
  '.footer-item::after{content:attr(data-label);font-weight:600;height:0;overflow:hidden;visibility:hidden}',
  '.footer-item:hover{color:var(--color-ink)}',
  '.footer-item[aria-current="page"]{color:var(--color-ink);font-weight:600}',
];

/** Front, the scrolling title screen (1.1-front.md, Eric 2026-12-10): the
 *  capture screen up under the see-through bar, then the two sections in one
 *  centered 720 column (Eric 2026-12-11, epic-13 amendment 40, reverting 32) on `color-page`; the footer ends the page. */
const FRONT_RULES = [
  `${FRONT} .site-bar{background:var(--bar-fade-front);border-bottom-color:transparent}`,
  `${FRONT} .site-bar[data-scrolled]{background:var(--color-bar);border-bottom-color:var(--color-line-1)}`,
  '.front{flex:1;display:flex;flex-direction:column}',
  // The window's height less 96, so the first section's label shows above the
  // fold; it runs up under the bar (pulled up by the bar's height, padded back).
  '.title-screen{flex:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:var(--space-lg);' +
    'min-height:calc(100vh - 96px);margin-top:calc(-1 * var(--bar-h));padding:var(--bar-h) var(--page-margin) 0;' +
    `background-color:var(--color-bar);background-image:var(--gradient-title),url(${HERO_JPEG});` +
    `background-image:var(--gradient-title),image-set(url(${HERO_WEBP}) type("image/webp"),url(${HERO_JPEG}) type("image/jpeg"));` +
    'background-size:cover;background-position:center right;background-repeat:no-repeat}',
  // The game's home wordmark (ui/home.ts makeWordmark): 700, 0.14em, one line,
  // with the window between 28 and 104; the indent centers the spaced line.
  '.title-mark{margin:0;font-family:var(--font-sans);font-weight:700;letter-spacing:.14em;text-indent:.14em;line-height:1;' +
    'white-space:nowrap;text-align:center;font-size:clamp(28px,6.6vw,104px);color:var(--color-ink)}',
  '.title-tld{color:var(--color-phosphor-hover)}',
  // The tagline's line is reserved (served empty, filled by the page script).
  '.tagline{margin:0;min-height:1.2em;font:500 var(--text-lg)/1.2 var(--font-mono);letter-spacing:.44em;text-indent:.44em;' +
    'text-transform:uppercase;white-space:nowrap;text-align:center;color:var(--color-phosphor)}',
  '.live{margin:0;font-size:var(--text-lg);color:var(--color-ink-2);white-space:nowrap;text-align:center}',
  // The number's box is reserved, so a count arriving never moves the label.
  '.live-n{display:inline-block;min-width:3ch;text-align:right;font-family:var(--font-mono);font-weight:600;' +
    'font-variant-numeric:tabular-nums;color:var(--color-phosphor)}',
  '.front-below{display:flex;flex-direction:column;align-items:center;gap:96px;padding:var(--space-3xl) var(--page-margin) 96px}',
  '.front-section{width:720px;max-width:100%}',
  '.sec-label{margin:0 0 var(--space-lg);font:500 var(--text-xs)/1.2 var(--font-mono);letter-spacing:.2em;text-transform:uppercase;color:var(--color-ink-3)}',
  '.front-game h2{margin:0 0 var(--space-lg);text-wrap:balance;font-size:var(--title-page);font-weight:800;letter-spacing:-.02em;line-height:1.05}',
  '.front-game p:not(.sec-label){margin:0 0 14px;font-size:var(--text-xl);line-height:1.6;color:var(--color-ink-2)}',
  '.front-link{display:inline-block;margin-top:var(--space-md);font-size:var(--text-lg);font-weight:600;color:var(--color-ink);text-decoration:none}',
  '.updates li{padding:var(--space-md) 0;border-top:1px solid var(--color-line-1)}',
  '.updates li:first-child{border-top:0;padding-top:0}',
  '.updates a{display:block;color:inherit;text-decoration:none}',
  '.up-meta{display:block;font:500 var(--text-xs)/1.4 var(--font-mono);color:var(--color-ink-3)}',
  '.up-meta b{font-weight:500;color:var(--color-phosphor)}',
  '.up-title{display:block;margin-top:var(--space-2xs);font-size:var(--text-xl);font-weight:700;color:var(--color-ink)}',
  '.up-body{display:block;margin-top:var(--space-2xs);font-size:var(--text-md);color:var(--color-ink-2)}',
  '.updates a:hover .up-title{text-decoration:underline;text-underline-offset:3px}',
  '.all-news{display:inline-block;margin-top:var(--space-md);font-size:var(--text-lg);font-weight:600;color:var(--color-ink);' +
    'text-decoration:underline;text-underline-offset:3px}',
];

/** The plain frame (plain-pages.md § Frame): the 720 text column, the 80
 *  gap and the reserved ad column (160 × 600, amendment 51). */
const PLAIN = [
  '.plain{flex:1;display:grid;grid-template-columns:720px var(--size-ad-w);column-gap:80px;justify-content:center;' +
    'align-items:start;padding:var(--page-margin) var(--page-margin) var(--space-3xl)}',
  '.plain-text{min-width:0}',
  '.ad-gutter{width:var(--size-ad-w);height:var(--size-ad-h)}',
  '.h-page{margin:0;font-size:var(--title-page);font-weight:800;letter-spacing:-.02em;line-height:1.05;color:var(--color-ink)}',
  '.plain-text>p{margin:var(--space-lg) 0 14px;font-size:var(--text-lg);line-height:1.65;color:var(--color-ink-2)}',
  '.plain-text>p a{color:var(--color-ink);text-decoration:underline;text-underline-offset:2px}',
  '.plain-text .plain-date{margin:10px 0 28px;font-size:var(--text-sm);line-height:1.5;color:var(--color-ink-3)}',
  '.plain-text .h-page+.prose{margin-top:var(--space-lg)}',
];

/** Rendered Markdown (`content/render.ts`) on every reading page: headings,
 *  body text, lists, links (`link-body`: white, underlined, never phosphor),
 *  key caps. */
const PROSE = [
  '.prose h2{margin:28px 0 var(--space-xs);font-size:var(--text-2xl);font-weight:700;letter-spacing:-.02em;line-height:1.1;color:var(--color-ink)}',
  '.prose h3{margin:var(--space-lg) 0 6px;font-size:var(--text-xl);font-weight:700;line-height:1.2;color:var(--color-ink)}',
  '.prose p,.prose ul,.prose ol{margin:0 0 14px;font-size:var(--text-lg);line-height:1.65;color:var(--color-ink-2)}',
  '.prose ul,.prose ol{padding-left:22px}',
  '.prose li+li{margin-top:6px}',
  '.prose img{display:block;max-width:100%;height:auto;margin:var(--space-md) 0}',
  '.prose .lead{max-width:760px}',
  '.prose a{color:var(--color-ink);text-decoration:underline;text-underline-offset:2px}',
  '.prose code{font:500 .9em var(--font-mono);color:var(--color-ink)}',
  '.prose table:not(.tier-table):not(.pk-table){border-collapse:collapse;margin:0 0 14px;font-size:var(--text-md)}',
  '.prose table:not(.tier-table):not(.pk-table) :is(th,td){padding:6px 12px;border-bottom:1px solid var(--color-line-1);text-align:left}',
  'kbd{display:inline-flex;align-items:center;justify-content:center;min-width:28px;height:28px;padding:0 6px;margin-right:6px;' +
    'border:1px solid var(--color-line-3);border-radius:var(--radius-sm);font:500 var(--text-xs) var(--font-mono);' +
    'color:var(--color-ink);vertical-align:middle}',
];

/** The side list (side-list.md): a 3px bar, the current row `tint-row` +
 *  `color-ink` (N16). The guide's side menu and the News list. */
const SIDE_LIST = [
  '.side-list{list-style:none;margin:0;padding:0}',
  '.side-row{display:block;padding:calc(var(--space-xs) + var(--space-3xs)) calc(var(--space-sm) + var(--space-3xs));' +
    'border-left:3px solid transparent;font-size:var(--text-lg);font-weight:600;line-height:1.3;color:var(--color-ink-3);text-decoration:none}',
  'a.side-row:hover{color:var(--color-ink)}',
  '.side-row[aria-current="page"]{border-left-color:var(--color-phosphor);background:var(--tint-row);color:var(--color-ink)}',
  '.side-row[data-up="true"]{color:var(--color-ink)}',
  '.side-kid{padding-left:calc(var(--space-xl) + var(--space-3xs))}',
  '.side-sub{font-size:var(--text-md);font-weight:500;padding-left:calc(var(--space-xl) + var(--space-3xs))}',
  // A header that opens (the guide's accordion): the row, then an arrow that
  // turns down while it is open; the open page's tint covers both.
  '.side-head{display:flex;align-items:stretch;list-style:none;color:var(--color-ink-3);cursor:pointer}',
  '.side-head::-webkit-details-marker{display:none}',
  '.side-head>.side-row{flex:1;min-width:0}',
  '.side-head:hover,.side-head:hover>span.side-row{color:var(--color-ink)}',
  '.side-head:has(>[aria-current="page"]){background:var(--tint-row);color:var(--color-ink)}',
  '.side-head>.side-row[aria-current="page"]{background:none}',
  '.side-arrow{flex:none;display:grid;place-items:center;width:44px}',
  '.side-arrow svg{transition:transform .15s}',
  '[open]>.side-head .side-arrow svg{transform:rotate(90deg)}',
  '@media (prefers-reduced-motion:reduce){.side-arrow svg{transition:none}}',
];

/** The guide (2.3-guide.md; amendment 51): side menu 240 · content · the
 *  160 ad column; entries side by side (330 text column, the tier table);
 *  identical column widths on every tier table; upgrades in a tinted box; the
 *  ship page's stat block. */
const GUIDE = [
  '.guide{flex:1;display:grid;grid-template-columns:240px minmax(0,1fr) var(--size-ad-w);column-gap:40px;align-items:start;' +
    'padding:40px var(--page-margin) var(--space-3xl)}',
  // The side menu never scrolls with the page (Eric 2026-12-21): sticky where it
  // already sits (bar + the guide's 40 top padding), its own scroll if it outgrows
  // the window between the pinned bar and footer.
  '.guide-side{position:sticky;top:calc(var(--bar-h) + 40px);max-height:calc(100dvh - var(--bar-h) - var(--footer-h) - 80px);overflow-y:auto}',
  '.guide-main{min-width:0}',
  '.crumb{margin:0 0 10px;font-size:var(--text-sm);color:var(--color-ink-3)}',
  '.crumb a{color:var(--color-phosphor);text-decoration:none}',
  '.crumb a:hover{text-decoration:underline;text-underline-offset:3px}',
  '.guide-body{margin-top:14px}',
  // The lead's 760 measure for the page's own text too (agent default, flagged
  // to Eric): entries and tables keep the full column.
  '.guide-body>:is(p,ul,ol){max-width:760px}',
  // A line between the page's main sections, the ones its side menu lists (Eric 2026-12-21).
  '.guide-body>h2~h2{margin-top:var(--space-2xl);padding-top:var(--space-2xl);border-top:1px solid var(--color-line-2)}',
  '.entry{display:grid;grid-template-columns:330px minmax(0,1fr);column-gap:var(--space-xl);align-items:start;' +
    'padding:22px 0;border-top:1px solid var(--color-line-1)}',
  '.prose .entry-name{display:flex;align-items:center;gap:var(--space-sm);margin:0 0 6px;font-size:var(--text-xl);font-weight:800;line-height:1.2;color:var(--color-ink)}',
  '.entry-name svg{flex:none;color:var(--color-phosphor)}',
  '.entry-text p:last-child{margin-bottom:0}',
  '.tier-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:var(--text-xs);font-variant-numeric:tabular-nums}',
  '.tier-table thead th:first-child{width:22%}',
  '.tier-table th,.tier-table td{padding:6px var(--space-xs);vertical-align:top}',
  '.tier-table thead th{font:500 var(--text-xs) var(--font-mono);color:var(--color-ink-3);text-align:right;border-bottom:1px solid var(--color-line-2)}',
  '.tier-table tbody th{text-align:left;font-weight:600;color:var(--color-ink-2)}',
  '.tier-table td{text-align:right;font-family:var(--font-mono);color:var(--color-ink)}',
  '.tier-table tbody tr+tr>*{border-top:1px solid var(--color-line-1)}',
  '.upgrades{margin-top:18px;padding:var(--space-2xs) 22px 6px;background:var(--color-surface-1);border:1px solid var(--color-line-2);border-radius:var(--radius-md)}',
  '.upgrades>.entry:first-of-type{border-top:0}',
  '.prose .upgrades-h{margin:var(--space-md) 0 var(--space-3xs);font-size:var(--text-lg);font-weight:700;color:var(--color-ink-2)}',
  '.ship-hull{margin:var(--space-xs) 0 var(--space-lg);color:var(--color-phosphor)}',
  '.ship-hull svg{display:block;max-width:100%;height:auto}',
  '.ship-stats{display:grid;grid-template-columns:360px 280px;column-gap:40px;align-items:center;margin-bottom:var(--space-lg)}',
];

/** The News reader (plain-pages.md § News reader, mock C): the post list
 *  (300) · the open post (640) · the ad column, 40 gaps, centered. */
const NEWS = [
  '.news{flex:1;display:grid;grid-template-columns:300px 640px var(--size-ad-w);column-gap:40px;justify-content:center;align-items:start;' +
    'padding:40px var(--page-margin) var(--space-3xl)}',
  '.news-list{max-height:calc(100vh - var(--bar-h) - 80px);overflow-y:auto;overscroll-behavior:contain}',
  '.news-item{display:flex;flex-direction:column;gap:var(--space-3xs)}',
  '.news-title{font-size:var(--text-md);font-weight:600}',
  '.news-meta{font:500 var(--text-xs)/1.4 var(--font-mono);color:var(--color-ink-3)}',
  '.news-meta b,.news-post-meta b{font-weight:500;color:var(--color-phosphor)}',
  '.news-post{min-width:0}',
  '.news-post-meta{margin:0 0 10px;font:500 var(--text-sm)/1.4 var(--font-mono);color:var(--color-ink-3)}',
  '.h-post{margin:0 0 var(--space-lg);font-size:var(--title-post);font-weight:800;letter-spacing:-.02em;line-height:1.1;color:var(--color-ink)}',
];

/** The whole stylesheet: tokens first, then every rule. */
export function siteCss(): string {
  return [
    siteTokenCss(),
    ...BASE,
    ...BAR,
    ...MENU,
    ...setupAndPlay(),
    ...ICONS,
    ...FOOTER,
    ...FRONT_RULES,
    ...PLAIN,
    ...PROSE,
    ...SIDE_LIST,
    ...GUIDE,
    ...STAT_BLOCK_CSS,
    ...NEWS,
    ...PLAY_SLOT_RULES,
    ...MODAL_RULES,
    ...CONTROL_RULES,
    ...LOBBY_RULES_CSS,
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
