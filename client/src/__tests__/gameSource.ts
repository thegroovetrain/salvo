// THE GAME CLIENT'S SOURCE, AS ONE STRING — for the wiring tests that pin a
// call site by reading the code (the game's modules build a Pixi stage and hold
// a live socket, so they cannot be imported under jsdom).
//
// Until Story 13.5 that code was one file, `main.ts`; it now lives in the
// modules under `src/game/`, with `main.ts` a thin page entry. The scans are
// about WHAT the game wires, not which file holds it, so they read all of it.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(process.cwd(), 'src');

/** Every module under `src/game/` (sorted, top level) followed by `main.ts`. */
export function gameSource(): string {
  const dir = join(SRC, 'game');
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.ts'))
    .sort()
    .map((f) => join(dir, f));
  return [...files, join(SRC, 'main.ts')].map((f) => readFileSync(f, 'utf8')).join('\n');
}
