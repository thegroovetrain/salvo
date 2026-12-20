// The binary wire as the room uses it: frames out through `FrameWire` and a
// real FrameDecoder, inputs in through Colyseus's own byte dispatch.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { getMessageBytes, Protocol } from '@colyseus/core';
import { ClientState } from 'colyseus';
import { FrameDecoder, MSG, encodeInput, type FrameMsg, type InputMsg, type MatchPhase } from '@salvo/shared';
import { World } from '../game/world.js';
import { buildFrame } from '../game/frames.js';
import { FrameWire } from '../game/frameWire.js';
import { INPUT_RATE_CAP, neutralInput } from '../game/inputs.js';
import { ArenaRoom } from '../rooms/ArenaRoom.js';

const CRATE = { id: 'd1', x: 0, y: 0, kind: 'xp' as const };

/** One client: its frames go through the room's ledger and its own decoder. */
class Seat {
  decoder = new FrameDecoder();
  constructor(
    readonly id: string,
    private readonly world: World,
    private readonly wire: FrameWire,
  ) {}

  /** Build, encode, decode; returns what was sent, having checked it arrived exact. */
  frame(phase: MatchPhase): FrameMsg {
    const sent = buildFrame(this.world, this.id, phase, this.wire.memoFor(this.id));
    expect(this.decoder.decode(this.wire.encode(this.id, sent))).toEqual(sent);
    return sent;
  }
}

describe('FrameWire', () => {
  it('real battle frames arrive exactly as built, through a reconnect, a fresh page and a switch to the spectator view and back', () => {
    const w = new World(11);
    const wire = new FrameWire();
    const seats = ['a', 'b', 'c'].map((id) => {
      w.addShip(id, id.toUpperCase(), 'captain', undefined, undefined, undefined);
      return new Seat(id, w, wire);
    });
    for (let i = 0; i < 9; i += 1) w.addBot(undefined, undefined);
    // Everyone in one brawl, so the frames carry contacts, shells and damage.
    [...w.ships.values()].forEach((s, i) => {
      const at = (2 * Math.PI * i) / w.ships.size;
      Object.assign(s.state, { x: 450 * Math.cos(at), y: 450 * Math.sin(at) });
    });
    w.drops.set(CRATE.id, CRATE);
    w.startZone();

    const [a, b, c] = seats;
    const seen = { contacts: 0, events: 0, fogged: 0, spec: 0 };
    for (let tick = 0; tick < 200; tick += 1) {
      w.step();
      if (tick === 70) wire.reset(a.id); // the SDK's own reconnect: the decoder is kept
      if (tick === 90) {
        wire.reset(b.id); // a refreshed page holds nothing
        b.decoder = new FrameDecoder();
      }
      for (const s of seats) {
        const f = s.frame(s === c && tick >= 100 && tick < 150 ? 'finished' : 'active');
        seen.contacts += f.contacts.length;
        seen.events += f.events.length;
        seen[f.spec ? 'spec' : 'fogged'] += 1;
      }
    }
    for (const n of Object.values(seen)) expect(n).toBeGreaterThan(0);
  });

  it('a reset brings the whole crate list back to a client that holds nothing', () => {
    const w = new World(11);
    w.map.islands.length = 0;
    const me = w.addShip('a', 'A', 'captain', undefined, undefined, undefined).state;
    w.drops.set(CRATE.id, { ...CRATE, x: me.x + 200, y: me.y });
    const wire = new FrameWire();
    const seat = new Seat('a', w, wire);
    expect(seat.frame('active').drops).toHaveLength(1);
    expect('drops' in seat.frame('active')).toBe(false);
    wire.reset('a');
    seat.decoder = new FrameDecoder();
    expect(seat.frame('active').drops).toHaveLength(1);
  });
});

// --- inputs in ---------------------------------------------------------------

interface Booted {
  world: World;
  clock: unknown;
  clients: unknown[];
  onCreate(options: object): void;
  onDispose(): void;
  _onMessage(client: unknown, buffer: Uint8Array): void;
}

describe('input bytes, through the room', () => {
  let room: Booted;
  afterEach(() => {
    room.onDispose();
    vi.restoreAllMocks();
  });

  /** A real onCreate (so the real registration), without a transport. */
  function boot(): { send(bytes: Uint8Array): void; input(): InputMsg | undefined } {
    vi.spyOn(performance, 'now').mockReturnValue(0); // one rate window
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const r = new ArenaRoom() as unknown as Booted & Record<string, unknown>;
    r.lock = r.unlock = r.disconnect = vi.fn(() => Promise.resolve());
    r.setTimestep = vi.fn();
    r.clock = { currentTime: 0, setInterval: vi.fn(), setTimeout: vi.fn() };
    r.clients = [];
    r.onCreate({});
    r.world.addShip('a', 'A', 'captain', undefined, undefined, undefined);
    room = r;
    const client = { sessionId: 'a', state: ClientState.JOINED, leave: vi.fn() };
    return {
      send: (bytes) => r._onMessage(client, getMessageBytes.raw(Protocol.ROOM_DATA_BYTES, MSG.input, undefined, bytes)),
      input: () => r.world.inputs.get('a'),
    };
  }

  const msg = (seq: number): InputMsg => ({ ...neutralInput(), seq, throttle: 1, aimDist: 300.25, fireSeq: seq });

  it('a valid input lands; garbage is dropped', () => {
    const { send, input } = boot();
    send(encodeInput(msg(1)));
    expect(input()).toEqual(msg(1));
    send(new Uint8Array());
    send(encodeInput(msg(2)).subarray(0, 5));
    send(new Uint8Array(400).fill(0xff));
    send(encodeInput({ ...msg(3), slot: -1 })); // well-formed bytes, bad value: sanitizeInput's to refuse
    expect(input()).toEqual(msg(1));
  });

  it('garbage counts against the rate cap: past it an honest click is shed and only its helm lands', () => {
    const { send, input } = boot();
    for (let i = 0; i < INPUT_RATE_CAP; i += 1) send(new Uint8Array([0xff]));
    send(encodeInput(msg(1)));
    expect(input()).toMatchObject({ seq: 1, throttle: 1, fireSeq: 0 });
  });
});
