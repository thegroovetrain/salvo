// Types for gameBuildsLib.mjs, so the client's vitest suite can import it type-checked.

export interface BuildEntry {
  commit: string;
  files: string[];
}

export interface BuildsManifest {
  current: BuildEntry;
  previous?: BuildEntry;
}

export interface FetchLike {
  (url: string): Promise<{ ok: boolean; status: number; text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer> }>;
}

export function parseEntry(raw: unknown, label: string): BuildEntry;
export function parseManifest(raw: unknown): BuildsManifest;
export function manifestFor(current: BuildEntry, previous: BuildEntry | undefined): BuildsManifest;
export function fetchLiveManifest(origin: string, fetchImpl: FetchLike): Promise<BuildsManifest | null>;
export function bringPrevious(opts: {
  origin: string | undefined;
  ours: string;
  fetchImpl: FetchLike;
  writeFile: (pathUnderGameDir: string, bytes: Uint8Array) => Promise<void> | void;
  log: (line: string) => void;
}): Promise<BuildEntry | undefined>;
export function adsTxtProblem(facts: { configured: boolean; atRoot: boolean; inGameDir: boolean }): string | null;
