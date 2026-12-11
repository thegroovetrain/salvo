// BACK STAYS IN THE MATCH (Story 13.5, R1; epic-13 amendment 38 d). The game
// lives at `/play/<id>`, an address the captain did not navigate to — the site
// pushed it on the seat — so the browser's Back would walk out of a live match
// to the page behind it. The only sanctioned ways out are RETURN TO PORT and
// ABANDON MATCH (amendment 19).
//
// The guard pushes one extra history entry at THE PLAY PATH; Back pops it, the
// `popstate` lands here, and the entry is pushed again. The play path is given,
// never read off the bar: the site pushes `/play/<id>` and THEN downloads the
// game, so a Back pressed in that window leaves the bar on the site page, and a
// guard that re-pushed "whatever is there" would keep the match running at the
// site's URL — where a reload loses it. So the guard first puts the play path
// back (replace), then pushes its entry, and it is armed at the very start of
// the mount (game/mount.ts). It listens in the
// CAPTURE phase and stops the event, so a site page's own `popstate` handler
// (the page swap), if one is still attached, never runs under a mounted game.

/** The marker on the guard's history entries. */
export const BACK_GUARD_STATE = Object.freeze({ hcGame: 'guard' });

/** What the guard touches, injected so tests can stand in for the browser. */
export interface BackGuardEnv {
  pushState(state: unknown, url: string): void;
  replaceState(url: string): void;
  url(): string;
  listen(handler: (ev: Event) => void): () => void;
}

const browserEnv: BackGuardEnv = {
  pushState: (state, url) => history.pushState(state, '', url),
  replaceState: (url) => history.replaceState(history.state, '', url),
  url: () => `${location.pathname}${location.search}${location.hash}`,
  listen: (handler) => {
    window.addEventListener('popstate', handler, { capture: true });
    return () => window.removeEventListener('popstate', handler, { capture: true });
  },
};

/**
 * Arm the guard for the match at `playPath` (`/play/<roomId>`). Returns its
 * remover; no way out calls it, since every way out is a full navigation.
 * Never throws: a browser that refuses the push simply has no guard.
 */
export function armBackGuard(playPath: string, env: BackGuardEnv = browserEnv): () => void {
  const push = (): void => {
    try {
      if (env.url() !== playPath) env.replaceState(playPath);
      env.pushState(BACK_GUARD_STATE, playPath);
    } catch {
      /* a refused push (rate limit, sandbox) must not break the match */
    }
  };
  push();
  return env.listen((ev) => {
    ev.stopImmediatePropagation();
    push();
  });
}
