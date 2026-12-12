// A site page's source HTML and its absolute path, as the build reads it: the
// hand-written file for the front, 404 and lobby, the generated shell
// (`content/shells.ts`) for a content page, which may not be on disk when the
// tests run (Story 13.7).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { shellHtml } from '../content/shells.js';
import { sitePages, type SitePage } from '../seo/site.js';

/** The page's absolute source path (under `process.cwd()`, the client dir). */
export function pageAbs(page: SitePage): string {
  return join(process.cwd(), page.sourceSuffix.replace(/^\/client\//, ''));
}

/** The page's source HTML. */
export function pageSource(page: SitePage): string {
  if (page.key === 'content') return shellHtml(page.path.split('/')[1]);
  return readFileSync(pageAbs(page), 'utf8');
}

/** The first content page (a guide page, a post or a plain page), or throws. */
export function aContentPage(where: (p: SitePage) => boolean = () => true): SitePage {
  const page = sitePages().find((p) => p.key === 'content' && where(p));
  if (page === undefined) throw new Error('no content page');
  return page;
}
