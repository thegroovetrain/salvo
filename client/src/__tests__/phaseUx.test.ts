// Phase → HUD UX mapping (ui/phase.ts). The kill-feed line builder moved to its
// own suite (killFeed.test.ts) when it grew colored segments (Story 1.12).

import { describe, it, expect } from 'vitest';
import {
  SYNCHRONIZING_WORDS,
  boardingCount,
  epochLatchReset,
  heldAtStartLine,
  matchUx,
  secondsUntil,
  spectateBannerText,
} from '../ui/phase.js';

describe('matchUx — phase to HUD strings', () => {
  it('waiting: a top line carrying the aboard count, a lock tag, and no countdown', () => {
    const ux = matchUx('waiting', 1, 0, 0);
    expect(ux.topLine).toContain('1');
    expect(ux.tag).not.toBe('');
    expect(ux.countdown).toBe('');
    expect(matchUx('waiting', 4, 0, 0).topLine).toContain('4');
  });

  it('waiting with no formed cohort (the dev/sandbox door) carries NO denominator', () => {
    expect(matchUx('waiting', 7, 0, 0).topLine).not.toContain('/');
  });

  it('gathering: the aboard count, a tag, and the join-window seconds', () => {
    const ux = matchUx('gathering', 3, 30000, 4200);
    expect(ux.topLine).toContain('3');
    expect(ux.tag).not.toBe('');
    expect(ux.countdown).toBe('26'); // ceil((30000-4200)/1000) — the JOIN WINDOW deadline
  });

  it('gathering seconds never go negative', () => {
    expect(matchUx('gathering', 2, 1000, 5000).countdown).toBe('0');
  });

  it('countdown: big center seconds derived from countdownEndT and serverNow', () => {
    const ux = matchUx('countdown', 2, 15000, 3200);
    expect(ux.topLine).not.toBe('');
    expect(ux.countdown).toBe('12'); // ceil((15000-3200)/1000)
  });

  it('the tag never softens across the boarding → countdown beat (both are held)', () => {
    // A tag that read LOCKED at boarding and WEAPONS SAFE at 0:10 would say the
    // helm came back at exactly the moment it did not (amendment 8).
    expect(matchUx('countdown', 2, 15000, 3200).tag).toBe(matchUx('waiting', 2, 0, 0).tag);
  });

  it('countdown never goes negative', () => {
    expect(matchUx('countdown', 2, 1000, 5000).countdown).toBe('0');
  });

  it('active and finished show nothing (normal HUD / results overlay own the screen)', () => {
    for (const phase of ['active', 'finished', 'anything-else']) {
      expect(matchUx(phase, 3, 0, 0)).toEqual({ topLine: '', tag: '', countdown: '' });
    }
  });
});

describe('heldAtStartLine — the pre-live lock (Story 6.1, amendment 8)', () => {
  it('holds from drop until active: boarding AND the 0:10 countdown', () => {
    expect(heldAtStartLine('waiting')).toBe(true);
    expect(heldAtStartLine('countdown')).toBe(true);
  });

  it('releases at active and stays released for the results phase', () => {
    expect(heldAtStartLine('active')).toBe(false);
    expect(heldAtStartLine('finished')).toBe(false);
  });

  it('does NOT hold the dev/sandbox gathering phase (gathering keeps sailing)', () => {
    // Amendment 2 retired `gathering` from production (joinWindow: 0) and
    // amendment 8 left the sailable weapons-safe room standing there alone.
    expect(heldAtStartLine('gathering')).toBe(false);
  });

  it('an unknown phase string never invents a hold', () => {
    expect(heldAtStartLine('')).toBe(false);
    expect(heldAtStartLine('anything-else')).toBe(false);
  });
});

describe('spectateBannerText — FINDING 4', () => {
  const sunk = spectateBannerText('active', '', 'me');
  const victory = spectateBannerText('finished', 'me', 'me');
  const matchOver = spectateBannerText('finished', 'someone-else', 'me');
  const draw = spectateBannerText('finished', '', 'me');

  it('reads as a plain sinking while dead-in-active (phase not yet finished)', () => {
    expect(sunk).not.toBe('');
    expect(spectateBannerText('waiting', 'me', 'me')).toBe(sunk); // pre-finish winnerId is meaningless
    expect(sunk).not.toBe(victory);
  });

  it('the four finished/unfinished reads are pairwise distinct (sunk, victory, match over, draw)', () => {
    expect(new Set([sunk, victory, matchOver, draw]).size).toBe(4);
  });

  it('a finished match someone else won reads the same whoever that winner was', () => {
    expect(spectateBannerText('finished', 'another', 'me')).toBe(matchOver);
  });

  // STORY 6.3 / epic-6 amendment 14 — REPLACES the shipped assertion that an
  // empty winnerId read `MATCH OVER — SPECTATING`. That case is not "no
  // determined winner"; it is a DRAW, latched at the wipe tick since Story 5.2
  // (epic-5 amendment 14), and it read identically to watching somebody else
  // win. The resolution is unchanged — only the read moves.
  it('shows DRAW once finished with an empty winnerId — every remaining captain sank on one tick', () => {
    expect(draw).not.toBe(matchOver);
    expect(draw).not.toBe(victory);
  });

  it('a draw is read FIRST — an empty session id can never turn it into a victory', () => {
    // The same ordering rationale as results.ts winnerBanner: a torn-down room
    // with no session id would otherwise match the empty winner exactly.
    expect(spectateBannerText('finished', '', '')).toBe(draw);
    expect(spectateBannerText('finished', '', '')).not.toBe(victory);
  });
});

describe('secondsUntil', () => {
  it('ceils partial seconds and clamps at zero', () => {
    expect(secondsUntil(15000, 0)).toBe(15);
    expect(secondsUntil(15001, 0)).toBe(16);
    expect(secondsUntil(0, 1)).toBe(0);
  });
});


// THE MATCH EPOCH EDGE (Story 8.10 review, P3). `main.ts`'s updateMatchEpoch
// hangs four resets on one edge: the personal score, the helm's held orders,
// the refit window's one auto-open and the one free redraw. The two opening
// latches used to reset on EVERY phase edge, which re-armed the auto-open on
// the `countdown -> waiting` edge of a CANCELLED countdown — so the window
// flung itself open a second time at the re-arm, over whatever the captain was
// doing. They belong on the live edge with the score, and a new match's
// countdown can only ever follow the previous match's live edge.
describe('epochLatchReset — the -> ACTIVE edge and nothing else', () => {
  it('is true ONLY on the edge into active', () => {
    expect(epochLatchReset('countdown', 'active')).toBe(true);
    expect(epochLatchReset('waiting', 'active')).toBe(true);
    expect(epochLatchReset('gathering', 'active')).toBe(true);
  });

  it('a CANCELLED countdown does not re-arm the latches', () => {
    expect(epochLatchReset('countdown', 'waiting')).toBe(false);
  });

  it('arming the countdown does not reset them either — the offer is already in flight', () => {
    expect(epochLatchReset('waiting', 'countdown')).toBe(false);
    expect(epochLatchReset('gathering', 'countdown')).toBe(false);
  });

  it('the tail of a match resets nothing', () => {
    expect(epochLatchReset('active', 'finished')).toBe(false);
    expect(epochLatchReset('finished', 'waiting')).toBe(false);
    expect(epochLatchReset('active', 'waiting')).toBe(false);
  });

  it('is total and idempotent — a non-edge is never a reset', () => {
    for (const p of ['waiting', 'gathering', 'countdown', 'active', 'finished']) {
      expect(epochLatchReset(p, p), p).toBe(false);
    }
  });
});

describe('SYNCHRONIZING — the boarding count (Story 13.5, epic-13 amendment 39 (f) Q5)', () => {
  it('derives loaded/total from the boarding mirrors while waiting', () => {
    expect(boardingCount('waiting', 2, 5)).toEqual({ loaded: 2, total: 5 });
    expect(boardingCount('waiting', 0, 1)).toEqual({ loaded: 0, total: 1 }); // Vs AI: one human
  });

  it('is null outside boarding — the line disappears when the match leaves waiting', () => {
    for (const phase of ['gathering', 'countdown', 'active', 'finished']) {
      expect(boardingCount(phase, 3, 4)).toBeNull();
    }
  });

  it('is null with no formed cohort (expected 0 — the dev/sandbox door)', () => {
    expect(boardingCount('waiting', 3, 0)).toBeNull();
  });

  it('the boarding line is the constant words plus loaded/total; the start-line tag stays', () => {
    const ux = matchUx('waiting', 20, 0, 0, boardingCount('waiting', 3, 4));
    expect(ux.topLine.startsWith(SYNCHRONIZING_WORDS)).toBe(true);
    expect(ux.topLine.endsWith('3/4')).toBe(true);
    expect(ux.tag).toBe(matchUx('countdown', 2, 15000, 3200).tag);
    expect(ux.countdown).toBe('');
  });

  it('the roster size (bots included) never feeds the count', () => {
    const b = boardingCount('waiting', 1, 1);
    expect(matchUx('waiting', 16, 0, 0, b).topLine).toBe(matchUx('waiting', 1, 0, 0, b).topLine);
  });

  it('shows nowhere once the match has left boarding', () => {
    for (const phase of ['countdown', 'active', 'finished']) {
      const ux = matchUx(phase, 4, 0, 0, boardingCount(phase, 4, 4));
      expect(ux.topLine).not.toContain(SYNCHRONIZING_WORDS);
    }
  });
});
