// WHICH TAB HOLDS A TICKET (Story 13.5 review fix F5): a duplicated tab asks
// the others over a BroadcastChannel before it re-attaches a stored ticket; the
// holder answers at once, a silence is "no one". Two TabClaims on real
// channels of the same name stand in for two tabs.

import { describe, it, expect, afterEach } from 'vitest';
import { TabClaims } from '../site/play/tabClaim.js';

const open: TabClaims[] = [];
function tab(): TabClaims {
  const t = new TabClaims();
  open.push(t);
  return t;
}

afterEach(() => {
  for (const t of open.splice(0)) t.close();
});

describe('asking the other tabs about a ticket', () => {
  it('has a channel here (the cases below are real)', () => {
    expect(typeof BroadcastChannel).toBe('function');
  });

  it('a tab holding the ticket answers: held elsewhere', async () => {
    const source = tab();
    const copy = tab();
    source.hold('t-1');
    expect(await copy.heldElsewhere(['t-0', 't-1'])).toBe(true);
  });

  it('nobody holds it (or the holder released it): no answer, re-attach', async () => {
    const source = tab();
    const copy = tab();
    source.hold('t-1');
    source.release('t-1');
    expect(await copy.heldElsewhere(['t-1'])).toBe(false);
    source.hold('t-2');
    expect(await copy.heldElsewhere(['t-1'])).toBe(false);
  });

  it("a tab never answers its own ask", async () => {
    const one = tab();
    one.hold('t-1');
    expect(await one.heldElsewhere(['t-1'])).toBe(false);
  });

  it('with no channel to ask on, the answer is null (re-attach as before)', () => {
    const none = new TabClaims(() => null);
    expect(none.heldElsewhere(['t-1'])).toBeNull();
  });
});
