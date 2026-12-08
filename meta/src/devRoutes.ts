// THE DEV-ONLY ROUTES (Story 13.3, AC 1) — mounted ONLY when the Meta API runs
// with HC_DEV_OPTIONS=1, the game server's own dev-door convention. They exist
// for the opening test (scripts/stackSmoke.mjs), which has to see the link from
// the outside without reaching into Redis:
//
//   GET  /dev/servers   the registry as THIS copy sees it
//   POST /dev/host      host a match for N scripted captains — on a NAMED game
//                       server, or the one server choice picks — and return
//                       the seats
//   GET  /dev/queue     the queue's live counts as THIS copy reads them (the
//                       seam `/liveness` will read the queue through)
//   GET  /dev/lobbies   how many captains are aboard open lobbies, as THIS
//                       copy reads it (the same seam, for the lobbies)
//
// With HC_DEV_KEY set they sit behind the door's key like every play route.
// Never set HC_DEV_OPTIONS on a deployed service: `/dev/host` creates a match
// for whoever asks.

import type { Request, RequestHandler, Response, Router } from 'express';
import express from 'express';
import {
  CONFIG,
  DEFAULT_CLASS_ID,
  DEFAULT_HORN_ID,
  DEFAULT_SHIFT,
  LINK_MATCH_MODES,
  isLinkId,
  type GameServerAnnouncement,
  type HostCaptain,
  type LinkMatchMode,
} from '@salvo/shared';
import type { FormRequest } from './formMatch.js';
import type { Former } from './play.js';

export interface DevDeps {
  former: Former;
  /** THE DOOR (AC 7): with a dev key set, the dev routes need it too. */
  door: RequestHandler;
  servers: () => Promise<GameServerAnnouncement[]>;
  metaId: string;
  /** The queue's live counts; absent = `/dev/queue` is not mounted. */
  queue?: () => Promise<object>;
  /** The lobbies' live count; absent = `/dev/lobbies` is not mounted. */
  lobbies?: () => Promise<number>;
}

type Bag = Record<string, unknown>;

function captainCount(raw: unknown): number | undefined {
  if (raw === undefined) return 2;
  if (typeof raw !== 'number' || !Number.isInteger(raw)) return undefined;
  return raw >= 1 && raw <= CONFIG.map.playerCap ? raw : undefined;
}

function scriptedCaptains(n: number): HostCaptain[] {
  return Array.from({ length: n }, (_, i) => ({
    name: `DEV-${i + 1}`,
    cls: DEFAULT_CLASS_ID,
    horn: DEFAULT_HORN_ID,
    shift: DEFAULT_SHIFT,
  }));
}

function modeOf(raw: unknown): LinkMatchMode | undefined {
  return raw === undefined ? 'standard' : LINK_MATCH_MODES.find((m) => m === raw);
}

/** The form request a `/dev/host` body asks for, or undefined when it is not
 *  one. Pure. */
export function devHostRequest(body: Bag): FormRequest | undefined {
  const n = captainCount(body.captains);
  const mode = modeOf(body.mode);
  if (n === undefined || mode === undefined) return undefined;
  if (body.server !== undefined && !isLinkId(body.server)) return undefined;
  return {
    mode,
    botFill: body.botFill === true,
    mapSeed: typeof body.mapSeed === 'number' ? body.mapSeed : undefined,
    captains: scriptedCaptains(n),
    serverId: body.server,
  };
}

export function devRouter(deps: DevDeps): Router {
  const router = express.Router();
  router.use(deps.door);
  router.use(express.json({ limit: '4kb' }));

  router.get('/servers', async (_req: Request, res: Response) => {
    res.json({ metaId: deps.metaId, servers: await deps.servers() });
  });

  router.post('/host', async (req: Request, res: Response) => {
    const body: unknown = req.body;
    const request = typeof body === 'object' && body !== null ? devHostRequest(body as Bag) : undefined;
    if (request === undefined) {
      res.status(400).json({ error: 'not a /dev/host request' });
      return;
    }
    const result = await deps.former.form(request);
    res.status(result.ok ? 200 : 503).json({ metaId: deps.metaId, ...result });
  });

  const queue = deps.queue;
  if (queue !== undefined) {
    router.get('/queue', async (_req: Request, res: Response) => {
      try {
        res.json({ metaId: deps.metaId, ...(await queue()) });
      } catch {
        res.status(503).json({ error: 'the queue could not be read' });
      }
    });
  }

  const lobbies = deps.lobbies;
  if (lobbies !== undefined) {
    router.get('/lobbies', async (_req: Request, res: Response) => {
      try {
        res.json({ metaId: deps.metaId, aboard: await lobbies() });
      } catch {
        res.status(503).json({ error: 'the lobbies could not be read' });
      }
    });
  }

  return router;
}
