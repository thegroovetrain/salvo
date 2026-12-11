// THE MOUNT ENTRY (game/mount.ts; Story 13.5, R1): loading the game build does
// nothing. The site imports it the moment a seat arrives, and everything the
// game does — the stage, the page CSS, the session lock, storage — happens
// inside `mountGame`, never as a side effect of the import.

import { describe, it, expect } from 'vitest';
import { GAME_ROOT_CLASS, GAME_STYLE_ID } from '../game/gameCss.js';
import { CLIENT_CONFIG } from '../config.js';
import { MOUNT_FILE, PLAY_STORAGE } from '../play/mountContract.js';

describe('importing the game mount entry', () => {
  it('exports mountGame under the contract\'s file name, and has no side effect on the page', async () => {
    localStorage.clear();
    sessionStorage.clear();
    const bodyBefore = document.body.innerHTML;
    const headBefore = document.head.innerHTML;

    const mod = await import('../game/mount.js');

    expect(MOUNT_FILE.replace(/\.js$/, '')).toBe('mount');
    expect(typeof mod.mountGame).toBe('function');
    expect(document.querySelector('canvas')).toBeNull();
    expect(document.documentElement.classList.contains(GAME_ROOT_CLASS)).toBe(false);
    expect(document.getElementById(GAME_STYLE_ID)).toBeNull();
    expect(document.body.innerHTML).toBe(bodyBefore);
    expect(document.head.innerHTML).toBe(headBefore);
    // The settings store normalizes its own key when it loads, as it always has.
    expect(Object.keys(localStorage).filter((k) => k !== CLIENT_CONFIG.settings.storeKey)).toEqual([]);
    expect(sessionStorage.getItem(PLAY_STORAGE.returnTo)).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });
});
