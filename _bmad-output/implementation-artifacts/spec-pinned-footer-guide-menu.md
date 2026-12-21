---
title: 'The footer and the guide side menu are pinned; a line between main sections'
type: 'feature'
created: '2026-12-21'
status: 'done'
baseline_revision: '2cbeaa99'
context: []
warnings: []
---

## Intent

Eric (2026-12-21): the guide's side menu should never scroll with the content, the footer should be pinned to the bottom, and a guide page's main sections (the ones its side menu lists) get a line between them. Epic-13 amendment 70.

## Built

- `client/src/site/styles.ts` only, all in flow (sticky; no absolute positioning):
  - `.site-footer` `position:sticky; bottom:0` on every site page.
  - `.guide-side` `position:sticky` at `bar + 40px` (where it already sits), `max-height` = the window between the pinned bar and footer, its own scroll past that.
  - `html` `scroll-padding-top/bottom` = the bar / footer heights, so anchor jumps land clear of them.
  - `.guide-body>h2~h2`: a `--color-line-2` border with `--space-2xl` above and below.

## Verification

- Real browser on the local stack: at 1920×1080 and 1366×768, after a 3000 px scroll the side menu (y 124), bar (y 0) and footer (window bottom) have not moved; the About page's footer sits at the window bottom; lines show between How to Play's main sections only.
- `npm run check:changed`.
