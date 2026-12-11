// THE PLAYER'S SAVED SETUP, READ AND WRITTEN BY THE PICKER (Story 13.5): the
// callsign, ship, Special and horn under the game's own localStorage keys, so
// the game reads what the picker saved (net/connection.ts's join options).
//
// The callsign and ship keys are util/savedSetup.ts's. The Special and horn
// keys are the game's strings (`ui/home.ts` SHIFT_KEY, `net/connection.ts`
// HORN_PREF_KEY), repeated here because the picker may not import either file
// (the site fence). Every read goes through the game's own sanitizer, so an
// unknown stored value reads as today's default.

import {
  sanitizeClassId,
  sanitizeHornId,
  sanitizeShiftId,
  type HornId,
  type ShiftId,
  type ShipClassId,
} from '@salvo/shared';
import { CLASS_KEY, NAME_KEY, loadSavedName, sanitizeName } from '../../util/savedSetup.js';

export const SHIFT_KEY = 'hullcracker.shift';
export const HORN_KEY = 'hullcracker.horn';

export interface Setup {
  name: string;
  cls: ShipClassId;
  shift: ShiftId;
  horn: HornId;
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The saved setup, each part defaulted the way the game defaults it. */
export function readSetup(): Setup {
  return {
    name: loadSavedName(),
    cls: sanitizeClassId(read(CLASS_KEY)),
    shift: sanitizeShiftId(read(SHIFT_KEY)),
    horn: sanitizeHornId(read(HORN_KEY)),
  };
}

/** Save all four parts (an empty callsign is saved as empty: the server names
 *  the captain, epic-13 amendment 38 (c)). Storage may be unavailable. */
export function saveSetup(s: Setup): void {
  try {
    localStorage.setItem(NAME_KEY, sanitizeName(s.name));
    localStorage.setItem(CLASS_KEY, s.cls);
    localStorage.setItem(SHIFT_KEY, s.shift);
    localStorage.setItem(HORN_KEY, s.horn);
  } catch {
    // storage unavailable: the setup just won't persist
  }
}
