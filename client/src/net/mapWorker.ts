// THE MAP WORKER: the match's map, built off the main thread. In: the seed.
// Out: the finished map. It runs shared's own generator, so the map is the one
// the server plays on. net/mapBuild.ts starts it and ends it.

import { generateMap } from '@salvo/shared';

self.onmessage = (e: MessageEvent<number>): void => {
  self.postMessage(generateMap(e.data));
};
