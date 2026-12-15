// sanitizeRoomOptions (server/src/rooms/roomOptions.ts) — the gate for
// client-supplied dev-only room options (FINDINGS C1/C2). Pure function: no
// Colyseus room needed to exercise every branch.

import { describe, it, expect } from 'vitest';
import { BOT_DIFFICULTIES, CONFIG, DEFAULT_BOT_DIFFICULTY, DEFAULT_SHIFT, LINK_VERSION, SHIFT_IDS, mapRadius } from '@salvo/shared';
import {
  DEV_LIST_MAX,
  NAME_MAX,
  sanitizeShift,
  sanitizeName,
  sanitizeExpectedCaptains,
  sanitizeRoomOptions,
  type RoomOptions,
} from '../rooms/roomOptions.js';
import { sanitizeHostRequest } from '../linkHost.js';
import { linkTicket } from '../rooms/linkTicket.js';

const MATCH_OVERRIDE = { sandbox: true, minHumans: 1, countdownMs: 1, resultsMs: 1, joinWindowMs: 0, mulligan: true };
const ZONE_OVERRIDE = { beatMs: 1000, ringSteps: [1 / 3, 2 / 3], offsetCap: 0.5, terminalSightFactor: 1 };

describe('sanitizeRoomOptions — devEnabled=false (production default)', () => {
  it('strips matchOverride and reports it rejected', () => {
    const options: RoomOptions = { matchOverride: MATCH_OVERRIDE };
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(options, false);
    expect(sanitized.matchOverride).toBeUndefined();
    expect(rejectedKeys).toEqual(['matchOverride']);
  });

  it('strips zoneOverride and reports it rejected', () => {
    const options: RoomOptions = { zoneOverride: ZONE_OVERRIDE };
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(options, false);
    expect(sanitized.zoneOverride).toBeUndefined();
    expect(rejectedKeys).toEqual(['zoneOverride']);
  });

  it('strips both simultaneously (hostile payload with sandbox + zone desync)', () => {
    const options: RoomOptions = { matchOverride: MATCH_OVERRIDE, zoneOverride: ZONE_OVERRIDE };
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(options, false);
    expect(sanitized).toEqual({});
    expect(rejectedKeys.sort()).toEqual(['matchOverride', 'zoneOverride']);
  });

  it('a bare {matchOverride:{sandbox:true}} payload never reaches sanitized output', () => {
    const options: RoomOptions = { matchOverride: { sandbox: true } };
    const { sanitized } = sanitizeRoomOptions(options, false);
    expect(sanitized.matchOverride?.sandbox).toBeUndefined();
  });

  it('a DoS-shaped payload (huge minHumans/resultsMs) never reaches sanitized output', () => {
    const options: RoomOptions = { matchOverride: { minHumans: 9999, resultsMs: 1e9 } };
    const { sanitized } = sanitizeRoomOptions(options, false);
    expect(sanitized.matchOverride).toBeUndefined();
  });

  it('the Story 8.10 smoke arm {mulligan:true} is stripped with the rest', () => {
    // It makes the ROOM redraw every captain's opening hand — a dev tool for
    // the headless smoke, never something a production client may ask for.
    const options: RoomOptions = { matchOverride: { mulligan: true } };
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(options, false);
    expect(sanitized.matchOverride).toBeUndefined();
    expect(rejectedKeys).toEqual(['matchOverride']);
  });

  it('no rejection noise when the caller passed neither override', () => {
    const { sanitized, rejectedKeys } = sanitizeRoomOptions({}, false);
    expect(sanitized).toEqual({});
    expect(rejectedKeys).toEqual([]);
  });

  it('strips mapSeed and reports it rejected (a production client can never pin a map)', () => {
    const { sanitized, rejectedKeys } = sanitizeRoomOptions({ mapSeed: 1234 }, false);
    expect(sanitized.mapSeed).toBeUndefined();
    expect(rejectedKeys).toEqual(['mapSeed']);
  });

  it('name (a legitimate, non-dev option) is unaffected by gating — sanitizer is scoped to overrides only', () => {
    const options: RoomOptions = { name: 'CAPTAIN' };
    const { rejectedKeys } = sanitizeRoomOptions(options, false);
    expect(rejectedKeys).toEqual([]);
  });
});

describe('sanitizeRoomOptions — devEnabled=true (HC_DEV_OPTIONS=1, smokes/tests)', () => {
  it('passes matchOverride through unchanged', () => {
    const options: RoomOptions = { matchOverride: MATCH_OVERRIDE };
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(options, true);
    expect(sanitized.matchOverride).toEqual(MATCH_OVERRIDE);
    expect(rejectedKeys).toEqual([]);
  });

  it('passes zoneOverride through unchanged', () => {
    const options: RoomOptions = { zoneOverride: ZONE_OVERRIDE };
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(options, true);
    expect(sanitized.zoneOverride).toEqual(ZONE_OVERRIDE);
    expect(rejectedKeys).toEqual([]);
  });

  it('passes both through unchanged', () => {
    const options: RoomOptions = { matchOverride: MATCH_OVERRIDE, zoneOverride: ZONE_OVERRIDE };
    const { sanitized } = sanitizeRoomOptions(options, true);
    expect(sanitized).toEqual({ matchOverride: MATCH_OVERRIDE, zoneOverride: ZONE_OVERRIDE });
  });

  it('absent options fine — no crash, both fields undefined', () => {
    const { sanitized, rejectedKeys } = sanitizeRoomOptions({}, true);
    expect(sanitized.matchOverride).toBeUndefined();
    expect(sanitized.zoneOverride).toBeUndefined();
    expect(sanitized.mapSeed).toBeUndefined();
    expect(rejectedKeys).toEqual([]);
  });

  it('passes a non-negative integer mapSeed through (0 is a legal seed)', () => {
    expect(sanitizeRoomOptions({ mapSeed: 1234 }, true).sanitized.mapSeed).toBe(1234);
    expect(sanitizeRoomOptions({ mapSeed: 0 }, true).sanitized.mapSeed).toBe(0);
  });

  it('value-sanitizes mapSeed EVEN under dev: junk is stripped, not honored', () => {
    const junk: unknown[] = [-1, 1.5, NaN, Infinity, '1234', null, {}, true];
    for (const v of junk) {
      const { sanitized, rejectedKeys } = sanitizeRoomOptions(
        { mapSeed: v as number }, true,
      );
      expect(sanitized.mapSeed).toBeUndefined();
      expect(rejectedKeys).toEqual([]); // stripped silently — dev asked, dev gave junk
    }
  });
});

// --- fitOverride (Story 8.10, amendment 65; re-homed here in Story 8.14) -----
// THE DEV SPAWN FIT is the ONE dev id list left now that the deck door is gone.
// It used to arrive through `sanitizeDeckOptions` at the seat; with no deck to
// pay a copy out of it is admitted here instead, by the same `admitDevIdList`
// — same gate, same bounds, same reporting. PRODUCTION MUST NEVER SEE IT, which
// is what the gate-off rows pin. Ids are NOT filtered here: the World drops an
// id the catalog cannot resolve, a stub line, and one already held at its cap.

describe('sanitizeRoomOptions — fitOverride (the dev spawn fit)', () => {
  const FIT = ['heavyTorpedo', 'nope', 'lightTorpedo'];

  it('is DROPPED and reported without HC_DEV_OPTIONS, whatever its shape', () => {
    const out = sanitizeRoomOptions({ fitOverride: FIT }, false);
    expect(out.sanitized.fitOverride).toBeUndefined();
    expect(out.rejectedKeys).toEqual(['fitOverride']);
    expect(sanitizeRoomOptions({ fitOverride: 'junk' as unknown as string[] }, false).rejectedKeys)
      .toEqual(['fitOverride']);
  });

  it('is honoured under devEnabled as a FRESH array, ids unfiltered (the World judges them)', () => {
    const list = [...FIT];
    const out = sanitizeRoomOptions({ fitOverride: list }, true);
    expect(out.sanitized.fitOverride).toEqual(FIT);
    expect(out.sanitized.fitOverride).not.toBe(list);
    expect(out.rejectedKeys).toEqual([]);
  });

  it('DROPS AND REPORTS a malformed shape, on the shared dev-list bounds', () => {
    const bad: unknown[] = [
      'heavyTorpedo',
      { 0: 'heavyTorpedo' },
      null,
      ['heavyTorpedo', 7],
      new Array<string>(DEV_LIST_MAX + 1).fill('heavyTorpedo'),
      ['x'.repeat(65)],
    ];
    for (const v of bad) {
      const out = sanitizeRoomOptions({ fitOverride: v as string[] }, true);
      expect(out.sanitized.fitOverride, JSON.stringify(v)?.slice(0, 40)).toBeUndefined();
      // A drop is never silent — the room logs the rejected keys once.
      expect(out.rejectedKeys, JSON.stringify(v)?.slice(0, 40)).toEqual(['fitOverride']);
    }
    // ...and the bounds themselves are inclusive.
    expect(sanitizeRoomOptions({ fitOverride: new Array<string>(DEV_LIST_MAX).fill('heavyTorpedo') }, true)
      .sanitized.fitOverride).toHaveLength(DEV_LIST_MAX);
    expect(sanitizeRoomOptions({ fitOverride: ['x'.repeat(64)] }, true).sanitized.fitOverride)
      .toEqual(['x'.repeat(64)]);
  });

  it('an EMPTY list is honoured — an explicit "fit nothing" is a legal ask', () => {
    expect(sanitizeRoomOptions({ fitOverride: [] }, true).sanitized.fitOverride).toEqual([]);
  });

  it('no rejection noise when the caller passed no override', () => {
    expect(sanitizeRoomOptions({}, true).rejectedKeys).toEqual([]);
    expect(sanitizeRoomOptions({}, false).rejectedKeys).toEqual([]);
  });

  it('is reported LAST of the room keys when a hostile payload carries all four', () => {
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(
      { matchOverride: MATCH_OVERRIDE, zoneOverride: ZONE_OVERRIDE, mapSeed: 7, fitOverride: FIT },
      false,
    );
    expect(sanitized).toEqual({});
    expect(rejectedKeys).toEqual(['matchOverride', 'zoneOverride', 'mapSeed', 'fitOverride']);
  });
});


// --- spawnOverride (Story 9.15) ----------------------------------------------
// The dev-door key a SCRIPTED smoke needs: a captain's placement pose. Same
// gate as every dev key; PRODUCTION MUST NEVER SEE IT. (Its sibling, the
// fleetWaves switch, retired with the PvE fleet at Story 10.8.)

describe('sanitizeRoomOptions — spawnOverride (the dev spawn pose)', () => {
  const R = mapRadius(CONFIG.map.playerCap); // the radius every room's World is built at
  const POSE = { x: R / 4, y: -R / 8, heading: 1.25 };

  it('is honoured under devEnabled as a fresh pose, nothing reported', () => {
    const raw = { ...POSE };
    const out = sanitizeRoomOptions({ spawnOverride: raw }, true);
    expect(out.sanitized.spawnOverride).toEqual(POSE);
    expect(out.sanitized.spawnOverride).not.toBe(raw);
    expect(out.rejectedKeys).toEqual([]);
  });

  it('wraps the heading into [-π, π) with the shared wrapAngle', () => {
    const out = sanitizeRoomOptions({ spawnOverride: { ...POSE, heading: POSE.heading + 2 * Math.PI } }, true);
    expect(out.sanitized.spawnOverride?.heading).toBeCloseTo(POSE.heading, 12);
  });

  it('is DROPPED and reported without HC_DEV_OPTIONS, whatever its value', () => {
    const out = sanitizeRoomOptions({ spawnOverride: POSE }, false);
    expect(out.sanitized.spawnOverride).toBeUndefined();
    expect(out.rejectedKeys).toEqual(['spawnOverride']);
  });

  it('is DROPPED and reported under dev when non-finite, non-numeric or outside the map disc', () => {
    const bad: unknown[] = [
      { ...POSE, x: NaN },
      { ...POSE, y: Infinity },
      { ...POSE, heading: -Infinity },
      { ...POSE, x: '1' },
      { x: POSE.x, y: POSE.y },
      { x: R, y: 1, heading: 0 }, // just outside the disc
      null,
      'pose',
      [POSE.x, POSE.y, POSE.heading],
    ];
    for (const v of bad) {
      const out = sanitizeRoomOptions({ spawnOverride: v as typeof POSE }, true);
      expect(out.sanitized.spawnOverride, JSON.stringify(v)).toBeUndefined();
      expect(out.rejectedKeys, JSON.stringify(v)).toEqual(['spawnOverride']);
    }
    // ...and the disc edge itself is inside.
    expect(sanitizeRoomOptions({ spawnOverride: { x: R, y: 0, heading: 0 } }, true).sanitized.spawnOverride)
      .toEqual({ x: R, y: 0, heading: 0 });
  });

  it('no rejection noise when the caller passed no pose', () => {
    expect(sanitizeRoomOptions({}, true).sanitized.spawnOverride).toBeUndefined();
    expect(sanitizeRoomOptions({}, false).rejectedKeys).toEqual([]);
  });
});


// --- callsign hardening (Story 2.3 — deferred-work 127/130) ------------------

describe('sanitizeName — options.name is client-supplied and untrusted', () => {
  it('type-guards a NON-STRING to undefined instead of throwing on .trim()', () => {
    // The pre-2.3 call site was `options.name?.trim()`, which THREW on a number
    // or an object. undefined ⇒ the caller falls back to CAPTAIN-n.
    expect(sanitizeName(123)).toBeUndefined();
    expect(sanitizeName({ toString: () => 'HAX' })).toBeUndefined();
    expect(sanitizeName([])).toBeUndefined();
    expect(sanitizeName(null)).toBeUndefined();
    expect(sanitizeName(undefined)).toBeUndefined();
    expect(sanitizeName(true)).toBeUndefined();
  });

  it('trims, and treats an empty / all-whitespace name as absent', () => {
    expect(sanitizeName('  SALTY DOG  ')).toBe('SALTY DOG');
    expect(sanitizeName('')).toBeUndefined();
    expect(sanitizeName('    ')).toBeUndefined();
  });

  it('caps at NAME_MAX CODE POINTS (the client entry cap)', () => {
    const long = 'X'.repeat(40);
    expect(sanitizeName(long)).toHaveLength(NAME_MAX);
  });

  it('counts CODE POINTS, never UTF-16 units — a surrogate pair is not split', () => {
    const emoji = '🚢'.repeat(20); // 20 code points, 40 UTF-16 units
    const capped = sanitizeName(emoji) ?? '';
    expect([...capped]).toHaveLength(NAME_MAX);
    expect(capped).toBe('🚢'.repeat(NAME_MAX)); // no lone surrogate at the tail
  });

  it('leaves a name already inside the cap byte-identical', () => {
    expect(sanitizeName('CAPTAIN-9')).toBe('CAPTAIN-9');
  });

  // --- REGRESSION (Story 2.3 review gate): identity spoofing ----------------
  // Control/format code points survived trim + cap, so a callsign could render
  // as a BLANK captain on every plate/feed/results row, or reverse the display
  // order of everything painted after it.

  it('a ZERO-WIDTH-ONLY callsign falls back to CAPTAIN-n, never a blank identity', () => {
    expect(sanitizeName('\u200b\u200b\u200b')).toBeUndefined(); // ZWSP
    expect(sanitizeName('\u200d\u2060\ufeff')).toBeUndefined(); // ZWJ / word-joiner / BOM
    expect(sanitizeName('\u200b   \u200b')).toBeUndefined(); // invisibles + whitespace
  });

  it('strips an embedded BIDI OVERRIDE instead of letting it mangle the roster', () => {
    expect(sanitizeName('AB\u202eCD')).toBe('ABCD'); // RIGHT-TO-LEFT OVERRIDE
    expect(sanitizeName('\u2066HORNET\u2069')).toBe('HORNET'); // isolates
  });

  it('strips control characters (a newline must never reach a rendered plate)', () => {
    expect(sanitizeName('OLD\nSALT')).toBe('OLDSALT');
    expect(sanitizeName('OLD\u0000SALT')).toBe('OLDSALT');
    expect(sanitizeName('\u0007')).toBeUndefined();
  });

  it('strips BEFORE the cap, so invisibles can never eat visible characters', () => {
    expect(sanitizeName('\u200b'.repeat(20) + 'HORNET')).toBe('HORNET');
    expect(sanitizeName('\u200b'.repeat(20) + 'X'.repeat(40))).toHaveLength(NAME_MAX);
  });

  it('leaves ordinary names — including emoji — untouched', () => {
    expect(sanitizeName('SALTY DOG')).toBe('SALTY DOG');
    expect(sanitizeName('🚢 AHOY')).toBe('🚢 AHOY'); // a paired surrogate is one code point
  });
});

// sanitizeShift (Story 10.4 — the retired sanitizeGun's door, Story 8.14
// amendment 95) — THE SEAT'S SHIFT at every door. An IDENTITY option like
// `cls` and `horn`, not a privileged override: it fails OPEN to DEFAULT_SHIFT
// and can never refuse a join.

// THE LEGACY KIT OPTION (Story 10.5, 2026-11-05, epic-10 amendment 11): the
// seat's consumable kit is gone with the kit. A captain still carrying `kit`
// (a saved `hullracker.kit`) is silently IGNORED — never refused, no log —
// exactly as the legacy `gun` option: the "host this match" reader keeps only
// the identity options a seat travels with, and the seat's server-only auth
// carries the Shift alone.
describe('a legacy `kit` join option is ignored (Story 10.5)', () => {
  const kitted = { name: 'ANNE', cls: 'bismarck', horn: 'standard', kit: ['hullRepair', 'countermeasure'] };
  const hostRequest = (captain: Record<string, unknown>) => ({
    v: LINK_VERSION,
    id: 'req-kit',
    metaId: 'meta-a',
    expectedCaptains: 1,
    botFill: false,
    mode: 'standard',
    captains: [captain],
  });

  it('a "host this match" captain drops it like any unknown key, without a refusal', () => {
    const read = sanitizeHostRequest(hostRequest(kitted));
    expect(read.kind).toBe('ok');
    if (read.kind !== 'ok') return;
    const [captain] = read.request.captains;
    expect(Object.hasOwn(captain.options, 'kit')).toBe(false);
    const { kit: _kit, ...plain } = kitted;
    const bare = sanitizeHostRequest(hostRequest(plain));
    expect(bare.kind === 'ok' && bare.request.captains[0]).toEqual(captain);
  });

  it('sanitizeShift is untouched by a kit riding the same bag', () => {
    const lines: string[] = [];
    const log = { warn: (event: string) => lines.push(event) } as unknown as Parameters<typeof sanitizeShift>[1];
    expect(sanitizeShift(SHIFT_IDS[0], log)).toBe(SHIFT_IDS[0]);
    expect(lines).toEqual([]);
  });
});

describe('sanitizeShift — the seat pick (Story 10.4)', () => {
  type Log = Parameters<typeof sanitizeShift>[1];
  it('passes every ShiftId through verbatim', () => {
    for (const id of SHIFT_IDS) expect(sanitizeShift(id)).toBe(id);
  });

  it('coerces anything else — the retired gun ids included — to DEFAULT_SHIFT; never a throw, never a refusal', () => {
    const shifts: readonly unknown[] = SHIFT_IDS;
    const bad: unknown[] = ['deckGun', 'machineGun', 'flak', '', 42, {}, [], null, true, undefined];
    for (const raw of bad) {
      expect(shifts.includes(raw), String(raw)).toBe(false); // the fixture really is off-list
      expect(sanitizeShift(raw), String(raw)).toBe(DEFAULT_SHIFT);
    }
    expect(shifts).toContain(DEFAULT_SHIFT);
  });

  it('LOGS a present-but-invalid value once, and says nothing at all about an absent or valid one', () => {
    const lines: { event: string; fields: unknown }[] = [];
    const log = { warn: (event: string, fields?: unknown) => lines.push({ event, fields }) } as unknown as Log;
    expect(sanitizeShift('bogus', log)).toBe(DEFAULT_SHIFT);
    expect(lines.map((l) => l.event)).toEqual(['join.shiftCoerced']);
    sanitizeShift(undefined, log);
    for (const id of SHIFT_IDS) sanitizeShift(id, log);
    expect(lines).toHaveLength(1); // absent and valid both stay silent
  });
});

// THE DECK KEYS ARE DEAD KEYS (Story 8.14, amendment 89a). `deck`, `deckId`
// and `deckOverride` used to be a refusal, a bounded string and a dev override.
// The deck door is deleted: they are now unknown options, dropped in silence
// like any other, and there is no 4402 refusal code to export.

describe('the retired deck keys are dropped like any unknown option', () => {
  it('sanitizeRoomOptions ignores them entirely, dev gate open or shut', () => {
    const opts = { deck: ['armor'], deckId: 'd', deckOverride: ['armor'] } as unknown as RoomOptions;
    for (const dev of [false, true]) {
      const { sanitized, rejectedKeys } = sanitizeRoomOptions(opts, dev);
      expect(rejectedKeys, String(dev)).toEqual([]);
      expect(Object.hasOwn(sanitized, 'deck'), String(dev)).toBe(false);
      expect(Object.hasOwn(sanitized, 'deckId'), String(dev)).toBe(false);
      expect(Object.hasOwn(sanitized, 'deckOverride'), String(dev)).toBe(false);
    }
  });

  it('a `deck` key beside a real option does not disturb it', () => {
    const opts = { deck: [], fitOverride: ['heavyTorpedo'] } as unknown as RoomOptions;
    expect(sanitizeRoomOptions(opts, true).sanitized.fitOverride).toEqual(['heavyTorpedo']);
    expect(sanitizeRoomOptions(opts, true).rejectedKeys).toEqual([]);
  });
});

// THE LINK TICKET (Story 13.3 — the lobby trust ticket's successor, cycle
// 167). "Host this match" builds its arena's bag in SERVER code with a
// per-process ticket; only a bag carrying that exact ticket may pin the map,
// ask for bot fill or tag the arena private. Every other bag — including one
// carrying a GUESSED ticket — is stripped exactly as before.

describe('sanitizeRoomOptions — the link ticket', () => {
  const PRIVATE = { mapSeed: 1234, botFill: true, mode: 'private' } as const;

  it('an untrusted bag naming botFill/mode/mapSeed with a WRONG ticket is stripped and reported', () => {
    for (const dev of [false, true]) {
      const opts: RoomOptions = { ...PRIVATE, linkTicket: 'not-the-ticket' };
      const { sanitized, rejectedKeys } = sanitizeRoomOptions(opts, dev);
      expect(sanitized.botFill, String(dev)).toBeUndefined();
      expect(sanitized.mode, String(dev)).toBeUndefined();
      // Dev keeps its own mapSeed door; production never pins a map.
      expect(sanitized.mapSeed, String(dev)).toBe(dev ? 1234 : undefined);
      const expected = dev ? ['botFill', 'mode', 'linkTicket'] : ['mapSeed', 'botFill', 'mode', 'linkTicket'];
      expect(rejectedKeys, String(dev)).toEqual(expected);
    }
  });

  it('a bag with no ticket at all is stripped too', () => {
    const { sanitized, rejectedKeys } = sanitizeRoomOptions({ ...PRIVATE }, false);
    expect(sanitized).toEqual({ expectedCaptains: undefined, solo: undefined });
    expect(rejectedKeys).toEqual(['mapSeed', 'botFill', 'mode']);
  });

  it('a bag with the REAL ticket admits mapSeed, botFill and mode in production', () => {
    const { sanitized, rejectedKeys } = sanitizeRoomOptions({ ...PRIVATE, linkTicket: linkTicket() }, false);
    expect(sanitized.mapSeed).toBe(1234);
    expect(sanitized.botFill).toBe(true);
    expect(sanitized.mode).toBe('private');
    expect(rejectedKeys).toEqual([]);
  });

  it('admits a bot tier ONLY with the real ticket; without it the key is dropped and reported', () => {
    for (const tier of BOT_DIFFICULTIES) {
      expect(sanitizeRoomOptions({ botDifficulty: tier, linkTicket: linkTicket() }, false).sanitized.botDifficulty).toBe(tier);
      for (const dev of [false, true]) {
        for (const ticket of [undefined, 'not-the-ticket']) {
          const { sanitized, rejectedKeys } = sanitizeRoomOptions({ botDifficulty: tier, linkTicket: ticket }, dev);
          expect(sanitized.botDifficulty, `${dev} ${ticket}`).toBeUndefined();
          expect(rejectedKeys, `${dev} ${ticket}`).toContain('botDifficulty');
        }
      }
    }
  });

  it('a trusted bot tier is still checked: anything but a tier is dropped', () => {
    for (const junk of ['insane', 'NORMAL', 2, null, {}]) {
      const opts = { botDifficulty: junk, linkTicket: linkTicket() } as unknown as RoomOptions;
      expect(sanitizeRoomOptions(opts, false).sanitized.botDifficulty, String(junk)).toBeUndefined();
    }
  });

  it('admits a bot list ONLY with the real ticket; without it the key is dropped and reported', () => {
    const tiers = [...BOT_DIFFICULTIES];
    expect(sanitizeRoomOptions({ botTiers: tiers, expectedCaptains: 2, linkTicket: linkTicket() }, false).sanitized.botTiers).toEqual(tiers);
    for (const dev of [false, true]) {
      for (const ticket of [undefined, 'not-the-ticket']) {
        const { sanitized, rejectedKeys } = sanitizeRoomOptions({ botTiers: tiers, linkTicket: ticket }, dev);
        expect(sanitized.botTiers, `${dev} ${ticket}`).toBeUndefined();
        expect(rejectedKeys, `${dev} ${ticket}`).toContain('botTiers');
      }
    }
  });

  it('a trusted bot list keeps one bot per entry, in order (an unknown tier is the default), trimmed to the berths the captains leave', () => {
    const [a, b] = BOT_DIFFICULTIES;
    const D = DEFAULT_BOT_DIFFICULTY;
    const mixed = { botTiers: ['insane', a, 2, null, b], expectedCaptains: 2, linkTicket: linkTicket() } as unknown as RoomOptions;
    expect(sanitizeRoomOptions(mixed, false).sanitized.botTiers).toEqual([D, a, D, D, b]);
    const odd = { botTiers: ['insane'], linkTicket: linkTicket() } as unknown as RoomOptions;
    expect(sanitizeRoomOptions(odd, false).sanitized.botTiers).toEqual([D]);
    for (const junk of [[], 'easy', 3, null, {}]) {
      const opts = { botTiers: junk, linkTicket: linkTicket() } as unknown as RoomOptions;
      expect(sanitizeRoomOptions(opts, false).sanitized.botTiers, JSON.stringify(junk)).toBeUndefined();
    }
    const many = Array.from({ length: CONFIG.map.playerCap + 3 }, () => a);
    for (const captains of [1, 5, CONFIG.map.playerCap]) {
      const { sanitized } = sanitizeRoomOptions({ botTiers: many, expectedCaptains: captains, linkTicket: linkTicket() }, false);
      expect(sanitized.botTiers?.length ?? 0, String(captains)).toBe(CONFIG.map.playerCap - captains);
    }
  });

  it('never echoes the ticket into the sanitized result', () => {
    const { sanitized } = sanitizeRoomOptions({ ...PRIVATE, linkTicket: linkTicket() }, false);
    expect(JSON.stringify(sanitized)).not.toContain(linkTicket());
    expect(Object.hasOwn(sanitized, 'linkTicket')).toBe(false);
  });

  it('the ticket opens ONLY the map seed among the dev keys', () => {
    const opts: RoomOptions = { matchOverride: MATCH_OVERRIDE, zoneOverride: ZONE_OVERRIDE, mapSeed: 7, linkTicket: linkTicket() };
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(opts, false);
    expect(sanitized.matchOverride).toBeUndefined();
    expect(sanitized.zoneOverride).toBeUndefined();
    expect(sanitized.mapSeed).toBe(7);
    expect(rejectedKeys).toEqual(['matchOverride', 'zoneOverride']);
  });

  it('values are coerced strictly even when trusted', () => {
    const opts = { botFill: 'yes', mode: 'public', mapSeed: -1, linkTicket: linkTicket() } as unknown as RoomOptions;
    const { sanitized } = sanitizeRoomOptions(opts, false);
    expect(sanitized.botFill).toBeUndefined();
    expect(sanitized.mode).toBeUndefined();
    expect(sanitized.mapSeed).toBeUndefined();
  });
});

describe('sanitizeRoomOptions — matchOverride.supplyDrops (the dev no-supply-drops switch, Story 12.4)', () => {
  it('supplyDrops: false survives under devEnabled', () => {
    const out = sanitizeRoomOptions({ matchOverride: { sandbox: true, supplyDrops: false } }, true);
    expect(out.sanitized.matchOverride?.supplyDrops).toBe(false);
    expect(out.rejectedKeys).toEqual([]);
  });

  it('is stripped WITH matchOverride without HC_DEV_OPTIONS', () => {
    const out = sanitizeRoomOptions({ matchOverride: { supplyDrops: false } }, false);
    expect(out.sanitized.matchOverride).toBeUndefined();
    expect(out.rejectedKeys).toEqual(['matchOverride']);
  });
});

describe('sanitizeRoomOptions — matchOverride.statRoll (the dev no-level-roll switch, Story 12.4)', () => {
  it('statRoll: false survives under devEnabled', () => {
    const out = sanitizeRoomOptions({ matchOverride: { sandbox: true, statRoll: false } }, true);
    expect(out.sanitized.matchOverride?.statRoll).toBe(false);
    expect(out.rejectedKeys).toEqual([]);
  });

  it('is stripped WITH matchOverride without HC_DEV_OPTIONS', () => {
    const out = sanitizeRoomOptions({ matchOverride: { statRoll: false } }, false);
    expect(out.sanitized.matchOverride).toBeUndefined();
    expect(out.rejectedKeys).toEqual(['matchOverride']);
  });
});

const CAP = CONFIG.map.playerCap;

// --- expectedCaptains (Eric ruling 2026-08-14: the boarding handshake) -------

describe('sanitizeExpectedCaptains', () => {
  it('passes a legitimate group size through unchanged', () => {
    for (const n of [CONFIG.match.minHumans, 3, CAP - 1, CAP]) expect(sanitizeExpectedCaptains(n)).toBe(n);
  });

  // THE FLOOR MOVED minHumans -> 1 (Story 6.5): clamping to the CONFIG
  // constant made `1` silently become `2`, which is exactly the value a Solo
  // vs AI room must be able to express. The ceiling did not move.
  it('clamps a forged value into [1, playerCap]', () => {
    expect(sanitizeExpectedCaptains(0)).toBe(1);
    expect(sanitizeExpectedCaptains(-99)).toBe(1);
    expect(sanitizeExpectedCaptains(10_000)).toBe(CAP);
  });

  it('passes a ONE-captain cohort through unpromoted (the solo room, Story 6.5)', () => {
    expect(sanitizeExpectedCaptains(1)).toBe(1);
    expect(sanitizeRoomOptions({ expectedCaptains: 1 }, false).sanitized.expectedCaptains).toBe(1);
  });

  it('rejects non-integers and non-numbers outright (no boarding expectation)', () => {
    for (const bad of [undefined, null, NaN, Infinity, 2.5, '5', {}, []]) {
      expect(sanitizeExpectedCaptains(bad)).toBeUndefined();
    }
  });

  it('survives sanitizeRoomOptions WITHOUT the dev gate — the link always sets it', () => {
    const prod = sanitizeRoomOptions({ expectedCaptains: CAP }, false);
    expect(prod.sanitized.expectedCaptains).toBe(CAP);
    expect(prod.rejectedKeys).toEqual([]);
    const dev = sanitizeRoomOptions({ expectedCaptains: CAP }, true);
    expect(dev.sanitized.expectedCaptains).toBe(CAP);
  });

  it('is absent for a directly-created arena that never passed one', () => {
    expect(sanitizeRoomOptions({}, false).sanitized.expectedCaptains).toBeUndefined();
    expect(sanitizeRoomOptions({}, true).sanitized.expectedCaptains).toBeUndefined();
  });
});
