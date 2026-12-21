// THE SETTINGS WINDOW'S WORDS (Story 13.6). Today's words in sentence case
// (settings-window.md: "the labels below are today's, in sentence case,
// draft"); Eric settles the words at build time. This file is the one place
// to change them.

export const WINDOW_TITLE = 'Settings';
export const CLOSE_LABEL = 'Close';

export const TAB_LABELS = {
  display: 'Display',
  sound: 'Sound',
  controls: 'Controls',
  privacy: 'Privacy',
} as const;

export const ROW_LABELS = {
  motion: 'Screen motion',
  uiScale: 'UI scale',
  hudSide: 'HUD side',
  colorblind: 'Colorblind assist',
  aimColor: 'Aim color',
  aimSize: 'Aim size',
  masterVolume: 'Master volume',
  effectsVolume: 'Effects volume',
  mono: 'Mono audio',
  mute: 'Mute',
  weaponSelect: 'Weapon select',
  keys: 'Keys',
  analytics: 'Analytics',
} as const;

/** A dropdown option's word, by its stored value. */
export const OPTION_WORDS: Readonly<Record<string, string>> = {
  full: 'Full',
  reduced: 'Reduced',
  off: 'Off',
  left: 'Left',
  right: 'Right',
  PRIME: 'Prime',
  TOGGLE: 'Toggle',
};

/** A switch box's value word. */
export const SWITCH_WORDS = { on: 'On', off: 'Off' } as const;

/** What each key does, by its keys label (`model.ts` `bindingRows`). */
export const BINDING_ACTIONS: Readonly<Record<string, string>> = {
  'W / S': 'Engine telegraph — one detent per tap',
  'A / D': 'Rudder — held',
  'Q / E / R': 'Torpedo / mine / special shell — press to ready, again to cancel',
  C: 'Hull repair',
  V: 'Smoke screen',
  SHIFT: 'Command Ability',
  F: 'Foghorn — sound off (bearing only)',
  CLICK: 'Fire the main battery, or the readied weapon',
  'RIGHT CLICK': 'Secondaries (hold)',
  'TAB + 1 – 4 (+ NUMPAD)': 'Take an upgrade',
  ESC: 'Close the topmost surface / open settings',
  'Z / X': 'Camera zoom out / in — wheel zooms smoothly',
  'MIDDLE DRAG / ARROWS': 'Pan map',
  SPACE: 'Camera home',
  M: 'Mute',
  ENTER: 'Confirm the topmost surface',
};

const DANGER_WORDS = { abandon: 'Abandon match', reset: 'Reset settings' } as const;
const CONFIRM_SUFFIX = ' — confirm?';

/** Abandon match's confirm / deny dialog (Eric 2026-12-11, epic-13 amendment
 *  50: the in-place relabel did not fit). Draft words. */
export const ABANDON_DIALOG = { question: 'Abandon match?', confirm: 'Abandon', cancel: 'Cancel' } as const;

/** Pure: a danger button's label for the armed state (only Reset arms in
 *  place; Abandon asks in its dialog). */
export function dangerLabel(action: 'abandon' | 'reset', armed: 'reset' | null): string {
  const base = DANGER_WORDS[action];
  return action === 'reset' && armed === 'reset' ? `${base}${CONFIRM_SUFFIX}` : base;
}
