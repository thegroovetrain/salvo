// @vitest-environment node
//
// THE BUILD RUNS THE CRAWLABLE BUILDER IN PLAIN NODE (Story 13.1). The config
// loads `seo/crawlable.ts` outside any browser, so its whole import graph must
// be Node-safe: no `document`, no `window`, nothing DOM-shaped at module scope.
// This file runs in the node environment — the import below throws if anything
// in that graph touches the DOM — and builds the real source documents.
// Structure only, by string: there is no DOM here to parse with.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crawlableDocument } from '../seo/crawlable.js';
import { sitePages } from '../seo/site.js';
import { pageAbs, pageSource } from './pageSource.js';

const OPTS = { version: '9.9.9', community: [] };
/** Each served site document (every page in the site table but the game and
 *  the lobby), and whether it is an indexed page (a canonical). The frame's
 *  two navs, plus a reading page's own side list (Story 13.7). */
const DOCS = sitePages()
  .filter((p) => p.key !== 'game' && p.key !== 'lobby')
  .map((p) => ({ rel: p.path, page: p, canonical: p.indexed }));

const count = (html: string, re: RegExp): number => (html.match(re) ?? []).length;

describe('the crawlable builder in plain Node', () => {
  it('runs with no DOM at all', () => {
    expect(typeof document).toBe('undefined');
    expect(typeof window).toBe('undefined');
  });

  for (const { rel, page, canonical } of DOCS) {
    it(`${rel}: one h1, a main, its navs, a canonical only if indexed, and no added script`, () => {
      const source = pageSource(page);
      const out = crawlableDocument(source, pageAbs(page), OPTS);
      expect(count(out, /<h1\b/gi)).toBe(1);
      expect(count(out, /<main\b/gi)).toBe(1);
      expect(count(out, /<nav\b/gi)).toBeGreaterThanOrEqual(2);
      expect(count(out, /<link\b[^>]*rel="canonical"/gi)).toBe(canonical ? 1 : 0);
      expect(count(out, /<script\b/gi)).toBe(count(source, /<script\b/gi));
    });
  }

  it('play/index.html (the game document, no home since Story 13.5) passes through unchanged', () => {
    const abs = join(process.cwd(), 'play/index.html');
    const source = readFileSync(abs, 'utf8');
    expect(crawlableDocument(source, abs, OPTS)).toBe(source);
  });
});
