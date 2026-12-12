// THE CONTENT MANIFEST (Story 13.7, AC 1; Eric 2026-12-11, epic-13 amendment
// 51: "All page content should probably work this way."). Every reading page
// of the website is one Markdown file under `client/content/`:
//
//   guide/<slug>.md         → /guide/<slug>/   (the one with `index: true` → /guide/)
//   guide/ships.md          → /guide/ships/ (the Ships page, parent of the ships)
//   guide/ships/<slug>.md   → /guide/ships/<slug>/
//   news/<slug>.md          → /news/<slug>/    (`draft: true` → not built at all)
//   pages/<slug>.md         → /<slug>/         (About, Contact, Privacy, Terms)
//
// This module only LISTS them: it reads each file's front matter and validates
// it, so a wrong key or a missing title stops the build naming the file. It
// never renders Markdown (that is `render.ts`, which needs the game's own
// functions), so the build's config can afford to import it: the site table
// (`seo/site.ts`), the sitemap and the ad head's allowlist all derive from it.
//
// Node only, build time only: it reads the disk. Nothing in the browser bundle
// may import it (the ESLint site fence and `hc-site-bundle-check`).

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import frontMatter from 'front-matter';

/** `client/content/`, wherever this module is loaded from. */
export const CONTENT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../content');

/** What every content file carries: where it is, and its Markdown body. */
interface ContentFile {
  /** Path under `client/content/`, `/`-separated (`guide/weapons.md`). */
  rel: string;
  /** The URL slug: the file name without `.md`. */
  slug: string;
  /** The served path, trailing slash (`/guide/weapons/`). */
  path: string;
  title: string;
  /** Optional meta description; else the page's first sentence (`render.ts`). */
  description?: string;
  /** The Markdown after the front matter. */
  body: string;
  /** The file line the body's first line is on (1-based). */
  bodyLine: number;
}

export interface GuidePage extends ContentFile {
  kind: 'guide';
  /** The menu label (front matter `menu`, else the title). */
  menu: string;
  order: number;
  /** A ship page (under `guide/ships/`): its class id, checked at render. */
  ship?: string;
}

export interface NewsPost extends ContentFile {
  kind: 'post';
  /** ISO date, `YYYY-MM-DD`. */
  date: string;
  version?: string;
}

export interface PlainPage extends ContentFile {
  kind: 'plain';
  /** The "Last updated …" line's words, when the page has one. */
  updated?: string;
}

export type ContentPage = GuidePage | NewsPost | PlainPage;

export interface ContentSite {
  /** Every guide page in menu order (ships among them, by `order`). */
  guide: GuidePage[];
  /** Published posts, newest first (drafts are not listed at all). */
  posts: NewsPost[];
  plain: PlainPage[];
}

/** The served directories a plain page's slug may not take (they are the
 *  site's own pages and folders). */
const RESERVED_SLUGS = new Set(['guide', 'news', 'play', 'game', 'lobby', 'src', 'public', 'content', 'scripts', 'dist', 'site', 'assets']);

const KEYS: Readonly<Record<ContentPage['kind'] | 'ship', readonly string[]>> = {
  guide: ['title', 'menu', 'order', 'description', 'index'],
  ship: ['title', 'menu', 'order', 'description', 'ship'],
  post: ['title', 'date', 'version', 'draft', 'description'],
  plain: ['title', 'updated', 'description'],
};

type Attrs = Record<string, unknown>;

/** A build-stopping error naming the content file. */
function fail(rel: string, message: string): never {
  throw new Error(`client/content/${rel}: ${message}`);
}

function str(rel: string, attrs: Attrs, key: string, required: boolean): string | undefined {
  const v = attrs[key];
  if (v === undefined) return required ? fail(rel, `front matter needs "${key}"`) : undefined;
  if (typeof v === 'string' && v.trim() !== '') return v.trim();
  if (typeof v === 'number') return String(v);
  return fail(rel, `front matter "${key}" must be text`);
}

function num(rel: string, attrs: Attrs, key: string): number {
  const v = attrs[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) return fail(rel, `front matter needs "${key}" as a number`);
  return v;
}

function flag(rel: string, attrs: Attrs, key: string): boolean {
  const v = attrs[key];
  if (v === undefined) return false;
  if (typeof v !== 'boolean') return fail(rel, `front matter "${key}" must be true or false`);
  return v;
}

/** A date as `YYYY-MM-DD` (YAML may hand back a Date). */
function isoDate(rel: string, attrs: Attrs): string {
  const v = attrs.date;
  const text = v instanceof Date && !Number.isNaN(v.getTime()) ? v.toISOString().slice(0, 10) : v;
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return fail(rel, 'front matter needs "date" as YYYY-MM-DD');
  return text;
}

function checkKeys(rel: string, attrs: Attrs, allowed: readonly string[]): void {
  for (const k of Object.keys(attrs)) if (!allowed.includes(k)) fail(rel, `unknown front matter key "${k}" (allowed: ${allowed.join(', ')})`);
}

/** The Markdown files directly in `dir` (sorted, for a stable build). */
function markdownIn(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((f) => f.endsWith('.md') && statSync(join(dir, f)).isFile())
      .sort();
  } catch {
    return [];
  }
}

/** A slug a URL can carry as is. */
function checkSlug(rel: string, slug: string): void {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) fail(rel, 'the file name must be lowercase words joined by "-" (it is the URL)');
}

/** Read one file: its validated front matter and its body. */
function readFile(root: string, file: string): { rel: string; slug: string; attrs: Attrs; body: string; bodyLine: number } {
  const rel = relative(root, file).split('\\').join('/');
  const slug = basename(file, '.md');
  checkSlug(rel, slug);
  let parsed: { attributes: unknown; body: string; bodyBegin: number };
  try {
    parsed = frontMatter(readFileSync(file, 'utf-8'));
  } catch (e) {
    return fail(rel, `front matter does not parse (${(e as Error).message})`);
  }
  const attrs = parsed.attributes;
  if (attrs === null || typeof attrs !== 'object' || Array.isArray(attrs)) return fail(rel, 'needs front matter (--- title: … ---)');
  return { rel, slug, attrs: attrs as Attrs, body: parsed.body, bodyLine: parsed.bodyBegin };
}

function common(rel: string, slug: string, path: string, attrs: Attrs, body: string, bodyLine: number): ContentFile {
  return { rel, slug, path, title: str(rel, attrs, 'title', true) as string, description: str(rel, attrs, 'description', false), body, bodyLine };
}

function guidePage(root: string, file: string, isShip: boolean): GuidePage {
  const { rel, slug, attrs, body, bodyLine } = readFile(root, file);
  checkKeys(rel, attrs, KEYS[isShip ? 'ship' : 'guide']);
  const home = !isShip && flag(rel, attrs, 'index');
  const path = home ? '/guide/' : isShip ? `/guide/ships/${slug}/` : `/guide/${slug}/`;
  const base = common(rel, slug, path, attrs, body, bodyLine);
  const ship = isShip ? str(rel, attrs, 'ship', true) : undefined;
  return { ...base, kind: 'guide', menu: str(rel, attrs, 'menu', false) ?? base.title, order: num(rel, attrs, 'order'), ship };
}

/** One post, or null for a draft (a draft is not built, listed or mapped). */
function newsPost(root: string, file: string): NewsPost | null {
  const { rel, slug, attrs, body, bodyLine } = readFile(root, file);
  checkKeys(rel, attrs, KEYS.post);
  if (flag(rel, attrs, 'draft')) return null;
  const base = common(rel, slug, `/news/${slug}/`, attrs, body, bodyLine);
  return { ...base, kind: 'post', date: isoDate(rel, attrs), version: str(rel, attrs, 'version', false) };
}

function plainPage(root: string, file: string): PlainPage {
  const { rel, slug, attrs, body, bodyLine } = readFile(root, file);
  checkKeys(rel, attrs, KEYS.plain);
  if (RESERVED_SLUGS.has(slug)) fail(rel, `"${slug}" is one of the site's own folders; pick another file name`);
  return { ...common(rel, slug, `/${slug}/`, attrs, body, bodyLine), kind: 'plain', updated: str(rel, attrs, 'updated', false) };
}

/** The guide in menu order; exactly one page is the guide's home. */
function loadGuide(root: string): GuidePage[] {
  const dir = join(root, 'guide');
  const pages = [
    ...markdownIn(dir).map((f) => guidePage(root, join(dir, f), false)),
    ...markdownIn(join(dir, 'ships')).map((f) => guidePage(root, join(dir, 'ships', f), true)),
  ];
  const homes = pages.filter((p) => p.path === '/guide/');
  if (pages.length > 0 && homes.length !== 1) throw new Error('client/content/guide: exactly one guide page needs "index: true" (it is served at /guide/)');
  if (pages.some((p) => p.ship !== undefined) && !pages.some((p) => p.path === SHIPS_PATH)) {
    throw new Error('client/content/guide: ship pages need the Ships page, client/content/guide/ships.md (it is served at /guide/ships/)');
  }
  return pages.sort((a, b) => a.order - b.order || a.rel.localeCompare(b.rel));
}

/** Every content page, validated. Reads the disk on every call (a dev server
 *  sees an edit at once; a build reads it a handful of times). */
export function loadContent(root: string = CONTENT_ROOT): ContentSite {
  const posts = markdownIn(join(root, 'news'))
    .map((f) => newsPost(root, join(root, 'news', f)))
    .filter((p): p is NewsPost => p !== null)
    .sort((a, b) => b.date.localeCompare(a.date) || b.slug.localeCompare(a.slug));
  const plain = markdownIn(join(root, 'pages')).map((f) => plainPage(root, join(root, 'pages', f)));
  return { guide: loadGuide(root), posts, plain };
}

/** Every built content page, in one list. */
export function contentPages(site: ContentSite = loadContent()): ContentPage[] {
  return [...site.guide, ...site.posts, ...site.plain];
}

/** Whether a guide page is a ship page. */
export function isShipPage(page: GuidePage): boolean {
  return page.ship !== undefined;
}

/** The Ships page's path: the parent of every ship page (Eric 2026-12-11). */
export const SHIPS_PATH = '/guide/ships/';

/** Whether a guide page is the Ships page. */
export function isShipsPage(page: GuidePage): boolean {
  return page.path === SHIPS_PATH;
}
