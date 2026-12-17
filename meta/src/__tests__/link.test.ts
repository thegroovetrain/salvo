// The Meta API's side of the link (Story 13.3): the registry, server choice,
// match forming and results intake — over the in-memory link, no Redis.
import { afterEach, describe, expect, it } from 'vitest';
import {
  BOT_DIFFICULTIES,
  DEFAULT_BOT_DIFFICULTY,
  FORM_FAILED_ERROR,
  LINK_KEYS,
  LINK_VERSION,
  PROTOCOL_VERSION,
  type HostCaptain,
  type HostMatchReply,
  type HostRefusal,
} from '@salvo/shared';
import { chooseServer, freeRooms, rankServers, roomOn } from '../chooseServer.js';
import { MatchFormer, parseReply, wantsRoom, type FormRequest } from '../formMatch.js';
import { liveServers, parseAnnouncement } from '../registry.js';
import { ResultsIntake, parseResult } from '../results.js';
import { FakeLink, announcement, memoryLog, seatsEveryone, type Responder } from './fakeLink.js';

const CAPTAIN: HostCaptain = { name: 'ADA', cls: 'bismarck', horn: 'standard', shift: 'boost' };
const SOLO: FormRequest = { mode: 'soloVsAi', botFill: true, captains: [CAPTAIN] };
const WANT = { region: 'us', pv: PROTOCOL_VERSION };

describe('server choice', () => {
  it('picks the server with the most room under its capacity', () => {
    const busy = announcement({ id: 'busy', capacity: 8, matches: 6 });
    const roomy = announcement({ id: 'roomy', capacity: 8, matches: 1 });
    expect(chooseServer([busy, roomy], WANT)?.id).toBe('roomy');
    // Room, not raw capacity: a big server that is nearly full loses.
    const bigFull = announcement({ id: 'big', capacity: 20, matches: 19 });
    expect(chooseServer([bigFull, roomy], WANT)?.id).toBe('roomy');
  });

  it('never picks a full server, another region, or another protocol version', () => {
    const full = announcement({ id: 'full', capacity: 2, matches: 2 });
    const elsewhere = announcement({ id: 'eu', region: 'eu' });
    const stale = announcement({ id: 'old', pv: PROTOCOL_VERSION - 1 });
    expect(chooseServer([full, elsewhere, stale], WANT)).toBeUndefined();
    expect(chooseServer([], WANT)).toBeUndefined();
  });

  it('never picks a CLOSED server, however much room it announces', () => {
    const closed = announcement({ id: 'closed', capacity: 20, matches: 0, open: false });
    const busy = announcement({ id: 'busy', capacity: 8, matches: 7 });
    expect(chooseServer([closed], WANT)).toBeUndefined();
    expect(rankServers([closed, busy], WANT).map((s) => s.id)).toEqual(['busy']);
  });

  it('free rooms are the room left on the servers a match could go to — open, in the region, on the protocol', () => {
    const one = announcement({ id: 'one', capacity: 8, matches: 6 });
    const two = announcement({ id: 'two', capacity: 4, matches: 1 });
    const others = [
      announcement({ id: 'closed', capacity: 20, open: false }),
      announcement({ id: 'full', capacity: 2, matches: 2 }),
      announcement({ id: 'over', capacity: 2, matches: 5 }), // over its cap: no room, never negative room
      announcement({ id: 'eu', region: 'eu' }),
      announcement({ id: 'old', pv: PROTOCOL_VERSION - 1 }),
    ];
    expect(freeRooms([], WANT)).toBe(0);
    expect(freeRooms(others, WANT)).toBe(0);
    expect(freeRooms([one, ...others, two], WANT)).toBe(roomOn(one) + roomOn(two));
  });

  it('ranks alike on any copy: a tie does not depend on the order read', () => {
    const a = announcement({ id: 'a' });
    const b = announcement({ id: 'b' });
    expect(rankServers([a, b], WANT).map((s) => s.id)).toEqual(rankServers([b, a], WANT).map((s) => s.id));
  });
});

describe('the registry', () => {
  it('reads every live announcement', async () => {
    const link = new FakeLink();
    link.addServer(announcement({ id: 'gs1' }));
    link.addServer(announcement({ id: 'gs2', address: 'game-2.test' }));
    expect((await liveServers(link)).map((s) => s.id).sort()).toEqual(['gs1', 'gs2']);
  });

  it('drops a server whose announcement expired, and tidies the index', async () => {
    const link = new FakeLink();
    link.addServer(announcement({ id: 'gs1' }));
    link.addServer(announcement({ id: 'gs2' }));
    link.expireServer('gs2');
    expect((await liveServers(link)).map((s) => s.id)).toEqual(['gs1']);
    await Promise.resolve();
    expect(link.index.has('gs2')).toBe(false);
  });

  it("carries a server's name; a malformed name is dropped, never the server", () => {
    const named = announcement({ name: 'Somewhere' });
    expect(parseAnnouncement(JSON.stringify(named))?.name).toBe(named.name);
    const bad = parseAnnouncement(JSON.stringify({ ...announcement(), name: 7 }));
    expect(bad).toBeDefined();
    expect(bad && 'name' in bad).toBe(false);
  });

  it('believes no announcement that is not exactly one', () => {
    const good = announcement();
    expect(parseAnnouncement(JSON.stringify(good))).toEqual(good);
    expect(parseAnnouncement(null)).toBeUndefined();
    expect(parseAnnouncement('not json')).toBeUndefined();
    expect(parseAnnouncement(JSON.stringify({ ...good, address: 'http://evil.test' }))).toBeUndefined();
    expect(parseAnnouncement(JSON.stringify({ ...good, capacity: 0 }))).toBeUndefined();
    expect(parseAnnouncement(JSON.stringify({ ...good, id: 'a b' }))).toBeUndefined();
    expect(parseAnnouncement(JSON.stringify({ ...good, v: LINK_VERSION + 1 }))).toBeUndefined();
    // The per-mode split is part of one: absent, partial or not counts, it is
    // not believed.
    const { modes, ...noSplit } = good;
    expect(parseAnnouncement(JSON.stringify(noSplit))).toBeUndefined();
    expect(parseAnnouncement(JSON.stringify({ ...good, modes: { standard: modes.standard } }))).toBeUndefined();
    expect(parseAnnouncement(JSON.stringify({ ...good, modes: { ...modes, soloVsAi: { players: -1, games: 0 } } }))).toBeUndefined();
  });

  it('believes no announcement without its admission gate and its load timings', () => {
    const good = announcement();
    const { open: _open, ...noGate } = good;
    const { load, ...noLoad } = good;
    expect(parseAnnouncement(JSON.stringify(noGate))).toBeUndefined();
    expect(parseAnnouncement(JSON.stringify(noLoad))).toBeUndefined();
    for (const open of ['yes', 1, null]) expect(parseAnnouncement(JSON.stringify({ ...good, open }))).toBeUndefined();
    expect(parseAnnouncement(JSON.stringify({ ...good, load: { p50: load.p50, p95: load.p95 } }))).toBeUndefined();
    expect(parseAnnouncement(JSON.stringify({ ...good, load: { ...load, max: 'slow' } }))).toBeUndefined();
    expect(parseAnnouncement(JSON.stringify({ ...good, open: false }))).toEqual({ ...good, open: false });
  });

  it('a server announced without them is skipped, and the rest are read', async () => {
    const link = new FakeLink();
    link.addServer(announcement({ id: 'gs1' }));
    link.addServer(announcement({ id: 'gs2', address: 'game-2.test' }));
    const { open: _open, ...old } = announcement({ id: 'gs2', address: 'game-2.test' });
    link.values.set(LINK_KEYS.server('gs2'), JSON.stringify(old));
    expect((await liveServers(link)).map((s) => s.id)).toEqual(['gs1']);
  });

  it('skips an announcement filed under another server id', async () => {
    const link = new FakeLink();
    link.addServer(announcement({ id: 'gs1' }));
    link.values.set(LINK_KEYS.server('gs1'), JSON.stringify(announcement({ id: 'other' })));
    expect(await liveServers(link)).toEqual([]);
  });
});

describe('forming a match', () => {
  const formers: MatchFormer[] = [];
  function former(link: FakeLink, metaId = 'meta-a'): MatchFormer {
    const f = new MatchFormer({
      port: link,
      metaId,
      region: 'us',
      log: memoryLog(),
      hostTimeoutMs: 300,
      hostStartByMs: 200,
      replyWaitSec: 0.05,
      retryDelayMs: 10,
    });
    f.start();
    formers.push(f);
    return f;
  }
  afterEach(async () => {
    await Promise.all(formers.splice(0).map((f) => f.stop()));
  });

  it('asks the chosen server and returns one seat per captain, naming that server', async () => {
    const link = new FakeLink();
    const gs = announcement({ id: 'gs1', build: 'feed123' });
    link.addServer(gs, seatsEveryone(gs));
    const result = await former(link).form({ mode: 'standard', botFill: false, captains: [CAPTAIN, CAPTAIN] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.build).toBe('feed123'); // the seat event names this build (13.5 R2)
    expect(result.pv).toBe(gs.pv); // and its protocol version, which picks the game build
    expect(result.seats).toHaveLength(2);
    expect(result.seats.every((s) => s?.publicAddress === gs.address)).toBe(true);
    // What crossed the link: addressed to that server, replying to this copy.
    expect(link.pushed).toHaveLength(1);
    expect(link.pushed[0].listKey).toBe(LINK_KEYS.hostRequests('gs1'));
    expect(link.pushed[0].request).toMatchObject({ metaId: 'meta-a', expectedCaptains: 2, mode: 'standard' });
    expect(link.values.has(LINK_KEYS.hostOpen(link.pushed[0].request.id))).toBe(true);
  });

  it('a Solo vs AI always names its bots’ difficulty — its own, else the default; no other mode ever carries one', async () => {
    const link = new FakeLink();
    const gs = announcement({ id: 'gs1' });
    link.addServer(gs, seatsEveryone(gs));
    const f = former(link);
    for (const tier of BOT_DIFFICULTIES) await f.form({ ...SOLO, botDifficulty: tier });
    await f.form(SOLO);
    await f.form({ mode: 'standard', botFill: true, botDifficulty: BOT_DIFFICULTIES[0], captains: [CAPTAIN] });
    await f.form({ mode: 'private', botFill: true, botDifficulty: BOT_DIFFICULTIES[0], captains: [CAPTAIN] });
    const sent = link.pushed.map((p) => p.request);
    expect(sent.slice(0, BOT_DIFFICULTIES.length).map((r) => r.botDifficulty)).toEqual([...BOT_DIFFICULTIES]);
    expect(sent[BOT_DIFFICULTIES.length].botDifficulty).toBe(DEFAULT_BOT_DIFFICULTY);
    for (const r of sent.slice(BOT_DIFFICULTIES.length + 1)) expect(r).not.toHaveProperty('botDifficulty');
  });

  it('a private lobby’s bot list is sent as given; no other mode ever carries one', async () => {
    const link = new FakeLink();
    const gs = announcement({ id: 'gs1' });
    link.addServer(gs, seatsEveryone(gs));
    const f = former(link);
    const tiers = [BOT_DIFFICULTIES[0], BOT_DIFFICULTIES[2], BOT_DIFFICULTIES[2]];
    await f.form({ mode: 'private', botFill: false, botTiers: tiers, captains: [CAPTAIN, CAPTAIN] });
    await f.form({ mode: 'private', botFill: false, captains: [CAPTAIN, CAPTAIN] });
    await f.form({ ...SOLO, botTiers: tiers });
    await f.form({ mode: 'standard', botFill: true, botTiers: tiers, captains: [CAPTAIN] });
    const sent = link.pushed.map((p) => p.request);
    expect(sent[0]).toMatchObject({ mode: 'private', botFill: false, botTiers: tiers });
    for (const r of sent.slice(1)) expect(r).not.toHaveProperty('botTiers');
  });

  it('either copy can ask, and each gets its own reply', async () => {
    const link = new FakeLink();
    const gs = announcement({ id: 'gs1' });
    link.addServer(gs, seatsEveryone(gs));
    const [a, b] = await Promise.all([former(link, 'meta-a').form(SOLO), former(link, 'meta-b').form(SOLO)]);
    expect(a.ok && b.ok).toBe(true);
    expect(link.pushed.map((p) => p.request.metaId).sort()).toEqual(['meta-a', 'meta-b']);
  });

  const refusing = (id: string, reason: HostRefusal): Responder =>
    (r): HostMatchReply => ({ v: LINK_VERSION, id: r.id, ok: false, serverId: id, reason });

  it('with no live server the answer is "no room" — a wait, not a failure — and nobody was asked', async () => {
    const link = new FakeLink();
    const result = await former(link).form(SOLO);
    expect(result).toEqual({ ok: false, error: FORM_FAILED_ERROR, reason: 'no-room', refusals: [] });
    expect(wantsRoom(result)).toBe(true);
    expect(link.pushed).toHaveLength(0);
  });

  it('with only closed or full servers announced, the same — and none of them is asked', async () => {
    const link = new FakeLink();
    const closed = announcement({ id: 'closed', open: false });
    const full = announcement({ id: 'full', capacity: 2, matches: 2, address: 'game-2.test' });
    link.addServer(closed, seatsEveryone(closed));
    link.addServer(full, seatsEveryone(full));
    const result = await former(link).form(SOLO);
    expect(wantsRoom(result)).toBe(true);
    expect(link.pushed).toHaveLength(0);
  });

  it('every server asked refusing for ROOM — full, closed, stopping — is "no room", with each answer recorded in order', async () => {
    const link = new FakeLink();
    link.addServer(announcement({ id: 'a', matches: 0 }), refusing('a', 'full'));
    link.addServer(announcement({ id: 'b', matches: 1, address: 'game-2.test' }), refusing('b', 'closed'));
    link.addServer(announcement({ id: 'c', matches: 2, address: 'game-3.test' }), refusing('c', 'stopping'));
    const result = await former(link).form(SOLO);
    expect(result).toEqual({ ok: false, error: FORM_FAILED_ERROR, reason: 'no-room', refusals: ['full', 'closed', 'stopping'] });
    expect(wantsRoom(result)).toBe(true);
    expect(link.pushed.map((p) => p.listKey)).toEqual(['a', 'b', 'c'].map((id) => LINK_KEYS.hostRequests(id)));
  });

  it('a server that FAILED to make the match makes it a real failure, even when the others only lacked room', async () => {
    const link = new FakeLink();
    link.addServer(announcement({ id: 'a', matches: 0 }), refusing('a', 'full'));
    link.addServer(announcement({ id: 'b', matches: 1, address: 'game-2.test' }), refusing('b', 'failed'));
    link.addServer(announcement({ id: 'c', matches: 2, address: 'game-3.test' }), refusing('c', 'closed'));
    const result = await former(link).form(SOLO);
    expect(result.ok).toBe(false);
    expect(wantsRoom(result)).toBe(false);
    expect(!result.ok && result.reason).toBe('refused');
    expect(!result.ok && result.refusals).toContain('failed');
  });

  it('a server that calls the request itself bad ends it: a real failure, and no other server is bothered', async () => {
    const link = new FakeLink();
    link.addServer(announcement({ id: 'a', matches: 0 }), refusing('a', 'bad-request'));
    const second = announcement({ id: 'b', matches: 1, address: 'game-2.test' });
    link.addServer(second, seatsEveryone(second));
    const result = await former(link).form(SOLO);
    expect(result).toEqual({ ok: false, error: FORM_FAILED_ERROR, reason: 'refused', refusals: ['bad-request'] });
    expect(wantsRoom(result)).toBe(false);
    expect(link.pushed).toHaveLength(1);
  });

  it('a refusal moves on to the next-best server', async () => {
    const link = new FakeLink();
    const first = announcement({ id: 'first', matches: 0 });
    const second = announcement({ id: 'second', matches: 3, address: 'game-2.test' });
    link.addServer(first, (r): HostMatchReply => ({ v: LINK_VERSION, id: r.id, ok: false, serverId: 'first', reason: 'full' }));
    link.addServer(second, seatsEveryone(second));
    const result = await former(link).form(SOLO);
    expect(result.ok && result.serverId).toBe('second');
    expect(link.pushed).toHaveLength(2);
  });

  it('a timeout fails the match and NEVER asks a second server', async () => {
    const link = new FakeLink();
    link.addServer(announcement({ id: 'silent', matches: 0 }), () => null);
    const second = announcement({ id: 'second', matches: 3 });
    link.addServer(second, seatsEveryone(second));
    const result = await former(link).form(SOLO);
    expect(result).toEqual({ ok: false, error: FORM_FAILED_ERROR, reason: 'timeout', refusals: [] });
    expect(wantsRoom(result)).toBe(false);
    expect(link.pushed).toHaveLength(1);
  });

  it('does not believe a reply whose seats name another address', async () => {
    const link = new FakeLink();
    const gs = announcement({ id: 'gs1' });
    link.addServer(gs, seatsEveryone({ ...gs, address: 'elsewhere.test' }));
    expect((await former(link).form(SOLO)).ok).toBe(false);
  });

  it('a Redis failure is the same sentence, never a throw', async () => {
    const link = new FakeLink();
    const f = former(link);
    link.down = true;
    expect(await f.form(SOLO)).toEqual({ ok: false, error: FORM_FAILED_ERROR, reason: 'error', refusals: [] });
  });

  it('reads only well-formed replies', () => {
    const ok: HostMatchReply = { v: LINK_VERSION, id: 'r1', ok: true, serverId: 'gs1', roomId: 'room', seats: [null] };
    expect(parseReply(JSON.stringify(ok))).toEqual(ok);
    expect(parseReply('{')).toBeUndefined();
    expect(parseReply(JSON.stringify({ ...ok, seats: [{ name: 'arena' }] }))).toBeUndefined();
    expect(parseReply(JSON.stringify({ v: LINK_VERSION, id: 'r1', ok: false, serverId: 'gs1', reason: 'whatever' }))).toBeUndefined();
  });
});

describe('results intake', () => {
  const result = (matchId: string): string =>
    JSON.stringify({ v: LINK_VERSION, serverId: 'gs1', matchId, mode: 'standard', participants: 16, durationS: 300, record: { hands: 'opaque' } });

  function intake(link: FakeLink, metaId: string, log = memoryLog(), reclaimIdleMs = 0) {
    return { log, intake: new ResultsIntake({ port: link, metaId, log, blockMs: 0, reclaimEveryMs: 0, reclaimIdleMs }) };
  }
  const logged = (log: ReturnType<typeof memoryLog>): string[] =>
    log.lines.filter((l) => l.event === 'match.result').map((l) => String(l.fields.matchId));

  it('two copies take each record exactly once between them', async () => {
    const link = new FakeLink();
    for (let i = 0; i < 20; i++) link.addResult(result(`m${i}`));
    // An entry another copy is still working on is not "orphaned" (the real
    // reclaim waits LINK_TIMING.resultReclaimMs): the group alone hands each
    // entry to one copy.
    const a = intake(link, 'meta-a', memoryLog(), 60_000);
    const b = intake(link, 'meta-b', memoryLog(), 60_000);
    await Promise.all([a.intake.turn(), b.intake.turn(), a.intake.turn(), b.intake.turn()]);
    const all = [...logged(a.log), ...logged(b.log)].sort();
    expect(all).toEqual(Array.from({ length: 20 }, (_, i) => `m${i}`).sort());
    expect(link.unacked).toBe(0);
  });

  it('a record sent twice is logged once', async () => {
    const link = new FakeLink();
    link.addResult(result('m1'));
    link.addResult(result('m1'));
    const a = intake(link, 'meta-a');
    await a.intake.turn();
    expect(logged(a.log)).toEqual(['m1']);
    expect(link.unacked).toBe(0);
  });

  it('an entry a dead copy took is taken over, and still logged once', async () => {
    const link = new FakeLink();
    link.addResult(result('m1'));
    // A copy reads the entry and dies before acknowledging it.
    await link.readResults('', '', 'dead-copy', 0, 16);
    expect(link.unacked).toBe(1);
    const b = intake(link, 'meta-b');
    await b.intake.turn();
    expect(logged(b.log)).toEqual(['m1']);
    expect(link.unacked).toBe(0);
  });

  it('logs counts only — nothing of the record itself', async () => {
    const link = new FakeLink();
    link.addResult(result('m1'));
    const a = intake(link, 'meta-a');
    await a.intake.turn();
    const line = a.log.lines.find((l) => l.event === 'match.result');
    expect(Object.keys(line?.fields ?? {}).sort()).toEqual(['durationS', 'matchId', 'mode', 'participants', 'serverId']);
  });

  it('a copy that dies between taking a record and logging it loses no line: the next copy logs it', async () => {
    const link = new FakeLink();
    link.addResult(result('m1'));
    // Copy A takes the entry and dies at the log line (it never gets further).
    const dying = memoryLog();
    dying.info = () => {
      throw new Error('the process died here');
    };
    const a = new ResultsIntake({ port: link, metaId: 'meta-a', log: dying, blockMs: 0, reclaimEveryMs: 0, reclaimIdleMs: 0 });
    await a.turn().catch(() => undefined);
    expect(link.unacked).toBe(1);
    // Copy B takes the orphan over.
    const b = intake(link, 'meta-b');
    await b.intake.turn();
    expect(logged(b.log)).toEqual(['m1']);
    expect(link.unacked).toBe(0);
  });

  it('a clean stop takes this copy out of the group, so a restart leaves no dead consumer behind', async () => {
    const link = new FakeLink();
    const a = intake(link, 'meta-a');
    await a.intake.turn();
    expect(link.consumers.has('meta-a')).toBe(true);
    await a.intake.stop();
    expect(link.consumers.has('meta-a')).toBe(false);
  });

  it('acknowledges an entry it cannot read rather than re-reading it forever', async () => {
    const link = new FakeLink();
    link.addResult('not json');
    const a = intake(link, 'meta-a');
    await a.intake.turn();
    expect(logged(a.log)).toEqual([]);
    expect(link.unacked).toBe(0);
    expect(parseResult(result('m 1'))).toBeUndefined();
  });
});
