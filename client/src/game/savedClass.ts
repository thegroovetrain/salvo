// THE SAVED HULL, game side (moved out of the retired ui/home.ts, Story 13.5).
// The site's ship picker writes `hullcracker.class`; the game reads it once at
// mount as the hull to build the first frame with. It is a GUESS by design:
// the very first frame's `you.cls` replaces every derived stat through
// `applyOwnStats` — the same desync firewall an ordinary join relies on.
//
// Not in util/savedSetup.ts: that file is in the site bundle and must not take
// a value import from `@salvo/shared` (see its header).

import { DEFAULT_CLASS_ID, sanitizeClassId, type ShipClassId } from '@salvo/shared';
import { CLASS_KEY } from '../util/savedSetup.js';

/** The saved ship class; `DEFAULT_CLASS_ID` when nothing is stored, the value
 *  is unknown, or storage is unavailable. */
export function loadSavedClass(): ShipClassId {
  try {
    const raw = localStorage.getItem(CLASS_KEY);
    return raw === null ? DEFAULT_CLASS_ID : sanitizeClassId(raw);
  } catch {
    return DEFAULT_CLASS_ID;
  }
}
