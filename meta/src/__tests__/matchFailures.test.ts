// WHEN A START FAILS (Eric 2026-12-22: "if there are matchmaking failures,
// THERE NEED TO BE SERVER LOGS"). Two things: an ask's deadline — the open key
// lives as long as the Meta API really waits — and the line each failure
// leaves, joined to the game server's by the request id and to the captain's
// join by the start's own id.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FORM_FAILED_ERROR,
  LINK_TIMING,
  LINK_VERSION,
  PROTOCOL_VERSION,
  QUEUE_KIND,
  type HostCaptain,
  type HostMatchReply,
  type HostMatchRequest,
  type HostRefusal,
} from '@salvo/shared';
import { MatchFormer, type FormRequest } from '../formMatch.js';
import { errorText } from '../log.js';
import { createMetaLinkPort, type LinkConnections } from '../linkRedis.js';
import { LOBBY_TIMING } from '../lobbyService.js';
import { QUEUE_TIMING } from '../queueService.js';
import { FakeLink, announcement, memoryLog, seatsEveryone, type MemoryLog, type Responder } from './fakeLink.js';
import { FAILED, HOLD_MS, ScriptedFormer, captain, metaCopy, stepQueue, stepLobbies, until, world } from './harness.js';
import { askStream, bootHttp, closeAll, post } from './httpHarness.js';
import { countedDown, startedLobby } from './lobbyHarness.js';

const CAPTAIN: HostCaptain = { name: 'ADA', cls: 'bismarck', horn: 'standard', shift: 'boost' };
const SOLO: FormRequest = { mode: 'soloVsAi', botFill: true, captains: [CAPTAIN] };

interface Rig {
  link: FakeLink;
  log: MemoryLog;
  former: MatchFormer;
}

const formers: MatchFormer[] = [];

function rig(over: { hostTimeoutMs?: number; hostStartByMs?: number } = {}): Rig {
  const link = new FakeLink();
  const log = memoryLog();
  const former = new MatchFormer({ port: link, metaId: 'meta-a', region: 'us', log, replyWaitSec: 0.05, retryDelayMs: 10, ...over });
  former.start();
  formers.push(former);
  return { link, log, former };
}

const refusing = (id: string, reason: HostRefusal): Responder =>
  (r): HostMatchReply => ({ v: LINK_VERSION, id: r.id, ok: false, serverId: id, reason });

describe('an ask’s deadline', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(async () => {
    const stopping = Promise.all(formers.splice(0).map((f) => f.stop()));
    await vi.advanceTimersByTimeAsync(1000);
    await stopping;
    vi.useRealTimers();
  });

  /** A game server that takes `ms` to make the arena, and then — as the real
   *  one does — only answers if somebody is still waiting. */
  function slowServer(r: Rig, ms: number): void {
    const gs = announcement({ id: 'slow' });
    r.link.addServer(gs, (request) => {
      setTimeout(() => {
        if (r.link.isOpen(request.id)) r.link.reply(request.metaId, JSON.stringify(seatsEveryone(gs)(request)));
      }, ms);
      return null;
    });
  }

  it('seats the captain when the server takes longer than its start allowance but answers inside the wait', async () => {
    const r = rig();
    slowServer(r, 4000);
    expect(4000).toBeGreaterThan(LINK_TIMING.hostStartByMs);
    const forming = r.former.form(SOLO);
    await vi.advanceTimersByTimeAsync(LINK_TIMING.hostTimeoutMs);
    expect((await forming).ok).toBe(true);
  });

  it('a server that sees the key at its last moment still reaches the waiting asker', async () => {
    const r = rig();
    let request: HostMatchRequest | undefined;
    const gs = announcement({ id: 'gs1' });
    r.link.addServer(gs, (asked) => {
      request = asked;
      return null;
    });
    const forming = r.former.form(SOLO);
    await vi.advanceTimersByTimeAsync(0);
    const asked = request as HostMatchRequest;
    let waited = 0;
    while (r.link.isOpen(asked.id)) {
      await vi.advanceTimersByTimeAsync(10);
      waited += 10;
    }
    expect(waited).toBeLessThan(LINK_TIMING.hostTimeoutMs);
    r.link.reply(asked.metaId, JSON.stringify(seatsEveryone(gs)(asked)));
    await vi.advanceTimersByTimeAsync(0);
    expect((await forming).ok).toBe(true);
  });

  it('after a full timeout nobody is waiting: the key is gone, and a reply that comes anyway is logged by its request id', async () => {
    const r = rig();
    const gs = announcement({ id: 'silent' });
    r.link.addServer(gs, () => null);
    const forming = r.former.form(SOLO);
    await vi.advanceTimersByTimeAsync(LINK_TIMING.hostTimeoutMs);
    expect(await forming).toMatchObject({ ok: false, reason: 'timeout' });
    const { request } = r.link.pushed[0];
    expect(r.link.isOpen(request.id)).toBe(false);

    await vi.advanceTimersByTimeAsync(700);
    r.link.reply(request.metaId, JSON.stringify(seatsEveryone(gs)(request)));
    await vi.advanceTimersByTimeAsync(0);
    expect(r.log.of('link.reply.late').map((l) => l.fields)).toEqual([
      { requestId: request.id, serverId: 'silent', ok: true, arenaRoomId: 'room-silent', lateMs: 700 },
    ]);
  });

  it('an ask that never got out lets its key go, and says so with its ids', async () => {
    const r = rig();
    r.link.addServer(announcement({ id: 'gs1' }));
    let opened = '';
    const open = r.link.openRequest.bind(r.link);
    r.link.openRequest = (key, ttl) => {
      opened = key;
      return open(key, ttl);
    };
    r.link.pushRequest = () => Promise.reject(new Error('READONLY'));
    expect(await r.former.form(SOLO, { batchId: 'b1' })).toMatchObject({ ok: false, reason: 'error' });
    const [line] = r.log.of('form.failed');
    expect(line.fields).toMatchObject({ reason: 'error', message: 'READONLY', serverId: 'gs1', batchId: 'b1' });
    expect(opened).toContain(String(line.fields.requestId));
    expect(r.link.isOpen(String(line.fields.requestId))).toBe(false);
  });
});

describe('what a failed ask leaves in the log', () => {
  afterEach(async () => {
    await Promise.all(formers.splice(0).map((f) => f.stop()));
  });
  const quick = { hostTimeoutMs: 120, hostStartByMs: 80 };

  it('a timeout names the request the game server was sent, the server, and how long against what limit', async () => {
    const r = rig(quick);
    r.link.addServer(announcement({ id: 'silent' }), () => null);
    await r.former.form(SOLO, { batchId: 'b1' });
    const [line] = r.log.of('form.failed');
    expect(line.level).toBe('warn');
    expect(line.fields).toMatchObject({
      batchId: 'b1', requestId: r.link.pushed[0].request.id, serverId: 'silent', reason: 'timeout',
      limitMs: quick.hostTimeoutMs, mode: 'soloVsAi', captains: 1, refusals: [],
    });
    expect(Number(line.fields.elapsedMs)).toBeGreaterThanOrEqual(quick.hostTimeoutMs - 5);
  });

  it('with several servers asked, each refusal is traced, and the line is about the one that really failed', async () => {
    const r = rig();
    r.link.addServer(announcement({ id: 'a', matches: 0 }), refusing('a', 'full'));
    r.link.addServer(announcement({ id: 'b', matches: 1 }), refusing('b', 'failed'));
    r.link.addServer(announcement({ id: 'c', matches: 2 }), refusing('c', 'closed'));
    await r.former.form(SOLO);
    const [first, second, third] = r.link.pushed.map((p) => p.request.id);
    const [{ fields }] = r.log.of('form.failed');
    expect(fields).toMatchObject({ requestId: second, serverId: 'b' });
    expect(fields.refusals).toMatchObject([
      { serverId: 'a', requestId: first, reason: 'full' },
      { serverId: 'b', requestId: second, reason: 'failed' },
      { serverId: 'c', requestId: third, reason: 'closed' },
    ]);
  });

  it('no room anywhere is the match waiting: never a warning', async () => {
    const r = rig();
    r.link.addServer(announcement({ id: 'a' }), refusing('a', 'full'));
    await r.former.form(SOLO);
    expect(r.log.lines.filter((l) => l.level !== 'info')).toEqual([]);
  });

  it('a success carries its request id too', async () => {
    const r = rig();
    const gs = announcement({ id: 'gs1' });
    r.link.addServer(gs, seatsEveryone(gs));
    await r.former.form(SOLO, { batchId: 'b1' });
    const [line] = r.log.of('form');
    expect(line.level).toBe('info');
    expect(line.fields).toMatchObject({ batchId: 'b1', requestId: r.link.pushed[0].request.id });
    expect(typeof line.fields.elapsedMs).toBe('number');
  });

  it('a reply that is not believed is told apart from a timeout, and says what did not fit', async () => {
    const gs = announcement({ id: 'gs1' });
    const good = seatsEveryone(gs);
    const lies: Array<(r: HostMatchRequest) => string> = [
      (r) => JSON.stringify(seatsEveryone({ ...gs, address: 'elsewhere.test' })(r)),
      (r) => JSON.stringify({ ...good(r), serverId: 'other' }),
      (r) => JSON.stringify({ ...good(r), seats: [] }),
      (r) => JSON.stringify({ ...good(r), v: LINK_VERSION + 1 }),
      (r) => JSON.stringify({ ...good(r), seats: [{ name: 'arena' }] }),
      (r) => JSON.stringify({ v: LINK_VERSION, id: r.id, ok: false, serverId: gs.id, reason: 'whatever' }),
    ];
    const said = new Set<unknown>();
    for (const lie of lies) {
      const r = rig(quick);
      r.link.addServer(gs, (request) => {
        r.link.reply(request.metaId, lie(request));
        return null;
      });
      expect(await r.former.form(SOLO)).toMatchObject({ ok: false, error: FORM_FAILED_ERROR });
      const [{ fields }] = r.log.of('form.failed');
      expect(fields).toMatchObject({ reason: 'unbelieved', requestId: r.link.pushed[0].request.id });
      expect(fields.message).toBeTruthy();
      said.add(fields.message);
    }
    expect(said.size).toBe(lies.length);
  });

  it('a good reply after an unreadable one still seats the captain', async () => {
    const r = rig();
    const gs = announcement({ id: 'gs1' });
    r.link.addServer(gs, (request) => {
      r.link.reply(request.metaId, JSON.stringify({ v: LINK_VERSION, id: request.id }));
      return seatsEveryone(gs)(request);
    });
    expect((await r.former.form(SOLO)).ok).toBe(true);
  });
});

describe('one id follows a start from its join to its outcome', () => {
  it('Solo vs AI: the batch id, on every line', async () => {
    const w = world();
    const former = new MatchFormer({ port: w.link, metaId: 'm', region: 'us', log: memoryLog(), replyWaitSec: 0.02 });
    const spy = vi.spyOn(former, 'form').mockResolvedValue(FAILED);
    const a = metaCopy(w, { former });
    const ticket = await a.queue.solo(captain('SOLO'));
    await a.settle();
    const { batchId } = a.log.of('queue.solo')[0].fields;
    expect(batchId).toBeTruthy();
    expect(spy.mock.calls[0][1]).toEqual({ batchId });
    const [outcome] = a.log.of('queue.form');
    expect(outcome.level).toBe('warn');
    expect(outcome.fields).toMatchObject({ batchId, failed: 1 });
    expect(JSON.stringify(a.log.lines)).not.toContain(ticket);
  });

  it('a queue match: every join’s own id is on the ask and the outcome', async () => {
    const w = world();
    const a = metaCopy(w);
    const spy = vi.spyOn(w.former, 'form');
    const tickets = [await a.queue.join(captain('A')), await a.queue.join(captain('B'))];
    await a.settle();
    w.clock.advance(HOLD_MS);
    await w.queueStore.attend(tickets);
    await stepQueue(a);
    await stepQueue(a);
    const joinIds = a.log.of('queue.join').map((l) => l.fields.joinId);
    expect(new Set(joinIds).size).toBe(2);
    expect((spy.mock.calls[0] as unknown[])[1]).toMatchObject({ joinIds });
    expect(a.log.of('queue.form')[0]).toMatchObject({ level: 'info', fields: { joinIds, failed: 0 } });
    // The id is the log's: it never travels to a game server with the captain.
    expect(w.former.requests[0].captains.every((c) => !('joinId' in c))).toBe(true);
    for (const ticket of tickets) expect(JSON.stringify(a.log.lines)).not.toContain(ticket);
  });

  it('a private lobby: its lobby id, on the ask and the outcome', async () => {
    const w = world();
    w.former.answer = () => FAILED;
    const spy = vi.spyOn(w.former, 'form');
    const a = metaCopy(w);
    const { lobbyId } = await startedLobby(w, a);
    expect((spy.mock.calls[0] as unknown[])[1]).toEqual({ lobbyId });
    expect(a.log.of('lobby.form')[0]).toMatchObject({ level: 'warn', fields: { lobbyId, failed: 2 } });
  });

  it('a match its asking copy died over is named by the copy that fails it', async () => {
    const w = world();
    const dying = new ScriptedFormer();
    dying.hold = true;
    const a = metaCopy(w, { former: dying });
    const b = metaCopy(w);
    const { lobbyId } = await startedLobbyHeld(w, a, dying);
    await a.queue.solo(captain('SOLO'));
    await until(() => dying.requests.length === 2, 'both asks');
    w.clock.advance(Math.max(QUEUE_TIMING.formDeadlineMs, LOBBY_TIMING.formDeadlineMs));
    await b.queue.step();
    await stepLobbies(b);
    const { batchId } = a.log.of('queue.solo')[0].fields;
    expect(b.log.of('queue.formAbandoned')).toMatchObject([{ level: 'warn', fields: { batchId, affected: 1 } }]);
    expect(b.log.of('lobby.formAbandoned')).toMatchObject([{ level: 'warn', fields: { lobbyId, affected: 2 } }]);
    dying.release();
    await a.settle();
  });
});

describe('the doors', () => {
  afterEach(closeAll);

  it('a join Redis would not take answers 503 as before, and the error is in the log', async () => {
    const w = world();
    const s = await bootHttp(w);
    w.queueStore.down = true;
    const res = await post(s.base, '/queue/join', { pv: PROTOCOL_VERSION, kind: QUEUE_KIND.vsai, name: 'SECRETNAME' });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: FORM_FAILED_ERROR, kind: 'unavailable' });
    const [line] = s.copy.log.of('door.error');
    expect(line.level).toBe('error');
    expect(line.fields).toMatchObject({ route: 'queue/join', kind: 'vsai', status: 503, message: 'redis is down' });
    expect(JSON.stringify(s.copy.log.lines)).not.toContain('SECRETNAME');
  });

  it('a lobby create Redis would not take is logged the same way', async () => {
    const w = world();
    const s = await bootHttp(w);
    w.lobbyStore.down = true;
    expect((await post(s.base, '/lobby/create', { pv: PROTOCOL_VERSION })).status).toBe(503);
    expect(s.copy.log.of('door.error')[0].fields).toMatchObject({ route: 'lobby/create', message: 'redis is down' });
  });

  it('a stale bundle, a request that is not one, an unreadable body and a dead ticket each leave a line — without the ticket or the body', async () => {
    const s = await bootHttp(world());
    const ticket = 'DEADticketDEADticketDEADticket12';
    await post(s.base, '/queue/join', { pv: PROTOCOL_VERSION - 1, kind: QUEUE_KIND.casual });
    await post(s.base, '/queue/join', { pv: PROTOCOL_VERSION, kind: 'ranked' });
    await askStream(s.base, '/queue/stream', ticket);
    await askStream(s.base, '/lobby/stream', ticket);
    await post(s.base, '/queue/join', '{SECRETBODY');
    expect(s.copy.log.of('door.refused').map((l) => [l.fields.route, l.fields.refused])).toEqual([
      ['queue/join', 'version'],
      ['queue/join', 'bad-request'],
      ['queue/stream', 'gone'],
      ['lobby/stream', 'gone'],
    ]);
    expect(s.copy.log.of('door.unreadable')).toMatchObject([{ level: 'warn', fields: { path: '/queue/join', status: 400 } }]);
    const all = JSON.stringify(s.copy.log.lines);
    expect(all).not.toContain(ticket);
    expect(all).not.toContain('SECRETBODY');
  });

  it('ordinary play leaves no failure line: a code nobody holds, and a captain who leaves', async () => {
    const s = await bootHttp(world());
    await post(s.base, '/lobby/join', { pv: PROTOCOL_VERSION, code: 'ZZZZ' });
    const joined = (await (await post(s.base, '/queue/join', { pv: PROTOCOL_VERSION, kind: QUEUE_KIND.casual })).json()) as { ticket: string };
    await post(s.base, '/queue/leave', { ticket: joined.ticket });
    expect(s.copy.log.lines.filter((l) => l.level !== 'info')).toEqual([]);
  });
});

describe('over the Redis client', () => {
  /** Just the transaction `pushRequest` uses, answering with `replies`. */
  function transacting(replies: Array<[Error | null, unknown]>): LinkConnections {
    const chain = { rpush: () => chain, pexpire: () => chain, exec: () => Promise.resolve(replies) };
    return { commands: { multi: () => chain }, replies: {}, results: {} } as unknown as LinkConnections;
  }

  it('a push that failed inside its transaction is an error, not a wait for a reply', async () => {
    await expect(createMetaLinkPort(transacting([[new Error('WRONGTYPE'), null], [null, 0]])).pushRequest('k', '{}', 1)).rejects.toThrow('WRONGTYPE');
    await expect(createMetaLinkPort(transacting([[null, 1], [null, 1]])).pushRequest('k', '{}', 1)).resolves.toBeUndefined();
  });
});

describe('errorText', () => {
  it('never lets a Redis URL through', () => {
    const text = errorText(new Error('connect failed: rediss://user:hunter2@kv.internal:6379/0 refused'));
    expect(text).not.toContain('hunter2');
    expect(text).toContain('refused');
    expect(errorText('not an error')).toBe('unknown');
  });
});

/** A lobby of two whose ask `dying` is holding, never to answer. */
async function startedLobbyHeld(w: ReturnType<typeof world>, copy: ReturnType<typeof metaCopy>, dying: ScriptedFormer): Promise<{ lobbyId: string }> {
  const made = await countedDown(w, copy);
  await copy.lobbies.step();
  await until(() => dying.requests.length === 1, 'the lobby’s ask');
  return made;
}
