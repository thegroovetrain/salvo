// THE SITE'S LINK TABLES (Story 13.4, T2/T3): the top bar's menu, the Guide
// dropdown, the footer, and the four ships. Plain data, Node-safe, and safe in
// the browser bundle (no value import from the game or `@salvo/shared`).
//
// EVERY LINK IS DRAWN AT ITS FINAL HREF, in its trailing-slash form (the
// served path and the canonical). Since Story 13.7 the guide's pages come
// from the Markdown files (`content/manifest.ts`, drawn by `frame.ts`), not
// from this table. A link to a page that is not built (News before the first
// published post) lands on the 404 page and is in no sitemap.
//
// The words are the design specs' (1.1-front.md § Main menu, § Guide dropdown,
// footer.md). Menu, footer and topic names are drafts Eric settles at build.

import type { ShipClassId } from '@salvo/shared';

/** One link: its words and where it goes. */
export interface SiteLink {
  label: string;
  href: string;
}

/** The top bar's three sections (Eric 2026-12-07: no Lobbies item). */
export const MENU = {
  home: { label: 'Home', href: '/' },
  guide: { label: 'Guide', href: '/guide/' },
  news: { label: 'News', href: '/news/' },
} as const satisfies Record<string, SiteLink>;

export type MenuKey = keyof typeof MENU;

/** One ship: its class id (the game's) and its name as the site prints it. The names are the 1.1 spec's (Yamato · Bismarck · HMS
 *  Warspite · USS Iowa), in its order. */
export interface SiteShip {
  id: ShipClassId;
  name: string;
}

export const SHIPS: readonly SiteShip[] = [
  { id: 'yamato', name: 'Yamato' },
  { id: 'bismarck', name: 'Bismarck' },
  { id: 'warspite', name: 'HMS Warspite' },
  { id: 'iowa', name: 'USS Iowa' },
];

/** The footer's trust pages (`client/content/pages/<key>.md`). */
export const FOOTER = {
  about: { label: 'About', href: '/about/' },
  contact: { label: 'Contact', href: '/contact/' },
  privacy: { label: 'Privacy', href: '/privacy/' },
  terms: { label: 'Terms', href: '/terms/' },
} as const satisfies Record<string, SiteLink>;

export type FooterKey = keyof typeof FOOTER;
