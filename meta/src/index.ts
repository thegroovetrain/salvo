// THE META API / MATCHMAKING — boot (Story 13.3). Settings first (a missing
// required one exits here with one clear line), then Redis, then the link
// (match forming and results intake), then the queue and the lobbies (each a
// step ticker and its streams), then HTTP on 0.0.0.0 (a container must listen on every interface).
// SIGTERM / SIGINT close everything so a container stop is quick rather than
// killed after the grace period.

import { randomUUID } from 'node:crypto';
import { readBuildInfo } from './buildInfo.js';
import { createApp } from './app.js';
import { createCountersPort } from './countersRedis.js';
import { createGate } from './createThrottle.js';
import { keyDoor } from './door.js';
import { MatchFormer } from './formMatch.js';
import { createMetaLinkPort } from './linkRedis.js';
import { createLobbyPort } from './lobbyRedis.js';
import { LOBBY_TIMING, LobbyService } from './lobbyService.js';
import { LobbyStreams } from './lobbyStreams.js';
import { logInfo, logWarn } from './log.js';
import { createPushPort } from './pushRedis.js';
import { queueFillSettings } from './queueFill.js';
import { createQueuePort } from './queueRedis.js';
import { QueueService } from './queueService.js';
import { QueueStreams } from './queueStreams.js';
import { connectRedis } from './redis.js';
import { LiveCounts } from './liveness.js';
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

// THE QUEUE. Its state is in Redis; this copy adds a step ticker (which only
// ever acts under the queue's lock) and the streams of the browsers connected
// to it. `events` is the one subscribing connection, shared by every channel.
const push = createPushPort({ commands: redis, events: connectRedis(settings.redisUrl, 'events') });
const queueStore = createQueuePort(redis);
const queue = new QueueService({
  store: queueStore,
  push,
  former,
  fill: queueFillSettings({ HC_QUEUE_BOT_FILL: settings.queueBotFill }),
  log,
});
const queueStreams = new QueueStreams({ store: queueStore, push, cfg: queue.cfg, log });
queue.start();
void queueStreams.start().catch((err: unknown) => {
  // The 1 Hz read still pushes everything; only the at-once nudge is missing
  // until the subscription is back (ioredis re-subscribes on reconnect).
  logWarn('queue.subscribe', { state: 'failed', message: err instanceof Error ? err.message : 'unknown' });
});

// THE LOBBIES, the same way: state in Redis, a step ticker under the lobbies'
// own lock, and the streams of the members connected to this copy.
const lobbyStore = createLobbyPort(redis);
const lobbies = new LobbyService({ store: lobbyStore, push, former, log });
const lobbyStreams = new LobbyStreams({ store: lobbyStore, push, log, recordTtlMs: LOBBY_TIMING.recordTtlMs });
lobbies.start();
void lobbyStreams.start().catch((err: unknown) => {
  logWarn('lobby.subscribe', { state: 'failed', message: err instanceof Error ? err.message : 'unknown' });
});

// THE DOOR (AC 7): the dev key on every play, queue and lobby route (open when
// no key is set), and the per-IP create throttle, counted in Redis so every
// copy shares one count.
const door = keyDoor(settings.devKey);
const counters = createCountersPort(redis);
const admitCreate = createGate({ counters, limit: settings.soloCreateLimit, log });

// THE LIVE COUNTS (AC 11): the queue and the lobbies from their own state, the
// games and players from the game servers' announcements, the home viewers
// from Redis.
const servers = () => liveServers(port);
const live = new LiveCounts({ servers, queue: () => queue.liveCounts(), lobbies: () => lobbies.aboard(), counters });

const app = createApp({
  build,
  portalOrigins: settings.portalOrigins,
  proxyHops: settings.proxyHops,
  play: { former, door, admitCreate },
  queue: { queue, streams: queueStreams, door },
  lobby: { lobbies, streams: lobbyStreams, door, admitCreate },
  live: { live, servers },
  dev: settings.devOptions
    ? { former, door, servers, metaId, queue: () => queue.liveCounts(), lobbies: () => lobbies.aboard() }
    : undefined,
});

const server = app.listen(settings.port, '0.0.0.0', () => {
  logInfo('meta.listen', {
    port: settings.port,
    region: settings.region,
    version: build.version,
    build: build.build,
    metaId,
    devKey: settings.devKey !== undefined,
    soloCreateLimit: settings.soloCreateLimit,
    proxyHops: settings.proxyHops,
    devOptions: settings.devOptions,
    portalOrigins: settings.portalOrigins,
  });
});

function shutdown(signal: string): void {
  logInfo('meta.shutdown', { signal });
  // The open streams first: an HTTP server does not finish closing while a
  // response is still open. Their browsers reconnect to another copy.
  void queueStreams.stop();
  void lobbyStreams.stop();
  server.close(() => {
    void Promise.allSettled([queue.stop(), lobbies.stop(), former.stop(), intake.stop()]).then(() => {
      port.close();
      push.close();
      redis.disconnect();
      process.exit(0);
    });
  });
  // Keep-alive sockets can hold close() open; never outlast the platform's grace.
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
