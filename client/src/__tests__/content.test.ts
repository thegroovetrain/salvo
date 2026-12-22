// THE CONTENT PIPELINE (Story 13.7, T9) — structure only.
//
// Every page is a Markdown file under client/content/, read at build time.
// These tests run on FIXTURE files in a temp folder, never on the real pages:
// the words are Eric's and change without a test. What is pinned is the
// pipeline: front-matter checks, drafts, order, the sub-navigation from the
// `##` headers, each placeholder's structure, file:line errors, and that a
// table's numbers are the game's own (`weaponTables`).

import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { loadContent, contentPages } from '../content/manifest.js';
import { renderBody } from '../content/render.js';
import { entryTable, distanceNames, setCommunityLinks } from '../content/placeholders.js';
import { guideMarkup, postMarkup } from '../content/pages.js';
import { servedContent, frontPosts } from '../content/served.js';
import { tierTable } from '../how-to-play/weaponTables.js';

const roots: string[] = [];

/** A content tree from `{ 'guide/a.md': '…' }`. */
function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'hc-content-'));
  roots.push(root);
  for (const sub of ['guide', 'news', 'pages']) mkdirSync(join(root, sub), { recursive: true });
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}

afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

const fm = (fields: Record<string, string | number | boolean>, body = 'Text.\n'): string =>
  `---\n${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n${body}`;

const GUIDE = {
  'guide/b.md': fm({ title: 'B', order: 20 }),
  'guide/a.md': fm({ title: 'A', order: 10, index: true }),
  'guide/ships.md': fm({ title: 'S', order: 12 }),
  'guide/ships/yamato.md': fm({ title: 'Y', order: 15, ship: 'yamato' }),
};

const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');
const render = (body: string): ReturnType<typeof renderBody> => renderBody(body, { rel: 'x.md', bodyLine: 5 });

describe('the manifest', () => {
  it('orders the guide by `order`; the index page is /guide/, the rest /guide/<slug>/, ships under /guide/ships/', () => {
    const site = loadContent(tree(GUIDE));
    expect(site.guide.map((p) => p.path)).toEqual(['/guide/', '/guide/ships/', '/guide/ships/yamato/', '/guide/b/']);
  });

  it('builds no draft post, and lists posts newest first', () => {
    const site = loadContent(
      tree({
        ...GUIDE,
        'news/old.md': fm({ title: 'Old', date: '2026-01-01' }),
        'news/new.md': fm({ title: 'New', date: '2026-02-01' }),
        'news/wip.md': fm({ title: 'Wip', date: '2026-03-01', draft: true }),
      }),
    );
    expect(site.posts.map((p) => p.title)).toEqual(['New', 'Old']);
    expect(contentPages(site).some((p) => p.title === 'Wip')).toBe(false);
  });

  it('refuses, naming the file: an unknown key, a missing title, a bad date, two index pages, a reserved slug, ships without the Ships page', () => {
    const bad: Record<string, string>[] = [
      { ...GUIDE, 'guide/c.md': fm({ title: 'C', order: 30, colour: 'red' }) },
      { ...GUIDE, 'guide/c.md': fm({ order: 30 }) },
      { ...GUIDE, 'news/p.md': fm({ title: 'P', date: '11 Dec 2026' }) },
      { ...GUIDE, 'guide/c.md': fm({ title: 'C', order: 30, index: true }) },
      { ...GUIDE, 'pages/play.md': fm({ title: 'Play' }) },
      Object.fromEntries(Object.entries(GUIDE).filter(([k]) => k !== 'guide/ships.md')),
    ];
    for (const files of bad) expect(() => loadContent(tree(files))).toThrow(/client\/content\//);
  });
});

describe('the renderer', () => {
  it('builds the sub-navigation from the `##` headers, ids unique and stable', () => {
    const body = '## One\n\nx\n\n### Deep\n\ny\n\n## Two words\n\nz\n\n## One\n';
    const first = render(body);
    expect(first.toc.map((t) => t.text)).toEqual(['One', 'Two words', 'One']);
    expect(new Set(first.toc.map((t) => t.id)).size).toBe(3);
    expect(render(body).toc).toEqual(first.toc);
    const doc = parse(first.html);
    for (const t of first.toc) expect(doc.getElementById(t.id)?.tagName).toBe('H2');
  });

  it('refuses an h1 in the body and a skipped heading level, at file:line', () => {
    expect(() => render('# Title\n')).toThrow(/x\.md:5/);
    expect(() => render('text\n\n#### Deep\n')).toThrow(/x\.md:7/);
  });

  it('drops HTML comments and never passes raw HTML through', () => {
    const { html } = render('<!-- note to self -->\n\n<script>x</script>\n');
    expect(html).not.toContain('note to self');
    expect(parse(html).querySelector('script')).toBeNull();
  });

  it('an unknown placeholder, card line, ship or distance stops the build at file:line', () => {
    for (const body of ['{{nope}}\n', '::: entry noSuchLine\n:::\n', '{{ship noSuchShip}}\n', '{{link myspace}}\n', 'a {{km noSuchDistance}} b\n', 'a {{km sight\n']) {
      expect(() => render(`ok\n\n${body}`), body).toThrow(/x\.md:7/);
    }
  });

  it('{{km name}} prints a km distance, and never in hm', () => {
    for (const name of distanceNames()) {
      const text = parse(render(`a {{km ${name}}} b\n`).html).body.textContent ?? '';
      expect(text, name).toMatch(/^a \d+(\.\d+)? km b\s*$/);
      expect(text, name).not.toMatch(/hm/);
    }
  });

  it('[[KEY]] is a key cap', () => {
    expect(parse(render('Press [[Q]].\n').html).querySelector('kbd')?.textContent).toBe('Q');
  });

  it('::: entry draws a named entry with the line’s own tier table, numbers equal to the game’s', () => {
    const doc = parse(render('## S\n\n::: entry lightTorpedo\nWords.\n:::\n').html);
    const entry = doc.querySelector('article.entry');
    expect(entry?.querySelector('h3.entry-name svg')).not.toBeNull();
    expect(entry?.querySelector('.entry-text p')?.textContent).toBe('Words.');
    const game = tierTable('lightTorpedo');
    const rows = [...(entry?.querySelectorAll('.tier-table tbody tr') ?? [])];
    expect(rows).toHaveLength(game.rows.length);
    expect([...(entry?.querySelectorAll('.tier-table thead th') ?? [])].slice(1).map((h) => h.textContent)).toEqual(game.columns);
    // A row the game prints in seconds reads the same numbers here (the unit moves to the label).
    const reload = game.rows.findIndex((r) => r.values.every((v) => / s$/.test(v)));
    expect([...rows[reload].querySelectorAll('td')].map((c) => `${c.textContent} s`)).toEqual(game.rows[reload].values);
  });

  it('an entry nests one level under the heading it sits in, inside an upgrades box too', () => {
    const doc = parse(render('## S\n\n:::: upgrades More\n::: entry lightTorpedo\n:::\n::::\n').html);
    expect(doc.querySelector('section.upgrades > h3.upgrades-h')?.textContent).toBe('More');
    expect(doc.querySelector('section.upgrades h4.entry-name')).not.toBeNull();
  });

  it('{{ship id}} draws the hull, the shape and the stat table', () => {
    const doc = parse(render('{{ship yamato}}\n').html);
    expect(doc.querySelector('.ship-block .ship-hull svg')).not.toBeNull();
    expect(doc.querySelector('.ship-block .ship-stats svg')).not.toBeNull();
    expect(doc.querySelector('.ship-block .ship-stats table')).not.toBeNull();
  });

  it('{{link service}} draws the build’s community link, and nothing when the build has none', () => {
    const href = 'https://discord.gg/abc';
    setCommunityLinks([{ service: 'discord', name: 'Discord', href }]);
    try {
      const doc = parse(render('{{link discord}}\n\n{{link reddit}}\n').html);
      expect([...doc.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([href]);
    } finally {
      setCommunityLinks([]);
    }
    expect(parse(render('{{link discord}}\n').html).querySelectorAll('a')).toHaveLength(0);
  });

  it('a tabled line has an entry table', () => {
    expect(entryTable('lightTorpedo')).not.toBeNull();
  });
});

describe('the pages', () => {
  const site = loadContent(
    tree({
      ...GUIDE,
      'guide/b.md': fm({ title: 'B', order: 20 }, 'Lead.\n\n## First\n\nx\n\n## Second\n\ny\n'),
      'news/one.md': fm({ title: 'One', date: '2026-01-01', version: '0.1.0' }, 'Hello there. More.\n'),
      'news/two.md': fm({ title: 'Two', date: '2026-02-01' }),
    }),
  );

  it('a guide page: the side menu lists every guide page but the (folded) ships, the open one lit with its sub-rows, then the content and the ad column', () => {
    const page = site.guide.find((p) => p.slug === 'b')!;
    const doc = parse(guideMarkup(page, site).html);
    const rows = [...doc.querySelectorAll('nav.guide-side a.side-row:not(.side-sub)')].map((a) => a.getAttribute('href'));
    expect(rows).toEqual(expect.arrayContaining(site.guide.filter((p) => p.ship === undefined).map((p) => p.path)));
    expect(doc.querySelector('nav.guide-side [aria-current="page"]')?.getAttribute('href')).toBe(page.path);
    expect([...doc.querySelectorAll('a.side-sub')].map((a) => a.getAttribute('href'))).toEqual(['#first', '#second']);
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
    expect(doc.querySelector('.guide > aside.ad-gutter')).not.toBeNull();
  });

  it('the ships show in the side menu only under an open Ships page or ship, and their crumb links the Ships page', () => {
    const kids = (path: string): string[] => {
      const page = site.guide.find((p) => p.path === path)!;
      return [...parse(guideMarkup(page, site).html).querySelectorAll('nav.guide-side a.side-kid')].map((a) => a.getAttribute('href') ?? '');
    };
    const ships = site.guide.filter((p) => p.ship !== undefined).map((p) => p.path);
    expect(kids('/guide/')).toEqual([]);
    expect(kids('/guide/b/')).toEqual([]);
    expect(kids('/guide/ships/')).toEqual(ships);
    expect(kids(ships[0])).toEqual(ships);
    const crumb = parse(guideMarkup(site.guide.find((p) => p.path === ships[0])!, site).html).querySelectorAll('.crumb a');
    expect([...crumb].map((a) => a.getAttribute('href'))).toEqual(['/guide/', '/guide/ships/']);
  });

  it('the Ships page has one button per ship page, in menu order, linking it', () => {
    const page = site.guide.find((p) => p.path === '/guide/ships/')!;
    const rows = [...parse(guideMarkup(page, site).html).querySelectorAll('.ship-list a')];
    const ships = site.guide.filter((p) => p.ship !== undefined);
    expect(rows.map((a) => [a.getAttribute('href'), a.textContent])).toEqual(ships.map((p) => [p.path, p.menu]));
    expect(rows.every((a) => a.querySelector('svg') !== null)).toBe(true);
  });

  it('a post: the list of every post, the open one lit; description from the first sentence when none is given', () => {
    const post = site.posts.find((p) => p.slug === 'one')!;
    const out = postMarkup(post, site);
    const doc = parse(out.html);
    expect(doc.querySelectorAll('nav.news-list a.news-item')).toHaveLength(site.posts.length);
    expect(doc.querySelector('nav.news-list [aria-current="page"]')?.getAttribute('href')).toBe(post.path);
    expect(out.description).toBe('Hello there.');
  });

  it('/news/ serves the newest post; the Front lists the newest posts', () => {
    expect(servedContent('/news/', site)?.title).toBe('Two');
    expect(frontPosts(site).map((p) => p.title)).toEqual(['Two', 'One']);
  });

  it('a path with no page serves nothing', () => {
    expect(servedContent('/guide/nope/', site)).toBeUndefined();
  });
});
