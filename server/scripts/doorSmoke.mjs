// THE DOOR smoke (Story 13.3, AC 7 / AC 19): the dev key and the create
// throttle, on the Compose TEST stack brought up BEHIND the door, against both
// Meta API copies and real Redis.
//
//   HC_DEV_KEY=<any key> npm run stack:test
//   HC_DEV_KEY=<the same key> node server/scripts/doorSmoke.mjs
//   npm run stack:test:down
//
// The key is read from this script's environment and is never printed.
//
//   1. SHUT WITHOUT THE KEY: every play, queue and lobby request, both pushed
//      streams and the dev routes answer 401 `unauthorized` on both copies —
//      with no key, with a wrong key, and with the right key anywhere but the
//      Authorization header (a URL query, a body field). `/health` and
//      `/liveness` — the only two public endpoints — stay open, there is no
//      `/metrics`, and a browser's preflight (which can carry no key) is still
//      answered.
//   2. OPEN WITH IT: a Vs AI join (kind vsai) is given a ticket and seated down its stream, the
//      queue and a lobby take the captain and both streams open and push (the
//      queue's first push a SEARCHING state) — through either copy.
//   3. THE BROWSER (AC 19): the built Portal's site opened at `/#key=<key>`
//      strips the fragment from the address bar (site/main.ts → net/devKey.ts),
//      keeps the key, and plays Vs AI · Solo from the Play dialog — the
//      Meta API call carries the key as a header and frames arrive from a game
//      server. The key appears in NO URL the page requests and NO request to a
//      game server, and no ticket appears in any URL (a stream's ticket rides
//      its header). A browser WITHOUT the key is refused (the words on the
//      dialog's reserved line, the slot left idle) and reaches no game server.
//   4. THE QUEUE JOIN LIMIT, ITS OWN BUCKET ACROSS BOTH COPIES — only when the
//      stack was brought up with HC_QUEUE_JOIN_LIMIT > 0 (and this script is
//      given the same value): that many joins from one address are admitted
//      however they are spread over the copies; the next is refused on EITHER
//      copy; a stale client is still told about its version; and a match
//      start (a Vs AI join, a lobby create) is still admitted — it keeps its own count.
//   5. THE CREATE THROTTLE, ONE BUCKET ACROSS BOTH COPIES — only when the
//      stack was brought up with HC_SOLO_CREATE_LIMIT > 0 (and this script is
//      given the same value): that many creates from one address are admitted
//      however they are spread over the copies and over Vs AI joins (kind
//      vsai) / lobby create;
//      the next is refused on EITHER copy with the existing words; a casual
//      join keeps its own count; a refusal uses up nothing, so one create is
//      admitted again as soon as the oldest leaves the rolling window.
import { PROTOCOL_VERSION, QUEUE_EVENT, SOLO_CREATE_THROTTLE_ERROR, TICKET_HEADER } from '@salvo/shared';
import { launchMuted, loadPlaywright } from '../../client/scripts/perfLib.mjs';
import {
  DEV_KEY, GAME, META, PORTAL, assert, bareFetch, follow, get, installDevKey, joinOptions, portalUrl, post, run, sleep, soloSeat, until,
} from './stackLib.mjs';
import { lineText, queueFor, setDeploy, waitMounted } from './siteLib.mjs';

const COPIES = ['A', 'B'];
const LIMIT = Number.parseInt(process.env.HC_SOLO_CREATE_LIMIT ?? '0', 10) || 0;
const JOIN_LIMIT = Number.parseInt(process.env.HC_QUEUE_JOIN_LIMIT ?? '0', 10) || 0;
/** meta/src/createThrottle.ts SOLO_CREATE_WINDOW_MS, restated (a .mjs smoke
 *  cannot import the Meta API's TypeScript without a build). */
const WINDOW_MS = 60_000;
const TICKET = '0'.repeat(32);

/** When this run's own creates happened — the throttle step waits them out. */
const creates = [];
/** When this run's own queue joins happened — the join limit step waits them out. */
const joins = [];

// --- 1 ----------------------------------------------------------------------------

/** One request with exactly the headers given — no key unless the caller adds
 *  it. A stream request carries its ticket the way a browser sends it: in its
 *  header. */
async function bare(copy, method, pathAndQuery, { headers = {}, body } = {}) {
  const stream = new URL(pathAndQuery, META[copy]).pathname.endsWith('/stream') ? { [TICKET_HEADER]: TICKET } : {};
  const res = await bareFetch(`${META[copy]}${pathAndQuery}`, {
    method,
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...stream, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const parsed = await res.json().catch(() => null);
  return { status: res.status, body: parsed, headers: res.headers };
}

const GUARDED = [
  ['POST', '/queue/join', { ...joinOptions('NOKEY'), kind: 'vsai' }],
  ['POST', '/queue/join', { ...joinOptions('NOKEY'), kind: 'casual' }],
  ['POST', '/queue/leave', { ticket: TICKET }],
  ['GET', '/queue/stream'],
  ['POST', '/lobby/create', joinOptions('NOKEY')],
  ['POST', '/lobby/join', { ...joinOptions('NOKEY'), code: 'ABCDEF' }],
  ['POST', '/lobby/ready', { ticket: TICKET, ready: true }],
  ['POST', '/lobby/seed', { ticket: TICKET, text: 'x' }],
  ['POST', '/lobby/botfill', { ticket: TICKET, on: true }],
  ['POST', '/lobby/start', { ticket: TICKET }],
  ['POST', '/lobby/leave', { ticket: TICKET }],
  ['GET', '/lobby/stream'],
  ['GET', '/dev/servers'],
  ['GET', '/dev/queue'],
  ['GET', '/dev/line'],
  ['GET', '/dev/lobbies'],
  ['POST', '/dev/host', { captains: 1 }],
];

function assertShut(res, what) {
  assert(res.status === 401, `${what} answered ${res.status}, not 401`);
  assert(res.body?.kind === 'unauthorized' && typeof res.body.error === 'string' && res.body.error.length > 0, `${what}: the refusal is ${JSON.stringify(res.body)}`);
  assert(!JSON.stringify(res.body).includes(DEV_KEY), `${what}: the refusal echoes the key`);
}

async function stepShut() {
  let checked = 0;
  for (const copy of COPIES) {
    for (const [method, path, body] of GUARDED) {
      const what = `${method} ${path.split('?')[0]} on copy ${copy}`;
      assertShut(await bare(copy, method, path, { body }), `${what} with no key`);
      assertShut(await bare(copy, method, path, { body, headers: { Authorization: `Bearer ${DEV_KEY}x` } }), `${what} with a wrong key`);
      assertShut(await bare(copy, method, path, { body, headers: { Authorization: DEV_KEY } }), `${what} with the key but no Bearer scheme`);
      const inQuery = `${path}${path.includes('?') ? '&' : '?'}key=${encodeURIComponent(DEV_KEY)}`;
      assertShut(await bare(copy, method, inQuery, { body: body === undefined ? undefined : { ...body, key: DEV_KEY } }), `${what} with the key in the URL and the body`);
      checked++;
    }
    for (const path of ['/health', '/liveness']) {
      const open = await bare(copy, 'GET', path);
      assert(open.status === 200, `GET ${path} on copy ${copy} answered ${open.status} without the key — it must stay open`);
    }
    const metrics = await bare(copy, 'GET', '/metrics');
    assert(metrics.status === 404, `GET /metrics on copy ${copy} answered ${metrics.status} — there is no such endpoint`);
    const preflight = await bare(copy, 'OPTIONS', '/queue/join', {
      headers: { Origin: PORTAL, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization, content-type' },
    });
    assert(preflight.status < 300, `a preflight on copy ${copy} answered ${preflight.status}`);
    assert(/authorization/i.test(preflight.headers.get('access-control-allow-headers') ?? ''), `copy ${copy}: the preflight does not allow the Authorization header`);
  }
  return `${checked} route checks (${GUARDED.length} routes x 2 copies), each 401 unauthorized with no key, a wrong key, a bare key, and the key in the URL or body; /health and /liveness open, no /metrics; the browser's preflight answered and allows Authorization`;
}

// --- 2 ----------------------------------------------------------------------------

async function stepOpen() {
  installDevKey();
  const told = [];
  for (const copy of COPIES) {
    creates.push(Date.now());
    const soloAt = (await soloSeat(copy, 'KEYED')).publicAddress;
    assert(GAME.includes(soloAt), `copy ${copy}: solo with the key was seated on "${soloAt}"`);

    const queued = await post(copy, '/queue/join', { ...joinOptions('KEYED'), kind: 'casual' });
    joins.push(Date.now());
    assert(queued.status === 200 && typeof queued.body?.ticket === 'string', `copy ${copy}: queue join with the key answered ${queued.status}`);
    const qs = await follow(copy === 'A' ? 'B' : 'A', '/queue/stream', queued.body.ticket);
    assert(qs.http === 200 && qs.type.includes('text/event-stream'), `the queue stream with the key answered ${qs.http} (${qs.type})`);
    await until(() => qs.events.length > 0, 5000, 'the queue stream pushing');
    assert(qs.events[0].event === QUEUE_EVENT.state && qs.events[0].data.state === 'SEARCHING', `the queue stream's first push is ${JSON.stringify(qs.events[0])}, not a SEARCHING state (amendment 39)`);
    await post(copy, '/queue/leave', { ticket: queued.body.ticket });
    qs.close();

    const lobby = await post(copy, '/lobby/create', joinOptions('KEYED'));
    creates.push(Date.now());
    assert(lobby.status === 200 && typeof lobby.body?.ticket === 'string', `copy ${copy}: lobby create with the key answered ${lobby.status} ${JSON.stringify(lobby.body)}`);
    const ls = await follow(copy === 'A' ? 'B' : 'A', '/lobby/stream', lobby.body.ticket);
    assert(ls.http === 200 && ls.type.includes('text/event-stream'), `the lobby stream with the key answered ${ls.http} (${ls.type})`);
    await until(() => ls.events.length > 0, 5000, 'the lobby stream pushing');
    await post(copy, '/lobby/leave', { ticket: lobby.body.ticket });
    ls.close();

    const dev = await get(copy, '/dev/servers');
    assert(dev.status === 200, `copy ${copy}: /dev/servers with the key answered ${dev.status}`);
    told.push(`${copy}: solo seated on ${soloAt}, queue + lobby streams 200 and pushing`);
  }
  return `with the key — ${told.join('; ')}; the dev routes answer`;
}

// --- 3 ----------------------------------------------------------------------------

/** Vs AI · Solo from the site (Story 13.5): the ship picker, PLAY, Let's go.
 *  Resolves '' once queued, or the words the dialog shows for a refusal. */
async function pressSolo(page) {
  await setDeploy(page, 'doorsmoke');
  try {
    await queueFor(page, 'vsai');
    return '';
  } catch (err) {
    const words = await lineText(page, 'queue-modal-error');
    if (words === '') throw err;
    return words;
  }
}

function watchPage(page) {
  const seen = { play: null, playAuth: null, socket: null, frames: 0, leaks: [] };
  const isGame = (url) => GAME.some((g) => url.includes(`//${g}/`));
  page.on('request', (req) => {
    const url = req.url();
    if (url.includes(DEV_KEY) || url.includes(encodeURIComponent(DEV_KEY))) seen.leaks.push('a request URL');
    if (/[?&]ticket=/.test(url)) seen.leaks.push('a ticket in a request URL');
    const auth = req.headers().authorization ?? '';
    if (isGame(url) && auth.includes(DEV_KEY)) seen.leaks.push('a request to a game server');
    if ((req.postData() ?? '').includes(DEV_KEY)) seen.leaks.push('a request body');
    if (url === `${META.A}/queue/join` && req.method() === 'POST') seen.playAuth = auth;
  });
  page.on('response', (res) => {
    if (res.url() === `${META.A}/queue/join` && res.request().method() === 'POST') seen.play = res.status();
  });
  page.on('websocket', (ws) => {
    if (ws.url().includes(DEV_KEY)) seen.leaks.push('a socket URL');
    if (!isGame(ws.url())) return;
    seen.socket = ws.url().split('/')[2];
    ws.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') seen.frames++;
      else if (payload.includes(DEV_KEY)) seen.leaks.push('a socket frame');
    });
    ws.on('framesent', ({ payload }) => {
      if (String(payload).includes(DEV_KEY)) seen.leaks.push('a frame sent to a game server');
    });
  });
  return seen;
}

async function stepBrowser() {
  const pw = await loadPlaywright();
  assert(pw, 'playwright-core is not installed (npm install; npx playwright-core install chromium)');
  const browser = await launchMuted(pw, 'chromium', { headless: process.env.HC_SMOKE_HEADFUL !== '1' });
  try {
    // A tester's link: the key in the fragment.
    const keyed = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
    const seen = watchPage(keyed);
    await keyed.goto(portalUrl('/'), { waitUntil: 'load', timeout: 60000 });
    await until(() => !keyed.url().includes('key='), 5000, 'the fragment being stripped from the address bar');
    assert(keyed.url() === `${PORTAL}/`, `the address bar reads ${keyed.url().replace(DEV_KEY, '<key>')}, not the plain Portal address, after the strip`);
    const kept = await keyed.evaluate(() => Object.keys(localStorage).map((k) => localStorage.getItem(k)));
    assert(kept.includes(DEV_KEY), 'the key was not kept in localStorage');
    const keyedRefusal = await pressSolo(keyed);
    assert(keyedRefusal === '', `the keyed browser's Let's go was refused: "${keyedRefusal}"`);
    creates.push(Date.now());
    await until(() => seen.play !== null, 20000, 'the browser asking the Meta API to play', 200);
    assert(seen.play === 200, `the keyed browser's POST /queue/join (kind vsai) answered ${seen.play}`);
    assert(seen.playAuth === `Bearer ${DEV_KEY}`, 'the keyed browser did not send the key as an Authorization header');
    const roomId = await waitMounted(keyed, 30000, 'the keyed browser mounting the game');
    await until(() => seen.frames >= 100, 30000, 'the keyed browser receiving frames from a game server', 200);
    assert(seen.leaks.length === 0, `the key leaked into ${[...new Set(seen.leaks)].join(', ')}`);
    assert(!keyed.url().includes('key='), 'the key is back in the address bar');
    // A reload has no fragment at all: the kept key carries the next visit.
    const frames = seen.frames;
    await keyed.close();

    // The same Portal with no key: refused, and never near a game server.
    const plain = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
    const refused = watchPage(plain);
    await plain.goto(`${PORTAL}/`, { waitUntil: 'load', timeout: 60000 });
    const words = await pressSolo(plain);
    await until(() => refused.play !== null, 20000, 'the keyless browser asking the Meta API to play', 200);
    assert(refused.play === 401, `the keyless browser's POST /queue/join (kind vsai) answered ${refused.play}, not 401`);
    assert(words !== '', 'the keyless browser\'s refusal shows no words under Let\'s go');
    assert((await plain.locator('#play-slot').getAttribute('data-state')) === 'idle', 'the keyless browser\'s slot left idle');
    await plain.waitForTimeout(2500);
    assert(refused.socket === null, 'the keyless browser reached a game server');
    return `the site opened at ${PORTAL}/#key=…: the fragment was stripped (address bar ${PORTAL}/), the key kept in localStorage; Vs AI · Solo: POST /queue/join (kind vsai) 200 with the Authorization header, the game mounted at /play/${roomId}, ${frames} frames from ${seen.socket}; the key in no request URL, body, socket URL or anything sent to a game server; a browser without the key got 401, the dialog showed "${words}" under Let's go, the slot stayed idle and no game socket opened`;
  } finally {
    await browser.close();
  }
}

// --- 4 ----------------------------------------------------------------------------

/** One create through `copy`, alternating the two metered doors; what it made
 *  is let go at once (a solo nobody collects is cancelled or simply expires). */
async function create(copy, n) {
  const res = n % 2 === 0 ? await post(copy, '/queue/join', { ...joinOptions(`T${n}`), kind: 'vsai' }) : await post(copy, '/lobby/create', joinOptions(`T${n}`));
  if (res.status === 200) await post(copy, n % 2 === 0 ? '/queue/leave' : '/lobby/leave', { ticket: res.body.ticket });
  return res;
}

// --- the queue join limit ---------------------------------------------------------

async function stepJoinLimit() {
  if (JOIN_LIMIT <= 0) return 'SKIPPED — the stack runs with the queue join limit off (HC_QUEUE_JOIN_LIMIT=0); bring it up with a limit, and give this script the same value, to run this step';
  // This run's own earlier joins — and its creates, so the two match starts
  // below are judged on their own bucket — must be out of the window first.
  await sleep(Math.max(0, Math.max(0, ...joins, ...creates) + WINDOW_MS + 1500 - Date.now()));
  for (let n = 0; n < JOIN_LIMIT; n++) {
    const copy = COPIES[n % 2];
    const res = await post(copy, '/queue/join', { ...joinOptions(`J${n}`), kind: 'casual' });
    assert(res.status === 200 && typeof res.body?.ticket === 'string', `join ${n + 1} of ${JOIN_LIMIT} (copy ${copy}) answered ${res.status} ${JSON.stringify(res.body)} — is the stack's HC_QUEUE_JOIN_LIMIT really ${JOIN_LIMIT}?`);
    // Leaving gives nothing back: the limit counts joins, not captains waiting.
    await post(copy, '/queue/leave', { ticket: res.body.ticket });
  }
  for (const copy of COPIES) {
    const over = await post(copy, '/queue/join', { ...joinOptions('OVER'), kind: 'casual' });
    assert(over.status === 429 && over.body?.kind === 'throttled', `join ${JOIN_LIMIT + 1} on copy ${copy} answered ${over.status} ${JSON.stringify(over.body)}, not a throttle refusal`);
    assert(typeof over.body.error === 'string' && over.body.error.length > 0 && over.body.ticket === undefined, `copy ${copy}: the join refusal is ${JSON.stringify(over.body)}`);
  }
  const stale = await post('A', '/queue/join', { ...joinOptions('STALE'), kind: 'casual', pv: PROTOCOL_VERSION + 1 });
  assert(stale.body?.kind === 'version', `a stale client over the join limit was told "${stale.body?.kind}"`);
  // A match start keeps its own count: both metered doors still admit.
  const started = [];
  for (const [copy, n] of [['A', 0], ['B', 1]]) {
    const res = await create(copy, n);
    creates.push(Date.now());
    assert(res.status === 200, `with the joins used up, a ${n === 0 ? 'solo' : 'lobby create'} on copy ${copy} answered ${res.status} ${JSON.stringify(res.body)}`);
    started.push(n === 0 ? 'solo' : 'lobby create');
  }
  const pooled = (await get('A', '/dev/queue')).body?.pooled;
  assert(pooled === 0, `the pool reads ${pooled} after the join limit step`);
  return `${JOIN_LIMIT} joins spread over both copies admitted; the next refused 429 throttled on BOTH copies; the version gate still answers first; ${started.join(' and ')} still admitted — match starts keep their own count`;
}

function assertThrottled(res, what) {
  assert(res.status === 429 && res.body?.kind === 'throttled', `${what} answered ${res.status} ${JSON.stringify(res.body)}, not a throttle refusal`);
  assert(res.body.error === SOLO_CREATE_THROTTLE_ERROR, `${what}: the refusal reads "${res.body.error}"`);
}

async function stepThrottle() {
  if (LIMIT <= 0) return 'SKIPPED — the stack runs with the throttle off (HC_SOLO_CREATE_LIMIT=0); bring it up with a limit, and give this script the same value, to run this step';
  // This run's own earlier creates must be out of the window first.
  const clearAt = Math.max(0, ...creates) + WINDOW_MS + 1500;
  await sleep(Math.max(0, clearAt - Date.now()));
  const at = [];
  for (let n = 0; n < LIMIT; n++) {
    const copy = COPIES[n % 2];
    const res = await create(copy, n);
    assert(res.status === 200, `create ${n + 1} of ${LIMIT} (copy ${copy}) answered ${res.status} ${JSON.stringify(res.body)} — is the stack's HC_SOLO_CREATE_LIMIT really ${LIMIT}?`);
    at.push(Date.now());
    await sleep(3000);
  }
  for (const copy of COPIES) {
    assertThrottled(await post(copy, '/queue/join', { ...joinOptions('OVER'), kind: 'vsai' }), `solo ${LIMIT + 1} on copy ${copy}`);
    assertThrottled(await post(copy, '/lobby/create', joinOptions('OVER')), `lobby create ${LIMIT + 1} on copy ${copy}`);
  }
  // A stale client is told about its version, not about the throttle.
  const stale = await post('A', '/queue/join', { ...joinOptions('STALE'), kind: 'vsai', pv: PROTOCOL_VERSION + 1 });
  assert(stale.body?.kind === 'version', `a stale client over the limit was told "${stale.body?.kind}"`);
  // The queue door keeps its own count, and a join by code is not metered.
  const queued = await post('B', '/queue/join', { ...joinOptions('QUEUED'), kind: 'casual' });
  assert(queued.status === 200, `the queue door answered ${queued.status} while creates are throttled`);
  await post('B', '/queue/leave', { ticket: queued.body.ticket });
  const byCode = await post('A', '/lobby/join', { ...joinOptions('JOINER'), code: 'ZZZZZZ' });
  assert(byCode.body?.kind !== 'throttled', 'a join by code was throttled');
  // The six refusals above used up nothing: the oldest create leaves the
  // window on schedule and exactly one more is admitted.
  await sleep(Math.max(0, at[0] + WINDOW_MS + 500 - Date.now()));
  const freed = await create('B', 0);
  assert(freed.status === 200, `a create after the oldest left the window answered ${freed.status} — a refusal was counted`);
  assertThrottled(await post('A', '/queue/join', { ...joinOptions('OVER'), kind: 'vsai' }), 'the create after that');
  return `${LIMIT} creates spread over both copies and both doors admitted; the next refused 429 on BOTH copies, solo and lobby create alike: "${SOLO_CREATE_THROTTLE_ERROR}"; the version gate still answers first; the queue door (its own count) and a join by code still open; one create admitted again once the oldest left the ${WINDOW_MS / 1000} s window, then refused again`;
}

if (DEV_KEY === '') {
  console.log('FAIL DOOR SMOKE could not start — bring the stack up with HC_DEV_KEY set and give this script the same HC_DEV_KEY');
  process.exit(1);
}

await run('DOOR SMOKE', [
  ['1 shut without the key', stepShut],
  ['2 open with it', stepOpen],
  ['3 the browser carries the key from the fragment', stepBrowser],
  ['4 the queue join limit is its own bucket across both copies', stepJoinLimit],
  ['5 the create throttle is one bucket across both copies', stepThrottle],
]);
