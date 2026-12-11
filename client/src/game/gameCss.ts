// THE GAME'S OWN PAGE CSS (Story 13.5, R1): the rules `play/index.html` used to
// carry inline, injected by the game at mount so they hold in BOTH documents
// the game runs in — its own page (`/play/<id>` after a reload) and a site page
// whose DOM the site has emptied to a bare `#app`.
//
// SCOPED BY A CLASS ON <html>, set here: every selector outranks a plain
// `body{…}` / `html{…}` rule a site page may still carry, and nothing applies
// before the game has mounted. The declarations name every box property the
// site's own `body` rule sets, so the game's page is the same box in both.

import { CLIENT_CONFIG } from '../config.js';
import { cssHex } from '../util/color.js';

/** The class the game puts on `<html>` for the life of the page. */
export const GAME_ROOT_CLASS = 'hc-game';
/** The id of the injected `<style>`. */
export const GAME_STYLE_ID = 'hc-game-css';
/** The element the stage mounts into. */
export const APP_ID = 'app';
/** The tab's title during a match: the game document's own `<title>`
 *  (`client/play/index.html`; gameMountFlow.test.ts holds the two together),
 *  set by the mount because the game also runs in a site page's document. */
export const GAME_DOCUMENT_TITLE = 'HULLCRACKER.IO';

/** The rules, as one stylesheet. Pure. */
export function gameCss(): string {
  const root = `html.${GAME_ROOT_CLASS}`;
  const app = `${root} #${APP_ID}`;
  const voidColor = cssHex(CLIENT_CONFIG.colors.void);
  return [
    `${root},${root} body{margin:0;padding:0;height:100%;width:100%;min-height:0}`,
    `${root},${root} body,${app}{background:${voidColor}}`,
    `${root} body{display:block;overflow:hidden}`,
    // UI is not highlightable (Eric 2026-11-24); typing fields stay selectable.
    `${root} body{-webkit-user-select:none;user-select:none}`,
    `${root} input,${root} textarea{-webkit-user-select:text;user-select:text}`,
    `${app}{position:fixed;inset:0;width:100vw;height:100vh}`,
    `${app} canvas{display:block}`,
  ].join('\n');
}

/**
 * Put the game's page CSS in force and return the element the stage mounts
 * into (made when the document has none). Idempotent.
 */
export function injectGameCss(doc: Document = document): HTMLElement {
  doc.documentElement.classList.add(GAME_ROOT_CLASS);
  if (doc.getElementById(GAME_STYLE_ID) === null) {
    const style = doc.createElement('style');
    style.id = GAME_STYLE_ID;
    style.textContent = gameCss();
    doc.head.appendChild(style);
  }
  const existing = doc.getElementById(APP_ID);
  if (existing !== null) return existing;
  const app = doc.createElement('div');
  app.id = APP_ID;
  doc.body.appendChild(app);
  return app;
}
