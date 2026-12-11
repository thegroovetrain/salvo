// BACK STAYS IN THE MATCH (Story 13.5, R1; epic-13 amendment 38 d). The game
// lives at `/play/<id>`, an address the captain did not navigate to — the site
// pushed it on the seat — so the browser's Back would walk out of a live match
// to the page behind it. The only sanctioned ways out are RETURN TO PORT and
// ABANDON MATCH (amendment 19).
//
// The guard pushes one extra history entry at the same URL; Back pops it, the
// `popstate` lands here, and the entry is pushed again. It listens in the
// CAPTURE phase and stops the event, so a site page's own `popstate` handler
// (the page swap), if one is still attached, never runs under a mounted game.

/** The marker on the guard's history entries. */
export const BACK_GUARD_STATE = Object.freeze({ hcGame: 'guard' });

/** What the guard touches, injected so tests can stand in for the browser. */
export interface BackGuardEnv {
  pushState(state: unknown, url: string): void;
  url(): string;
  listen(handler: (ev: Event) => void): () => void;
}

const browserEnv: BackGuardEnv = {
  pushState: (state, url) => history.pushState(state, '', url),
  url: () => `${location.pathname}${location.search}${location.hash}`,
  listen: (handler) => {
    window.addEventListener('popstate', handler, { capture: true });
    return () => window.removeEventListener('popstate', handler, { capture: true });
  },
};

/**
 * Arm the guard. Returns its remover; no way out calls it, since every way
 * out is a full navigation. Never throws: a browser that refuses the push
 * simply has no guard.
 */
export function armBackGuard(env: BackGuardEnv = browserEnv): () => void {
  const push = (): void => {
    try {
      env.pushState(BACK_GUARD_STATE, env.url());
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
