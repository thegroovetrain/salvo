// Inputs sent while the socket is down, through the REAL SDK Room: they must
// flush on reconnect as the same messages an open socket would have carried.
// The same for "this captain has loaded" (net/loaded.ts).
import { describe, expect, it, vi } from 'vitest';
import { Protocol, Room } from '@colyseus/sdk';
import { MSG, type InputMsg } from '@salvo/shared';
import { sendInput } from '../net/inputSend';
import { gameBuilt } from '../net/loaded';

const input = (seq: number): InputMsg => ({
  seq, throttle: 1, rudder: -0.5, aim: seq / 7, fireSeq: seq, aimDist: 300.25, slot: 0,
  fireT: 0, actSeq: 0, act: 0, hornSeq: 0, held: seq % 2 === 0, sec: false,
});

function roomOn(isOpen: boolean): { room: Room; sent: Uint8Array[]; connection: { isOpen: boolean } } {
  const room = new Room('arena');
  const sent: Uint8Array[] = [];
  const connection = { isOpen, send: (d: Uint8Array) => void sent.push(d.slice()) }; // a socket copies on send
  room.connection = connection as unknown as Room['connection'];
  return { room, sent, connection };
}

/** The server's JOIN_ROOM on a reconnected socket: the SDK acknowledges it,
 *  then flushes its queue. */
function rejoin(on: ReturnType<typeof roomOn>): void {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  on.connection.isOpen = true;
  const text = (s: string): number[] => [s.length, ...new TextEncoder().encode(s)];
  const joinRoom = new Uint8Array([Protocol.JOIN_ROOM, ...text('token'), ...text('none'), 0]);
  (on.room as unknown as { onMessageCallback(e: { data: Uint8Array }): void }).onMessageCallback({ data: joinRoom });
  vi.restoreAllMocks();
}

describe('gameBuilt', () => {
  it('said while the socket is down, it flushes intact behind the inputs, and is said again after the join', async () => {
    const live = roomOn(true);
    gameBuilt(live.room);
    const [loaded] = live.sent;

    const down = roomOn(false);
    (down.room as unknown as { joinedAtTime: number }).joinedAtTime = 1; // it had joined: this is a reconnect
    gameBuilt(down.room);
    sendInput(down.room, MSG.input, input(300)); // reuses the SDK's scratch buffer
    rejoin(down);
    await Promise.resolve();
    expect(down.sent[0]).toEqual(new Uint8Array([Protocol.JOIN_ROOM]));
    expect(down.sent[1]).toEqual(loaded);
    expect(down.sent.at(-1)).toEqual(loaded);
    expect(down.sent).toHaveLength(4);
  });
});

describe('sendInput', () => {
  it('inputs queued while the socket is down flush intact', () => {
    const inputs = [input(1), input(2), input(300)];
    const live = roomOn(true);
    inputs.forEach((m) => sendInput(live.room, MSG.input, m));

    const down = roomOn(false);
    inputs.forEach((m) => sendInput(down.room, MSG.input, m));
    expect(down.sent).toHaveLength(0);

    rejoin(down);

    expect(down.sent.slice(1)).toEqual(live.sent);
  });
});
