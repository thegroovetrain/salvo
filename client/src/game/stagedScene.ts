// THE STAGED WORST-CASE SCENE's boot (Story 4.8, amendment 242; Story 7.1),
// moved out of main.ts with the rest of the boot (Story 13.5). The readability
// gate's capture subject and the NFR1 frame budget's.
//
// DEAD-STRIPPED FROM PRODUCTION: this module is reached only through a dynamic
// import inside a `(import.meta.env.DEV || __HC_PERF__)` branch of main.ts, and
// Vite substitutes `false` for both terms before Rollup runs in the shipped
// build, so the branch, this module and the whole `src/stage/*` graph behind
// it are eliminated. Verified by grepping the built assets for `STAGE_MARKER`
// (client/scripts/readabilityCapture.mjs --verify-bundle).
//
// The scene runs the REAL game — `buildGame` against a staged connection —
// because a gate that measured a mock would prove nothing about the shipped
// arbitration.

import { adoptStagedGame, bootShell, prepareStagedDocument } from './mount.js';
import { bindResize, makeCallbacks } from './frameLoop.js';
import { buildGame } from './session.js';

/**
 * Which staged POPULATION was asked for (`?profile=nfr1`), as the raw query
 * value — resolved to a profile by `sceneProfile()` inside the stage module,
 * which is where the fallback and its warning live. Absent reads `null` and
 * stages the Story 4.8 readability scene.
 */
function stagedSceneProfile(search: string): string | null {
  try {
    return new URLSearchParams(search).get('profile');
  } catch {
    return null;
  }
}

/** Boot the staged scene: no seat, no connection — it is the whole page. */
export async function startStagedScene(search: string): Promise<void> {
  const app = prepareStagedDocument();
  const { stage, audio, portal, settingsOverlay } = await bootShell();
  app.replaceChildren(stage.app.canvas);
  const { runWorstCaseScene } = await import('../stage/worstCase.js');
  runWorstCaseScene({
    profile: stagedSceneProfile(search),
    stage,
    start: (conn, map, cls) => {
      const g = buildGame(stage, conn, map, audio, cls, portal, settingsOverlay);
      adoptStagedGame(g);
      bindResize(stage, g);
      return { callbacks: makeCallbacks(g), camera: g.camera, fog: g.fog, effects: g.effects };
    },
  });
}
