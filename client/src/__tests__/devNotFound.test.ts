// THE LOCAL SERVERS' 404 (Story 13.4, R7): which request paths `vite` and
// `vite preview` answer with status 404 and the 404 page. Behavior only.

import { describe, it, expect } from 'vitest';
import { isUnknownPage } from '../seo/devNotFound.js';

// A served tree like the client root / the built dist.
const FILES = new Set(['/index.html', '/404.html', '/privacy/index.html', '/guide/index.html', '/guide/weapons/index.html', '/play/index.html', '/site/hero.webp']);
const isFile = (p: string): boolean => FILES.has(p);

describe('the local 404', () => {
  it('answers an unknown page path with the 404 page', () => {
    for (const url of ['/leaderboard', '/leaderboard/', '/guide/nope/', '/privacy/extra', '/nope.html', '/scripts', '/leaderboard?x=1', '/%']) {
      expect(isUnknownPage(url, isFile), url).toBe(true);
    }
  });

  it('leaves every served page, file, Vite internal, game path and asset to the server', () => {
    for (const url of [
      '/',
      '/index.html',
      '/privacy/',
      '/privacy/index.html',
      '/guide/?utm_source=x',
      '/guide/weapons/',
      '/404.html',
      '/site/hero.webp',
      '/src/site/main.ts',
      '/@vite/client',
      '/@fs/x/y.ts',
      '/node_modules/.vite/deps/x.js',
      '/play/',
      '/play',
      '/game/abc1234/assets/x.js',
      '/nope.png',
    ]) {
      expect(isUnknownPage(url, isFile), url).toBe(false);
    }
  });
});
