// THE WEBSITE NEVER REACHES THE GAME — the import graph (Story 13.4, AC 9, T8).
// Walks every import (static, re-export, side-effect and dynamic) from the
// site's one browser module, `src/site/main.ts`, through the client's own
// files, and fails if any file it reaches is the game (render/, stage/, app/,
// game/, net/connection*, main.ts) or imports Pixi or Colyseus. Dynamic
// imports with a literal specifier are followed, so the lazy chunks (the Play
// dialog, the lobby page, the ship picker) are inside the fence too; the game
// loader's `import(url)` names a URL, not a module, and is not followed. `@salvo/shared` is
// allowed and not followed. The ESLint block in eslint.config.js must list
// every client file this reaches (checked here too, so the fence cannot fall
// behind the graph).

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

const CLIENT = process.cwd();
const SRC = join(CLIENT, 'src');
const ENTRY = join(SRC, 'site', 'main.ts');

const FORBIDDEN_PACKAGES = [/^pixi\.js(\/|$)/, /^colyseus\.js(\/|$)/, /^@colyseus\//];

/** A relative specifier resolved to a client source file (`.js` → `.ts`). */
function resolveRelative(from: string, spec: string): string {
  const bare = resolve(dirname(from), spec.split('?')[0]);
  const candidates = [bare.replace(/\.js$/, '.ts'), bare, `${bare}.ts`, join(bare, 'index.ts')];
  const hit = candidates.find((c) => existsSync(c) && statSync(c).isFile());
  if (hit === undefined) throw new Error(`cannot resolve ${spec} from ${relative(CLIENT, from)}`);
  return hit;
}

interface Graph {
  files: Set<string>;
  packages: Map<string, string[]>;
}

/** Every client file reachable from the entry, and each bare import by importer. */
function walk(entry: string): Graph {
  const files = new Set<string>();
  const packages = new Map<string, string[]>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (files.has(file)) continue;
    files.add(file);
    if (!file.endsWith('.ts')) continue;
    const { importedFiles } = ts.preProcessFile(readFileSync(file, 'utf8'), true, true);
    for (const { fileName: spec } of importedFiles) {
      if (spec.startsWith('.')) queue.push(resolveRelative(file, spec));
      else packages.set(spec, [...(packages.get(spec) ?? []), relative(CLIENT, file)]);
    }
  }
  return { files, packages };
}

/** A reached file the site may not contain. */
function isGameFile(file: string): boolean {
  const rel = relative(SRC, file).split(sep).join('/');
  return /^(render|stage|app|game)\//.test(rel) || rel.startsWith('net/connection') || /^net\/map(Build|Worker)\./.test(rel) || rel === 'main.ts';
}

const graph = walk(ENTRY);

describe("the site's import graph", () => {
  it('reaches the site through more than its entry (the walk follows imports)', () => {
    expect(graph.files.size).toBeGreaterThan(1);
  });

  it('reaches no game file', () => {
    const bad = [...graph.files].filter(isGameFile).map((f) => relative(CLIENT, f));
    expect(bad).toEqual([]);
  });

  it('imports no Pixi and no Colyseus', () => {
    const bad = [...graph.packages].filter(([spec]) => FORBIDDEN_PACKAGES.some((re) => re.test(spec)));
    expect(bad).toEqual([]);
  });

  it("every reached client file is inside the ESLint fence's file list", () => {
    const config = readFileSync(join(CLIENT, '..', 'eslint.config.js'), 'utf8');
    const block = config.slice(config.indexOf('THE WEBSITE NEVER REACHES THE GAME'));
    const globs = [...block.slice(0, block.indexOf('rules:')).matchAll(/'(client\/src\/[^']+)'/g)].map((m) => m[1]);
    expect(globs.length).toBeGreaterThan(0);
    const covered = (rel: string): boolean =>
      globs.some((g) => (g.endsWith('/**/*.ts') ? rel.startsWith(g.slice(0, -'**/*.ts'.length)) : rel === g));
    const outside = [...graph.files].map((f) => relative(join(CLIENT, '..'), f).split(sep).join('/')).filter((rel) => rel.endsWith('.ts') && !covered(rel));
    expect(outside).toEqual([]);
  });
});

// THE BROWSER NEVER GETS THE CONTENT LOADER (Story 13.7). `client/src/content/`
// reads the Markdown pages from disk (`node:fs`) at build time; the game build
// once failed on Render because `seo/site.ts` (which reads them) was reached
// from the game through the ad head. Both browser entries are walked.
describe('the browser bundles reach no build-time-only module', () => {
  const entries = [ENTRY, join(SRC, 'main.ts')];
  for (const entry of entries) {
    const g = walk(entry);
    it(`${relative(CLIENT, entry)}: no client/src/content/ file, no seo/site.ts, no node: module`, () => {
      const bad = [...g.files]
        .map((f) => relative(SRC, f).split(sep).join('/'))
        .filter((rel) => rel.startsWith('content/') || rel === 'seo/site.ts');
      expect(bad).toEqual([]);
      expect([...g.packages.keys()].filter((spec) => spec.startsWith('node:'))).toEqual([]);
    });
  }
});
