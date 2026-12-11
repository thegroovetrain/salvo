// THE SETUP BUTTON'S WORDS (Story 13.4, T2; Eric ruling 3; setup-button.md):
// the saved callsign over the saved ship's name, and `data-class` so the saved
// ship's silhouette shows. Since Story 13.5 it is a button: the ship picker's
// lazy chunk handles its click, and the play flow (`play/slot.ts`) disables it
// while queued or in a lobby. Nothing here handles a click.
//
// THE SAME READ AS TODAY'S HOME. The callsign goes through the home's own
// `loadSavedName` (util/savedSetup.ts). The class is the home's
// `sanitizeClassId` rule — a known class id, else today's default — applied
// WITHOUT importing it: that function lives in `@salvo/shared`'s constants,
// whose load-time checks would put the whole CONFIG in the site bundle. The
// served button already shows today's default ship (written at build from
// `DEFAULT_CLASS_ID`), and `SHIPS` lists exactly the game's class ids (a test
// holds the two lists equal), so "a saved id in SHIPS, else leave the served
// default" is that rule. No saved callsign keeps the served placeholder.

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

/** Write the saved setup into the button, if the frame has one. */
export function paintSetupButton(): void {
  const button = document.getElementById('setup-button');
  if (button === null) return;
  const name = loadSavedName();
  const callsign = document.getElementById('setup-callsign');
  if (callsign !== null && name !== '') callsign.textContent = name;
  const ship = savedShip();
  const shipName = document.getElementById('setup-ship');
  if (ship === undefined) return;
  button.dataset.class = ship.id;
  if (shipName !== null) shipName.textContent = ship.name;
}
