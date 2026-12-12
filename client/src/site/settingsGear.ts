// THE TOP BAR'S GEAR (Story 13.6; settings-window.md, `front-top-bar-settings`).
// A click opens the game's own settings window over the current page — one
// window, one component, the same one Esc opens in a match; there is no site
// settings page (Eric 2026-12-07). The window is a lazy chunk: no page load
// carries it, and it never reaches Pixi, Colyseus or the game (the site fence).
//
// On a site page there is no live match, so Abandon match's spot stays empty,
// and M is not the game's mute here. Focus returns to the gear on close.

import { analytics } from '../analytics/index.js';
import type { ConsentDeps, SettingsWindowDeps } from '../settings/window/index.js';

type WindowModule = typeof import('../settings/window/index.js');
type StoreModule = typeof import('../settings/store.js');

/** The window's chunk and the store's (a seam for tests). */
export const settingsChunk = {
  load: (): Promise<[WindowModule, StoreModule]> =>
    Promise.all([import('../settings/window/index.js'), import('../settings/store.js')]),
};

/** The analytics row's consent, read and written as the game does it
 *  (`game/mount.ts`): an unanswered player is `null`. */
export const siteConsent: ConsentDeps = {
  granted: () => {
    const state = analytics.consentState();
    return state === 'undecided' ? null : state === 'granted';
  },
  set: (granted) => {
    if (granted) analytics.grantConsent();
    else analytics.denyConsent();
  },
};

/** The deps a site page opens the window with. */
export function siteDeps(store: StoreModule['settings'], gear: HTMLElement): SettingsWindowDeps {
  return {
    store,
    inMatch: () => false,
    onAbandon: () => undefined,
    viewportWidth: () => window.innerWidth,
    consent: siteConsent,
    returnFocus: gear,
  };
}

/** Wire the gear. Returns its stop, which also closes an open window (the
 *  game load runs every stop before it empties the page). */
export function startSettingsGear(): () => void {
  const gear = document.getElementById('settings-button');
  if (gear === null) return () => undefined;
  let open: { close(): void } | null = null;
  let stopped = false;
  const onClick = (): void => {
    settingsChunk
      .load()
      .then(([w, s]) => {
        if (!stopped) open = w.openSettingsWindow(siteDeps(s.settings, gear));
      })
      .catch((err: unknown) => console.error('[site] the settings window could not be loaded', err));
  };
  gear.addEventListener('click', onClick);
  return () => {
    stopped = true;
    gear.removeEventListener('click', onClick);
    open?.close();
  };
}
