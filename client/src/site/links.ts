// THE SITE'S LINK TABLES (Story 13.4, T2/T3): the top bar's menu, the Guide
// dropdown, the footer, and the four ships. Plain data, Node-safe, and safe in
// the browser bundle (no value import from the game or `@salvo/shared`).
//
// EVERY LINK IS DRAWN AT ITS FINAL HREF (Eric ruling 1, amendment 20). A page
// 13.7 has not built yet (`/guide…`, `/news`, `/about`, `/contact`, `/terms`)
// is an ordinary link that lands on the 404 page until it is built; none of
// them is in `sitemap.xml` (`seo/robots.ts` lists the built pages only).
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
  guide: { label: 'Guide', href: '/guide' },
  news: { label: 'News', href: '/news' },
} as const satisfies Record<string, SiteLink>;

export type MenuKey = keyof typeof MENU;

/** kebab-case of a listed name: the URL slug the guide's pages will use. */
export function slugOf(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** The ten guide topics, in guide order (1.1-front.md § Guide dropdown). */
export const GUIDE_TOPIC_NAMES = [
  'How to play',
  'Controls',
  'Ships',
  'Guns',
  'Upgrades',
  'Weapons',
  'Repair and smoke',
  'Ship upgrades',
  'Supply drops and airdrops',
  'Sight and radar',
] as const;

/** The topic that opens the second level (the four ships). */
export const SHIPS_TOPIC = 'Ships';

/** One ship: its class id (the game's), its name as the site prints it, and
 *  its guide slug. The names are the 1.1 spec's (Yamato · Bismarck · HMS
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

/** A guide topic's URL. */
export function topicHref(name: string): string {
  return `${MENU.guide.href}/${slugOf(name)}`;
}

/** A ship's guide page URL. */
export function shipHref(ship: SiteShip): string {
  return `${topicHref(SHIPS_TOPIC)}/${slugOf(ship.name)}`;
}

/** The footer's trust pages. Privacy is built (`/privacy/`); the rest land on
 *  the 404 page until 13.7. */
export const FOOTER = {
  about: { label: 'About', href: '/about' },
  contact: { label: 'Contact', href: '/contact' },
  privacy: { label: 'Privacy', href: '/privacy/' },
  terms: { label: 'Terms', href: '/terms' },
} as const satisfies Record<string, SiteLink>;

export type FooterKey = keyof typeof FOOTER;

/** Where PLAY and the setup button go until 13.5 (ruling 3): today's game
 *  client, with its home menu, queue, lobby and ship select unchanged. */
export const PLAY_HREF = '/play/';

/** Front's "How to play →": today's built page until the Guide replaces it in
 *  13.7. */
export const HOW_TO_PLAY_HREF = '/how-to-play/';
