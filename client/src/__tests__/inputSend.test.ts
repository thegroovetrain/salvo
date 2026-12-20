// Inputs sent while the socket is down, through the REAL SDK Room: they must
// flush on reconnect as the same messages an open socket would have carried.
import { describe, expect, it, vi } from 'vitest';
import { Protocol, Room } from '@colyseus/sdk';
import { MSG, type InputMsg } from '@salvo/shared';
import { sendInput } from '../net/inputSend';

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

describe('sendInput', () => {
  it('inputs queued while the socket is down flush intact', () => {
    const inputs = [input(1), input(2), input(300)];
    const live = roomOn(true);
    inputs.forEach((m) => sendInput(live.room, MSG.input, m));

    const down = roomOn(false);
    inputs.forEach((m) => sendInput(down.room, MSG.input, m));
    expect(down.sent).toHaveLength(0);

    // The server's JOIN_ROOM: the SDK acknowledges it, then flushes its queue.
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    down.connection.isOpen = true;
    const text = (s: string): number[] => [s.length, ...new TextEncoder().encode(s)];
    const joinRoom = new Uint8Array([Protocol.JOIN_ROOM, ...text('token'), ...text('none'), 0]);
    (down.room as unknown as { onMessageCallback(e: { data: Uint8Array }): void }).onMessageCallback({ data: joinRoom });
    vi.restoreAllMocks();

    expect(down.sent.slice(1)).toEqual(live.sent);
  });
});
