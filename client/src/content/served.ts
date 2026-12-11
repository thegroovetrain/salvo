// WHICH CONTENT PAGE A SERVED PATH IS (Story 13.7): the markup for a content
// page's `<main>`, what it lights in the frame, and its head words. Build time
// only; `site/document.ts` calls it for every `content` entry.

import { NEWS_PATH } from '../seo/site.js';
import type { UpdatePost } from '../site/pages.js';
import { FOOTER, type FooterKey } from '../site/links.js';
import type { Lit } from '../site/frame.js';
import { loadContent, type ContentPage, type ContentSite, type NewsPost } from './manifest.js';
import { guideMarkup, plainMarkup, postFirstLine, postMarkup, type ContentMarkup } from './pages.js';

/** How many posts Front lists (the 1.1 spec's agent default, amendment 25 (c)). */
const FRONT_POST_COUNT = 3;

export interface ServedContent extends ContentMarkup {
  /** `data-page` on `<main>`. */
  page: string;
  lit: Lit;
}

function isFooterKey(slug: string): slug is FooterKey {
  return Object.hasOwn(FOOTER, slug);
}

function served(page: ContentPage, site: ContentSite): ServedContent {
  switch (page.kind) {
    case 'guide':
      return { ...guideMarkup(page, site), page: 'guide', lit: { menu: 'guide' } };
    case 'post':
      return { ...postMarkup(page, site), page: 'news', lit: { menu: 'news' } };
    case 'plain':
      return { ...plainMarkup(page), page: page.slug, lit: isFooterKey(page.slug) ? { footer: page.slug } : {} };
  }
}

/** The content page served at `path` (`/news/` is the newest post), or
 *  undefined when no content file makes it. */
export function servedContent(path: string, site: ContentSite = loadContent()): ServedContent | undefined {
  const all: ContentPage[] = [...site.guide, ...site.posts, ...site.plain];
  const page = path === NEWS_PATH ? site.posts[0] : all.find((p) => p.path === path);
  return page === undefined ? undefined : served(page, site);
}

function updatePost(post: NewsPost): UpdatePost {
  return { date: post.date, version: post.version, title: post.title, firstLine: postFirstLine(post), href: post.path };
}

/** Front's latest updates: the newest published posts (none: the section is
 *  left out, amendment 26 (b)). */
export function frontPosts(site: ContentSite = loadContent()): UpdatePost[] {
  return site.posts.slice(0, FRONT_POST_COUNT).map(updatePost);
}
