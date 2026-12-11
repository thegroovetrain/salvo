// THE SHIP PICKER'S LOOK (Story 13.5; Modal window, Control box, Text field,
// Button, Icon button, Shared states and Ship stat block in
// design-artifacts/D-Design-System/components). The picker is a lazily loaded
// chunk, so its rules are not in the served site stylesheet: they are written
// into one `<style>` the first time the picker opens. Every color, type size,
// space and radius is a site token (`var(--…)`, site/tokens.ts); the numbers
// here are the picker's own layout (the locked mock's) and its fixed boxes,
// which `SIZES` also writes inline so nothing can resize them.
//
// Flow layout only (13.4 R10, no `position:absolute`): the dim is one
// `position:fixed` layer whose flex flow centers the window under the top bar;
// the dropdowns stack their icons over the native `<select>` with a one-cell
// grid.

/** The fixed boxes (px). One size for every ship; nothing reads its content. */
export const SIZES = {
  /** `window-w` for the ship picker (1040, Eric 2026-12-06). */
  windowW: 1040,
  /** The window's own height; capped by the modal-height rule. */
  windowH: 760,
  /** `size-control` (N17). */
  controlW: 240,
  controlH: 44,
  /** The ship list column and its rows (the locked mock's). */
  listW: 240,
  rowH: 72,
  /** `size-btn` (N13) × the mock's 160. */
  buttonW: 160,
  buttonH: 52,
  /** `size-icon-close`. */
  closeSize: 40,
  /** The big hull's height and the shape's width (the locked mock's). */
  hullH: 96,
  shapeW: 350,
  /** The stat table's width and its one row height (the mock's 260). */
  tableW: 260,
  tableRowH: 28,
} as const;

/** The modal-height rule: the window's height, or the viewport less the bar
 *  and a `window-gap` above and below, whichever is smaller. */
export const WINDOW_HEIGHT = `min(${SIZES.windowH}px, calc(100vh - var(--bar-h) - 2 * var(--window-gap)))`;

const FOCUS = 'outline:2px solid var(--color-ink);outline-offset:2px';

const SHELL = [
  '.pk-dim{position:fixed;inset:0;z-index:100;display:flex;justify-content:center;align-items:flex-start;' +
    'padding-top:calc(var(--bar-h) + var(--window-gap));' +
    'background:linear-gradient(to bottom, transparent var(--bar-h), var(--dim) var(--bar-h))}',
  '.pk-win{box-sizing:border-box;flex:none;display:grid;grid-template-rows:auto auto minmax(0,1fr) auto;' +
    'gap:var(--space-md);padding:var(--window-pad);background:var(--color-surface-2);' +
    'border:1px solid var(--color-edge-window);border-radius:var(--radius-md);color:var(--color-ink);' +
    'font-family:var(--font-sans)}',
  '.pk-head{display:flex;align-items:center;justify-content:space-between}',
  '.pk-title{margin:0;font-size:var(--text-2xl);font-weight:800;letter-spacing:-0.02em;line-height:1.1}',
  '.pk-close{box-sizing:border-box;flex:none;display:grid;place-items:center;padding:0;background:none;' +
    'border:1px solid var(--edge-outline);border-radius:var(--radius-sm);color:var(--color-ink);cursor:pointer}',
  '.pk-close:hover{background:var(--tint-hover)}',
  `.pk-close:focus-visible,.pk-btn:focus-visible,.pk-row:focus-visible{${FOCUS}}`,
];

const FIELDS = [
  `.pk-fields{display:grid;grid-template-columns:repeat(3,${SIZES.controlW}px);gap:var(--space-lg)}`,
  '.pk-field{display:grid;gap:6px;margin:0}',
  '.pk-label{font-size:var(--text-sm);font-weight:600;line-height:1.3;color:var(--color-ink-3)}',
  '.pk-box{box-sizing:border-box;display:flex;align-items:center;gap:var(--space-xs);padding:0 var(--space-sm);' +
    'background:var(--color-field);border:1px solid var(--color-line-3);border-radius:var(--radius-sm);color:var(--color-ink)}',
  '.pk-box:hover{border-color:var(--color-ink-3)}',
  `.pk-box:focus-within{${FOCUS}}`,
  '.pk-name{flex:1;min-width:0;padding:0;background:none;border:0;outline:none;color:inherit;' +
    'font:500 var(--text-md) var(--font-mono);letter-spacing:0.1em;text-transform:uppercase}',
  '.pk-name::placeholder{color:var(--color-ink-4)}',
  '.pk-count{flex:none;font:500 var(--text-xs) var(--font-mono);font-variant-numeric:tabular-nums;color:var(--color-ink-3)}',
  '.pk-drop{display:grid;align-items:center;padding:0}',
  '.pk-drop>*{grid-area:1/1}',
  '.pk-select{box-sizing:border-box;width:100%;height:100%;min-width:0;appearance:none;background:none;border:0;' +
    'outline:none;color:inherit;font:600 var(--text-lg) var(--font-sans);cursor:pointer;padding:0 36px 0 var(--space-sm)}',
  '.pk-drop[data-icon] .pk-select{padding-left:44px}',
  '.pk-select option{background:var(--color-surface-2);color:var(--color-ink)}',
  '.pk-icon{display:flex;pointer-events:none}',
  '.pk-spk{justify-self:start;margin-left:var(--space-sm);color:var(--color-phosphor)}',
  '.pk-chev{justify-self:end;margin-right:var(--space-sm);color:var(--color-ink-3)}',
];

const MAIN = [
  `.pk-main{display:grid;grid-template-columns:${SIZES.listW}px minmax(0,1fr);gap:var(--space-lg);min-height:0}`,
  '.pk-list{display:grid;gap:var(--space-xs);align-content:start;min-height:0;overflow-y:auto;margin:0;padding:0}',
  '.pk-row{box-sizing:border-box;display:grid;grid-template-columns:80px minmax(0,1fr);align-items:center;' +
    'gap:var(--space-sm);padding:0 var(--space-sm);background:var(--color-field);border:1px solid var(--color-line-3);' +
    'border-radius:var(--radius-sm);color:var(--color-ink-2);font:700 var(--text-lg)/1.2 var(--font-sans);' +
    'text-align:left;cursor:pointer}',
  '.pk-row[aria-selected="true"]{border-color:var(--color-phosphor);background:var(--tint-picked);color:var(--color-ink)}',
  '.pk-plan{display:block;height:22px;color:var(--color-ink-4)}',
  '.pk-row[aria-selected="true"] .pk-plan{color:var(--color-phosphor)}',
  '.pk-hull-svg{display:block;width:100%;height:100%}',
  '.pk-data{box-sizing:border-box;min-height:0;overflow-y:auto;display:grid;align-content:start;gap:var(--space-xs);' +
    'padding:var(--space-md) var(--space-lg);background:var(--color-page);border:1px solid var(--color-line-2);' +
    'border-radius:var(--radius-md)}',
  '.pk-ship-name{margin:0;font-size:var(--text-2xl);font-weight:800;line-height:1.1;letter-spacing:-0.01em}',
  '.pk-big{color:var(--color-phosphor)}',
  `.pk-stats{display:grid;grid-template-columns:${SIZES.shapeW}px minmax(0,1fr);gap:var(--space-xl);align-items:center}`,
  '.pk-shape-svg{display:block;width:100%;height:auto;overflow:visible}',
];

const ART = [
  '.pk-hull,.pk-turret-top{fill:currentColor}',
  '.pk-turret-base{fill:var(--color-page)}',
  '.pk-barrel{stroke:var(--color-page)}',
  '.pk-ring{fill:none;stroke:var(--color-line-2);stroke-width:1}',
  '.pk-ring-avg{fill:none;stroke:var(--color-line-3);stroke-width:1.5;stroke-dasharray:4 4}',
  // `tint-shape` (tokens.md): phosphor at 28%.
  '.pk-shape{fill:var(--color-phosphor);fill-opacity:0.28;stroke:var(--color-phosphor);stroke-width:2.5}',
  '.pk-shape-label{fill:var(--color-ink-2);font-family:var(--font-sans);font-weight:600;font-size:15px}',
];

const TABLE = [
  '.pk-table{justify-self:end;border-collapse:collapse;table-layout:fixed;font-size:var(--text-md)}',
  '.pk-table th,.pk-table td{padding:0;vertical-align:middle}',
  '.pk-table th[scope="row"]{text-align:left;font-weight:600;color:var(--color-ink-2)}',
  '.pk-table td{text-align:right;font-family:var(--font-mono);font-weight:500;font-variant-numeric:tabular-nums;' +
    'color:var(--color-ink);white-space:nowrap}',
  '.pk-table .pk-group-head th{text-align:left;font-weight:700;color:var(--color-ink);border-top:1px solid var(--color-line-2)}',
];

const FOOT = [
  '.pk-foot{display:flex;justify-content:flex-end;gap:var(--space-sm)}',
  '.pk-btn{box-sizing:border-box;flex:none;border-radius:var(--radius-sm);font:700 var(--text-lg) var(--font-sans);cursor:pointer}',
  '.pk-cancel{background:none;border:1px solid var(--edge-outline);color:var(--color-ink)}',
  '.pk-cancel:hover{background:var(--tint-hover)}',
  '.pk-confirm{background:var(--color-phosphor);border:0;color:var(--color-on-phosphor)}',
  '.pk-confirm:hover{background:var(--color-phosphor-hover)}',
];

/** The picker's stylesheet. */
export const PICKER_CSS = [...SHELL, ...FIELDS, ...MAIN, ...ART, ...TABLE, ...FOOT].join('\n');

const STYLE_ID = 'front-ship-picker-style';

/** Write the stylesheet into the document once. */
export function ensurePickerStyles(doc: Document = document): void {
  if (doc.getElementById(STYLE_ID) !== null) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = PICKER_CSS;
  doc.head.appendChild(style);
}
