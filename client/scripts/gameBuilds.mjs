#!/usr/bin/env node
// THE POST-BUILD STEP (Story 13.4, spec R1 + R6). `npm run build -w client`
// runs the site build (→ client/dist), then the game build (→
// client/dist/game/<commit>), then this:
//
//   1. the game document: dist/game/<commit>/play/index.html MOVES to
//      dist/play/index.html (its asset URLs already name /game/<commit>/);
//   2. ads.txt: the game build emits it beside the game (the ad loader rides
//      the game document only); it moves to dist/ads.txt — and the step FAILS
//      unless ads.txt is at the root exactly when VITE_ADSENSE_CLIENT is set;
//   3. the previous build: brought in from the live Portal named by
//      HC_PREVIOUS_BUILDS_FROM (gameBuildsLib.mjs `bringPrevious`);
//   4. dist/game/builds.json: { current: { commit, files }, previous? }.
//
// The commit is read back from dist/build.txt, which the site build wrote with
// the same rule (vite.config.ts `buildCommit`) the game build's folder used.

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { bringPrevious, manifestFor } from './gameBuildsLib.mjs';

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

// 1. the game document to /play/
mkdirSync(join(DIST, 'play'), { recursive: true });
renameSync(gameDoc, join(DIST, 'play', 'index.html'));
rmdirSync(join(gameDir, 'play'));

// 2. ads.txt to the root, and the iff that guards it
const gameAds = join(gameDir, 'ads.txt');
if (existsSync(gameAds)) renameSync(gameAds, join(DIST, 'ads.txt'));
const adsClient = (loadEnv('production', CLIENT, 'VITE_').VITE_ADSENSE_CLIENT ?? '').trim();
const adsAtRoot = existsSync(join(DIST, 'ads.txt'));
if (adsAtRoot !== (adsClient !== '')) {
  fail(adsClient === ''
    ? 'dist/ads.txt exists but VITE_ADSENSE_CLIENT is empty'
    : 'VITE_ADSENSE_CLIENT is set but no ads.txt was emitted (malformed id, or the game document took no ad head)');
}

// 3. the previous build, 4. the manifest
const current = { commit, files: listFiles(gameDir) };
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
  console.log(`[game-builds] current ${commit} (${current.files.length} files)${previous ? `, previous ${previous.commit}` : ''}; ads.txt ${adsAtRoot ? 'at the root' : 'not configured'}`);
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
}
