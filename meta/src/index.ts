// THE META API / MATCHMAKING — boot (Story 13.3). Settings first (a missing
// required one exits here with one clear line), then Redis, then HTTP on
// 0.0.0.0 (a container must listen on every interface). SIGTERM / SIGINT close
// both so a container stop is quick rather than killed after the grace period.

import { readBuildInfo } from './buildInfo.js';
import { createApp } from './app.js';
import { logInfo } from './log.js';
import { connectRedis } from './redis.js';
import { loadSettings } from './settings.js';

const settings = loadSettings();
const build = readBuildInfo();
const redis = connectRedis(settings.redisUrl);
const app = createApp({ build });

const server = app.listen(settings.port, '0.0.0.0', () => {
  logInfo('meta.listen', {
    port: settings.port,
    region: settings.region,
    version: build.version,
    build: build.build,
    devKey: settings.devKey !== undefined,
    portalOrigins: settings.portalOrigins,
  });
});

function shutdown(signal: string): void {
  logInfo('meta.shutdown', { signal });
  server.close(() => {
    redis.disconnect();
    process.exit(0);
  });
  // Keep-alive sockets can hold close() open; never outlast the platform's grace.
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
