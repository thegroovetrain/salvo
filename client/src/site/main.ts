// THE WEBSITE'S ONE MODULE (Story 13.4, spec R3): every site page — Front,
// How to Play, Privacy, the 404 page — loads this and nothing else.
//
// The page itself is in the served HTML (one version of every page,
// amendment 3): the top bar, `<main id="page" data-page="…">` and the footer
// are written at build time (`site/document.ts`), styled by the one served
// `<style>`, and work with scripting off (links are links, the menu panel and
// its Guide levels open on hover and keyboard focus in CSS). This module only
// ADDS behavior:
//   1. the dev key (`#key=…`) is taken off the URL before anything else runs;
//   2. analytics boots exactly as the game boots it (consent defaults + the
//      GA4 tag, inert without a measurement id), and the page shown is counted
//      (one `page_view`; each swap counts its own — Eric 2026-12-10);
//   3. the frame: the menu, Front's bar turning solid on scroll, the server
//      tooltip, the setup button (its ship picker is a lazy chunk), the gear
//      (the settings window is a lazy chunk, Story 13.6);
//   4. the page swap, and the running page's own behavior (`starters.ts`);
//   5. the play flow (Story 13.5, `play/flow.ts`): PLAY's dialog, the queue
//      across pages, the lobby page's berth, and the game loaded on a seat —
//      which first lets go of everything this module started. The Play
//      dialog, the lobby page and the ship picker are lazy chunks: a page
//      load carries only the bar (orchestrator ruling 3, Story 13.5).
//
// BROWSER BUNDLE RULES: nothing here (or anything it imports) may reach Pixi,
// Colyseus or the game (ESLint block + the `hc-site-bundle-check` build plugin),
// nor `site/frame.ts`, `site/hullArt.ts`, `site/document.ts` or `site/styles.ts`
// — those are the build-time page builders and pull `@salvo/shared` values.
// `site/links.ts` and `site/copy.ts` are plain data and safe here.

import { analytics } from '../analytics/index.js';
import { adoptDevKey } from '../net/devKey.js';
import { codeFromPath } from '../net/lobbyApi.js';
import { menuEls, startBarScroll, startMenu } from './menu.js';
import { startFront, startLiveCount } from './live.js';
import { serverTipEls, startServerTip } from './serverTip.js';
import { paintSetupButton, startSetupButton } from './setup.js';
import { startSettingsGear } from './settingsGear.js';
import { startPlayFlow, type PlayFlow } from './play/flow.js';
import { runPage, stopPage, type StopPage, type Starters } from './starters.js';
import { startSwap, type Swapper } from './swap.js';

/** The play flow, once the bar is wired (the lobby page's starter needs it). */
let play: PlayFlow | null = null;

type LobbyPageModule = typeof import('./lobby/page.js');

/** The lobby page's chunk (a seam for tests). */
export const lobbyChunk = { load: (): Promise<LobbyPageModule> => import('./lobby/page.js') };

/** The lobby page's starter: its chunk is imported here, then started (a
 *  page left before the chunk arrives is never started). A chunk that cannot
 *  load is handed off like a dead invite: the front page's dialog on Private
 *  lobby with today's unreachable words. */
function startLobby(main: HTMLElement): StopPage {
  const flow = play;
  if (flow === null) return () => undefined;
  let stop: StopPage | null = null;
  let left = false;
  lobbyChunk
    .load()
    .then((m) => {
      if (!left) stop = m.startLobbyPage(main, flow);
    })
    .catch((err: unknown) => {
      console.error('[site] the lobby page could not be loaded', err);
      if (!left) flow.lobbyPageFailed(codeFromPath(location.pathname));
    });
  return () => {
    left = true;
    stop?.();
  };
}

/** Each page's own behavior, by `data-page`. Pages with none are absent. */
export const STARTERS: Starters = {
  front: (main) => startFront(main),
  lobby: startLobby,
};

/** The swap region: the one element whose content changes per page. */
export function pageRegion(): HTMLElement | null {
  return document.getElementById('page');
}

/** The current page's name (`front`, `guide`, `news`, `privacy`, `404`, …: a content page's top-level folder). */
export function currentPage(): string {
  return pageRegion()?.dataset.page ?? '';
}

/** Run every stop, each in its own try: one that throws never keeps the rest
 *  from running (the game must get a site that let go of everything). */
export function runStops(stops: readonly (() => void)[]): void {
  for (const stop of stops) {
    try {
      stop();
    } catch (err) {
      console.error('[site] a stop threw', err);
    }
  }
}

/** Go to a site page through the swap (a real navigation when it can't). */
function navigateWith(swap: Swapper): (path: string, replace: boolean) => void {
  return (path, replace) => void swap.go(new URL(path, location.href), !replace);
}

function boot(): void {
  adoptDevKey();
  analytics.boot();
  const stops: (() => void)[] = [];
  const menu = menuEls();
  if (menu !== null) stops.push(startMenu(menu));
  const bar = document.querySelector<HTMLElement>('.site-bar');
  if (bar !== null) {
    stops.push(startBarScroll(bar), startLiveCount(bar));
  }
  const tip = serverTipEls();
  if (tip !== null) stops.push(startServerTip(tip));
  paintSetupButton();
  stops.push(startSetupButton(), startSettingsGear());
  const swap = startSwap({ starters: STARTERS });
  stops.push(() => swap.destroy(), stopPage);
  play = startPlayFlow({ navigate: navigateWith(swap), teardown: () => runStops(stops) });
  runPage(pageRegion(), STARTERS);
  analytics.pageView();
}

boot();
