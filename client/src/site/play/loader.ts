// THE GAME LOADER (Story 13.5, R1/R2/R10). The site's half of the mount
// contract: on a seat, load the game build that speaks the seating server's
// protocol and hand it the seat.
//
//   1. the build is chosen BY PROTOCOL, not commit (R2 revised): a client-only
//      deploy redeploys the Portal but not the game servers, which keep
//      announcing their older commit — so the seat's `pv` picks `current` or
//      `previous` from `/game/builds.json`; else the seat's `build` when the
//      Portal lists it; else `current`. In the dev server `/src/game/mount.ts`;
//      `builds.json` is read again at seat time (the page may have outlived a
//      deploy; the cached copy only when the re-read fails), and a known `pv`
//      that no listed build speaks fails fast (the way out below);
//   2. the build's `mount.js` is imported FIRST, while the site page is still
//      up (the slot shows "Connecting to match..."), with a 10 s cap. The
//      captain can still leave here (the slot's X, amendment 39 j): the load is
//      ABORTED — nothing below happens, the seat is simply not used, and
//      another seat may load later;
//   3. then the remembered page (R10) — the site URL now (path + search +
//      hash), the front page after a private lobby — goes to sessionStorage
//      `returnTo` and into the mount options, the address bar becomes
//      `/play/<roomId>` (amendment 38 d), the site lets go of everything it
//      runs (its streams, the page, the swap) and the document becomes a bare
//      `<div id="app">`, no site bar; and `mountGame` is called with the seat.
// A mount that cannot load (or not in time), or rejects, leaves for the
// remembered page with `location.replace` after writing sessionStorage
// `playFailed` = the words the Play dialog shows under Let's go: today's at sea
// in another tab when the game says its session is busy; else, for a queue's
// seat, QUEUE_ERROR's "Matchmaking failed. Please try again." (amendment 39
// Q4), and for a private lobby's seat today's connection-failed words.
//
// PREFETCH (R2): when a queue or a lobby starts, `builds.json` is fetched (3 s
// cap) and every file of the current build's `preload` list (mount.js and the
// closure of its static and dynamic imports) is `modulepreload`ed, so the
// download may start while the captain waits. The game's code itself is never
// in the site bundle: the import names a URL, not a module.

import type { LinkSeat } from '@salvo/shared';
import {
  GAME_FIRST_FACE,
  MOUNT_ERROR,
  MOUNT_FILE,
  PLAY_PATH_PREFIX,
  PLAY_STORAGE,
  type MountGame,
  type MountOptions,
  type QueuePick,
} from '../../play/mountContract.js';
import { PLAY_DIALOG, QUEUE_WORDS } from '../copy.js';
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

const COMMIT_SHAPE = /^[A-Za-z0-9._-]{1,64}$/;

/** Whether `s` may name a build in a URL: a commit-shaped token, never `.`
 *  or `..` (a seat's `build` comes off the wire). */
export function isCommitShaped(s: string): boolean {
  return COMMIT_SHAPE.test(s) && s !== '.' && s !== '..';
}
const FILE_SHAPE = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._\-/]+\.js$/;

/** One `{ commit, pv?, preload? }` entry, read leniently; null when the commit
 *  is not a plain token. A bad `pv` is unknown; bad preload paths are dropped. */
function buildRefOf(e: unknown): BuildRef | null {
  const bag = e as { commit?: unknown; pv?: unknown; preload?: unknown } | null | undefined;
  const commit = bag?.commit;
  if (typeof commit !== 'string' || !isCommitShaped(commit)) return null;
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
 * the seat's `build` when the manifest lists it; else — only when the seat's
 * pv is unknown (0) — the current build. A known pv that no listed build
 * speaks is null (fail fast: never a client on another protocol). With no
 * manifest, the seat's `build` (if any). A `build` that is not commit-shaped
 * is never put in a URL. Null: nothing to load.
 */
export function chooseMountUrl(s: SeatBuild, manifest: BuildsManifest | null, dev: boolean): string | null {
  if (dev) return DEV_MOUNT_URL;
  const build = isCommitShaped(s.build) ? s.build : '';
  if (manifest === null) return build === '' ? null : mountUrlOf(build);
  const byPv = buildForPv(manifest, s.pv);
  if (byPv !== null) return mountUrlOf(byPv.commit);
  if (isListed(manifest, build)) return mountUrlOf(build);
  return s.pv > 0 ? null : mountUrlOf(manifest.current.commit);
}

/** Whether the manifest lists `build` (current or previous). */
function isListed(manifest: BuildsManifest, build: string): boolean {
  return build !== '' && (build === manifest.current.commit || build === manifest.previous?.commit);
}

/** The game's URL for a match (amendment 38 d). */
export function playPathOf(roomId: string): string {
  return `${PLAY_PATH_PREFIX}${encodeURIComponent(roomId)}`;
}

/** Whether this is the Vite dev server (the game entry is served as source). */
function isDev(): boolean {
  return import.meta.env?.DEV === true;
}

/** The last manifest read (a fallback when a seat-time re-read fails). */
let cached: BuildsManifest | null = null;
/** A read in flight for the prefetch (shared by its callers). */
let inflight: Promise<BuildsManifest | null> | null = null;

/** One read of `builds.json`, at most MANIFEST_TIMEOUT_MS; null when it
 *  cannot be read in time. A good read becomes the cached copy. */
function readManifest(fetchImpl: typeof fetch): Promise<BuildsManifest | null> {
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
  return Promise.race([read, timedOut]).then((m) => {
    clearTimeout(timer);
    if (m !== null) cached = m;
    return m;
  });
}

/**
 * `builds.json`. For the prefetch (`fresh` false) a copy already read is
 * enough, and one read in flight is shared. At seat time (`fresh`) it is
 * always read again — the page may have outlived a deploy — and the cached
 * copy is the answer only when that re-read fails. Null: none could be read.
 */
export function fetchManifest(fetchImpl: typeof fetch = (...a) => fetch(...a), fresh = false): Promise<BuildsManifest | null> {
  if (fresh) return readManifest(fetchImpl).then((m) => m ?? cached);
  if (cached !== null) return Promise.resolve(cached);
  if (inflight !== null) return inflight;
  const once = readManifest(fetchImpl).finally(() => {
    if (inflight === once) inflight = null;
  });
  inflight = once;
  return once;
}

/** Forget the fetched manifest (tests). */
export function forgetManifest(): void {
  cached = null;
  inflight = null;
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

/** R2: start the current build's download while the captain waits, and the face
 *  of the first words it shows. Idempotent. */
export function prefetchGame(fetchImpl?: typeof fetch): Promise<void> {
  document.fonts?.load?.(GAME_FIRST_FACE).catch(() => undefined); // best effort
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
  pv: number;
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
  /** Aborted while the game's entry is still importing: the load stops there
   *  (see the header, step 2). Once the page is handed over it is ignored. */
  signal?: AbortSignal;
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
  const url = chooseMountUrl({ build: h.build, pv: h.pv ?? 0 }, dev ? null : await fetchManifest(deps.fetchImpl, true), dev);
  if (url === null) throw new Error('no game build to load');
  const importMount = deps.importMount ?? ((u: string) => import(/* @vite-ignore */ u) as Promise<{ mountGame?: MountGame }>);
  const mod = await within(importMount(url), IMPORT_TIMEOUT_MS, `importing ${url}`);
  if (typeof mod.mountGame !== 'function') throw new Error('the game build exports no mountGame');
  return mod.mountGame;
}

/** Whether a mount failure is the game's "another tab holds the session". */
function isSessionBusy(err: unknown): boolean {
  return err instanceof Error && err.message === MOUNT_ERROR.sessionBusy;
}

/** The words for a game that could not be played (see the header). */
export function playFailedWords(err: unknown, isPrivate: boolean): string {
  if (isSessionBusy(err)) return PLAY_DIALOG.atSea;
  return isPrivate ? PLAY_DIALOG.unreachable : QUEUE_WORDS.QUEUE_ERROR;
}

/** The way out: the Play dialog's words (`playFailedWords`), then the
 *  remembered page, replacing `/play/<id>` (or the site page) in history. */
function leave(returnTo: string, deps: LoaderDeps, words: string): void {
  const to = safeReturnTo(returnTo);
  try {
    sessionStorage.setItem(PLAY_STORAGE.playFailed, words);
    sessionStorage.setItem(PLAY_STORAGE.lastReturnTo, to); // a later Back into a dead /play/<id> lands here
  } catch {
    /* storage refused: the way out still goes */
  }
  (deps.fail ?? ((u: string) => location.replace(u)))(to);
}

/** A same-site page path, never a game URL; else the front page — the game's
 *  `safeReturnTo` rule (game/matchContext.ts), restated because the site
 *  never reaches `game/`. */
export function safeReturnTo(raw: string): string {
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return '/';
  const path = raw.split(/[?#]/, 1)[0] ?? '';
  return path === PLAY_PATH_PREFIX.slice(0, -1) || path.startsWith(PLAY_PATH_PREFIX) ? '/' : raw;
}

let loading = false;

/** Resolves (null) when `signal` aborts; never, without one. */
function abortOf(signal: AbortSignal | undefined): Promise<null> {
  return new Promise((resolve) => {
    if (signal?.aborted === true) resolve(null);
    else signal?.addEventListener('abort', () => resolve(null), { once: true });
  });
}

/** Load the game for a seat (see the header). One load at a time; a load
 *  that mounts is the page's last. */
export async function loadGame(h: SeatHandoff, deps: LoaderDeps): Promise<void> {
  if (loading) return;
  loading = true;
  const returnTo = rememberedPage(h.private);
  try {
    const mountGame = await Promise.race([importGame(h, deps), abortOf(deps.signal)]);
    if (mountGame === null || deps.signal?.aborted === true) {
      loading = false; // the captain left while it loaded: the seat is not used
      return;
    }
    saveReturnTo(returnTo);
    history.pushState({}, '', playPathOf(h.seat.roomId));
    deps.teardown();
    emptyDocument();
    const opts: MountOptions = { kind: 'seat', seat: h.seat, private: h.private, returnTo, queues: [...h.queues] };
    await mountGame(opts);
  } catch (err) {
    console.error('[site] the game could not be mounted', err);
    leave(returnTo, deps, playFailedWords(err, h.private));
  }
}

/** Allow another load (tests). */
export function resetLoader(): void {
  loading = false;
}
