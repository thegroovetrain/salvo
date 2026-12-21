// THE PLAY FLOW'S RULES (Story 13.5), part of the one served site stylesheet
// (`site/styles.ts` adds them): the play slot's faces, the disabled setup
// button, the Play dialog (modal-window.md, tabs.md, button.md, tick-box.md,
// text-field.md, states.md) and the lobby page (3.4-lobby.md; the two-column
// mock). Build-time, Node-safe. Every value is a token or a
// page-specific layout number the specs give; flow layout only (the dim is
// `position: fixed`, which spec R10 allows; nothing is absolutely placed).
//
// FIXED BOXES (Eric 2026-12-06): the slot is 300 × 52 in every state (and
// every queue state, amendment 39: the X's box stays when it goes), both
// dialog panes share one height, every failure line keeps its space (two
// lines: the Meta API's longest refusal must not be cut), and the lobby's
// host-only boxes are there for everyone.

/** The play pane's height: the taller (Matchmaking: kind, size, difficulty,
 *  Let's go and its two-line reserved line) with both panes the same. Three
 *  label+row sections (30.5 + 52, 30.5 + 44, 30.5 + 52), two section gaps
 *  (22 each) and the action (22 gap + 52 + 4 + 45) come to 406.5: 408
 *  (the old pane's slack kept). The whole dialog is then 596 tall, under
 *  1366×768's modal-height cap of 636. */
const PANE_H = '408px';
/** 2.2 § Spacing: section gap `space-lg − space-3xs`. */
const SECTION_GAP = 'calc(var(--space-lg) - var(--space-3xs))';
/** The play slot's line 2: one `text-lg` line (the timer's), kept when empty. */
const LINE2_H = 'calc(1.2 * var(--text-lg))';
/** A reserved message line's box: two `text-sm` lines, always kept. */
const RESERVED_H = 'calc(2 * 1.5 * var(--text-sm))';

/** The play slot (play-slot.md) and the setup button's disabled look. */
export const PLAY_SLOT_RULES = [
  '.play-slot{flex:none;display:flex;width:var(--size-play-w);height:var(--size-play-h)}',
  '.play-slot>.play{width:100%;border:0;cursor:pointer;font-family:inherit}',
  '.play[aria-disabled="true"]{opacity:.4;cursor:default}',
  '.play[aria-disabled="true"]:hover{background:var(--color-phosphor)}',
  '.play-queued{display:none;flex:1;min-width:0;background:var(--tint-live);border:1px solid var(--color-phosphor);' +
    'border-radius:var(--radius-sm);overflow:hidden}',
  // The queued display shows while queued and while a join or a seat is in
  // flight (`starting`: "Joining queue..." / "Connecting to match...").
  '.play-slot[data-state="queued"]>.play,.play-slot[data-state="starting"]>.play{display:none}',
  '.play-slot[data-state="queued"]>.play-queued,.play-slot[data-state="starting"]>.play-queued{display:flex}',
  '.pq-text{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;padding:0 var(--space-sm);line-height:1.2}',
  // Line 1 (amendment 39 l): the words alone, never wrapped; cut with "…"
  // only when longer than the whole line.
  '.pq-word{display:block;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;' +
    'font-size:var(--text-lg);font-weight:700;color:var(--color-ink)}',
  // Line 2: "00:42 · 3/16" — its height kept when empty, so line 1 never moves.
  `.pq-line2{display:flex;align-items:baseline;gap:var(--space-xs);min-width:0;height:${LINE2_H};white-space:nowrap;overflow:hidden}`,
  '.pq-line2>:empty{display:none}',
  '.pq-timer{flex:none;font:500 var(--text-lg)/1.2 var(--font-mono);font-variant-numeric:tabular-nums;color:var(--color-phosphor)}',
  '.pq-sep,.pq-queues{font-size:var(--text-xs);color:var(--color-ink-2)}',
  '.pq-sep{flex:none}',
  '.pq-queues{min-width:0;overflow:hidden;text-overflow:ellipsis}',
  '.pq-leave{flex:none;display:grid;place-items:center;width:var(--size-play-h);padding:0;background:var(--tint-hover);' +
    'border:0;border-left:1px solid var(--edge-outline);color:var(--color-ink);cursor:pointer}',
  '.pq-leave:hover{background:var(--tint-ghost)}',
  // No X (a lobby seat loading, a leave already sent): the X goes, its box stays.
  '.pq-leave:disabled{visibility:hidden}',
  '.setup{cursor:pointer;text-align:left;font:inherit}',
  '.setup[aria-disabled="true"]{opacity:.4;cursor:default}',
  '.setup[aria-disabled="true"]:hover{border-color:var(--edge-outline)}',
];

/** The modal window and its tabs (modal-window.md, tabs.md). The dim lies
 *  under the top bar, which stays visible above it; the window's height is capped by the modal-height
 *  rule and only its body scrolls. */
export const MODAL_RULES = [
  // `fixed` with NO offsets (spec R10): the dim is the body's first child, so
  // it sits at its place in the flow, the viewport's top left, and covers the
  // window; the bar (sticky, z 10) paints above it and the window opens
  // `window-gap` under the bar.
  '.modal-dim{position:fixed;z-index:9;display:flex;justify-content:center;align-items:flex-start;width:100%;height:100vh;' +
    'height:100dvh;padding-top:calc(var(--bar-h) + var(--window-gap));background:var(--dim)}',
  '.modal{display:flex;flex-direction:column;gap:var(--space-md);max-height:calc(100vh - var(--bar-h) - 2 * var(--window-gap));' +
    'padding:var(--window-pad);background:var(--color-surface-2);border:1px solid var(--color-edge-window);border-radius:var(--radius-md)}',
  '.play-dialog{width:var(--window-w-play)}',
  '.modal-head{flex:none;display:flex;align-items:center;justify-content:space-between}',
  '.modal-title{margin:0;font-size:var(--text-2xl);font-weight:800;letter-spacing:-.02em;line-height:1.1}',
  '.icon-close{flex:none;display:grid;place-items:center;width:var(--size-icon-close);height:var(--size-icon-close);padding:0;' +
    'background:none;border:1px solid var(--edge-outline);border-radius:var(--radius-sm);color:var(--color-ink);cursor:pointer}',
  '.icon-close:hover{background:var(--tint-hover)}',
  '.icon-close svg{display:block;width:14px;height:14px}',
  '.tabs{flex:none;display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid var(--color-line-2)}',
  '.tab{height:var(--size-tab);margin-bottom:-1px;padding:0;background:none;border:0;border-bottom:3px solid transparent;' +
    'font-size:var(--text-lg);font-weight:800;color:var(--color-ink-3);cursor:pointer}',
  '.tab:hover{color:var(--color-ink)}',
  '.tab[aria-selected="true"]{color:var(--color-ink);border-bottom-color:var(--color-phosphor)}',
  `.modal-body{flex:1 1 auto;min-height:0;margin-top:calc(${SECTION_GAP} - var(--space-md));overflow-y:auto;overscroll-behavior:contain}`,
  `.play-pane{display:flex;flex-direction:column;height:${PANE_H}}`,
  '.play-pane[hidden]{display:none}',
  // A section a kind does not have (Difficulty off Vs AI): invisible, its
  // space kept, so the dialog never resizes and Let's go never moves.
  '.play-pane>[inert]{visibility:hidden}',
  // One "Queue" caption over the kind row and the size ticks (amendment 65): the
  // ticks sit one row gap under the kinds; Difficulty and Let's go one section
  // gap below the row above.
  '.kind-row+.tick-row{margin-top:var(--space-xs)}',
  `.tick-row+.lab,.tick-row+.play-action,.difficulty-row+.play-action{margin-top:${SECTION_GAP}}`,
  '.play-action+.lab{margin-top:var(--space-md)}',
];

/** Buttons, ticks, fields and reserved lines (button.md, tick-box.md,
 *  text-field.md, states.md). Disabled: 40%, same size. */
export const CONTROL_RULES = [
  '.lab{margin:0 0 var(--space-xs);font-size:var(--text-sm);font-weight:600;line-height:1.5;color:var(--color-ink-3)}',
  '.btn{display:grid;place-items:center;height:var(--size-btn);padding:0 var(--space-md);border:1px solid transparent;' +
    'border-radius:var(--radius-sm);font-size:var(--text-lg);font-weight:700;white-space:nowrap;cursor:pointer}',
  '.btn-full{width:100%}',
  '.btn-primary{background:var(--color-phosphor);color:var(--color-on-phosphor)}',
  '.btn-primary:hover{background:var(--color-phosphor-hover)}',
  '.btn-white{background:var(--color-ink);color:var(--color-bar)}',
  '.btn-outline{background:none;border-color:var(--edge-outline);color:var(--color-ink)}',
  '.btn-outline:hover{background:var(--tint-hover)}',
  '.btn-choice{background:none;border-color:var(--color-line-3);color:var(--color-ink-2)}',
  '.btn-choice[aria-pressed="true"]{border-color:var(--color-phosphor);background:var(--tint-picked);color:var(--color-ink)}',
  '.btn[aria-disabled="true"]{opacity:.4;cursor:default}',
  '.btn-primary[aria-disabled="true"]:hover{background:var(--color-phosphor)}',
  '.btn-outline[aria-disabled="true"]:hover{background:none}',
  '.btn[aria-busy="true"]{cursor:progress}',
  '.kind-row{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--space-xs)}',
  '.difficulty-row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--space-xs)}',
  '.tick-row{display:flex;gap:var(--space-xs)}',
  '.tick{flex:none;display:flex;align-items:center;gap:10px;width:var(--size-tick-w);height:var(--size-tick-h);padding:0 var(--space-sm);' +
    'border:1px solid var(--color-line-3);border-radius:var(--radius-sm);font-size:var(--text-lg);font-weight:600;color:var(--color-ink);cursor:pointer}',
  '.tick input{appearance:none;flex:none;display:grid;place-items:center;width:18px;height:18px;margin:0;' +
    'border:1px solid var(--color-line-3);border-radius:var(--radius-sm);background:var(--color-field);cursor:pointer}',
  '.tick input:checked{background:var(--color-phosphor);border-color:var(--color-phosphor)}',
  '.tick input:checked::after{content:"\\2713";font-size:var(--text-xs);font-weight:800;line-height:1;color:var(--color-on-phosphor)}',
  '.field{display:flex;align-items:center;width:100%;min-width:0;height:var(--size-btn);padding:0 var(--space-md);' +
    'background:var(--color-field);border:1px solid var(--color-line-3);border-radius:var(--radius-sm);' +
    'font:500 var(--text-lg) var(--font-sans);color:var(--color-ink)}',
  '.field::placeholder{color:var(--color-ink-4)}',
  '.field:disabled{opacity:.4}',
  '.field-code{font-family:var(--font-mono);letter-spacing:.12em;text-transform:uppercase}',
  '.field-ro{overflow:hidden;white-space:nowrap}',
  '.join-row{display:grid;grid-template-columns:minmax(0,1fr) 120px;gap:var(--space-xs)}',
  `.reserved{flex:none;height:${RESERVED_H};margin:var(--space-2xs) 0 0;overflow:hidden;font-size:var(--text-sm);font-weight:500;line-height:1.5}`,
  '.reserved-fail{color:var(--color-ink)}',
  '.reserved-hint{color:var(--color-ink-3)}',
];

/** A bot berth's tier button and each menu item: shorter than the berth. */
const TIER_H = 28;
/** The tier button and its menu: one width. */
const TIER_W = 96;
/** The open menu's own height (three items and its 1px edges): its negative
 *  bottom margin, so it lies over the berths below and nothing moves. */
const MENU_H = 3 * TIER_H + 2;
/** The × box at every berth's right end, there whether or not it holds a ×. */
const X_W = 24;

/** The berths' bot and remove controls (3.4 § Berths; the approved render,
 *  Eric 2026-12-14). In the flow: the menu is a column under its button with
 *  a negative bottom margin (`position: relative` only for its stacking). */
const BERTH_BOT_RULES = [
  '.lobby-berth[data-kind="bot"] .berth-name{color:var(--color-ink-2)}',
  '.lobby-berth[data-add="on"]{cursor:pointer}',
  '.berth-add{padding:0;background:none;border:0;font:600 var(--text-md) var(--font-sans);letter-spacing:0;' +
    'color:var(--color-phosphor);cursor:pointer;text-align:left}',
  '.berth-tier{flex:none;display:inline-flex;flex-direction:column}',
  '.berth-tierword{color:var(--color-ink-2)}',
  `.berth-tier-btn{display:flex;align-items:center;gap:4px;width:${TIER_W}px;height:${TIER_H}px;padding:0 10px;background:none;` +
    'border:1px solid var(--color-line-3);border-radius:var(--radius-sm);font:600 var(--text-sm) var(--font-sans);letter-spacing:0;' +
    'color:var(--color-ink);cursor:pointer;text-align:left}',
  '.berth-caret{font-size:var(--text-xs)}',
  `.berth-menu{display:flex;flex-direction:column;position:relative;z-index:2;width:${TIER_W}px;margin-bottom:-${MENU_H}px;` +
    'background:var(--color-surface-1);border:1px solid var(--color-line-3);border-radius:var(--radius-sm)}',
  `.berth-mi{display:flex;align-items:center;height:${TIER_H}px;padding:0 10px;background:none;border:0;` +
    'font:600 var(--text-sm) var(--font-sans);letter-spacing:0;color:var(--color-ink-2);cursor:pointer;text-align:left}',
  '.berth-mi:hover{background:var(--tint-hover)}',
  '.berth-mi[aria-checked="true"]{color:var(--color-ink);background:var(--tint-picked)}',
  `.berth-x{flex:none;display:flex;justify-content:flex-end;width:${X_W}px}`,
  '.berth-xbtn{padding:0;background:none;border:0;font:400 22px/1 var(--font-sans);color:var(--color-ink-3);cursor:pointer}',
  '.berth-xbtn:hover{color:var(--color-ink)}',
  '.berth-add[aria-disabled="true"],.berth-tier-btn[aria-disabled="true"],.berth-xbtn[aria-disabled="true"]{opacity:.4;cursor:default}',
];

/** The lobby page (3.4-lobby.md, the picked two-column mock). */
export const LOBBY_RULES_CSS = [
  '.lobby{flex:1;display:grid;grid-template-columns:420px minmax(0,1fr);gap:var(--space-2xl);align-items:start;' +
    'padding:40px var(--page-margin) var(--space-3xl)}',
  '.lobby-left{display:flex;flex-direction:column;min-width:0}',
  '.lobby-left>.lab{margin-top:var(--space-sm)}',
  '.lobby-left>.lab:first-of-type{margin-top:0}',
  '.lobby-h{margin:0;font-size:inherit}',
  '.lobby-code{display:block;min-height:1em;padding:0;background:none;border:0;text-align:left;cursor:pointer;' +
    'font:500 var(--text-code)/1 var(--font-mono);letter-spacing:.18em;color:var(--color-ink);user-select:text}',
  '.link-copy{display:inline-flex;align-items:center;gap:10px;align-self:flex-start;margin-top:var(--space-md);padding:0;' +
    'background:none;border:0;font-size:var(--text-sm);font-weight:600;color:var(--color-phosphor);cursor:pointer}',
  '.link-copy svg{display:block}',
  '.field-box{height:var(--size-btn)}',
  // Autofill with bots (Eric 2026-12-14): the Play dialog's difficulty row.
  // A non-host's row is `inert`: invisible, its space kept.
  '.lobby-left>.lab-autofill{margin-top:18px}',
  '.lobby-left>.difficulty-row[inert]{visibility:hidden}',
  '.lobby-btns{display:flex;flex-direction:column;gap:var(--space-sm);margin-top:28px}',
  '.btn-cell{height:var(--size-btn)}',
  '.lobby-right{display:flex;flex-direction:column;gap:var(--space-md);min-width:0}',
  '.lobby-head{display:flex;align-items:baseline;justify-content:space-between;min-height:calc(1.5 * var(--text-xl))}',
  '.lobby-count{font:500 var(--text-xl)/1.5 var(--font-mono);font-variant-numeric:tabular-nums}',
  '.lobby-countdown{font-size:var(--text-xl);font-weight:700;line-height:1.5}',
  '.lobby-countdown-digits{font-family:var(--font-mono);font-weight:500;font-variant-numeric:tabular-nums;color:var(--color-phosphor)}',
  '.lobby-berths{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--space-xs)}',
  '.lobby-berth{display:flex;align-items:center;gap:var(--space-sm);min-width:0;height:var(--size-berth);padding:0 14px;' +
    'background:var(--color-surface-1);border:1px solid var(--color-line-1);border-radius:var(--radius-sm);' +
    'font:500 var(--text-md) var(--font-mono);letter-spacing:.08em;color:var(--color-ink)}',
  '.berth-dot{flex:none;width:12px;height:12px;border-radius:50%;background:var(--color-red)}',
  '.lobby-berth[data-state="ready"] .berth-dot{background:var(--color-phosphor)}',
  '.lobby-berth[data-state="empty"]{background:none;border-style:dashed;color:var(--color-ink-4)}',
  '.lobby-berth[data-state="empty"] .berth-dot{background:none;border:1px solid var(--color-line-3)}',
  '.berth-name{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}',
  // "(Host)" right after the callsign, in its text style; the ship's box on the
  // right, one size in every berth (amendment 47).
  '.berth-host{flex:none;white-space:nowrap}',
  '.berth-ship{flex:none;margin-left:auto;display:flex;align-items:center;justify-content:center}',
  '.berth-ship svg{display:block}',
  ...BERTH_BOT_RULES,
];
