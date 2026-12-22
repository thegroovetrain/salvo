// THE MAP MAKER — boot. A program of its own: it makes finished maps and keeps
// a stock of them in Redis for the game servers (shared/src/mapStock.ts is the
// whole contract). No port, no HTTP, no other setting than REDIS_URL. Settings
// first (a missing one exits here with one clear line), then Redis, then the
// loop. SIGTERM / SIGINT let the map being made finish, then exit.

import { MAP_VERSION } from '@salvo/shared';
import { logInfo, logWarn } from './log.js';
import { MapMaker } from './maker.js';
import { createMapsPort } from './mapsRedis.js';
import { loadSettings } from './settings.js';

/** How long the first pass waits for the connections, ms: longer, and the loop
 *  starts anyway and says that Redis is away. */
const REDIS_BOOT_WAIT_MS = 5000;
/** Never outlast the platform's grace, ms. */
const STOP_LIMIT_MS = 5000;

const settings = loadSettings();
const port = createMapsPort(settings.redisUrl);
const maker = new MapMaker({ port, log: { info: logInfo, warn: logWarn } });

function shutdown(signal: string): void {
  logInfo('maps.shutdown', { signal });
  setTimeout(() => process.exit(0), STOP_LIMIT_MS).unref();
  void maker.stop().then(() => {
    port.close();
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

logInfo('maps.start', { mapVersion: MAP_VERSION });
void port.ready(REDIS_BOOT_WAIT_MS).then(() => maker.start());
