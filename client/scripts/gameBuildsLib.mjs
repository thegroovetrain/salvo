// THE VERSIONED GAME BUILDS' MANIFEST AND THE PREVIOUS BUILD (Story 13.4, AC 9,
// spec R6) — the decisions `gameBuilds.mjs` makes, with every side effect
// injected (fetch, file writes, the log) so `client/src/__tests__/
// gameBuilds.test.ts` drives each branch without a network or a disk.
//
// The Portal publishes `/game/builds.json`:
//   { current: { commit, files: string[] }, previous?: { commit, files } }
// `files` are paths under `/game/<commit>/`. Kept: the current build and ONE
// previous one, so a tab opened before a deploy can still load its lazy chunks.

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

/** One `{ commit, files }` entry, validated; throws on anything else. */
export function parseEntry(raw, label) {
  if (raw === null || typeof raw !== 'object') throw new Error(`builds.json: ${label} is not an object`);
  if (typeof raw.commit !== 'string' || !COMMIT_SHAPE.test(raw.commit)) throw new Error(`builds.json: ${label}.commit is not a plain token`);
  if (!Array.isArray(raw.files) || !raw.files.every(isRelativeFile)) throw new Error(`builds.json: ${label}.files is not a list of relative paths`);
  return { commit: raw.commit, files: [...raw.files] };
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
