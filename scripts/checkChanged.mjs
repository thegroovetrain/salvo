#!/usr/bin/env node
// THE GATE FOR WHAT A CHANGE TOUCHES (Eric 2026-12-10, epic-13 amendment 33).
//
// The five workspaces are four separate programs plus the sim they share, so a
// change only needs the checks of the workspaces it touches and of everything
// that depends on them:
//
//   shared/                        -> every workspace (all of them run the sim)
//   maps/ | meta/ | server/ | client/ -> that workspace: type-check + tests
//   package-lock.json (beyond its
//   "version" lines), tsconfig*.json -> every workspace (deps and compiler setup;
//                                     a version bump alone does not count)
//   anything else                  -> lint only (docs, records, scripts, deploy files)
//
// Lint always runs whole (one config, seconds). `npm run check` stays the full
// gate. "Changed" = the branch against its merge base with origin/development
// (override: --base <ref>), plus uncommitted and untracked files.
//
// Usage: npm run check:changed [-- --base <ref>] [-- --dry-run]

import { execFileSync, spawnSync } from 'node:child_process';

const WORKSPACES = ['shared', 'maps', 'meta', 'server', 'client'];
const EVERYTHING = /^(shared\/|tsconfig[^/]*\.json$)/;

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean);
}

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : process.argv[i + 1];
}

/** Every file this branch changes, committed or not, and whether its
 *  dependencies changed. */
export function changedFiles(base) {
  const mergeBase = git(['merge-base', 'HEAD', base])[0];
  const files = new Set([
    ...git(['diff', '--name-only', mergeBase, 'HEAD']),
    ...git(['diff', '--name-only', 'HEAD']),
    ...git(['ls-files', '--others', '--exclude-standard']),
  ]);
  return { files: [...files], deps: depsChanged(mergeBase) };
}

/** Did the lockfile change beyond its `"version"` lines (a dependency change)? */
function depsChanged(mergeBase) {
  const diff = execFileSync('git', ['diff', '-U0', mergeBase, '--', 'package-lock.json'], { encoding: 'utf8' });
  return diff
    .split('\n')
    .filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---)/.test(l))
    .some((l) => !/^[+-]\s*"version":/.test(l));
}

/** The workspaces whose type-check and tests a set of changed files needs. */
export function workspacesFor(files, deps = false) {
  if (deps || files.some((f) => EVERYTHING.test(f))) return [...WORKSPACES];
  return WORKSPACES.filter((w) => w !== 'shared' && files.some((f) => f.startsWith(`${w}/`)));
}

function run(label, cmd, args) {
  console.log(`\n=== ${label}: ${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, { stdio: 'inherit' });
  if (res.status !== 0) {
    console.error(`\n✗ ${label} failed`);
    process.exit(res.status ?? 1);
  }
}

function main() {
  const base = argValue('--base') ?? 'origin/development';
  const { files, deps } = changedFiles(base);
  const targets = workspacesFor(files, deps);
  console.log(`check:changed against ${base}: ${files.length} changed file(s)`);
  console.log(`workspaces to check: ${targets.length > 0 ? targets.join(', ') : 'none (lint only)'}`);
  if (process.argv.includes('--dry-run')) return;
  run('lint', 'npm', ['run', 'lint']);
  for (const w of targets) {
    run(`${w} type-check`, 'npx', ['tsc', '--noEmit', '-p', `${w}/tsconfig.json`]);
    run(`${w} tests`, 'npm', ['test', '-w', w]);
  }
  console.log('\n✓ check:changed passed');
}

if (import.meta.url === `file://${process.argv[1]}`) main();
