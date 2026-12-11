// THE SAVED CALLSIGN (moved out of ui/home.ts, Story 13.4): the storage keys
// of the saved setup, and the pure read side of `hullcracker.name`, which the
// game's home writes. Moved verbatim so the website's setup button reads the
// callsign with the same validation without reaching the game (ui/home.ts
// pulls the renderer). ui/home.ts re-exports every name here, so nothing else
// changed.
//
// NO VALUE IMPORT FROM `@salvo/shared` HERE: the site bundle imports this file,
// and the shared barrel's `constants.ts` carries load-time checks that keep the
// whole CONFIG in any bundle that touches it. The class loaders, which need
// `sanitizeClassId`, stay in ui/home.ts.

import { NAME_MAX } from './text.js';

export const NAME_KEY = 'hullcracker.name';
export const CLASS_KEY = 'hullcracker.class';

/**
 * Unicode category C — control / format (zero-width joiners, bidi overrides) /
 * surrogate / private-use / unassigned. Stripped so what you TYPE is what the
 * server keeps: the server's `sanitizeName` strips exactly this set, and a
 * client that let them through would show the player a callsign (blank, or
 * reversed by a bidi override) that no one else ever sees.
 */
const CONTROL_OR_FORMAT = /\p{C}/gu;

/** Strip control/format code points, then trim + cap a callsign to NAME_MAX
 *  CODE POINTS ('' = server assigns). Mirrors server roomOptions.sanitizeName. */
export function sanitizeName(raw: string): string {
  return [...raw.replace(CONTROL_OR_FORMAT, '').trim()].slice(0, NAME_MAX).join('');
}

export function loadSavedName(): string {
  try {
    return sanitizeName(localStorage.getItem(NAME_KEY) ?? '');
  } catch {
    return '';
  }
}
