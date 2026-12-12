// THE SITE SHELL (Story 13.4, T8) — structure only.
//
// Every served site page is built from its real source shell by the real
// build transform (`crawlableDocument`, what `hc-crawlable` runs), then
// parsed. Nothing here pins copy, a token value, a size or a ruled number:
// only the frame's landmarks, that the top bar is the same everywhere but for
// the lit item, the 404's indexing, and that the sitemap lists built pages
// only.

import { describe, it, expect } from 'vitest';
import { crawlableDocument } from '../seo/crawlable.js';
import { sitePages, canonicalUrl, indexedPages, type SitePage } from '../seo/site.js';
import { sitemapXml } from '../seo/robots.js';
import { siteCss, SITE_STYLE_ID } from '../site/styles.js';
import { pageAbs, pageSource } from './pageSource.js';

const OPTS = { version: '9.9.9', community: [] };
const SITE = sitePages().filter((p) => p.key !== 'game');

function build(page: SitePage): Document {
  const html = crawlableDocument(pageSource(page), pageAbs(page), OPTS);
  return new DOMParser().parseFromString(html, 'text/html');
}

const DOCS = SITE.map((page) => ({ page, doc: build(page) }));

/** The top bar's markup with the lit marker taken out. */
function unlitBar(doc: Document): string {
  const bar = doc.querySelector('header')?.cloneNode(true) as HTMLElement;
  for (const el of bar.querySelectorAll('[aria-current]')) el.removeAttribute('aria-current');
  return bar.outerHTML;
}

/** Every same-site path the page links to. */
function linkedPaths(doc: Document): string[] {
  return [...doc.querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute('href') ?? '');
}

describe('every site page sits in the one frame', () => {
  for (const { page, doc } of DOCS) {
    it(`${page.path}: one h1, a header with the Main nav, main#page, a footer with the Site nav`, () => {
      expect(doc.querySelectorAll('h1')).toHaveLength(1);
      expect(doc.querySelectorAll('body > header')).toHaveLength(1);
      expect(doc.querySelectorAll('header nav[aria-label="Main"]')).toHaveLength(1);
      expect(doc.querySelectorAll('main')).toHaveLength(1);
      expect(doc.querySelector('body > main')?.id).toBe('page');
      expect(doc.querySelector('main')?.getAttribute('data-page')).toBeTruthy();
      expect(doc.querySelectorAll('body > footer')).toHaveLength(1);
      expect(doc.querySelectorAll('footer nav[aria-label="Site"]')).toHaveLength(1);
      expect(doc.querySelector('main h1')).not.toBeNull();
    });

    it(`${page.path}: one site stylesheet in the head, at most one lit frame item, at most one lit side row`, () => {
      expect(doc.querySelectorAll(`head style#${SITE_STYLE_ID}`)).toHaveLength(1);
      expect(doc.querySelectorAll(':is(header, footer) [aria-current="page"]').length).toBeLessThanOrEqual(1);
      expect(doc.querySelectorAll('main [aria-current="page"]').length).toBeLessThanOrEqual(1);
    });
  }

  it('the top bar is the same markup on every page, but for the lit item', () => {
    const bars = new Set(DOCS.map(({ doc }) => unlitBar(doc)));
    expect(bars.size).toBe(1);
  });

  it('a lit frame item links to the page or the section it is lit on; a lit side row to the page shown', () => {
    for (const { page, doc } of DOCS) {
      const lit = doc.querySelector(':is(header, footer) [aria-current="page"]');
      if (lit !== null) expect(page.path.startsWith(lit.getAttribute('href') ?? '\0'), page.path).toBe(true);
      const row = doc.querySelector('main [aria-current="page"]');
      if (row !== null) expect(row.getAttribute('href'), page.path).toBe(page.canonicalPath ?? page.path);
    }
  });

  it('pages share a data-page exactly when they share a top-level folder (Story 13.7: one per section)', () => {
    const byName = new Map<string, Set<string>>();
    for (const { page, doc } of DOCS) {
      const name = doc.querySelector('main')?.getAttribute('data-page') ?? '';
      byName.set(name, (byName.get(name) ?? new Set()).add(page.path.split('/')[1]));
    }
    for (const [name, folders] of byName) expect(folders.size, name).toBe(1);
  });
});

describe('indexing', () => {
  it('the 404 is noindex and carries no canonical', () => {
    const { doc } = DOCS.find(({ page }) => page.key === 'notFound')!;
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute('content')).toMatch(/noindex/);
    expect(doc.querySelectorAll('link[rel="canonical"]')).toHaveLength(0);
  });

  it('every indexed page carries its own canonical', () => {
    for (const { page, doc } of DOCS.filter(({ page: p }) => p.indexed)) {
      expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href'), page.key).toBe(canonicalUrl(page));
    }
  });

  it('the sitemap lists exactly the built, indexed pages', () => {
    const xml = new DOMParser().parseFromString(sitemapXml(), 'application/xml');
    const locs = [...xml.getElementsByTagName('loc')].map((l) => l.textContent);
    expect(locs.sort()).toEqual(indexedPages().map(canonicalUrl).sort());
  });

  it('a link to a page not built yet is never in the sitemap', () => {
    const built = new Set(sitePages().map((p) => p.path));
    const unbuilt = new Set(DOCS.flatMap(({ doc }) => linkedPaths(doc)).filter((p) => !built.has(p)));
    expect(unbuilt.size).toBeGreaterThan(0);
    const sitemap = sitemapXml();
    for (const path of unbuilt) expect(sitemap, path).not.toContain(`<loc>${canonicalUrl({ ...sitePages()[0], path })}</loc>`);
  });
});

describe('the site stylesheet', () => {
  it('positions nothing absolutely (floats are held in flow)', () => {
    const css = siteCss();
    expect(css).not.toMatch(/position\s*:\s*absolute/);
    // `fixed` only as a float left at its place in the flow (no offsets): the
    // ships panel, lifted out of the scrolling topics panel's clip (spec R10).
    const fixedRules = [...css.matchAll(/[^{}]*\{([^{}]*position\s*:\s*fixed[^{}]*)\}/g)].map((m) => m[1]);
    for (const decls of fixedRules) expect(decls).not.toMatch(/(^|;)\s*(top|right|bottom|left|inset)\s*:/);
  });
});
