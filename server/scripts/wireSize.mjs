#!/usr/bin/env node
// Wire-size probe — entry point (epic-14 amendment 3, binary game messages).
// A DIAGNOSTIC: it compares the two wire formats on one machine and is never a
// performance verdict.
//
// One offline bot match (no sockets): for four bot observers it builds the
// frame a human in that seat would be sent, every tick, and reports the bytes
// of the old MessagePack message beside the binary one (wire/frame.ts), the
// encode and decode time of each, where the binary bytes go, the same for
// inputs, and how many frames did not come back exactly (must be 0, else
// exit 1). See batchsim/wireSize.ts.
//
// Usage:
//   HC_DEV_OPTIONS=1 node server/scripts/wireSize.mjs [--seed 7] [--seconds 600]
//
// Like tickCost.mjs this only gates and re-execs into the TS implementation
// through the workspace's tsx, from source (batchsim/tsconfig.json maps
// @salvo/shared onto shared/src).

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

if (process.env.HC_DEV_OPTIONS !== '1') {
  console.error('wireSize: refusing to run without HC_DEV_OPTIONS=1 — a dev-only diagnostic.');
  process.exit(1);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const tsx = path.join(repo, 'node_modules/.bin/tsx');
const tsconfig = path.join(here, 'batchsim/tsconfig.json');
const entry = path.join(here, 'batchsim/wireSize.ts');

const result = spawnSync(tsx, ['--tsconfig', tsconfig, entry, ...process.argv.slice(2)], { stdio: 'inherit', env: process.env });
if (result.error) console.error(`wireSize: could not launch tsx at ${tsx}: ${result.error.message}`);
process.exit(result.status ?? 1);
