// BUILDING THE MATCH'S MAP FROM ITS SEED, off the main thread: the page keeps
// answering the server's pings and taking its messages meanwhile. A browser
// whose worker cannot be made, or fails, builds the same map on the main
// thread instead.

import { generateMap, type GameMap } from '@salvo/shared';

/** One map being built. */
export interface MapBuild {
  readonly seed: number;
  /** Never settles once cancelled. */
  readonly map: Promise<GameMap>;
  /** Stop, and let the worker go. Harmless once the map is there. */
  cancel(): void;
}

/** Start building the map of `seed`. */
export function startMapBuild(seed: number): MapBuild {
  let worker: Worker | null = null;
  const cancel = (): void => {
    worker?.terminate();
    worker = null;
  };
  const map = new Promise<GameMap>((resolve, reject) => {
    const onMainThread = (why: unknown): void => {
      cancel();
      console.warn('[net] the map worker failed: building the map on the main thread', why);
      try {
        resolve(generateMap(seed));
      } catch (err) {
        reject(err as Error);
      }
    };
    try {
      // The literal `new Worker(new URL(…))` is what Vite emits the file from.
      worker = new Worker(new URL('./mapWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<GameMap>) => {
        cancel();
        resolve(e.data);
      };
      worker.onerror = (e) => {
        e.preventDefault(); // reported here, once
        onMainThread(e.message || 'its file did not load');
      };
      worker.onmessageerror = () => onMainThread('its answer could not be read');
      worker.postMessage(seed);
    } catch (err) {
      onMainThread(err);
    }
  });
  // A build started early may fail before anybody waits for it; the one who
  // waits still gets the failure.
  map.catch(() => undefined);
  return { seed, map, cancel };
}
