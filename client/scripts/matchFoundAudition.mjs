// THE "MATCH FOUND!" AUDITION (Story 13.5, epic-13 amendment 39 g).
//
//   node client/scripts/matchFoundAudition.mjs --out <path.html> [--selftest]
//
// Builds ONE self-contained HTML page from the REAL client audio modules
// (audio/synth/render.ts, recipe.ts, master.ts and the shipped candidate
// recipes) with esbuild, the same way soundAudition.mjs builds the big page.
// Every candidate is a sound already in the game, shortened where it ran long.
// Eric plays them, picks one (or none) and pastes the picks line back; nothing
// ships until he picks.
//
// --selftest opens the built page in headless Chromium AND WebKit (both muted,
// see perfLib.mjs), presses every Play button, and reads the page's own level
// tap (an AnalyserNode after the volume) while it sounds; it also renders each
// candidate offline. Exits non-zero on any silent candidate or page error.

import { writeFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, REPO, launchMuted } from './perfLib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
/** Quieter than this (≈ -60 dBFS) is silent. */
const SILENT_PEAK = 0.001;

// --- the page's code: bundled from the real modules ---------------------------

const ENTRY = String.raw`
import { Synth } from '../src/audio/synth/render.js';
import { createMasterChain } from '../src/audio/synth/master.js';
import { planShot } from '../src/audio/synth/recipe.js';
import { AIRDROP_CHIME } from '../src/audio/synth/candidates/round3.js';
import { HORN_BELL, HORN_WHISTLE } from '../src/audio/synth/candidates/hornVoices.js';
import { LEVEL_UP } from '../src/audio/synth/candidates/signals.js';

const FAMILY = { family: 'matchFound', maxVoices: 4 };
const recipeOf = (slot) => slot.candidates[0].recipe;

/** Scale a layer's pitch (oscillator, filters, modes) and move its start. */
function shifted(layer, ratio, startMs) {
  const f = (v) => (typeof v === 'number' ? v * ratio : v);
  const source = layer.source.kind === 'osc' ? { ...layer.source, freq: f(layer.source.freq) } : layer.source;
  const filters = layer.filters?.map((x) => ({ ...x, freq: f(x.freq) }));
  const modes = layer.modes ? { ...layer.modes, f0: layer.modes.f0 * ratio } : undefined;
  return { ...layer, source, filters, modes, startMs: (layer.startMs ?? 0) + startMs };
}
const withEnv = (layers, env) => layers.map((l) => ({ ...l, env: { ...l.env, ...env } }));

const ding = recipeOf(LEVEL_UP);
const CANDIDATES = [
  {
    id: 'coin-ting',
    label: 'Coin ting',
    from: 'The airdrop pickup chime ("Coin ting"), exactly as it plays in the game.',
    recipe: { ...recipeOf(AIRDROP_CHIME), ...FAMILY },
  },
  {
    id: 'bell-two',
    label: 'Ship’s bell, two strikes',
    from: 'The Bell horn ("ding-ding"), its ring cut short so it ends inside 1.5 s.',
    recipe: { ...recipeOf(HORN_BELL), ...FAMILY, layers: withEnv(recipeOf(HORN_BELL).layers, { tauMs: 160 }) },
  },
  {
    id: 'ding-ding-up',
    label: 'Ready ding, twice, rising',
    from: 'The level-earned "ready" ding, struck twice, the second a step higher.',
    recipe: { ...ding, ...FAMILY, layers: [...ding.layers, ...ding.layers.map((l) => shifted(l, 4 / 3, 150))] },
  },
  {
    id: 'whistle-toot',
    label: 'Short whistle toot',
    from: 'The Whistle horn (deep steam whistle), held for a quarter second instead of 1.3 s.',
    recipe: { ...recipeOf(HORN_WHISTLE), ...FAMILY, layers: withEnv(recipeOf(HORN_WHISTLE).layers, { holdMs: 250 }) },
  },
];
const lengthOf = (c) => planShot(c.recipe, () => 0.5).lengthS;

// --- the rig: master chain -> volume -> level tap -> speakers ----------------
let rig = null;
function getRig() {
  if (rig) return rig;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  const master = createMasterChain(ctx);
  const volume = ctx.createGain();
  volume.gain.value = Number(slider.value) / 100;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  master.output.connect(volume);
  volume.connect(analyser);
  analyser.connect(ctx.destination);
  rig = { ctx, master, volume, analyser, synth: new Synth(ctx, master.input), buf: new Float32Array(analyser.fftSize) };
  startMeter();
  return rig;
}
function peakNow() {
  rig.analyser.getFloatTimeDomainData(rig.buf);
  let p = 0;
  for (const v of rig.buf) p = Math.max(p, Math.abs(v));
  return p;
}

const $ = (id) => document.getElementById(id);
const status = $('status');
const slider = $('volume');
const dB = (v) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) + ' dB' : 'silent');

// The level meter: a bar on a 60 dB scale plus a held-peak readout.
let shown = 0;
function startMeter() {
  const bar = $('meter-fill');
  const tick = () => {
    const p = peakNow();
    shown = Math.max(p, shown * 0.9);
    const fill = shown > 0 ? Math.max(0, Math.min(1, 1 + (20 * Math.log10(shown)) / 60)) : 0;
    bar.style.width = (fill * 100).toFixed(1) + '%';
    $('meter-db').textContent = dB(shown);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** Watch the level tap for ms; resolve with the loudest sample seen. */
function watchPeak(ms) {
  return new Promise((done) => {
    let peak = 0;
    const t = setInterval(() => (peak = Math.max(peak, peakNow())), 15);
    setTimeout(() => {
      clearInterval(t);
      done(peak);
    }, ms);
  });
}

window.__peaks = {};
async function play(c) {
  const r = getRig();
  await r.ctx.resume();
  const result = r.synth.playResult(c.recipe);
  if (result !== 'played') {
    status.textContent = 'Could not play ' + c.label + ' (' + result + ').';
    return;
  }
  status.textContent = 'Playing: ' + c.label + ' …';
  const peak = await watchPeak(lengthOf(c) * 1000 + 300);
  window.__peaks[c.id] = peak;
  status.textContent = peak > 0.001
    ? 'Played: ' + c.label + ' — loudest ' + dB(peak) + '. If the meter moved but you heard nothing, the tab or computer is muted.'
    : 'Played: ' + c.label + ' — but the meter read silence.';
}

async function testTone() {
  const r = getRig();
  await r.ctx.resume();
  const o = r.ctx.createOscillator();
  const g = r.ctx.createGain();
  o.frequency.value = 440;
  const t = r.ctx.currentTime;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.25, t + 0.02);
  g.gain.setValueAtTime(0.25, t + 0.5);
  g.gain.linearRampToValueAtTime(0, t + 0.55);
  o.connect(g).connect(r.volume);
  o.start(t);
  o.stop(t + 0.6);
  status.textContent = 'Test tone: half a second at 440 Hz.';
}

/** Offline render through the same master chain; peak of the whole render. */
async function offlinePeak(id) {
  const c = CANDIDATES.find((x) => x.id === id);
  const rate = 48000;
  const len = Math.ceil((lengthOf(c) + 0.3) * rate);
  const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new Off(1, len, rate);
  const master = createMasterChain(ctx);
  master.output.connect(ctx.destination);
  new Synth(ctx, master.input).playResult(c.recipe, { rand: () => 0.5 });
  const buf = await ctx.startRendering();
  const data = buf.getChannelData(0);
  let p = 0;
  for (const v of data) p = Math.max(p, Math.abs(v));
  return p;
}

// --- the page ----------------------------------------------------------------
function picksLine() {
  const pick = document.querySelector('input[name=pick]:checked');
  $('picks').value = 'match-found: ' + (pick ? pick.value : 'none');
}

function build() {
  const list = $('list');
  for (const c of CANDIDATES) {
    const row = document.createElement('div');
    row.className = 'cand';
    row.innerHTML =
      '<button class="play" type="button">Play</button>' +
      '<div class="text"><div class="name"></div><div class="from"></div></div>' +
      '<label class="pick"><input type="radio" name="pick"> Pick</label>';
    row.querySelector('.play').id = 'play-' + c.id;
    row.querySelector('.play').addEventListener('click', () => play(c));
    row.querySelector('.name').textContent = c.label + '  ·  ' + c.id + '  ·  ' + lengthOf(c).toFixed(2) + ' s';
    row.querySelector('.from').textContent = 'From: ' + c.from;
    const radio = row.querySelector('input');
    radio.value = c.id;
    radio.addEventListener('change', picksLine);
    list.appendChild(row);
  }
  const none = $('pick-none');
  none.addEventListener('change', picksLine);
  $('tone').addEventListener('click', testTone);
  slider.addEventListener('input', () => {
    $('volume-v').textContent = slider.value + '%';
    if (rig) rig.volume.gain.value = Number(slider.value) / 100;
  });
  $('copy').addEventListener('click', async () => {
    const f = $('picks');
    f.select();
    try {
      await navigator.clipboard.writeText(f.value);
    } catch {
      document.execCommand('copy');
    }
    status.textContent = 'Copied: ' + f.value;
  });
  picksLine();
}
build();
window.__mf = { ids: CANDIDATES.map((c) => c.id), lengths: Object.fromEntries(CANDIDATES.map((c) => [c.id, lengthOf(c)])), offlinePeak };
`;

const CSS = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; background: #0b1118; color: #e6edf3; font: 16px/1.45 system-ui, -apple-system, Segoe UI, sans-serif; }
main { max-width: 860px; margin: 0 auto; padding: 32px 24px 48px; }
h1 { font-size: 28px; margin: 0 0 8px; }
p { margin: 0 0 16px; color: #b8c4d0; }
.bar { display: flex; flex-wrap: wrap; gap: 16px; align-items: center; padding: 14px 16px; background: #131c26; border: 1px solid #243242; border-radius: 8px; margin-bottom: 16px; }
.bar label { display: flex; gap: 10px; align-items: center; }
#volume { width: 180px; }
.meter { width: 220px; height: 16px; background: #1c2a38; border-radius: 4px; overflow: hidden; }
#meter-fill { height: 100%; width: 0; background: #4fd18b; }
#meter-db { min-width: 80px; font-variant-numeric: tabular-nums; }
#status { min-height: 48px; padding: 12px 16px; background: #131c26; border-left: 4px solid #4fd18b; border-radius: 4px; margin-bottom: 20px; }
.cand { display: flex; gap: 16px; align-items: center; padding: 14px 16px; border: 1px solid #243242; border-radius: 8px; margin-bottom: 10px; background: #0f1822; }
.text { flex: 1; }
.name { font-weight: 600; font-size: 18px; }
.from { color: #b8c4d0; }
button { font: inherit; font-size: 16px; padding: 10px 18px; border-radius: 6px; border: 1px solid #3a5068; background: #1b2a3a; color: #e6edf3; cursor: pointer; }
button:hover { background: #243a50; }
button.play { min-width: 88px; background: #1f4d36; border-color: #2f7a52; }
.pick { display: flex; gap: 8px; align-items: center; white-space: nowrap; }
input[type=radio] { width: 18px; height: 18px; }
.picks { display: flex; gap: 12px; align-items: center; margin-top: 20px; }
#picks { flex: 1; font: 16px ui-monospace, Menlo, monospace; padding: 10px 12px; background: #131c26; color: #e6edf3; border: 1px solid #3a5068; border-radius: 6px; }
`;

const BODY = `
<main>
  <h1>Match found! &mdash; pick a sound</h1>
  <p>Four takes, each built from a sound already in the game and played through the game's real sound code. Pick one, or "None of these", then copy the line at the bottom and paste it back.</p>
  <div class="bar">
    <button id="tone" type="button">Test tone</button>
    <label>Volume <input id="volume" type="range" min="0" max="100" value="80"> <span id="volume-v">80%</span></label>
    <label>Level <span class="meter"><span id="meter-fill" style="display:block"></span></span> <span id="meter-db">silent</span></label>
  </div>
  <div id="status" role="status" aria-live="polite">Sound is off until you press a button.</div>
  <div id="list"></div>
  <div class="cand"><div class="text"><div class="name">None of these</div></div><label class="pick"><input id="pick-none" type="radio" name="pick" value="none" checked> Pick</label></div>
  <div class="picks"><input id="picks" readonly aria-label="Picks line"><button id="copy" type="button">Copy</button></div>
</main>`;

// --- build --------------------------------------------------------------------

function parseArgs(argv) {
  const args = { out: null, selftest: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--selftest') args.selftest = true;
    else if (argv[i] === '--out') args.out = resolve(argv[++i] ?? '');
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  if (!args.out) throw new Error('--out <path.html> is required');
  return args;
}

async function bundle() {
  const esbuild = await import('esbuild');
  const result = await esbuild.build({
    stdin: { contents: ENTRY, resolveDir: HERE, sourcefile: 'matchFoundEntry.ts', loader: 'ts' },
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2020',
    minify: true,
    write: false,
    legalComments: 'none',
    alias: { '@salvo/shared': join(REPO, 'shared', 'src', 'index.ts') },
    define: { __APP_VERSION__: JSON.stringify('audition'), __HC_PERF__: 'false' },
    logLevel: 'warning',
  });
  return result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
}

async function build(out) {
  const js = await bundle();
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Match found! sound audition</title><style>${CSS}</style></head>
<body>${BODY}<script>${js}</script></body></html>
`;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log(`wrote ${out} (${(statSync(out).size / 1024).toFixed(1)} KiB)`);
  return html;
}

// --- self-test ----------------------------------------------------------------

const db = (v) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) : '-inf');

async function testEngine(pw, engine, html) {
  const browser = await launchMuted(pw, engine, { headless: true, args: engine === 'chromium' ? ['--autoplay-policy=no-user-gesture-required'] : [] });
  try {
    const page = await browser.newPage();
    const errors = [];
    const requests = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('request', (r) => {
      if (!/^(data|about|blob):/.test(r.url())) requests.push(r.url());
    });
    await page.setContent(html);
    const { ids, lengths } = await page.evaluate(() => ({ ids: window.__mf.ids, lengths: window.__mf.lengths }));
    const rows = [];
    await page.click('#tone');
    await page.waitForTimeout(300);
    const toneDb = await page.textContent('#meter-db');
    for (const id of ids) {
      await page.click(`#play-${id}`);
      await page.waitForFunction((i) => window.__peaks[i] !== undefined, id, { timeout: 10000 });
      const live = await page.evaluate((i) => window.__peaks[i], id);
      const offline = await page.evaluate((i) => window.__mf.offlinePeak(i), id);
      rows.push({ engine, id, lengthS: lengths[id], live, offline, status: await page.textContent('#status') });
    }
    return { rows, errors, requests, toneDb };
  } finally {
    await browser.close();
  }
}

async function selftest(html) {
  const pw = await loadPlaywright();
  if (!pw) throw new Error('playwright-core could not be loaded');
  let bad = 0;
  for (const engine of ['chromium', 'webkit']) {
    const { rows, errors, requests, toneDb } = await testEngine(pw, engine, html);
    console.log(`\n${engine}: test tone meter reading ${toneDb}`);
    console.log(`${'candidate'.padEnd(14)} length s  live peak (dB)       offline peak (dB)    verdict`);
    for (const r of rows) {
      const ok = r.live > SILENT_PEAK && r.offline > SILENT_PEAK && r.offline <= 1;
      if (!ok) bad++;
      console.log(
        `${r.id.padEnd(14)} ${r.lengthS.toFixed(2).padStart(8)}  ${r.live.toFixed(3)} (${db(r.live).padStart(6)})   ${r.offline.toFixed(3)} (${db(r.offline).padStart(6)})   ${ok ? 'ok' : 'FAIL'}`,
      );
    }
    for (const e of errors) console.log(`  page error: ${e}`);
    for (const q of requests) console.log(`  request: ${q}`);
    bad += errors.length + requests.length;
  }
  if (bad) process.exitCode = 1;
  console.log(`\n${bad ? `${bad} failures` : 'all candidates sound in both engines'}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const html = await build(args.out);
  if (args.selftest) await selftest(html);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
