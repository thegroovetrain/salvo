// THE VERSIONED GAME BUILDS' MANIFEST AND THE PREVIOUS BUILD (Story 13.4, AC 9,
// spec R6) — the decisions `gameBuilds.mjs` makes, with every side effect
// injected (fetch, file writes, the log) so `client/src/__tests__/
// gameBuilds.test.ts` drives each branch without a network or a disk.
//
// The Portal publishes `/game/builds.json`:
//   { current: { commit, pv, files, preload }, previous?: { commit, pv?, files, preload? } }
// `files` are paths under `/game/<commit>/`. Kept: the current build and ONE
// previous one, so a tab opened before a deploy can still load its lazy chunks.
// `pv` (Story 13.5, revised R2) is the PROTOCOL_VERSION the build was compiled
// with — the site picks the build whose `pv` equals the seating server's;
// `preload` is what the site `modulepreload`s while the captain waits. A
// previous build published before either existed has neither: it still loads.

/**
 * The `ads.txt` check (Eric 2026-12-10: the ad head belongs to the website, so
 * the SITE build emits `ads.txt` at the dist root). The file is at the root
 * exactly when `VITE_ADSENSE_CLIENT` is set, and the game build never writes
 * one beside the game. Returns the failure line, or null when all holds.
 */
export function adsTxtProblem({ configured, atRoot, inGameDir }) {
  if (inGameDir) return 'the game build emitted an ads.txt — only the site build may (it belongs at the dist root)';
  if (atRoot === configured) return null;
  return configured
    ? 'VITE_ADSENSE_CLIENT is set but the site build emitted no ads.txt (malformed id, or no served document took the ad head)'
    : 'dist/ads.txt exists but VITE_ADSENSE_CLIENT is empty';
}

/** A commit names a URL path segment: a plain token only. */
const COMMIT_SHAPE = /^[A-Za-z0-9._-]{1,64}$/;

/** A listed file: a relative path, no `..`, no leading slash, no backslash. */
function isRelativeFile(f) {
  return typeof f === 'string' && f !== '' && !f.startsWith('/') && !f.includes('\\') && !f.split('/').includes('..');
}

/** A protocol version: a positive whole number. */
function isPv(v) {
  return typeof v === 'number' && Number.isInteger(v) && v > 0;
}

/** One `{ commit, files, pv?, preload? }` entry, validated; throws on anything
 *  else. `pv` and `preload` are optional (a build published before them). */
export function parseEntry(raw, label) {
  if (raw === null || typeof raw !== 'object') throw new Error(`builds.json: ${label} is not an object`);
  if (typeof raw.commit !== 'string' || !COMMIT_SHAPE.test(raw.commit)) throw new Error(`builds.json: ${label}.commit is not a plain token`);
  if (!Array.isArray(raw.files) || !raw.files.every(isRelativeFile)) throw new Error(`builds.json: ${label}.files is not a list of relative paths`);
  if (raw.pv !== undefined && !isPv(raw.pv)) throw new Error(`builds.json: ${label}.pv is not a protocol version`);
  if (raw.preload !== undefined && (!Array.isArray(raw.preload) || !raw.preload.every(isRelativeFile))) {
    throw new Error(`builds.json: ${label}.preload is not a list of relative paths`);
  }
  const entry = { commit: raw.commit, files: [...raw.files] };
  if (raw.pv !== undefined) entry.pv = raw.pv;
  if (raw.preload !== undefined) entry.preload = [...raw.preload];
  return entry;
}

/** A relative module specifier (`./x.js`, `../x.js`) resolved against the
 *  directory of `from` (both `/`-separated, relative to the build folder);
 *  null when it climbs out of the folder. */
function resolveRelative(from, spec) {
  const parts = from.split('/').slice(0, -1);
  for (const seg of spec.split('/')) {
    if (seg === '.' || seg === '') continue;
    if (seg === '..') {
      if (parts.length === 0) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join('/');
}

const STATIC_IMPORT = /\b(?:from|import)\s*["'](\.{1,2}\/[^"'\n]+)["']/g;
const DYNAMIC_IMPORT = /\bimport\(\s*["'](\.{1,2}\/[^"'\n]+)["']\s*\)/g;

const WORKER_FILE = /\bnew Worker\(\s*new URL\(\s*["'`]([^"'`\n]+)["'`]\s*,\s*import\.meta\.url\s*\)/g;
const GAME_BASE = /^\/game\/[^/]+\//;

/** The worker files one emitted module starts, relative to the build folder:
 *  Vite writes them as absolute URLs under the build's base, `/game/<commit>/`. */
export function workersOf(source) {
  return [...source.matchAll(WORKER_FILE)].filter((m) => GAME_BASE.test(m[1])).map((m) => m[1].replace(GAME_BASE, ''));
}

/** Static (`import"./x.js"`, `from"./x.js"`) and dynamic (`import("./x.js")`)
 *  relative imports of one emitted module, as written. Bare specifiers are not
 *  files of the build and are skipped. */
export function importsOf(source) {
  const out = [];
  for (const re of [STATIC_IMPORT, DYNAMIC_IMPORT]) for (const m of source.matchAll(re)) out.push(m[1]);
  return out;
}

/** The staged scene (dev and the perf build only, game/stagedScene.ts) is never
 *  preloaded, nor anything reached only through it. */
const NEVER_PRELOAD = /(^|\/)stagedScene-[^/]*\.js$/;

/**
 * What the site preloads for a build (Story 13.5, R2 revised): the closure of
 * `entry`'s static AND dynamic imports over the emitted JS files — Pixi's
 * renderer chunks are dynamic and needed the moment the stage is made — and of
 * the workers they start: the map worker is needed the moment the captain
 * boards. (A worker is a module graph of its own, so for it the preload only
 * warms the HTTP cache.) `files`
 * is the build's file list; `readText(path)` returns a file's text. Paths
 * relative to the build folder, sorted; the entry itself included.
 */
export function preloadClosure(entry, files, readText) {
  const known = new Set(files);
  const seen = new Set();
  const walk = [entry];
  while (walk.length > 0) {
    const file = walk.pop();
    if (seen.has(file) || !known.has(file) || !file.endsWith('.js') || NEVER_PRELOAD.test(file)) continue;
    seen.add(file);
    const text = readText(file);
    walk.push(...workersOf(text));
    for (const spec of importsOf(text)) {
      const to = resolveRelative(file, spec);
      if (to !== null) walk.push(to);
    }
  }
  return [...seen].sort();
}

/** The whole manifest, validated; throws on anything else. */
export function parseManifest(raw) {
  if (raw === null || typeof raw !== 'object') throw new Error('builds.json is not an object');
  const current = parseEntry(raw.current, 'current');
  return raw.previous === undefined ? { current } : { current, previous: parseEntry(raw.previous, 'previous') };
}

/** The manifest this build publishes. */
export function manifestFor(current, previous) {
  return previous === undefined ? { current } : { current, previous };
}

/**
 * The live Portal's manifest, or `null` when it has none yet (HTTP 404 — the
 * first deploy of versioned builds). ANY other failure throws: a network
 * error, another status, a body that is not the manifest. Dropping the
 * previous build silently is exactly what the halt rule forbids.
 */
export async function fetchLiveManifest(origin, fetchImpl) {
  const url = `${origin.replace(/\/+$/, '')}/game/builds.json`;
  const res = await fetchImpl(url);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET ${url} answered HTTP ${res.status}`);
  let body;
  try {
    body = JSON.parse(await res.text());
  } catch {
    throw new Error(`GET ${url} is not JSON`);
  }
  return parseManifest(body);
}

/** Copy every file of `entry` from the live Portal; a missing file throws. */
async function copyBuild(origin, entry, fetchImpl, writeFile) {
  const base = `${origin.replace(/\/+$/, '')}/game/${entry.commit}/`;
  for (const file of entry.files) {
    const res = await fetchImpl(base + file);
    if (!res.ok) throw new Error(`GET ${base + file} answered HTTP ${res.status} — the live build is incomplete`);
    await writeFile(`${entry.commit}/${file}`, new Uint8Array(await res.arrayBuffer()));
  }
}

/**
 * Bring the previous game build into this deploy, and return its entry (or
 * `undefined` when there is none to keep).
 *
 *   origin unset          → only the current build (local, Compose, CI).
 *   live manifest 404     → the first versioned deploy: one loud line, only
 *                           the current build.
 *   live current ≠ ours   → the live current is copied in and becomes previous.
 *   live current = ours   → a rebuild of the same commit: the live PREVIOUS
 *                           (if any) is copied in and stays previous.
 *   anything else failing → throws (the build fails).
 *
 * `writeFile(pathUnderGameDir, bytes)` writes `dist/game/<path>`.
 */
export async function bringPrevious({ origin, ours, fetchImpl, writeFile, log }) {
  const from = (origin ?? '').trim();
  if (from === '') {
    log('[game-builds] HC_PREVIOUS_BUILDS_FROM unset: publishing the current build only');
    return undefined;
  }
  const live = await fetchLiveManifest(from, fetchImpl);
  if (live === null) {
    log(`[game-builds] !!! ${from}/game/builds.json is 404 — FIRST versioned deploy: publishing the current build only, no previous build`);
    return undefined;
  }
  const keep = live.current.commit === ours ? live.previous : live.current;
  if (keep === undefined || keep.commit === ours) return undefined;
  await copyBuild(from, keep, fetchImpl, writeFile);
  log(`[game-builds] previous build ${keep.commit} (${keep.files.length} files) copied from ${from}`);
  return keep;
}
