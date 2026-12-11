// THE SETUP BUTTON'S WORDS (Story 13.4, T2; Eric ruling 3; setup-button.md):
// the saved callsign over the saved ship's name, and `data-class` so the saved
// ship's silhouette shows. Since Story 13.5 it is a button: a click loads the
// ship picker's lazy chunk (`picker/index.ts`) and opens it, and Confirm
// repaints the button at once. The play flow (`play/slot.ts`) disables it
// (`aria-disabled`) while queued or once a lobby's match forms; a click then
// does nothing. Confirm also tells the page (`SETUP_SAVED`).
//
// THE SAME READ AS TODAY'S HOME. The callsign goes through the home's own
// `loadSavedName` (util/savedSetup.ts). The class is the home's
// `sanitizeClassId` rule — a known class id, else today's default — applied
// WITHOUT importing it: that function lives in `@salvo/shared`'s constants,
// whose load-time checks would put the whole CONFIG in the site bundle. The
// served button already shows today's default ship (written at build from
// `DEFAULT_CLASS_ID`), and `SHIPS` lists exactly the game's class ids (a test
// holds the two lists equal), so "a saved id in SHIPS, else leave the served
// default" is that rule. No saved callsign leaves the callsign line empty
// (amendment 22 c: the button shows the ship only).

import { CLASS_KEY, loadSavedName } from '../util/savedSetup.js';
import { SHIPS, type SiteShip } from './links.js';

/** The saved ship, or undefined when none is saved or it is not a ship. */
function savedShip(): SiteShip | undefined {
  try {
    const raw = localStorage.getItem(CLASS_KEY);
    return SHIPS.find((s) => s.id === raw);
  } catch {
    return undefined;
  }
}

/** Told on the document after the picker's Confirm saved a setup: a lobby
 *  page re-joins its berth with it (epic-13 amendment 47). */
export const SETUP_SAVED = 'site:setup-saved';

/** Write the saved setup into the button, if the frame has one. */
export function paintSetupButton(): void {
  const button = document.getElementById('setup-button');
  if (button === null) return;
  const name = loadSavedName();
  const callsign = document.getElementById('setup-callsign');
  if (callsign !== null) callsign.textContent = name; // empty: the ship only (Confirm may clear it)
  const ship = savedShip();
  const shipName = document.getElementById('setup-ship');
  if (ship === undefined) return;
  button.dataset.class = ship.id;
  if (shipName !== null) shipName.textContent = ship.name;
}

function onSetupSaved(): void {
  paintSetupButton();
  document.dispatchEvent(new Event(SETUP_SAVED));
}

/** Wire the setup button: a click (unless disabled) opens the ship picker,
 *  imported on first use so no page load carries it. Returns its stop. */
export function startSetupButton(): () => void {
  const button = document.getElementById('setup-button');
  if (button === null) return () => undefined;
  const onClick = (): void => {
    if (button.getAttribute('aria-disabled') === 'true') return;
    import('./picker/index.js')
      .then((m) => m.openPicker({ onSaved: onSetupSaved, returnFocus: button }))
      .catch((err: unknown) => console.error('[site] the ship picker could not be loaded', err));
  };
  button.addEventListener('click', onClick);
  return () => button.removeEventListener('click', onClick);
}
