// THE SITE'S CHROME WORDS (Story 13.1, T1.1): the wordmark as words, which the
// build-time head set (`seo/head.ts`, `og:site_name`) reads. Story 13.7 removed
// the How-to-Play link words, the static pages' "BACK TO PORT" and the home's
// version lines with the pages that used them.
//
// NODE-SAFE BY CONTRACT: no imports, no DOM, no `import.meta.env`.

/** The wordmark's name, then its phosphor-bright suffix (`makeWordmark`). */
export const WORDMARK_NAME = 'HULLCRACKER';
export const WORDMARK_TLD = '.IO';

/** The wordmark's full words, as the live mark's `textContent` reads. */
export function wordmarkText(): string {
  return WORDMARK_NAME + WORDMARK_TLD;
}
