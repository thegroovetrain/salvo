// ONE MAP ENTRY AS BYTES: gzip( v8.serialize( entry ) ). The format is the
// contract's (shared/src/mapStock.ts), where the reader's half is described too;
// a change here is a MAP_VERSION bump.

import { serialize } from 'node:v8';
import { gzipSync } from 'node:zlib';
import type { MapEntry } from '@salvo/shared';

/** Synchronous on purpose: this program has nothing else to do meanwhile. */
export function packEntry(entry: MapEntry): Uint8Array {
  return gzipSync(serialize(entry));
}
