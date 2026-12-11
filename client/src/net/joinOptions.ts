// THE JOIN OPTIONS, SITE-SAFE (Story 13.5, spec R7). What every door to a match
// is sent — the queue, Solo vs AI, a lobby's create and join: the protocol
// version (`pv`, the join gate), the callsign, the ship class, the Shift pick
// and the horn. The pure part of `net/connection.ts`'s `joinOptions`, moved
// here so the website (which may not reach `net/connection*`) builds the very
// same body; `connection.ts` re-uses it.
//
// The deploy is read from today's localStorage keys (`hullcracker.name`,
// `.class`, `.shift`, `.horn`), each with the game's own fail-open sanitizer:
// an unknown or missing value is today's default, never an error. The server
// re-sanitizes every field anyway.
//
// Value imports from `@salvo/shared` here are the small pure helpers only (no
// CONFIG): the site bundle check keeps the website free of the game, and a
// bundle diff (Story 13.5 record) keeps it free of CONFIG.

import { PROTOCOL_VERSION, sanitizeClassId, sanitizeHornId, sanitizeShiftId, type ShiftId } from '@salvo/shared';
import { CLASS_KEY, loadSavedName } from '../util/savedSetup.js';

/** The persisted Shift pick (Story 10.4), beside the class. */
export const SHIFT_KEY = 'hullcracker.shift';
/** The persisted foghorn variant (Story 4.5), the same family. */
export const HORN_KEY = 'hullcracker.horn';

function readKey(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * The join options for a deploy: `pv` always, `name` and `cls` when given,
 * the Shift (default SPEED BOOST), and the saved horn (always sent).
 */
export function joinOptions(name?: string, cls?: string, shift?: ShiftId): Record<string, unknown> {
  const opts: { pv: number; name?: string; cls?: string; horn?: string; shift: ShiftId } = {
    pv: PROTOCOL_VERSION,
    shift: sanitizeShiftId(shift),
  };
  if (name) opts.name = name;
  if (cls) opts.cls = cls;
  opts.horn = sanitizeHornId(readKey(HORN_KEY));
  return opts;
}

/** The join options for the deploy saved in this browser (the setup button's
 *  setup): the saved callsign ('' = the server names the captain), the saved
 *  ship (today's default when none), the saved Shift and horn. */
export function savedJoinOptions(): Record<string, unknown> {
  const name = loadSavedName();
  return joinOptions(name === '' ? undefined : name, sanitizeClassId(readKey(CLASS_KEY)), sanitizeShiftId(readKey(SHIFT_KEY)));
}
