// THE SETTINGS WINDOW'S MODEL (Story 13.6; settings-window.md § Rows). Pure:
// the four tabs and their rows as data, the option sets, the key list and the
// two-step confirm machine. The view (`view.ts`, `controls.ts`) only draws what
// this says; nothing here touches the DOM.
//
// Every row names the store field it reads and writes, so a test can hold the
// table to `Settings` (each field exactly once) without pinning a word.

import { CLIENT_CONFIG } from '../../config.js';
import { scaleTierEnabled, type Settings, type UiScale } from '../store.js';
import { BINDING_ACTIONS, OPTION_WORDS, ROW_LABELS, TAB_LABELS } from './copy.js';

const S = CLIENT_CONFIG.settings;
const R = CLIENT_CONFIG.reticle;

/** The four tabs, in their order. */
export const TAB_IDS = ['display', 'sound', 'controls', 'privacy'] as const;
export type TabId = (typeof TAB_IDS)[number];

/** One choice in a dropdown. `enabled` false greys it in the list. */
export interface OptionModel {
  value: string;
  label: string;
  enabled: boolean;
}

/** A store field a dropdown writes. */
export type ChoiceField = 'motion' | 'uiScale' | 'hudSide' | 'weaponSelect';
/** A store field a switch box writes. */
export type SwitchField = 'colorblind' | 'monoAudio' | 'muted';
/** A store field a slider box writes. */
export type SliderField = 'aimSize' | 'masterVolume' | 'effectsVolume';

export interface SliderSpec {
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
}

/** One row of a tab. `id` is the spec's object id (`settings-row-<id>`). */
export type RowModel =
  | { kind: 'choice'; id: string; label: string; field: ChoiceField; options: (viewportW: number) => OptionModel[] }
  | { kind: 'switch'; id: string; label: string; field: SwitchField }
  | { kind: 'slider'; id: string; label: string; field: SliderField; spec: SliderSpec }
  | { kind: 'color'; id: string; label: string; field: 'aimColor' }
  | { kind: 'consent'; id: string; label: string }
  | { kind: 'keys'; id: string };

/** Pure: the Aim size readout for a value (`2×`, `2.5×`). */
export function aimSizeReadout(v: number): string {
  return `${v}×`;
}

const VOLUME: SliderSpec = { min: 0, max: S.volumeMax, step: 1, format: String };
const AIM_SIZE: SliderSpec = { min: R.sizeMin, max: R.sizeMax, step: R.sizeStep, format: aimSizeReadout };

/** A fixed option list (every option always selectable). */
function fixed(values: readonly string[]): () => OptionModel[] {
  return () => values.map((value) => ({ value, label: OPTION_WORDS[value] ?? value, enabled: true }));
}

/**
 * Pure: the UI-scale options for a viewport width. The 125% tier is always
 * listed and disabled below the store's gate width, with no caption (the spec);
 * the store's own `effectiveScale` still falls back at apply time.
 */
export function scaleOptions(viewportW: number): OptionModel[] {
  return S.scaleTiers.map((tier) => ({
    value: String(tier),
    label: `${tier}%`,
    enabled: scaleTierEnabled(tier, viewportW),
  }));
}

/** Every tab's rows, in order. */
export const TAB_ROWS: Readonly<Record<TabId, readonly RowModel[]>> = {
  display: [
    { kind: 'choice', id: 'motion', label: ROW_LABELS.motion, field: 'motion', options: fixed(['full', 'reduced', 'off']) },
    { kind: 'choice', id: 'ui-scale', label: ROW_LABELS.uiScale, field: 'uiScale', options: scaleOptions },
    { kind: 'choice', id: 'hud-side', label: ROW_LABELS.hudSide, field: 'hudSide', options: fixed(['left', 'right']) },
    { kind: 'switch', id: 'colorblind', label: ROW_LABELS.colorblind, field: 'colorblind' },
    { kind: 'color', id: 'aim-color', label: ROW_LABELS.aimColor, field: 'aimColor' },
    { kind: 'slider', id: 'aim-size', label: ROW_LABELS.aimSize, field: 'aimSize', spec: AIM_SIZE },
  ],
  sound: [
    { kind: 'slider', id: 'master-volume', label: ROW_LABELS.masterVolume, field: 'masterVolume', spec: VOLUME },
    { kind: 'slider', id: 'effects-volume', label: ROW_LABELS.effectsVolume, field: 'effectsVolume', spec: VOLUME },
    { kind: 'switch', id: 'mono', label: ROW_LABELS.mono, field: 'monoAudio' },
    { kind: 'switch', id: 'mute', label: ROW_LABELS.mute, field: 'muted' },
  ],
  controls: [
    {
      kind: 'choice',
      id: 'weapon-select',
      label: ROW_LABELS.weaponSelect,
      field: 'weaponSelect',
      options: fixed(['PRIME', 'TOGGLE']),
    },
    { kind: 'keys', id: 'keys' },
  ],
  privacy: [{ kind: 'consent', id: 'analytics', label: ROW_LABELS.analytics }],
};

/** The tab's label. */
export function tabLabel(id: TabId): string {
  return TAB_LABELS[id];
}

/** Pure: a dropdown's value as a store patch (`uiScale` is a number). */
export function choicePatch(field: ChoiceField, value: string): Partial<Settings> {
  if (field === 'uiScale') return { uiScale: Number(value) as UiScale };
  return { [field]: value } as Partial<Settings>;
}

/** One row of the read-only key list. `keys` is the label the reference test
 *  tokenizes against keyboard.ts; the view draws it as caps (`keyCaps`). */
export interface BindingRow {
  keys: string;
  action: string;
}

/**
 * Pure: the CURRENT-TRUTH key list, reconciled against `input/keyboard.ts` (the
 * one keydown chokepoint) by `settings.test.ts`. A reference, not a remapper:
 * the list becomes editable with Story 14.9. `P` (netcode debug) stays out.
 * History of every re-cut: git log of `client/src/ui/settings.ts` before 13.6.
 */
export function bindingRows(): BindingRow[] {
  const keys = [
    'W / S',
    'A / D',
    'Q / E / R',
    'C',
    'V',
    'SHIFT',
    'F',
    'CLICK',
    'RIGHT CLICK',
    'TAB + 1 – 4 (+ NUMPAD)',
    'ESC',
    'Z / X',
    'MIDDLE DRAG / ARROWS',
    'SPACE',
    'M',
    'ENTER',
  ];
  return keys.map((k) => ({ keys: k, action: BINDING_ACTIONS[k] ?? '' }));
}

/** Pure: a keys label as the caps the list draws (`W / S` → `W`, `S`). */
export function keyCaps(keys: string): string[] {
  return keys.split(' / ');
}

/** The two confirm-gated danger actions. */
export type DangerAction = 'abandon' | 'reset';

/**
 * Pure: the two-step confirm machine. A first press ARMS the action (the button
 * relabels to its confirm word); a second press on the SAME action fires it.
 * Only Reset settings uses it: Abandon match asks in its own confirm / deny
 * dialog instead (epic-13 amendment 50), so the window never passes 'abandon'.
 */
export function nextArmed(
  armed: DangerAction | null,
  pressed: DangerAction,
): { armed: DangerAction | null; fire: boolean } {
  return armed === pressed ? { armed: null, fire: true } : { armed: pressed, fire: false };
}
