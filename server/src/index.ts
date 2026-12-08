import { listen } from '@colyseus/tools';
import { generateId, matchMaker } from 'colyseus';
import appConfig from './app.config.js';
import { createAccountWriter, getGameVersion, setAccountWriter } from './game/accountWriter.js';
import { startLink } from './link.js';
import type { ArenaMaker } from './linkHost.js';
import { foldArenaLoad } from './linkLoad.js';
import { createLinkPort } from './linkRedis.js';
import { createLogger } from './log.js';
import { arenaCount, metricsPayload } from './metrics.js';
import { ARENA_ROOM } from './rooms/formArena.js';
import { loadServerSettings } from './serverSettings.js';

const port = Number(process.env.PORT) || 2567;

/** The matchmaker's own handle for a room it created: metadata, never a Room. */
type RoomCache = Awaited<ReturnType<typeof matchMaker.createRoom>>;

/**
 * The three matchmaker calls "host this match" makes — the same three
 * formArena makes (D8: only createRoom / reserveMultipleSeatsFor /
 * buildSeatReservation, never a Room instance). The session ids are minted
 * here, by the game server, with Colyseus's own generator.
 */
const arenaMaker: ArenaMaker<RoomCache> = {
  create: (options) => matchMaker.createRoom(ARENA_ROOM, options),
  reserve: (arena, seats) => matchMaker.reserveMultipleSeatsFor(arena, seats),
  seat: (arena, sessionId) => matchMaker.buildSeatReservation(arena, sessionId),
  newSessionId: () => generateId(),
};

const server = await listen(appConfig, port);

// THE LINK (Story 13.3): only with REDIS_URL set. Started AFTER the server
// listens, so an announced server is one a browser can already reach.
const settings = loadServerSettings();
if (settings.link !== undefined && settings.publicAddress !== undefined) {
  const linkPort = createLinkPort(settings.link.redisUrl);
  await linkPort.ready(5000);
  const link = startLink({
    port: linkPort,
    maker: arenaMaker,
    log: createLogger({}),
    // Colyseus's process id: unique for this process's life, and the same id a
    // seat's `processId` carries.
    serverId: matchMaker.processId,
    address: settings.publicAddress,
    region: settings.region,
    build: settings.build,
    version: getGameVersion(),
    capacity: settings.link.capacity,
    load: () => {
      const m = metricsPayload();
      return { matches: arenaCount(), players: m.players, tick: { p50: m.tick.p50, p95: m.tick.p95, max: m.tick.max } };
    },
    // The humans aboard and the per-mode split, from each arena's own listing
    // (what `/liveness` has always counted from).
    census: async () => foldArenaLoad(await matchMaker.query({ name: ARENA_ROOM })),
  });
  // Every finished match's record now goes over the link.
  const writer = createAccountWriter(link.sendRecord);
  setAccountWriter(writer);
  // A stop (SIGTERM): leave the registry at once so no new match is sent here,
  // let Colyseus run the matches out, then send what is left and hang up.
  server.onBeforeShutdown(() => link.stop());
  server.onShutdown(async () => {
    await writer.flush();
    linkPort.close();
  });
}
