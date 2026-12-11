// THE SETTINGS WINDOW'S LOOK (Story 13.6; settings-window.md and the Modal
// window, Tabs, Side list, Control box, Switch, Key caps, Button and Icon
// button components in design-artifacts/D-Design-System/components).
//
// One stylesheet, written into the document the first time the window opens
// (the ship picker's pattern). It ALSO declares every site token on the
// window's own layer: in a match the site's `<style id="hc-site">` and its
// `:root` tokens are gone (the play flow's `emptyDocument`), so the window
// brings its own and reads the same `var(--…)` in both places.
//
// The window is one fixed size everywhere: 900 wide, a 600 body, header and
// footer fixed; the modal-height rule caps it to the viewport and then only
// the tab pane scrolls. It ignores the game's `--hc-ui-scale`.
//
// Flow layout only (no `position:absolute`): the layer is one `position:fixed`
// flex box; the dropdown and the color box stack their parts in a one-cell
// grid.

import { CLIENT_CONFIG } from '../../config.js';
import { SITE_TOKENS } from '../../site/tokens.js';

/** The pane's fixed height (px): the same on every tab. */
export const BODY_H = 600;
/** The side tab column (px). */
export const TABS_W = 200;
/** A danger button's width (px). */
export const DANGER_W = 200;

const STYLE_ID = 'settings-window-style';
const FOCUS = 'outline:2px solid var(--color-ink);outline-offset:2px';

/** Every site token as a declaration on the layer (see the header). */
function tokenDecls(): string {
  return Object.entries(SITE_TOKENS)
    .map(([k, v]) => `--${k}:${v}`)
    .join(';');
}

/** The window's full height: header + body + footer + padding + gaps. */
const FULL_H =
  `calc(${BODY_H}px + 2 * var(--window-pad) + var(--size-icon-close) + var(--size-btn-dense) + 2 * var(--space-md))`;

const LAYER = [
  `.sw-layer{${tokenDecls()};color-scheme:dark;position:fixed;inset:0;z-index:${CLIENT_CONFIG.settings.zIndex};` +
    'display:flex;justify-content:center;align-items:flex-start;box-sizing:border-box}',
  // Site: under the top bar, the page dimmed from the bar down (the bar stays lit).
  '.sw-layer[data-place="site"]{padding-top:calc(var(--bar-h) + var(--window-gap));' +
    'background:linear-gradient(to bottom, transparent var(--bar-h), var(--dim) var(--bar-h));' +
    '--sw-cap:calc(100vh - var(--bar-h) - 2 * var(--window-gap))}',
  // Match: over the running game, no dim (amendment 48 (b)); the layer still
  // takes the pointer so a click never reaches the canvas.
  '.sw-layer[data-place="match"]{padding-top:var(--window-gap);background:transparent;' +
    '--sw-cap:calc(100vh - 2 * var(--window-gap))}',
];

const SHELL = [
  `.sw-win{box-sizing:border-box;flex:none;width:var(--window-w-settings);height:min(${FULL_H}, var(--sw-cap));` +
    'display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:var(--size-icon-close) minmax(0,1fr) var(--size-btn-dense);gap:var(--space-md);' +
    'padding:var(--window-pad);background:var(--color-surface-2);border:1px solid var(--color-edge-window);' +
    'border-radius:var(--radius-md);color:var(--color-ink);font-family:var(--font-sans)}',
  // A very short window (~480 tall, capped under the bar): the gaps tighten so
  // the four side tabs still fit whole and never scroll.
  '@media (max-height: 540px){.sw-win{gap:var(--space-2xs)}}',
  '.sw-head{grid-row:1;display:flex;align-items:center;justify-content:space-between}',
  '.sw-title{margin:0;font-size:var(--text-2xl);font-weight:800;letter-spacing:-0.02em;line-height:1.1}',
  '.sw-close{box-sizing:border-box;flex:none;width:var(--size-icon-close);height:var(--size-icon-close);' +
    'display:grid;place-items:center;padding:0;background:none;border:1px solid var(--edge-outline);' +
    'border-radius:var(--radius-sm);color:var(--color-ink);cursor:pointer}',
  '.sw-close svg{width:14px;height:14px}',
  '.sw-close:hover{background:var(--tint-hover)}',
  `.sw-body{grid-row:2;display:grid;grid-template-columns:${TABS_W}px minmax(0,1fr);min-height:0}`,
  '.sw-foot{grid-row:3;display:flex;justify-content:space-between;align-items:center}',
];

const TABS = [
  '.sw-tabs{display:flex;flex-direction:column;min-height:0;overflow-y:auto;border-right:1px solid var(--color-line-2)}',
  '.sw-tab{box-sizing:border-box;flex:none;height:var(--size-tab-side);display:flex;align-items:center;padding:0 var(--space-md);' +
    'background:none;border:0;border-left:3px solid transparent;color:var(--color-ink-2);' +
    'font:600 var(--text-lg) var(--font-sans);text-align:left;cursor:pointer}',
  '.sw-tab:hover{color:var(--color-ink)}',
  '.sw-tab[aria-selected="true"]{border-left-color:var(--color-phosphor);background:var(--tint-row);color:var(--color-ink)}',
  `.sw-tab:focus-visible{${FOCUS};outline-offset:-2px}`,
  '.sw-pane{min-height:0;overflow-y:auto;padding:0 var(--space-xs) 0 var(--space-lg)}',
  '.sw-pane[hidden]{display:none}',
];

const ROWS = [
  '.sw-row{box-sizing:border-box;height:var(--size-row);display:flex;align-items:center;justify-content:space-between;' +
    'gap:var(--space-md)}',
  '.sw-row+.sw-row{border-top:1px solid var(--color-line-1)}',
  '.sw-label{font:600 var(--text-lg) var(--font-sans);color:var(--color-ink)}',
  '.sw-box{box-sizing:border-box;flex:none;width:var(--size-control-w);height:var(--size-control-h);' +
    'display:flex;align-items:center;gap:var(--space-xs);padding:0 var(--space-sm);background:var(--color-field);' +
    'border:1px solid var(--color-line-3);border-radius:var(--radius-sm);color:var(--color-ink)}',
  '.sw-box:hover{border-color:var(--color-ink-3)}',
  `.sw-box:focus-within{${FOCUS}}`,
];

const DROP = [
  '.sw-drop,.sw-color{display:grid;align-items:center;padding:0}',
  '.sw-drop>*,.sw-color>*{grid-area:1/1}',
  '.sw-select{box-sizing:border-box;width:100%;height:100%;min-width:0;appearance:none;background:none;border:0;' +
    'outline:none;color:inherit;font:600 var(--text-lg) var(--font-sans);cursor:pointer;padding:0 36px 0 var(--space-sm)}',
  '.sw-select option{background:var(--color-surface-2);color:var(--color-ink)}',
  '.sw-chev{justify-self:end;margin-right:var(--space-sm);display:flex;pointer-events:none;color:var(--color-ink-3)}',
  '.sw-chev svg{width:12px;height:12px}',
];

const SWITCH = [
  '.sw-switch{justify-content:space-between;cursor:pointer;font:600 var(--text-lg) var(--font-sans);text-align:left}',
  '.sw-word{color:var(--color-ink-2)}',
  '.sw-track{box-sizing:border-box;flex:none;width:var(--size-switch-w);height:var(--size-switch-h);display:flex;' +
    'align-items:center;padding:0 3px;border-radius:calc(var(--size-switch-h) / 2);background:var(--track-off)}',
  '.sw-knob{flex:none;width:var(--size-knob);height:var(--size-knob);border-radius:50%;background:var(--knob-off)}',
  '.sw-switch[aria-checked="true"] .sw-track{justify-content:flex-end;background:var(--tint-track-on)}',
  '.sw-switch[aria-checked="true"] .sw-knob{background:var(--color-phosphor)}',
];

const SLIDER_TRACK = 'height:4px;border-radius:2px;background:var(--track-off)';
const SLIDER_THUMB = 'width:14px;height:14px;border:0;border-radius:50%;background:var(--color-ink)';

const SLIDER = [
  '.sw-range{flex:1;min-width:0;margin:0;appearance:none;background:none;cursor:pointer;' +
    '--sw-fill:0%}',
  `.sw-range::-webkit-slider-runnable-track{${SLIDER_TRACK};` +
    'background:linear-gradient(to right, var(--color-phosphor) var(--sw-fill), var(--track-off) var(--sw-fill))}',
  `.sw-range::-webkit-slider-thumb{appearance:none;${SLIDER_THUMB};margin-top:-5px}`,
  `.sw-range::-moz-range-track{${SLIDER_TRACK}}`,
  '.sw-range::-moz-range-progress{height:4px;border-radius:2px;background:var(--color-phosphor)}',
  `.sw-range::-moz-range-thumb{${SLIDER_THUMB}}`,
  '.sw-range:focus{outline:none}',
  '.sw-value{flex:none;width:36px;text-align:right;font:500 var(--text-sm) var(--font-mono);' +
    'font-variant-numeric:tabular-nums;color:var(--color-ink-2)}',
];

const COLOR = [
  '.sw-color input{box-sizing:border-box;width:100%;height:100%;margin:0;padding:0;opacity:0;cursor:pointer;border:0}',
  '.sw-color-face{display:flex;align-items:center;gap:var(--space-xs);padding:0 var(--space-sm);pointer-events:none}',
  '.sw-swatch{flex:none;width:22px;height:22px;border-radius:var(--radius-sm)}',
  '.sw-hex{font:500 var(--text-sm) var(--font-mono);color:var(--color-ink-2);text-transform:uppercase}',
];

const KEYS = [
  '.sw-keys{list-style:none;margin:0;padding:var(--space-sm) 0;display:grid;gap:var(--space-2xs);' +
    'border-top:1px solid var(--color-line-1)}',
  `.sw-key-row{display:grid;grid-template-columns:${TABS_W}px minmax(0,1fr);gap:var(--space-md);align-items:center}`,
  '.sw-caps{display:flex;flex-wrap:wrap;gap:var(--space-2xs)}',
  '.sw-cap{box-sizing:border-box;min-width:26px;min-height:26px;display:inline-flex;align-items:center;justify-content:center;' +
    'padding:0 calc(var(--space-xs) - var(--space-3xs));border:1px solid var(--color-line-3);border-bottom-width:2px;' +
    'border-radius:var(--radius-sm);font:500 var(--text-xs) var(--font-mono);color:var(--color-ink);white-space:nowrap}',
  '.sw-action{font-size:var(--text-sm);color:var(--color-ink-2)}',
];

const DANGER = [
  `.sw-danger{box-sizing:border-box;flex:none;width:${DANGER_W}px;height:var(--size-btn-dense);padding:0 var(--space-xs);` +
    'background:none;border:1px solid var(--edge-red);border-radius:var(--radius-sm);color:var(--color-red);' +
    'font:700 var(--text-lg) var(--font-sans);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer}',
  '.sw-danger:hover{background:var(--tint-hover)}',
  '.sw-danger[hidden]{display:block;visibility:hidden}',
  `.sw-danger:focus-visible,.sw-close:focus-visible,.sw-switch:focus-visible{${FOCUS}}`,
];

// Abandon match's confirm / deny dialog (epic-13 amendment 50). The dim is a
// grid item over the whole window (its margin reaches over the window's
// padding), so it darkens the settings window only — never the running game
// (amendment 48 (b)); the box sits centered on it. Fixed sizes.
const CONFIRM = [
  // Every child in the one column, so the dim overlaps them instead of
  // opening a second column beside them.
  '.sw-win>*{grid-column:1}',
  '.sw-confirm-dim{grid-row:1/-1;z-index:1;margin:calc(-1 * var(--window-pad));' +
    'border-radius:var(--radius-md);background:var(--dim);display:flex;align-items:center;justify-content:center}',
  '.sw-confirm-dim[hidden]{display:none}',
  `.sw-confirm{box-sizing:border-box;width:calc(2 * ${DANGER_W}px + var(--space-md) + 2 * var(--window-pad));` +
    'padding:var(--window-pad);background:var(--color-surface-2);border:1px solid var(--color-edge-window);' +
    'border-radius:var(--radius-md);box-shadow:var(--shadow-panel);display:grid;gap:var(--space-lg)}',
  '.sw-confirm-q{margin:0;font:700 var(--text-xl) var(--font-sans);color:var(--color-ink)}',
  '.sw-confirm-row{display:flex;justify-content:space-between;gap:var(--space-md)}',
  `.sw-outline{box-sizing:border-box;flex:none;width:${DANGER_W}px;height:var(--size-btn-dense);padding:0 var(--space-xs);` +
    'background:none;border:1px solid var(--edge-outline);border-radius:var(--radius-sm);color:var(--color-ink);' +
    'font:700 var(--text-lg) var(--font-sans);white-space:nowrap;cursor:pointer}',
  '.sw-outline:hover{background:var(--tint-hover)}',
  // In the dialog the ring always shows (opened by a mouse click, focus is on
  // Cancel and Enter would press it).
  `.sw-outline:focus-visible,.sw-confirm button:focus{${FOCUS}}`,
];

/** The window's stylesheet. */
export const SETTINGS_WINDOW_CSS = [...LAYER, ...SHELL, ...TABS, ...ROWS, ...DROP, ...SWITCH, ...SLIDER, ...COLOR, ...KEYS, ...DANGER, ...CONFIRM].join(
  '\n',
);

/** Write the stylesheet into the document once. */
export function ensureSettingsStyles(doc: Document = document): void {
  if (doc.getElementById(STYLE_ID) !== null) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = SETTINGS_WINDOW_CSS;
  doc.head.appendChild(style);
}
