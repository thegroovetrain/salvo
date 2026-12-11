// THE GAME LOADER (Story 13.5, R1/R2/R10). The site's half of the mount
// contract: on a seat, load the game build that speaks the seating server's
// protocol and hand it the seat.
//
//   1. the build is chosen BY PROTOCOL, not commit (R2 revised): a client-only
//      deploy redeploys the Portal but not the game servers, which keep
//      announcing their older commit — so the seat's `pv` picks `current` or
//      `previous` from `/game/builds.json`; else the seat's `build` when the
//      Portal lists it; else `current`. In the dev server `/src/game/mount.ts`;
//   2. the build's `mount.js` is imported FIRST, while the site page is still
//      up (the slot keeps its queued display), with a 10 s cap;
//   3. then the remembered page (R10) — the site URL now (path + search +
//      hash), the front page after a private lobby — goes to sessionStorage
//      `returnTo` and into the mount options, the address bar becomes
//      `/play/<roomId>` (amendment 38 d), the site lets go of everything it
//      runs (its streams, the page, the swap) and the document becomes a bare
//      `<div id="app">`, no site bar; and `mountGame` is called with the seat.
// A mount that cannot load (or not in time), or rejects, leaves for the
// remembered page with `location.replace` after writing sessionStorage
// `playFailed` = today's connection-failed words, which the Play dialog shows.
//
// PREFETCH (R2): when a queue or a lobby starts, `builds.json` is fetched (3 s
// cap) and every file of the current build's `preload` list (mount.js and the
// closure of its static and dynamic imports) is `modulepreload`ed, so the
// download may start while the captain waits. The game's code itself is never
// in the site bundle: the import names a URL, not a module.

import type { LinkSeat } from '@salvo/shared';
import {
  MOUNT_FILE,
  PLAY_PATH_PREFIX,
  PLAY_STORAGE,
  type MountGame,
  type MountOptions,
  type QueuePick,
} from '../../play/mountContract.js';
import { PLAY_DIALOG } from '../copy.js';
import { saveReturnTo } from './storage.js';

/** Where the game build lists its builds (client/scripts/gameBuilds.mjs). */
export const BUILDS_URL = '/game/builds.json';
/** The game's entry in the dev server (R1). */
export const DEV_MOUNT_URL = '/src/game/mount.ts';
/** How long `builds.json` may take before the seat's own build is loaded. */
export const MANIFEST_TIMEOUT_MS = 3_000;
/** How long the game build's entry may take to import before the way out. */
export const IMPORT_TIMEOUT_MS = 10_000;

/** One build the Portal serves. `pv` null: a build published before builds
 *  carried their protocol version (unknown, never matched). */
export interface BuildRef {
  commit: string;
  pv: number | null;
  /** Paths under `/game/<commit>/` to modulepreload; empty when not listed. */
  preload: string[];
}

/** The builds the Portal serves: the current one and at most one previous. */
export interface BuildsManifest {
  current: BuildRef;
  previous: BuildRef | null;
}

const COMMIT_SHAPE = /^[A-Za-z0-9._-]+$/;
const FILE_SHAPE = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._\-/]+\.js$/;

/** One `{ commit, pv?, preload? }` entry, read leniently; null when the commit
 *  is not a plain token. A bad `pv` is unknown; bad preload paths are dropped. */
function buildRefOf(e: unknown): BuildRef | null {
  const bag = e as { commit?: unknown; pv?: unknown; preload?: unknown } | null | undefined;
  const commit = bag?.commit;
  if (typeof commit !== 'string' || !COMMIT_SHAPE.test(commit)) return null;
  const pv = typeof bag?.pv === 'number' && Number.isInteger(bag.pv) && bag.pv > 0 ? bag.pv : null;
  const preload = Array.isArray(bag?.preload) ? bag.preload.filter((f): f is string => typeof f === 'string' && FILE_SHAPE.test(f)) : [];
  return { commit, pv, preload };
}

/** `{ current: { commit, pv?, preload? }, previous?: … }` read leniently; null
 *  when it is not that shape. */
export function parseManifest(v: unknown): BuildsManifest | null {
  const bag = v as { current?: unknown; previous?: unknown } | null | undefined;
  const current = buildRefOf(bag?.current);
  if (current === null) return null;
  return { current, previous: buildRefOf(bag?.previous) };
}

/** A file of a build, as a URL. */
function buildFileUrl(commit: string, file: string): string {
  return `/game/${commit}/${file}`;
}

/** A build's entry URL. */
export function mountUrlOf(commit: string): string {
  return buildFileUrl(commit, MOUNT_FILE);
}

/** What a seat says about the game server that seated it (the seat event). */
export interface SeatBuild {
  /** The server's announced commit; '' when unknown. */
  build: string;
  /** The server's announced protocol version; 0 when unknown. */
  pv: number;
}

/** The manifest's build that speaks protocol `pv`, current first. */
function buildForPv(manifest: BuildsManifest, pv: number): BuildRef | null {
  if (pv <= 0) return null;
  if (manifest.current.pv === pv) return manifest.current;
  if (manifest.previous?.pv === pv) return manifest.previous;
  return null;
}

/**
 * Which entry to import for a seat (R2 revised): the dev server's own; else
 * the manifest's build whose `pv` is the seat's (current, then previous); else
 * the seat's `build` when the manifest lists it; else the current build. With
 * no manifest, the seat's `build` (if any). Null: nothing to load.
 */
export function chooseMountUrl(s: SeatBuild, manifest: BuildsManifest | null, dev: boolean): string | null {
  if (dev) return DEV_MOUNT_URL;
  if (manifest === null) return s.build === '' ? null : mountUrlOf(s.build);
  const byPv = buildForPv(manifest, s.pv);
  if (byPv !== null) return mountUrlOf(byPv.commit);
  const listed = s.build !== '' && (s.build === manifest.current.commit || s.build === manifest.previous?.commit);
  return mountUrlOf(listed ? s.build : manifest.current.commit);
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

/** `builds.json`, at most MANIFEST_TIMEOUT_MS; null when it cannot be read in
 *  time. A manifest read is kept for the page life; a failure is not, so a
 *  later call tries again (under the same cap). */
export function fetchManifest(fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<BuildsManifest | null> {
  if (manifestOnce !== null) return manifestOnce;
  const ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      ctl.abort();
      resolve(null);
    }, MANIFEST_TIMEOUT_MS);
  });
  const read = fetchImpl(BUILDS_URL, { credentials: 'same-origin', signal: ctl.signal })
    .then(async (res) => (res.ok ? parseManifest(await res.json()) : null))
    .catch(() => null);
  const once = Promise.race([read, timedOut]).then((m) => {
    clearTimeout(timer);
    if (m === null && manifestOnce === once) manifestOnce = null;
    return m;
  });
  manifestOnce = once;
  return once;
}

/** Forget the fetched manifest (tests). */
export function forgetManifest(): void {
  manifestOnce = null;
}

/** One `<link rel="modulepreload">` per file, each once. */
function preloadFiles(hrefs: readonly string[]): void {
  for (const href of hrefs) {
    if (document.head.querySelector(`link[rel="modulepreload"][href="${href}"]`) !== null) continue;
    const link = document.createElement('link');
    link.rel = 'modulepreload';
    link.href = href;
    document.head.appendChild(link);
  }
}

/** The current build's files to preload: its `preload` list, or (a manifest
 *  that names none) its entry alone. */
export function preloadHrefsOf(manifest: BuildsManifest): string[] {
  const { commit, preload } = manifest.current;
  return (preload.length > 0 ? preload : [MOUNT_FILE]).map((f) => buildFileUrl(commit, f));
}

/** R2: start the current build's download while the captain waits. Idempotent. */
export function prefetchGame(fetchImpl?: typeof fetch): Promise<void> {
  if (isDev()) return Promise.resolve();
  return fetchManifest(fetchImpl).then((m) => {
    if (m !== null) preloadFiles(preloadHrefsOf(m));
  });
}

/** What the site hands over with a seat. */
export interface SeatHandoff {
  seat: LinkSeat;
  /** The seating server's announced commit ('' unknown). */
  build: string;
  /** The seating server's announced protocol version (absent or 0: unknown). */
  pv?: number;
  private: boolean;
  queues: readonly QueuePick[];
}

export interface LoaderDeps {
  /** Let go of everything the site runs (streams, the page, the swap). */
  teardown: () => void;
  /** Injected in tests. */
  importMount?: (url: string) => Promise<{ mountGame?: MountGame }>;
  fetchImpl?: typeof fetch;
  /** The way out when the mount fails: `location.replace(returnTo)`. */
  fail?: (returnTo: string) => void;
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

/** `p`, or a rejection after `ms`. */
function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took longer than ${ms} ms`)), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/** The game build's entry, imported (step 2): its `mountGame`, or a throw. */
async function importGame(h: SeatHandoff, deps: LoaderDeps): Promise<MountGame> {
  const dev = isDev();
  const url = chooseMountUrl({ build: h.build, pv: h.pv ?? 0 }, dev ? null : await fetchManifest(deps.fetchImpl), dev);
  if (url === null) throw new Error('no game build to load');
  const importMount = deps.importMount ?? ((u: string) => import(/* @vite-ignore */ u) as Promise<{ mountGame?: MountGame }>);
  const mod = await within(importMount(url), IMPORT_TIMEOUT_MS, `importing ${url}`);
  if (typeof mod.mountGame !== 'function') throw new Error('the game build exports no mountGame');
  return mod.mountGame;
}

/** The way out: today's connection-failed words for the Play dialog, then the
 *  remembered page, replacing `/play/<id>` (or the site page) in history. */
function leave(returnTo: string, deps: LoaderDeps): void {
  try {
    sessionStorage.setItem(PLAY_STORAGE.playFailed, PLAY_DIALOG.unreachable);
  } catch {
    /* storage refused: the way out still goes */
  }
  (deps.fail ?? ((to: string) => location.replace(to)))(returnTo);
}

let loading = false;

/** Load the game for a seat (see the header). Runs once per page life. */
export async function loadGame(h: SeatHandoff, deps: LoaderDeps): Promise<void> {
  if (loading) return;
  loading = true;
  const returnTo = rememberedPage(h.private);
  try {
    const mountGame = await importGame(h, deps);
    saveReturnTo(returnTo);
    history.pushState({}, '', playPathOf(h.seat.roomId));
    deps.teardown();
    emptyDocument();
    const opts: MountOptions = { kind: 'seat', seat: h.seat, private: h.private, returnTo, queues: [...h.queues] };
    await mountGame(opts);
  } catch (err) {
    console.error('[site] the game could not be mounted', err);
    leave(returnTo, deps);
  }
}

/** Allow another load (tests). */
export function resetLoader(): void {
  loading = false;
}
