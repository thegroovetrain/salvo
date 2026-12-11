// THE GAME'S PAGE SEAMS (Story 13.5, R1): the Back guard and the page CSS the
// game injects for itself.

import { describe, it, expect, afterEach } from 'vitest';
import { BACK_GUARD_STATE, armBackGuard, type BackGuardEnv } from '../game/backGuard.js';
import { APP_ID, GAME_ROOT_CLASS, GAME_STYLE_ID, gameCss, injectGameCss } from '../game/gameCss.js';

type FakeHistory = BackGuardEnv & {
  pushes: Array<{ state: unknown; url: string }>;
  replaces: string[];
  pop: (ev?: Event) => Event;
  removed: boolean;
  at: string;
};

function fakeHistory(url: string): FakeHistory {
  let handler: ((ev: Event) => void) | null = null;
  const env = {
    at: url,
    pushes: [] as Array<{ state: unknown; url: string }>,
    replaces: [] as string[],
    removed: false,
    pushState: (state: unknown, to: string) => {
      env.pushes.push({ state, url: to });
      env.at = to;
    },
    replaceState: (to: string) => {
      env.replaces.push(to);
      env.at = to;
    },
    url: () => env.at,
    listen: (h: (ev: Event) => void) => {
      handler = h;
      return () => {
        env.removed = true;
        handler = null;
      };
    },
    pop: (ev: Event = new Event('popstate')) => {
      handler?.(ev);
      return ev;
    },
  };
  return env;
}

describe('armBackGuard: Back stays in the match', () => {
  const URL_NOW = '/play/someRoom';

  it('pushes one guard entry at the same address when armed', () => {
    const env = fakeHistory(URL_NOW);
    armBackGuard(URL_NOW, env);
    expect(env.pushes).toEqual([{ state: BACK_GUARD_STATE, url: URL_NOW }]);
  });

  it('every Back re-pushes the guard, so the match is never left', () => {
    const env = fakeHistory(URL_NOW);
    armBackGuard(URL_NOW, env);
    for (let presses = 1; presses <= 4; presses += 1) {
      env.pop();
      expect(env.pushes).toHaveLength(1 + presses);
    }
    expect(env.pushes.every((p) => p.url === URL_NOW)).toBe(true);
  });

  it('a Back pressed during the load (before arming) is undone: the play path is put back, then guarded', () => {
    // The site pushed `/play/<id>` and then downloaded the game; a Back in that
    // window left the bar on the site page. Re-pushing THAT would leave the
    // match running at the site's URL, and a reload would lose it.
    const env = fakeHistory('/how-to-play/');
    armBackGuard(URL_NOW, env);
    expect(env.replaces).toEqual([URL_NOW]);
    expect(env.pushes).toEqual([{ state: BACK_GUARD_STATE, url: URL_NOW }]);
  });

  it('every Back re-pushes the play path, whatever the bar shows after the pop', () => {
    const env = fakeHistory(URL_NOW);
    armBackGuard(URL_NOW, env);
    env.at = '/news/'; // Back walked past the play entry
    env.pop();
    expect(env.replaces).toEqual([URL_NOW]);
    expect(env.pushes.map((p) => p.url)).toEqual([URL_NOW, URL_NOW]);
  });

  it('at the play path already: no replace, just the guard entry', () => {
    const env = fakeHistory(URL_NOW);
    armBackGuard(URL_NOW, env);
    expect(env.replaces).toEqual([]);
  });

  it('stops the event, so no other popstate handler on the page runs', () => {
    const env = fakeHistory(URL_NOW);
    armBackGuard(URL_NOW, env);
    let stopped = false;
    const ev = new Event('popstate');
    ev.stopImmediatePropagation = () => {
      stopped = true;
    };
    env.pop(ev);
    expect(stopped).toBe(true);
  });

  it('a browser that refuses the push does not throw', () => {
    const env = fakeHistory(URL_NOW);
    env.pushState = () => {
      throw new Error('SecurityError');
    };
    expect(() => armBackGuard(URL_NOW, env)).not.toThrow();
    expect(() => env.pop()).not.toThrow();
  });

  it('returns the remover', () => {
    const env = fakeHistory(URL_NOW);
    armBackGuard(URL_NOW, env)();
    expect(env.removed).toBe(true);
  });

  it('on a real window: Back fires popstate and the guard pushes again', () => {
    const before = history.length;
    const remove = armBackGuard(location.pathname);
    try {
      expect(history.state).toEqual(BACK_GUARD_STATE);
      expect(history.length).toBe(before + 1);
      let siteHandlerRan = false;
      const siteHandler = (): void => {
        siteHandlerRan = true;
      };
      window.addEventListener('popstate', siteHandler);
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
      window.removeEventListener('popstate', siteHandler);
      expect(siteHandlerRan).toBe(false);
      expect(history.length).toBe(before + 2);
    } finally {
      remove();
    }
  });
});

describe('injectGameCss: the game owns its page CSS', () => {
  afterEach(() => {
    document.documentElement.classList.remove(GAME_ROOT_CLASS);
    document.getElementById(GAME_STYLE_ID)?.remove();
    document.body.replaceChildren();
  });

  it('every rule is scoped under the game\'s root class, so nothing applies before mount', () => {
    const rules = gameCss().split('\n');
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) {
      const selectors = rule.slice(0, rule.indexOf('{')).split(',');
      for (const sel of selectors) expect(sel.trim().startsWith(`html.${GAME_ROOT_CLASS}`), rule).toBe(true);
    }
  });

  it('into a site page emptied to a bare #app: marks the root, adds one stylesheet, reuses the element', () => {
    const app = document.createElement('div');
    app.id = APP_ID;
    document.body.replaceChildren(app);
    expect(injectGameCss()).toBe(app);
    expect(document.documentElement.classList.contains(GAME_ROOT_CLASS)).toBe(true);
    expect(document.getElementById(GAME_STYLE_ID)?.textContent).toBe(gameCss());
  });

  it('into a document with no #app: makes one', () => {
    const app = injectGameCss();
    expect(app.id).toBe(APP_ID);
    expect(app.parentElement).toBe(document.body);
  });

  it('is idempotent: one stylesheet, one #app', () => {
    const first = injectGameCss();
    expect(injectGameCss()).toBe(first);
    expect(document.querySelectorAll(`#${GAME_STYLE_ID}`)).toHaveLength(1);
    expect(document.querySelectorAll(`#${APP_ID}`)).toHaveLength(1);
  });
});
