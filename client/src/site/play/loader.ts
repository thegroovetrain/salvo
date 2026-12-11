// THE GAME LOADER (Story 13.5, R1/R2/R10). The site's half of the mount
// contract: on a seat, load the game build the seat names and hand it the seat.
//
//   1. the remembered page (R10): the site URL now (path + search + hash) — the
//      front page after a private lobby — goes to sessionStorage `returnTo`
//      and into the mount options;
//   2. the address bar becomes `/play/<roomId>` (amendment 38 d);
//   3. the site lets go of everything it runs (its streams, the page, the
//      swap) and the document becomes a bare `<div id="app">`, no site bar;
//   4. the build's `mount.js` is imported — `/game/<build>/mount.js` when
//      `/game/builds.json` lists the build (current or previous), else the
//      current build's; in the dev server `/src/game/mount.ts` — and its
//      `mountGame` is called with the seat.
// A mount that cannot load or throws sends the captain to the front page.
//
// PREFETCH (R2): when a queue or a lobby starts, `builds.json` is fetched once
// and the current build's `mount.js` is `modulepreload`ed, so the download may
// start while the captain waits. The game's code itself is never in the site
// bundle: the import names a URL, not a module.

import type { LinkSeat } from '@salvo/shared';
import { MOUNT_FILE, PLAY_PATH_PREFIX, type MountGame, type MountOptions, type QueuePick } from '../../play/mountContract.js';
import { saveReturnTo } from './storage.js';

/** Where the game build lists its builds (client/scripts/gameBuilds.mjs). */
export const BUILDS_URL = '/game/builds.json';
/** The game's entry in the dev server (R1). */
export const DEV_MOUNT_URL = '/src/game/mount.ts';

/** The builds the Portal serves: the current one and at most one previous. */
export interface BuildsManifest {
  current: string;
  previous: string | null;
}

/** `{ current: { commit }, previous?: { commit } }` read leniently; null when
 *  it is not that shape. */
export function parseManifest(v: unknown): BuildsManifest | null {
  const commitOf = (e: unknown): string | null => {
    const c = (e as { commit?: unknown } | null | undefined)?.commit;
    return typeof c === 'string' && /^[A-Za-z0-9._-]+$/.test(c) ? c : null;
  };
  const bag = v as { current?: unknown; previous?: unknown } | null | undefined;
  const current = commitOf(bag?.current);
  if (current === null) return null;
  return { current, previous: commitOf(bag?.previous) };
}

/** A build's entry URL. */
export function mountUrlOf(commit: string): string {
  return `/game/${commit}/${MOUNT_FILE}`;
}

/**
 * Which entry to import for a seat that names `build` (R2): the dev server's
 * own; the named build when the manifest lists it; else the manifest's
 * current; with no manifest, the named build (if any). Null: nothing to load.
 */
export function chooseMountUrl(build: string, manifest: BuildsManifest | null, dev: boolean): string | null {
  if (dev) return DEV_MOUNT_URL;
  if (manifest !== null) {
    const listed = build !== '' && (build === manifest.current || build === manifest.previous);
    return mountUrlOf(listed ? build : manifest.current);
  }
  return build === '' ? null : mountUrlOf(build);
}

/** The game's URL for a match (amendment 38 d). */
export function playPathOf(roomId: string): string {
  return `${PLAY_PATH_PREFIX}${encodeURIComponent(roomId)}`;
}

/** Whether this is the Vite dev server (the game entry is served as source). */
function isDev(): boolean {
  return import.meta.env?.DEV === true;
}

let manifestOnce: Promise<BuildsManifest | null> | null = null;

/** `builds.json`, fetched once per page life; null when it cannot be read. */
export function fetchManifest(fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<BuildsManifest | null> {
  manifestOnce ??= fetchImpl(BUILDS_URL, { credentials: 'same-origin' })
    .then(async (res) => (res.ok ? parseManifest(await res.json()) : null))
    .catch(() => null);
  return manifestOnce;
}

/** Forget the fetched manifest (tests). */
export function forgetManifest(): void {
  manifestOnce = null;
}

/** R2: start the game's download while the captain waits. Idempotent. */
export function prefetchGame(): void {
  if (isDev()) return;
  void fetchManifest().then((m) => {
    if (m === null) return;
    const href = mountUrlOf(m.current);
    if (document.head.querySelector(`link[rel="modulepreload"][href="${href}"]`) !== null) return;
    const link = document.createElement('link');
    link.rel = 'modulepreload';
    link.href = href;
    document.head.appendChild(link);
  });
}

/** What the site hands over with a seat. */
export interface SeatHandoff {
  seat: LinkSeat;
  build: string;
  private: boolean;
  queues: readonly QueuePick[];
}

export interface LoaderDeps {
  /** Let go of everything the site runs (streams, the page, the swap). */
  teardown: () => void;
  /** Injected in tests. */
  importMount?: (url: string) => Promise<{ mountGame?: MountGame }>;
  fetchImpl?: typeof fetch;
  /** The way out when the mount fails (the front page). */
  fail?: () => void;
}

/** The remembered page (R10): this URL, or the front page after a private lobby. */
export function rememberedPage(isPrivate: boolean): string {
  return isPrivate ? '/' : `${location.pathname}${location.search}${location.hash}`;
}

/** The document becomes the game's: no site stylesheet, a bare `#app`. */
function emptyDocument(): void {
  document.getElementById('hc-site')?.remove();
  const app = document.createElement('div');
  app.id = 'app';
  document.body.replaceChildren(app);
}

let loading = false;

/** Load the game for a seat (see the header). Runs once per page life. */
export async function loadGame(h: SeatHandoff, deps: LoaderDeps): Promise<void> {
  if (loading) return;
  loading = true;
  const fail = deps.fail ?? (() => location.assign('/'));
  const importMount = deps.importMount ?? ((url: string) => import(/* @vite-ignore */ url) as Promise<{ mountGame?: MountGame }>);
  try {
    const url = chooseMountUrl(h.build, isDev() ? null : await fetchManifest(deps.fetchImpl), isDev());
    if (url === null) throw new Error('no game build to load');
    const returnTo = rememberedPage(h.private);
    saveReturnTo(returnTo);
    history.pushState({}, '', playPathOf(h.seat.roomId));
    deps.teardown();
    emptyDocument();
    const mod = await importMount(url);
    if (typeof mod.mountGame !== 'function') throw new Error('the game build exports no mountGame');
    const opts: MountOptions = { kind: 'seat', seat: h.seat, private: h.private, returnTo, queues: [...h.queues] };
    await mod.mountGame(opts);
  } catch (err) {
    console.error('[site] the game could not be mounted', err);
    fail();
  }
}

/** Allow another load (tests). */
export function resetLoader(): void {
  loading = false;
}
