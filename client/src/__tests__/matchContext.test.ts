// WHERE A WAY OUT LANDS (game/matchContext.ts; Story 13.5, R10/R11): the
// remembered page vs a private match, what a collapse hands back, and the
// sessionStorage the game shares with the site.

import { describe, it, expect, beforeEach } from 'vitest';
import {
  FRONT_PATH,
  LAST_RETURN_TO_KEY,
  loadLastReturnTo,
  saveLastReturnTo,
  RESUME_QUEUES,
  adoptResumeContext,
  adoptSeatContext,
  collapseHandBack,
  matchContext,
  safeReturnTo,
  wayOutDestination,
  writeRequeue,
} from '../game/matchContext.js';
import { clearResumeToken, savePrivateMatch } from '../net/resumeToken.js';
import { PLAY_PATH_PREFIX, PLAY_STORAGE, type QueuePick } from '../play/mountContract.js';

const PAGE = '/how-to-play/?tab=guns#shooting';
const QUEUES: readonly QueuePick[] = [{ kind: 'vsai', size: 'solo' }];

beforeEach(() => sessionStorage.clear());

describe('wayOutDestination: the remembered page, or the front page after a private match', () => {
  it('a Standard match goes back to the remembered page, whole (path + search + hash)', () => {
    expect(wayOutDestination({ private: false, returnTo: PAGE })).toBe(PAGE);
  });

  it('a private match goes to the front page, whatever was remembered', () => {
    expect(wayOutDestination({ private: true, returnTo: PAGE })).toBe(FRONT_PATH);
  });

  it('a remembered front page is the front page', () => {
    expect(wayOutDestination({ private: false, returnTo: FRONT_PATH })).toBe(FRONT_PATH);
  });
});

describe('safeReturnTo: only a same-origin site page', () => {
  it('keeps a site path', () => {
    for (const ok of ['/', PAGE, '/news/', '/privacy/?x=1', '/lobby/ABCDEF', '/playbook/']) {
      expect(safeReturnTo(ok), ok).toBe(ok);
    }
  });

  it('sends anything else to the front page', () => {
    const bad: unknown[] = [
      null,
      undefined,
      7,
      '',
      'how-to-play/',
      'https://example.com/',
      '//example.com/',
      '/\\example.com/',
      'javascript:alert(1)',
      PLAY_PATH_PREFIX,
      PLAY_PATH_PREFIX.slice(0, -1),
      `${PLAY_PATH_PREFIX}someRoom`,
      `${PLAY_PATH_PREFIX}someRoom?x=1#y`,
    ];
    for (const raw of bad) expect(safeReturnTo(raw), String(raw)).toBe(FRONT_PATH);
  });
});

describe('collapseHandBack: what the site is asked to re-join', () => {
  it('a Standard match hands back the queues it came from', () => {
    expect(collapseHandBack({ private: false, queues: QUEUES })).toEqual(QUEUES);
  });

  it('a private match hands back nothing', () => {
    expect(collapseHandBack({ private: true, queues: QUEUES })).toBeNull();
  });

  it('a match whose queues are not known hands back the resume default', () => {
    expect(collapseHandBack({ private: false, queues: [] })).toEqual(RESUME_QUEUES);
  });
});

describe('the context across a seat and a reload', () => {
  it('a seat adopts the site\'s facts and stores the remembered page for the reload', () => {
    adoptSeatContext({ private: false, returnTo: PAGE, queues: QUEUES });
    expect(matchContext).toMatchObject({ private: false, returnTo: PAGE, queues: QUEUES });
    expect(sessionStorage.getItem(PLAY_STORAGE.returnTo)).toBe(PAGE);
    expect(wayOutDestination(matchContext)).toBe(PAGE);
  });

  it('a seat with an unsafe remembered page remembers the front page instead', () => {
    adoptSeatContext({ private: false, returnTo: 'https://example.com/', queues: QUEUES });
    expect(matchContext.returnTo).toBe(FRONT_PATH);
    expect(sessionStorage.getItem(PLAY_STORAGE.returnTo)).toBe(FRONT_PATH);
  });

  it('a reload reads the remembered page and the private flag back from storage', () => {
    adoptSeatContext({ private: false, returnTo: PAGE, queues: QUEUES });
    matchContext.returnTo = FRONT_PATH; // a new page load starts from nothing
    adoptResumeContext();
    expect(matchContext.returnTo).toBe(PAGE);
    expect(matchContext.private).toBe(false);

    savePrivateMatch(true);
    adoptResumeContext();
    expect(matchContext.private).toBe(true);
    expect(wayOutDestination(matchContext)).toBe(FRONT_PATH);
  });

  it('a reload with nothing stored, or something unsafe stored, goes out to the front page', () => {
    adoptResumeContext();
    expect(wayOutDestination(matchContext)).toBe(FRONT_PATH);
    sessionStorage.setItem(PLAY_STORAGE.returnTo, `${PLAY_PATH_PREFIX}someRoom`);
    adoptResumeContext();
    expect(wayOutDestination(matchContext)).toBe(FRONT_PATH);
  });
});

describe('the queue picks across a reload', () => {
  it('a reload hands a collapse back to the queues the seat came from, not a hard-coded one', () => {
    adoptSeatContext({ private: false, returnTo: PAGE, queues: QUEUES });
    matchContext.queues = []; // a new page load starts from nothing
    adoptResumeContext();
    expect(matchContext.queues).toEqual(QUEUES);
    expect(collapseHandBack(matchContext)).toEqual(QUEUES);
  });

  it("a Vs AI pick keeps its bots' tier across the seat and a reload, so the collapse rejoins with it", () => {
    const tiered: readonly QueuePick[] = [{ kind: 'vsai', size: 'solo', difficulty: 'hard' }];
    adoptSeatContext({ private: false, returnTo: PAGE, queues: tiered });
    matchContext.queues = [];
    adoptResumeContext();
    expect(collapseHandBack(matchContext)).toEqual(tiered);
  });

  it('a stored pick with a bad tier is still a pick: the tier is dropped, the pick kept', () => {
    adoptSeatContext({ private: false, returnTo: PAGE, queues: QUEUES });
    const key = Object.keys(sessionStorage).find((k) => sessionStorage.getItem(k) === JSON.stringify(QUEUES));
    sessionStorage.setItem(key!, '[{"kind":"vsai","size":"solo","difficulty":"insane"}]');
    adoptResumeContext();
    expect(matchContext.queues).toEqual([{ kind: 'vsai', size: 'solo' }]);
  });

  it('the picks go with the resume token', () => {
    adoptSeatContext({ private: false, returnTo: PAGE, queues: QUEUES });
    clearResumeToken();
    adoptResumeContext();
    expect(matchContext.queues).toEqual(RESUME_QUEUES);
  });

  it('nothing stored, or something malformed stored: the resume default', () => {
    adoptResumeContext();
    expect(matchContext.queues).toEqual(RESUME_QUEUES);
    adoptSeatContext({ private: false, returnTo: PAGE, queues: QUEUES });
    const key = Object.keys(sessionStorage).find((k) => sessionStorage.getItem(k) === JSON.stringify(QUEUES));
    expect(key).toBeDefined();
    for (const bad of ['not json', '{}', '[{"kind":"ranked","size":"solo"}]', '[{"kind":"vsai","size":"duo"}]', '[null]']) {
      sessionStorage.setItem(key!, bad);
      adoptResumeContext();
      expect(matchContext.queues, bad).toEqual(RESUME_QUEUES);
    }
  });
});

describe('writeRequeue: the collapse hand-back in storage', () => {
  it('writes the queues as JSON where the site looks for them', () => {
    writeRequeue(QUEUES);
    expect(JSON.parse(sessionStorage.getItem(PLAY_STORAGE.requeue)!)).toEqual(QUEUES);
  });

  it('writes nothing for a private match', () => {
    writeRequeue(null);
    expect(sessionStorage.getItem(PLAY_STORAGE.requeue)).toBeNull();
  });
});

// Story 13.5 review (F4): a dead `/play/<id>` this tab reaches later goes to
// where its last way out went, not the front page.
describe('the tab\'s last way out', () => {
  it('is kept as written, and survives the way out\'s own clearing', () => {
    saveLastReturnTo(PAGE);
    clearResumeToken();
    expect(loadLastReturnTo()).toBe(PAGE);
  });

  it('is made safe like the remembered page: never another origin, never the game', () => {
    expect(loadLastReturnTo()).toBe(FRONT_PATH); // none kept
    for (const bad of ['//evil.example/', 'https://evil.example/', `${PLAY_PATH_PREFIX}abc`]) {
      saveLastReturnTo(bad);
      expect(loadLastReturnTo()).toBe(FRONT_PATH);
      sessionStorage.setItem(LAST_RETURN_TO_KEY, bad);
      expect(loadLastReturnTo()).toBe(FRONT_PATH);
    }
  });
});
