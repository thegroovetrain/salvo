#!/usr/bin/env node
// THE POST-BUILD STEP (Story 13.4, spec R1 + R6). `npm run build -w client`
// runs the site build (→ client/dist), then the game build (→
// client/dist/game/<commit>), then this:
//
//   1. the game document: dist/game/<commit>/play/index.html MOVES to
//      dist/play/index.html (its asset URLs already name /game/<commit>/);
//   2. ads.txt: the SITE build emits it at the dist root (the ad head belongs
//      to the website, Eric 2026-12-10); this step only checks it — and FAILS
//      unless ads.txt is at the root exactly when VITE_ADSENSE_CLIENT is set
//      (gameBuildsLib.mjs `adsTxtProblem`);
//   3. the previous build: brought in from the live Portal named by
//      HC_PREVIOUS_BUILDS_FROM (gameBuildsLib.mjs `bringPrevious`);
//   4. dist/game/builds.json: { current: { commit, pv, files, preload }, previous? }
//      — `pv` the PROTOCOL_VERSION this build was compiled with (from the
//      shared build, which `npm run build` makes first), `preload` the closure
//      of `mount.js`'s static and dynamic imports and workers (gameBuildsLib.mjs
//      `preloadClosure`), what the site modulepreloads while the captain waits.
//
// The commit is read back from dist/build.txt, which the site build wrote with
// the same rule (vite.config.ts `buildCommit`) the game build's folder used.

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { PROTOCOL_VERSION } from '@salvo/shared';
import { adsTxtProblem, bringPrevious, manifestFor, preloadClosure } from './gameBuildsLib.mjs';

const CLIENT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(CLIENT, 'dist');

function fail(msg) {
  console.error(`[game-builds] FAIL — ${msg}`);
  process.exit(1);
}

/** Every file under `dir`, as `/`-separated paths relative to it. */
function listFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

const stamp = join(DIST, 'build.txt');
if (!existsSync(stamp)) fail(`no ${stamp} — run the site build first`);
const commit = readFileSync(stamp, 'utf8').trim();
const gameDir = join(DIST, 'game', commit);
const gameDoc = join(gameDir, 'play', 'index.html');
if (!existsSync(gameDoc)) fail(`no ${gameDoc} — run the game build (HC_TARGET=game) for commit ${commit}`);
// The mount entry the site imports on a seat (Story 13.5, R1): at its stable
// name, listed in builds.json `files` and copied for the previous build like
// any other file.
const mountFile = join(gameDir, 'mount.js');
if (!existsSync(mountFile)) fail(`no ${mountFile} — the game build must emit the mount entry at its stable name`);

// 1. the game document to /play/
mkdirSync(join(DIST, 'play'), { recursive: true });
renameSync(gameDoc, join(DIST, 'play', 'index.html'));
rmdirSync(join(gameDir, 'play'));

// 2. ads.txt: the site build's, at the root — and the iff that guards it
const adsClient = (loadEnv('production', CLIENT, 'VITE_').VITE_ADSENSE_CLIENT ?? '').trim();
const adsAtRoot = existsSync(join(DIST, 'ads.txt'));
const adsProblem = adsTxtProblem({ configured: adsClient !== '', atRoot: adsAtRoot, inGameDir: existsSync(join(gameDir, 'ads.txt')) });
if (adsProblem !== null) fail(adsProblem);

// 3. the previous build, 4. the manifest
if (!Number.isInteger(PROTOCOL_VERSION) || PROTOCOL_VERSION <= 0) fail(`PROTOCOL_VERSION from @salvo/shared is not a protocol version: ${PROTOCOL_VERSION}`);
const files = listFiles(gameDir);
const preload = preloadClosure('mount.js', files, (rel) => readFileSync(join(gameDir, ...rel.split('/')), 'utf8'));
// The map worker (src/net/mapWorker.ts): without its file the game still plays,
// by building the map on the main thread, so nothing else would say it is gone.
if (!preload.some((f) => /(^|\/)mapWorker-[^/]*\.js$/.test(f))) fail('the game build emitted no map worker that its code starts');
const current = { commit, pv: PROTOCOL_VERSION, files, preload };
try {
  const previous = await bringPrevious({
    origin: process.env.HC_PREVIOUS_BUILDS_FROM,
    ours: commit,
    fetchImpl: (url) => fetch(url, { signal: AbortSignal.timeout(30000) }),
    writeFile: (rel, bytes) => {
      const to = join(DIST, 'game', ...rel.split('/'));
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, bytes);
    },
    log: (line) => console.log(line),
  });
  writeFileSync(join(DIST, 'game', 'builds.json'), `${JSON.stringify(manifestFor(current, previous), null, 2)}\n`);
  console.log(`[game-builds] current ${commit} (pv ${PROTOCOL_VERSION}, ${current.files.length} files, ${preload.length} preloaded)${previous ? `, previous ${previous.commit}` : ''}; ads.txt ${adsAtRoot ? 'at the root' : 'not configured'}`);
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
}
