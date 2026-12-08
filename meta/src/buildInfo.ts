// What `/health` reports about this build (Story 13.3, AC 11).
//
// `version` is the root package.json's, read the way the game server reads it
// (server/src/app.config.ts): two levels up from this file, which holds for
// both src/ under tsx and dist/ when compiled — and for the image, which keeps
// the repo layout (/app/package.json, /app/meta/dist).
//
// `build` names the commit: HC_BUILD when the image or Compose sets it, else
// Render's RENDER_GIT_COMMIT, else "dev".

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface BuildInfo {
  version: string;
  build: string;
}

type BuildEnv = Readonly<Record<string, string | undefined>>;

/** The build id from an environment. Pure. */
export function buildId(env: BuildEnv): string {
  for (const key of ['HC_BUILD', 'RENDER_GIT_COMMIT']) {
    const v = env[key]?.trim();
    if (v) return v;
  }
  return 'dev';
}

/** The root package.json's version. */
export function readVersion(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const pkg = JSON.parse(readFileSync(resolve(here, '../../package.json'), 'utf-8')) as { version: string };
  return pkg.version;
}

export function readBuildInfo(env: BuildEnv = process.env): BuildInfo {
  return { version: readVersion(), build: buildId(env) };
}
