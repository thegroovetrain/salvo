// THE META API / MATCHMAKING — boot (Story 13.3). Settings first (a missing
// required one exits here with one clear line), then Redis, then the link
// (match forming and results intake), then HTTP on 0.0.0.0 (a container must
// listen on every interface). SIGTERM / SIGINT close everything so a container
// stop is quick rather than killed after the grace period.

import { randomUUID } from 'node:crypto';
import { readBuildInfo } from './buildInfo.js';
import { createApp } from './app.js';
import { MatchFormer } from './formMatch.js';
import { createMetaLinkPort } from './linkRedis.js';
import { logInfo, logWarn } from './log.js';
import { openDoor } from './play.js';
import { connectRedis } from './redis.js';
import { liveServers } from './registry.js';
import { ResultsIntake } from './results.js';
import { loadSettings } from './settings.js';

const settings = loadSettings();
const build = readBuildInfo();
const redis = connectRedis(settings.redisUrl);

// THIS COPY'S ID: new on every boot. It names the list its "host this match"
// replies come back on and its place in the results consumer group. It is
// plumbing, not state — any copy can still answer any request (AC 6).
const metaId = randomUUID();
const port = createMetaLinkPort({
  commands: redis,
  replies: connectRedis(settings.redisUrl, 'replies'),
  results: connectRedis(settings.redisUrl, 'results'),
});
const log = { info: logInfo, warn: logWarn };
const former = new MatchFormer({ port, metaId, region: settings.region, log });
const intake = new ResultsIntake({ port, metaId, log });
former.start();
intake.start();

const app = createApp({
  build,
  portalOrigins: settings.portalOrigins,
  play: { former, door: openDoor },
  dev: settings.devOptions ? { former, servers: () => liveServers(port), metaId } : undefined,
});

const server = app.listen(settings.port, '0.0.0.0', () => {
  logInfo('meta.listen', {
    port: settings.port,
    region: settings.region,
    version: build.version,
    build: build.build,
    metaId,
    devKey: settings.devKey !== undefined,
    devOptions: settings.devOptions,
    portalOrigins: settings.portalOrigins,
  });
});

function shutdown(signal: string): void {
  logInfo('meta.shutdown', { signal });
  server.close(() => {
    void Promise.allSettled([former.stop(), intake.stop()]).then(() => {
      port.close();
      redis.disconnect();
      process.exit(0);
    });
  });
  // Keep-alive sockets can hold close() open; never outlast the platform's grace.
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
