// THE CRAWLABLE DOCUMENTS (Story 13.1, AC 17) — structural contracts only.
//
// No copy is pinned here: every expected heading or paragraph is read from the
// copy module itself, so a copy edit never breaks a test, and a prerender that
// drops, reorders or retypes a string always does.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLIENT_CONFIG } from '../config.js';
import { cssHex } from '../util/color.js';
import { escapeHtml, unescapeHtml } from '../seo/escape.js';
import { servedContent } from '../content/served.js';
import { contentPages } from '../content/manifest.js';
import { injectTheme, themeCss, themeVars } from '../ui/theme.js';
import { headTags, injectHead, readDescription, readTitle } from '../seo/head.js';
import { robotsTxt, sitemapXml } from '../seo/robots.js';
import { SITE_ORIGIN, canonicalUrl, indexedPages, pageForHtmlPath, sitePages } from '../seo/site.js';
import { crawlableDocument } from '../seo/crawlable.js';


function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

function texts(root: ParentNode, selector: string): string[] {
  return [...root.querySelectorAll(selector)].map((e) => e.textContent ?? '');
}

/** Every origin any element attribute names. */
function attributeOrigins(doc: Document): Set<string> {
  const out = new Set<string>();
  for (const el of doc.querySelectorAll('*')) {
    for (const attr of el.attributes) {
      for (const m of attr.value.match(/https?:\/\/[a-z0-9.-]+/gi) ?? []) out.add(m);
    }
  }
  return out;
}

/** Heading levels in document order. */
function headingLevels(root: ParentNode): number[] {
  return [...root.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) => Number(h.tagName.slice(1)));
}

/** Starts at h1, and never steps down more than one level at a time. */
function skipsNoLevel(levels: readonly number[]): boolean {
  return levels[0] === 1 && levels.every((l, i) => i === 0 || l <= levels[i - 1] + 1);
}

// EVERY CONTENT PAGE (Story 13.7): its `<main>` content as served, built from
// the Markdown files by the real builders. Structure only: no page list, no
// copy (the words are Eric's, in client/content/).
const PAGES = Object.fromEntries(
  sitePages()
    .filter((p) => p.key === 'content')
    .map((p) => [p.path, { html: servedContent(p.path)?.html ?? '' }]),
);

describe('the served page texts', () => {
  it('there are content pages to check', () => {
    expect(Object.keys(PAGES).length).toBeGreaterThan(0);
  });

  for (const [key, { html }] of Object.entries(PAGES)) {
    it(`${key}: one h1, and no main or header of its own (the frame holds those)`, () => {
      const doc = parse(html);
      expect(doc.querySelectorAll('h1')).toHaveLength(1);
      expect(doc.querySelectorAll('main, header, footer')).toHaveLength(0);
    });

    it(`${key}: headings never skip a level`, () => {
      expect(skipsNoLevel(headingLevels(parse(html)))).toBe(true);
    });

    // Guide screenshots are the one thing a page loads (Eric 2026-12-21, epic-13
    // amendment 63): an <img> from the site's own /site/ folder, nothing else.
    it(`${key}: carries no script and loads nothing but its own pictures`, () => {
      expect(html).not.toMatch(/<script\b/i);
      const doc = parse(html);
      expect(doc.querySelectorAll('link, style, iframe, :not(img)[src]')).toHaveLength(0);
      for (const img of doc.querySelectorAll('img')) expect(img.getAttribute('src') ?? '').toMatch(/^\/site\//);
    });

    it(`${key}: every in-page link names a heading on the page`, () => {
      const doc = parse(html);
      for (const a of doc.querySelectorAll('a[href^="#"]')) {
        expect(doc.getElementById(a.getAttribute('href')?.slice(1) ?? ''), a.getAttribute('href') ?? '').not.toBeNull();
      }
    });
  }
});

describe('escaping', () => {
  const NASTY = 'a<b>&"c\'';

  it('escapes & < > " and round-trips through a parser', () => {
    const escaped = escapeHtml(NASTY);
    expect(escaped).not.toMatch(/[<>"]/);
    expect(parse(`<p title="${escaped}">${escaped}</p>`).querySelector('p')?.textContent).toBe(NASTY);
    expect(parse(`<p title="${escaped}"></p>`).querySelector('p')?.getAttribute('title')).toBe(NASTY);
  });

  it('unescape inverts escape, so read-then-write never double-escapes', () => {
    expect(unescapeHtml(escapeHtml(NASTY))).toBe(NASTY);
    expect(escapeHtml(unescapeHtml('&amp;lt;'))).toBe('&amp;lt;');
  });

  it('a hostile title reaches the head set as text, never markup', () => {
    const html = `<html><head><title>${escapeHtml(NASTY)}</title></head><body></body></html>`;
    const doc = parse(injectHead(html, sitePages()[0]));
    expect(doc.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(NASTY);
    expect(doc.querySelectorAll('head > *:not(meta):not(link):not(title)')).toHaveLength(0);
  });
});

describe('the head set', () => {
  const fixture = (title: string, desc: string): string =>
    `<!DOCTYPE html><html><head><title>${title}</title>` +
    `<meta name="description" content="${desc}"></head><body></body></html>`;

  for (const page of indexedPages()) {
    it(`${page.key}: its own canonical and og:url, the OG + Twitter set, from the document's own words`, () => {
      const html = fixture('T', 'D');
      const out = injectHead(html, page);
      const doc = parse(out);
      const url = canonicalUrl(page);
      expect(doc.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
      expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(url);
      const meta = (sel: string): string | null | undefined => doc.querySelector(`meta[${sel}]`)?.getAttribute('content');
      expect(meta('property="og:url"')).toBe(url);
      expect(doc.querySelectorAll('title')).toHaveLength(1);
      expect(meta('property="og:title"')).toBe(readTitle(html));
      expect(meta('name="twitter:title"')).toBe(readTitle(html));
      expect(meta('property="og:description"')).toBe(readDescription(html));
      expect(meta('name="twitter:description"')).toBe(readDescription(html));
      for (const key of ['og:type', 'og:site_name']) expect(meta(`property="${key}"`)).toBeTruthy();
      expect(meta('name="twitter:card"')).toBeTruthy();
      expect(out).not.toMatch(/<script\b/i);
      const origins = new Set(out.match(/https?:\/\/[a-z0-9.-]+/gi) ?? []);
      expect([...origins]).toEqual([SITE_ORIGIN]);
    });
  }

  it('canonicals are distinct per page', () => {
    expect(new Set(indexedPages().map(canonicalUrl)).size).toBe(indexedPages().length);
  });

  it('a document without a description gets no empty description tags', () => {
    const tags = headTags(sitePages()[0], 'T', null).join('');
    expect(tags).not.toContain('description');
  });

  it('a document with no </head> is returned unchanged', () => {
    expect(injectHead('<p>x</p>', sitePages()[0])).toBe('<p>x</p>');
  });
});

describe('the page table', () => {
  it('maps each entry html, either separator, and nothing else', () => {
    for (const page of sitePages()) {
      expect(pageForHtmlPath(`/repo${page.sourceSuffix}`)).toEqual(page);
      expect(pageForHtmlPath(`C:\\repo${page.sourceSuffix.replace(/\//g, '\\')}`)).toEqual(page);
    }
    expect(pageForHtmlPath('/repo/client/leaderboard/index.html')).toBeUndefined();
    expect(pageForHtmlPath('/repo/client/src/main.ts')).toBeUndefined();
  });
});

describe('robots.txt and sitemap.xml', () => {
  it('robots allows everything and names the sitemap at the site origin', () => {
    const txt = robotsTxt();
    const sitemapLine = txt.split('\n').find((l) => l.startsWith('Sitemap:'));
    expect(sitemapLine).toBe(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`);
    expect(txt).not.toMatch(/Disallow/i);
    expect(txt.endsWith('\n')).toBe(true);
  });

  it('the sitemap parses as XML and its locs are exactly the canonicals', () => {
    const xml = new DOMParser().parseFromString(sitemapXml(), 'application/xml');
    expect(xml.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(xml.documentElement.namespaceURI).toBe('http://www.sitemaps.org/schemas/sitemap/0.9');
    const locs = [...xml.getElementsByTagName('loc')].map((l) => l.textContent);
    expect(locs.sort()).toEqual(indexedPages().map(canonicalUrl).sort());
    for (const p of sitePages().filter((pg) => !pg.indexed)) expect(locs, p.key).not.toContain(canonicalUrl(p));
    expect(xml.getElementsByTagName('lastmod')).toHaveLength(0);
  });

  it('every built content page is in the sitemap at its canonical (Story 13.7)', () => {
    const sitemap = sitemapXml();
    for (const page of contentPages()) expect(sitemap, page.path).toContain(`<loc>${SITE_ORIGIN}${page.path}</loc>`);
  });
});

describe('the theme at build time', () => {
  it('is the same list injectTheme publishes — one source', () => {
    const root = document.createElement('div');
    injectTheme(root);
    expect(themeVars().length).toBeGreaterThan(0);
    for (const [k, v] of themeVars()) {
      expect(root.style.getPropertyValue(k), k).toBe(v);
      expect(themeCss(), k).toContain(`${k}:${v}`);
    }
  });

  it('names only token colors, pins tabular digits, and carries no markup', () => {
    const css = themeCss();
    const tokens = new Set(Object.values(CLIENT_CONFIG.colors).filter((v) => typeof v === 'number').map(cssHex));
    for (const c of css.match(/#[0-9a-f]{6}\b/gi) ?? []) expect(tokens.has(c.toLowerCase()), c).toBe(true);
    expect(css).toMatch(/^:root\{/);
    expect(css).toContain('tabular-nums !important');
    expect(css).not.toMatch(/</);
  });
});

describe('the hc-crawlable plugin is wired', () => {
  const src = readFileSync(join(process.cwd(), 'vite.config.ts'), 'utf8');

  it('registers the transform and emits both files', () => {
    expect(src).toContain("name: 'hc-crawlable'");
    expect(src).toMatch(/transformIndexHtml\(html: string, ctx: \{ filename: string \}\) \{\s*return \(await load\(\)\)\.crawlableDocument\(/);
    expect(src).toContain("fileName: 'robots.txt'");
    expect(src).toContain("fileName: 'sitemap.xml'");
    expect(src).toMatch(/plugins: \[[\s\S]*crawlablePlugin\(crawlable, alias, [^)]*\)[\s\S]*\]/);
    expect(src).toContain('communityLinks(env)');
  });

  // A value import of the builder (static OR a literal `import()`, which the
  // config bundler inlines all the same) puts its whole client graph into the
  // config: dev restarts on every copy edit and serves stale markup.
  it('never imports the builder: the dev server loads it per request, the build once', () => {
    expect(src).not.toMatch(/^import (?!type )[^;]*from '\.\/src\/seo\/crawlable\.js'/m);
    expect(src).not.toMatch(/(?<!typeof )\bimport\(\s*'[^']*crawlable/);
    expect(src).toMatch(/ssrLoadModule\(MODULE\)/);
    expect(src).toMatch(/runnerImport<CrawlableModule>\(/);
  });
});

// The game document (Story 13.4: at /play/, not indexed — no canonical; the
// site documents are pinned in `siteShell.test.ts`).
describe('the game document, transformed', () => {
  const FONT_ORIGINS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];

  it('play/index.html is served as written (no home since Story 13.5): its title, noindex, no canonical, no added script or origin', () => {
    const abs = join(process.cwd(), 'play/index.html');
    const source = readFileSync(abs, 'utf8');
    const out = crawlableDocument(source, abs);
    expect(out).toBe(source);
    const doc = parse(out);
    expect(doc.querySelectorAll('title')).toHaveLength(1);
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex');
    expect(doc.querySelectorAll('link[rel="canonical"]')).toHaveLength(0);
    for (const o of attributeOrigins(doc)) expect([...FONT_ORIGINS, SITE_ORIGIN], o).toContain(o);
  });
});
