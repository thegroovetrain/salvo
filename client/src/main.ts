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
import { loadLastReturnTo } from './game/matchContext.js';
import { importMount, ownMountPath, resumeOrFront, runPlayPage, type MountModule } from './game/resumeOrFront.js';
import { clearResumeToken, loadResumeMount, loadResumeToken } from './net/resumeToken.js';

/** Off a dead game URL: the tab's last way out (the remembered page it went
 *  to), else the front page. `replace`, so Back never lands here again. */
function toFront(): void {
  location.replace(loadLastReturnTo());
}

async function resume(roomId: string, signal: AbortSignal): Promise<void> {
  // The build the match was mounted from (the seat may have chosen the
  // previous one by protocol), else this page's own.
  const { mountGame } = await importMount(loadResumeMount(), ownMountPath(), {
    bundled: () => import('./game/mount.js'),
    foreign: (path) => import(/* @vite-ignore */ path) as Promise<MountModule>,
  });
  if (signal.aborted) return; // the cap ran out during the download
  try {
    await mountGame({ kind: 'resume', roomId, signal });
  } catch (err) {
    console.warn('[game] the match could not be resumed', err); // the page only leaves
    throw err;
  }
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

async function main(): Promise<void> {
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
