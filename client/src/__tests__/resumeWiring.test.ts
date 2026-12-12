// STORY 6.7 — the refresh resume's exits, as WIRED in the game (game/wayOut.ts).
// The resume-or-front decision itself is resumeOrFront.test.ts (Story 13.5).
//
// The game's modules build a Pixi stage and hold a live socket, so their
// wiring is pinned by reading the source, exactly as the session-lock, foghorn
// and projectiles suites already do. The pure logic these lines drive is unit
// tested elsewhere: `net/connection.ts` + `net/resumeToken.ts` in
// connection.test.ts, the missed-death decision in score.test.ts, the pre-bind
// results replay in roomBindings.test.ts, and the lock's own refresh behaviour
// in sessionLock.test.ts.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gameSource } from './gameSource.js';

const mainSrc = (): string => gameSource();

/** A top-level function body, by main.ts's own formatting (closing brace in
 *  column 0). Good enough to say WHICH function a call lives in. */
function bodyOf(src: string, signature: string): string {
  const start = src.indexOf(signature);
  expect(start).toBeGreaterThan(-1);
  const end = src.indexOf('\n}\n', start);
  return src.slice(start, end);
}

describe('a deliberate leave is never undone by a later refresh', () => {
  const src = () => mainSrc();

  it('RETURN TO PORT / ABANDON MATCH clears the stored token', () => {
    // Both arrive here: `abandonMatch` calls `returnToPort`, and amendment 19
    // names exactly this pair as the only sanctioned ways out of a match.
    expect(bodyOf(src(), 'function makeGameReturnToPort(')).toContain('clearResumeToken()');
  });

  it('the cohort-collapse requeue clears it — there is no lobby left to resume into', () => {
    expect(bodyOf(src(), 'function makeGameRequeue(')).toContain('clearResumeToken()');
  });

  it('handleRoomLeave clears it — THE RESUME-RETRY LOOP GUARD', () => {
    // A token left behind here would send a later load of `/play/<id>` straight
    // back at a room that has just finished refusing us.
    const body = bodyOf(src(), 'function handleRoomLeave(');
    expect(body).toContain('clearResumeToken()');
    // Story 13.5: it LEAVES for the remembered page. A reload here would load
    // `/play/<id>` with the token just cleared.
    expect(body).not.toContain('location.reload()');
    expect(body).toContain('leaveToPage');
  });
});

// Story 13.5 review (F4). main.ts runs its boot on import (and jsdom cannot
// follow a cross-document `location.replace`), so its two decisions are pinned
// by reading it; the logic behind each is tested in matchContext.test.ts and
// resumeOrFront.test.ts.
describe('the /play/<id> page (main.ts)', () => {
  const mainTs = (): string => readFileSync(join(process.cwd(), 'src', 'main.ts'), 'utf8');

  it('a dead game URL goes to the tab\'s last way out, not always the front page', () => {
    const body = bodyOf(mainTs(), 'function toFront(');
    expect(body).toContain('location.replace(loadLastReturnTo())');
  });

  it('a reload resumes on the build the seat mounted, when one was kept', () => {
    expect(bodyOf(mainTs(), 'async function resume(')).toContain('importMount(loadResumeMount(), ownMountPath()');
  });
});
