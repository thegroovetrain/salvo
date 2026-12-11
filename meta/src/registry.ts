// THE REGISTRY (Story 13.3, AC 16 / AC 10) — the live game servers, read from
// their announcements. Nothing is cached in this copy: every read asks Redis,
// so two Meta API copies always agree and a stopped server is gone from both
// the moment its announcement expires.
//
// An announcement is another program's word, so it is checked field by field
// before it is believed; one that does not parse is skipped, never trusted in
// part.

import { LINK_KEYS, LINK_VERSION, isLinkId, type GameServerAnnouncement, type LinkModeCount } from '@salvo/shared';
import type { MetaLinkPort } from './linkPort.js';

type Bag = Record<string, unknown>;

/** host[:port][/path] — never a scheme, a query or credentials. */
const BARE_ADDRESS = /^[A-Za-z0-9.-]+(:\d{1,5})?(\/[A-Za-z0-9._~/-]*)?$/;

function isCount(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

function isMs(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function isText(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= 128;
}

function readTick(v: unknown): GameServerAnnouncement['tick'] | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const { p50, p95, max } = v as Bag;
  return isMs(p50) && isMs(p95) && isMs(max) ? { p50, p95, max } : undefined;
}

function identityOk(b: Bag): boolean {
  return b.v === LINK_VERSION && isLinkId(b.id) && typeof b.address === 'string' && BARE_ADDRESS.test(b.address);
}

function labelsOk(b: Bag): boolean {
  return isText(b.region) && isText(b.build) && isText(b.version) && isCount(b.pv);
}

function loadOk(b: Bag): boolean {
  // `open` is the server's own admission gate (epic-13 amendment 15): an
  // announcement that does not say is not believed either way.
  return isCount(b.capacity) && b.capacity >= 1 && isCount(b.matches) && isCount(b.players) && typeof b.open === 'boolean';
}

function fieldsOk(b: Bag): boolean {
  return identityOk(b) && labelsOk(b) && loadOk(b);
}

function readModeCount(v: unknown): LinkModeCount | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const { players, games } = v as Bag;
  return isCount(players) && isCount(games) ? { players, games } : undefined;
}

function readModes(v: unknown): GameServerAnnouncement['modes'] | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const standard = readModeCount((v as Bag).standard);
  const soloVsAi = readModeCount((v as Bag).soloVsAi);
  return standard !== undefined && soloVsAi !== undefined ? { standard, soloVsAi } : undefined;
}

/** One announcement, or undefined when it is not one. Pure. */
export function parseAnnouncement(raw: string | null): GameServerAnnouncement | undefined {
  if (raw === null) return undefined;
  let b: unknown;
  try {
    b = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof b !== 'object' || b === null) return undefined;
  const bag = b as Bag;
  const tick = readTick(bag.tick);
  const load = readTick(bag.load);
  const modes = readModes(bag.modes);
  if (tick === undefined || load === undefined || modes === undefined) return undefined;
  if (!fieldsOk(bag)) return undefined;
  return {
    v: LINK_VERSION,
    id: bag.id as string,
    address: bag.address as string,
    region: bag.region as string,
    // Optional: a missing or malformed name drops the name alone (the list
    // falls back to the region), never the server.
    ...(isText(bag.name) ? { name: bag.name } : {}),
    build: bag.build as string,
    version: bag.version as string,
    pv: bag.pv as number,
    capacity: bag.capacity as number,
    matches: bag.matches as number,
    players: bag.players as number,
    tick,
    load,
    open: bag.open as boolean,
    modes,
  };
}

/** Every live game server, as this copy sees Redis right now. */
export async function liveServers(port: MetaLinkPort): Promise<GameServerAnnouncement[]> {
  const ids = (await port.serverIds(LINK_KEYS.serverIndex)).filter(isLinkId);
  if (ids.length === 0) return [];
  const raws = await port.getMany(ids.map((id) => LINK_KEYS.server(id)));
  const live: GameServerAnnouncement[] = [];
  for (const [i, raw] of raws.entries()) {
    const server = parseAnnouncement(raw);
    // The announcement must be the one filed under its own id.
    if (server !== undefined && server.id === ids[i]) live.push(server);
    // An expired one: tidy the index. Best effort — the index is only a
    // shortcut, the announcement keys are the truth.
    else if (raw === null) void port.forgetServer(LINK_KEYS.serverIndex, LINK_KEYS.server(ids[i]), ids[i]).catch(() => undefined);
  }
  return live.sort((a, b) => a.id.localeCompare(b.id));
}
