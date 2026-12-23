// THE LINE WHILE THE MATCH IS WAITED FOR (Eric 2026-12-22): from the moment the
// site page is gone until the game appears, the black page reads
// SYNCHRONIZING_WORDS (ui/phase.ts), and nothing else.
//
// It is the boarding screen's own top line (render/hud.ts), drawn in DOM
// because the HUD needs a map: same face, size, color and place, so the words
// stay put when the game takes over. It is an ordinary flex child of `#app`;
// the mount swaps it for the canvas in one step (`takePageWhenReady`), so the two
// never share the page.

import { CLIENT_CONFIG } from '../config.js';
import { GAME_FIRST_FACE } from '../play/mountContract.js';
import { MATCH_LINE_STYLE, MATCH_LINE_Y } from '../render/hud.js';
import { hudScale, settings } from '../settings/store.js';
import { SYNCHRONIZING_WORDS } from '../ui/phase.js';
import { setUiScaleVar } from '../ui/theme.js';
import { cssHex } from '../util/color.js';

/** The element's id. */
export const WAITING_LINE_ID = 'hc-waiting';

const FAMILY = CLIENT_CONFIG.type.monoFamily;
/** How often the face is asked for again while its stylesheet is on its way. */
const FONT_RETRY_MS = 50;

/** The boarding screen centers its words WITH the count behind them: a space
 *  and `x/y`, one digit each. That much room is kept here, empty. (The HUD
 *  leaves the spacing after its last letter out; the page counts it.) */
const COUNT_CHARS = 4;
/** Puts the page's baseline on the HUD's. */
const LINE_HEIGHT = 1.25;

function retryPause(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, FONT_RETRY_MS));
}

/** `n` HUD px, scaled as the HUD is. */
function px(n: number): string {
  return `calc(${n}px * var(--hc-ui-scale, 1))`;
}

function css(): string {
  const { fontSize, letterSpacing, fill } = MATCH_LINE_STYLE;
  return [
    'display:flex',
    'justify-content:center',
    'white-space:nowrap',
    `padding-top:${px(MATCH_LINE_Y)}`,
    `padding-right:calc(${COUNT_CHARS}ch + ${COUNT_CHARS - 1} * ${px(letterSpacing)})`,
    `font:400 ${px(fontSize)}/${LINE_HEIGHT} ${CLIENT_CONFIG.type.mono}`,
    `letter-spacing:${px(letterSpacing)}`,
    `color:${cssHex(fill)}`,
  ].join(';');
}

function fitScale(): void {
  setUiScaleVar(hudScale(settings.current, window.innerWidth, window.innerHeight));
}

/** Can the words be drawn in the face right now? (`document.fonts.check` alone
 *  also says yes for a face the page has never heard of.) */
function faceReady(): boolean {
  const known = [...document.fonts].some((f) => f.family.replace(/["']/g, '') === FAMILY);
  return known && document.fonts.check(GAME_FIRST_FACE, SYNCHRONIZING_WORDS);
}

/**
 * NEVER IN ONE FACE AND THEN ANOTHER. The site asks for the face while the
 * captain queues (site/play/loader.ts prefetchGame), so coming from there it is
 * in and the line shows at once. Where it is not (a reload), the line keeps its
 * place unseen until the face lands, for as long as the stage gives fonts
 * (`boot.fontWaitMs`); after that it shows in the system's mono and stays in it.
 */
async function showInOneFace(line: HTMLElement): Promise<void> {
  if (typeof document.fonts?.load !== 'function' || faceReady()) return;
  line.style.visibility = 'hidden';
  const giveUpAt = performance.now() + CLIENT_CONFIG.boot.fontWaitMs;
  while (line.isConnected && !faceReady() && performance.now() < giveUpAt) {
    const asked = document.fonts.load(GAME_FIRST_FACE, SYNCHRONIZING_WORDS).catch(() => undefined);
    await Promise.race([asked.then(() => (faceReady() ? undefined : retryPause())), retryPause()]);
  }
  if (!faceReady()) line.style.fontFamily = CLIENT_CONFIG.type.mono.replace(`'${FAMILY}',`, '');
  line.style.visibility = '';
}

/** Put the line on the empty page. */
export function showWaitingLine(app: HTMLElement): void {
  const line = document.createElement('div');
  line.id = WAITING_LINE_ID;
  line.style.cssText = css();
  line.textContent = SYNCHRONIZING_WORDS;
  fitScale();
  window.addEventListener('resize', fitScale);
  app.replaceChildren(line);
  void showInOneFace(line);
}

/** Take it away: the game is on, or there will be none. Idempotent. */
export function hideWaitingLine(): void {
  window.removeEventListener('resize', fitScale);
  document.getElementById(WAITING_LINE_ID)?.remove();
}
