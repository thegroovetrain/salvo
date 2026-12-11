// THE `/play/<id>` PAGE (Story 13.5, R3; epic-13 amendment 38 d). This is the
// game document's whole entry, and it is thin on purpose: the game itself is
// `game/mount.ts`, which the site imports in-page when a seat arrives. A load
// of THIS document is one of two things:
//   - a reload of this tab's live match: the stored resume token's room is the
//     id in the address, so the game is mounted to resume it, with a cap on
//     the whole attempt;
//   - anything else (the bare `/play/`, another match's id, no token, a resume
//     that fails or runs past the cap): the front page, decided from the
//     address and sessionStorage alone — no network call, and no game code
//     downloaded, because the mount is a dynamic import.
// The page has no home any more.

import { CLIENT_CONFIG } from './config.js';
import { resumeOrFront, runPlayPage } from './game/resumeOrFront.js';
import { clearResumeToken, loadResumeToken } from './net/resumeToken.js';
import { PRERENDER_ID } from './seo/homeMarkup.js';

/** The front page. `replace`, so Back never lands on a dead game URL. */
function toFront(): void {
  location.replace('/');
}

async function resume(roomId: string): Promise<void> {
  const { mountGame } = await import('./game/mount.js');
  await mountGame({ kind: 'resume', roomId });
}

/**
 * THE READABILITY GATE's staged worst-case scene (Story 4.8, amendment 242),
 * and since Story 7.1 the NFR1 frame-budget subject as well: `?stage=worstcase`
 * on this page. Reachable from the DEV server or the PERF BUILD
 * (`vite build --mode perf`) only. In the shipped build both terms fold to
 * `false`, so this function has no live caller and its dynamic import — and
 * the whole `src/stage/*` graph behind it — is eliminated (see
 * game/stagedScene.ts).
 */
async function stagedScene(): Promise<boolean> {
  if (!stagedSceneRequested()) return false;
  const { startStagedScene } = await import('./game/stagedScene.js');
  await startStagedScene(location.search);
  return true;
}

/** Was the staged scene asked for? The opt-in is EXPLICIT and the gate is
 *  DOUBLE: this only ever runs inside the dev/perf branch below, so in
 *  production the query parameter is not merely ignored — the code that reads
 *  it is not shipped. */
function stagedSceneRequested(): boolean {
  try {
    return new URLSearchParams(location.search).get('stage') === 'worstcase';
  } catch {
    return false; // a hostile/absent location must never break boot
  }
}

/**
 * The build still writes the retired home's words into this document for a
 * scripting-off reader (`seo/crawlable.ts`). With scripting on they must not
 * sit, focusable, under the game's opaque `#app`, so they are taken out.
 */
function dropServedHome(): void {
  document.getElementById(PRERENDER_ID)?.remove();
}

async function main(): Promise<void> {
  dropServedHome();
  if ((import.meta.env.DEV || __HC_PERF__) && (await stagedScene())) return;
  await runPlayPage(resumeOrFront(location.pathname, loadResumeToken()), {
    resume,
    clearResume: clearResumeToken,
    toFront,
    capMs: CLIENT_CONFIG.boot.resumeCapMs,
  });
}

main().catch((err) => {
  console.error('game page boot failed', err);
  toFront();
});
