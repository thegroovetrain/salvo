// WIP corpus probe
import { writeFileSync } from 'node:fs';
import { getMessageBytes, Protocol } from '@colyseus/core';
import { CONFIG, MSG, zoneGroups, type FrameMsg } from '@salvo/shared';
import { World } from '../../src/game/world.js';
import { Match, type MatchHooks } from '../../src/game/match.js';
import { buildFrame, DropSendLedger } from '../../src/game/frames.js';

const seed = Number(process.argv[2] ?? 7);
const seconds = Number(process.argv[3] ?? 400);
const out = process.argv[4];
const observers = 4;
const hooks: MatchHooks = { lock() {}, unlock() {}, broadcastResults() {}, requeue() {}, disconnect() {} };
const zoneSeeds = Array.from({ length: zoneGroups(CONFIG.zone) }, (_, i) => (seed * 7919 + i * 104729) >>> 0);
const world = new World(seed, CONFIG.map.playerCap, CONFIG.zone, { zoneSeeds, pseudonymSeed: 0x51ed270b, dispersionKey: new Uint8Array(32).fill(7) });
const match = new Match(world, { countdownMs: 1000, resultsMs: 1000, joinWindowMs: 0, minHumans: 1 }, hooks);
world.addShip('Ab3dE6gH9', 'CAP-01', 'captain', undefined, undefined, undefined);
for (let i = 1; i < CONFIG.map.playerCap; i += 1) world.addBot(undefined, undefined);
match.notifyRosterChanged();
const ids = [...world.ships.keys()].slice(1, 1 + observers);
const ledger = new DropSendLedger();
// An observer's own exactly-once books, swapped in for the frame: the bot's brain already spent the ship's.
const books = new Map(ids.map((id) => [id, { seenBallistics: new Set<string>(), torpDirs: new Map<string, number>() }]));
type Books = { seenBallistics: Set<string>; torpDirs: Map<string, number> };
function frameFor(id: string): FrameMsg {
  const ship = world.ships.get(id) as unknown as Books | undefined;
  const mine = books.get(id) as Books;
  if (!ship) return buildFrame(world, id, match.phase, ledger.memoFor(id));
  const held = { s: ship.seenBallistics, t: ship.torpDirs };
  ship.seenBallistics = mine.seenBallistics; ship.torpDirs = mine.torpDirs;
  const f = buildFrame(world, id, match.phase, ledger.memoFor(id));
  ship.seenBallistics = held.s; ship.torpDirs = held.t;
  return f;
}
const sizeOf = (f: unknown) => getMessageBytes.raw(Protocol.ROOM_DATA, MSG.frame, f).byteLength;
const sizes: number[] = []; const spec: number[] = [];
const parts = new Map<string, number>();
const corpus: string[] = [];
const add = (k: string, n: number) => parts.set(k, (parts.get(k) ?? 0) + n);
for (let i = 0; i < seconds * 20 && match.phase !== 'finished'; i += 1) {
  world.step(); match.update();
  if (match.phase !== 'active') continue;
  for (const id of ids) {
    const f = JSON.parse(JSON.stringify(frameFor(id))) as FrameMsg;
    const n = sizeOf(f);
    (f.spec ? spec : sizes).push(n);
    if (!f.spec) {
      for (const [k, v] of Object.entries(f)) {
        if (k === 'you') for (const [a, b] of Object.entries(v as object)) add(`you.${a}`, sizeOf({ [a]: b }) - 4);
        else if (k === 'events') for (const e of v as { k: string }[]) { add(`ev.${e.k}`, sizeOf(e) - 3); add(`#${e.k}`, 1); }
        else add(k, sizeOf({ [k]: v }) - 4);
      }
      add('#contacts', f.contacts.length); add('#mines', f.mines.length);
    }
    if (out) corpus.push(JSON.stringify(f));
  }
}
const q = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.floor(p * (a.length - 1))];
for (const [n, a] of [['fogged', sizes], ['spectator', spec]] as const) if (a.length) console.log(n, a.length, 'mean', (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1), 'p50', q(a, .5), 'p95', q(a, .95), 'max', q(a, 1));
for (const [k, v] of [...parts].sort((a, b) => b[1] - a[1])) console.log(k.padEnd(20), (v / sizes.length).toFixed(2));
if (out) writeFileSync(out, corpus.join('\n'));
