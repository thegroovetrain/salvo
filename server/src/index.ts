import { listen } from '@colyseus/tools';
import { generateId, matchMaker } from 'colyseus';
import appConfig from './app.config.js';
import { createAccountWriter, getGameVersion, setAccountWriter } from './game/accountWriter.js';
import { startLink } from './link.js';
import { ARENA_ROOM, type ArenaMaker } from './linkHost.js';
import { foldArenaLoad } from './linkLoad.js';
import { createLinkPort } from './linkRedis.js';
import { createLogger } from './log.js';
import { createMapStockPort } from './mapRedis.js';
import { LinkedMapSource, setMapSource } from './mapSource.js';
import { arenaCount, localPlayers, roomTick, serverLoad } from './metrics.js';
import { loadServerSettings } from './serverSettings.js';

const port = Number(process.env.PORT) || 2567;

/** The matchmaker's own handle for a room it created: metadata, never a Room. */
type RoomCache = Awaited<ReturnType<typeof matchMaker.createRoom>>;

/**
 * The three matchmaker calls "host this match" makes (D8: only createRoom /
 * reserveMultipleSeatsFor / buildSeatReservation, never a Room instance). The
 * session ids are minted here, by the game server, with Colyseus's own
 * generator.
 */
const arenaMaker: ArenaMaker<RoomCache> = {
  create: (options) => matchMaker.createRoom(ARENA_ROOM, options),
  reserve: (arena, seats) => matchMaker.reserveMultipleSeatsFor(arena, seats),
  seat: (arena, sessionId) => matchMaker.buildSeatReservation(arena, sessionId),
  newSessionId: () => generateId(),
  // By id, through the matchmaker: the room's own disconnect(), which with no
  // client aboard disposes it at once.
  dispose: async (roomId) => {
    await matchMaker.remoteRoomCall(roomId, 'disconnect');
  },
};

const server = await listen(appConfig, port);

// THE LINK (Story 13.3): only with REDIS_URL set. Started AFTER the server
// listens, so an announced server is one a browser can already reach.
const settings = loadServerSettings();
if (settings.link !== undefined && settings.publicAddress !== undefined) {
  const linkPort = createLinkPort(settings.link.redisUrl);
  await linkPort.ready(5000);
  // THE MAPS: a linked server makes none. Every arena takes a finished map
  // from the map maker's stock, or asks it for one (mapSource.ts) — set before
  // the link starts, so no match is ever hosted on the local source.
  const mapPort = createMapStockPort(settings.link.redisUrl);
  setMapSource(new LinkedMapSource({ port: mapPort, serverId: matchMaker.processId, log: createLogger({}) }));
  const link = startLink({
    port: linkPort,
    maker: arenaMaker,
    log: createLogger({}),
    // Colyseus's process id: unique for this process's life, and the same id a
    // seat's `processId` carries.
    serverId: matchMaker.processId,
    address: settings.publicAddress,
    region: settings.region,
    name: settings.name,
    build: settings.build,
    version: getGameVersion(),
    capacity: settings.link.capacity,
    // Read on the announce beat, off the tick: the whole server's tick — what
    // the admission gate judges (epic-13 amendment 15).
    load: () => ({ matches: arenaCount(), players: localPlayers(), load: serverLoad() }),
    // One match's step: read once a minute, for the `link.load` line.
    roomTick,
    // The humans aboard and the per-mode split, from each arena's own listing
    // (what the Meta API's `/liveness` adds up across the stack).
    census: async () => foldArenaLoad(await matchMaker.query({ name: ARENA_ROOM })),
  });
  // Every finished match's record now goes over the link.
  const writer = createAccountWriter(link.sendRecord);
  setAccountWriter(writer);
  // A stop (SIGTERM): leave the registry at once so no new match is sent here
  // and answer what is already on the way with `stopping`; then Colyseus ENDS
  // EVERY RUNNING MATCH AT ONCE — it does not run them out. Its shutdown
  // (@colyseus/core 0.18.13 Server.mjs:174-190 → MatchMaker.mjs:383-405,
  // lockAndDisposeAll :358-381) calls each room's onBeforeShutdown, whose
  // default (Room.mjs:423-428) is disconnect(SERVER_SHUTDOWN); ArenaRoom does
  // not override it. Then the records already finished are sent and the link
  // hangs up.
  server.onBeforeShutdown(() => link.stop());
  server.onShutdown(async () => {
    await writer.flush();
    linkPort.close();
    mapPort.close();
  });
} else {
  // Booting with no REDIS_URL is allowed — the smokes that boot their own
  // server use it — but such a server is in no registry: say so once.
  createLogger({}).warn('link.off', { reason: 'REDIS_URL is not set: this game server is not linked and will host no match' });
}
