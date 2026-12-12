// THE SETTINGS WINDOW'S ROWS (Story 13.6; Control box, Switch and Key caps in
// design-artifacts/D-Design-System/components). Each row is built ONCE and
// repaints its value in place (`paint`), so a dragged slider, an open color
// picker or a focused dropdown is never destroyed under the pointer by a store
// change (the old overlay rebuilt the whole panel on every change).
//
// Every control is the same 240 × 44 box; nothing is sized by its value.

import type { Settings } from '../store.js';
import { SWITCH_WORDS } from './copy.js';
import {
  bindingRows,
  choicePatch,
  keyCaps,
  type OptionModel,
  type RowModel,
  type SliderSpec,
} from './model.js';

/** Consent callbacks (the analytics row): the window never imports analytics. */
export interface ConsentDeps {
  /** `true` granted, `false` denied, `null` not yet answered. */
  granted: () => boolean | null;
  set: (granted: boolean) => void;
}

/** What a row reads and writes through. */
export interface RowContext {
  read: () => Settings;
  write: (patch: Partial<Settings>) => void;
  viewportWidth: () => number;
  consent: ConsentDeps | undefined;
}

/** A built row: its element and its in-place repaint. */
export interface RowView {
  el: HTMLElement;
  paint: () => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** A stroked inline glyph (no icon library in the bundle). */
export function glyph(d: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  return svg;
}

const CHEVRON = 'M3 6l5 5 5-5';

/** A label + control row. The control is labelled by the row's label. */
function row(id: string, label: string, control: HTMLElement): { el: HTMLElement; labelId: string } {
  const r = el('div', 'sw-row');
  r.id = `settings-row-${id}`;
  const lab = el('span', 'sw-label', label);
  lab.id = `settings-label-${id}`;
  r.append(lab, control);
  return { el: r, labelId: lab.id };
}

function fillOptions(select: HTMLSelectElement, options: readonly OptionModel[]): void {
  select.replaceChildren(
    ...options.map((o) => {
      const opt = document.createElement('option');
      opt.value = o.value;
      opt.textContent = o.label;
      opt.disabled = !o.enabled;
      return opt;
    }),
  );
}

function choiceRow(m: Extract<RowModel, { kind: 'choice' }>, ctx: RowContext): RowView {
  const box = el('div', 'sw-box sw-drop');
  const select = el('select', 'sw-select');
  const chev = el('span', 'sw-chev');
  chev.appendChild(glyph(CHEVRON));
  box.append(select, chev);
  const r = row(m.id, m.label, box);
  select.setAttribute('aria-labelledby', r.labelId);
  select.addEventListener('change', () => ctx.write(choicePatch(m.field, select.value)));
  const paint = (): void => {
    fillOptions(select, m.options(ctx.viewportWidth()));
    select.value = String(ctx.read()[m.field]);
  };
  return { el: r.el, paint };
}

/** A switch box: the value word and the switch, the whole box one control. */
function switchBox(labelId: string, read: () => boolean, onToggle: (next: boolean) => void): RowView {
  const box = el('button', 'sw-box sw-switch');
  box.type = 'button';
  box.setAttribute('role', 'switch');
  box.setAttribute('aria-labelledby', labelId);
  const word = el('span', 'sw-word');
  const track = el('span', 'sw-track');
  track.appendChild(el('span', 'sw-knob'));
  box.append(word, track);
  box.addEventListener('click', () => onToggle(!read()));
  const paint = (): void => {
    const on = read();
    box.setAttribute('aria-checked', String(on));
    word.textContent = on ? SWITCH_WORDS.on : SWITCH_WORDS.off;
  };
  return { el: box, paint };
}

function switchRow(m: Extract<RowModel, { kind: 'switch' }>, ctx: RowContext): RowView {
  const labelId = `settings-label-${m.id}`;
  const sw = switchBox(labelId, () => ctx.read()[m.field], (next) => ctx.write({ [m.field]: next }));
  const r = row(m.id, m.label, sw.el);
  return { el: r.el, paint: sw.paint };
}

/**
 * The analytics row. An unanswered player shows ON (Story 7.4: under Consent
 * Mode ADVANCED the global default grants analytics, so OFF would be a lie);
 * only an explicit local denial reads off. A window built without consent
 * wiring draws the row inert (off, disabled).
 */
function consentRow(m: Extract<RowModel, { kind: 'consent' }>, ctx: RowContext): RowView {
  const c = ctx.consent;
  const labelId = `settings-label-${m.id}`;
  const sw = switchBox(
    labelId,
    () => c !== undefined && c.granted() !== false,
    (next) => c?.set(next),
  );
  if (c === undefined) {
    sw.el.setAttribute('aria-disabled', 'true');
    sw.el.style.opacity = '0.4';
  }
  const r = row(m.id, m.label, sw.el);
  return { el: r.el, paint: sw.paint };
}

function setFill(input: HTMLInputElement, spec: SliderSpec): void {
  const pct = ((Number(input.value) - spec.min) / (spec.max - spec.min)) * 100;
  input.style.setProperty('--sw-fill', `${pct}%`);
}

function sliderRow(m: Extract<RowModel, { kind: 'slider' }>, ctx: RowContext): RowView {
  const box = el('div', 'sw-box');
  const input = el('input', 'sw-range');
  input.type = 'range';
  input.min = String(m.spec.min);
  input.max = String(m.spec.max);
  input.step = String(m.spec.step);
  const value = el('span', 'sw-value');
  value.setAttribute('aria-hidden', 'true');
  box.append(input, value);
  const r = row(m.id, m.label, box);
  input.setAttribute('aria-labelledby', r.labelId);
  const show = (): void => {
    const v = Number(input.value);
    value.textContent = m.spec.format(v);
    input.setAttribute('aria-valuetext', m.spec.format(v));
    setFill(input, m.spec);
  };
  input.addEventListener('input', () => {
    show();
    ctx.write({ [m.field]: Number(input.value) });
  });
  const paint = (): void => {
    input.value = String(ctx.read()[m.field]);
    show();
  };
  return { el: r.el, paint };
}

function colorRow(m: Extract<RowModel, { kind: 'color' }>, ctx: RowContext): RowView {
  const box = el('div', 'sw-box sw-color');
  const input = el('input', '');
  input.type = 'color';
  const face = el('span', 'sw-color-face');
  const swatch = el('span', 'sw-swatch');
  const hex = el('span', 'sw-hex');
  face.append(swatch, hex);
  box.append(input, face);
  const r = row(m.id, m.label, box);
  input.setAttribute('aria-labelledby', r.labelId);
  const show = (v: string): void => {
    swatch.style.background = v;
    hex.textContent = v;
  };
  input.addEventListener('input', () => {
    show(input.value);
    ctx.write({ aimColor: input.value });
  });
  const paint = (): void => {
    input.value = ctx.read().aimColor;
    show(input.value);
  };
  return { el: r.el, paint };
}

/** The read-only key list: caps in a column, the action beside them. */
function keysList(): RowView {
  const list = el('ul', 'sw-keys');
  list.id = 'settings-row-keys';
  for (const b of bindingRows()) {
    const item = el('li', 'sw-key-row');
    const caps = el('span', 'sw-caps');
    for (const k of keyCaps(b.keys)) caps.appendChild(el('kbd', 'sw-cap', k));
    item.append(caps, el('span', 'sw-action', b.action));
    list.appendChild(item);
  }
  return { el: list, paint: () => undefined };
}

/** Build one row from its model. */
export function buildRow(m: RowModel, ctx: RowContext): RowView {
  switch (m.kind) {
    case 'choice':
      return choiceRow(m, ctx);
    case 'switch':
      return switchRow(m, ctx);
    case 'slider':
      return sliderRow(m, ctx);
    case 'color':
      return colorRow(m, ctx);
    case 'consent':
      return consentRow(m, ctx);
    case 'keys':
      return keysList();
  }
}
