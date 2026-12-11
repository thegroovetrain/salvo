// THE TAB CLAIMS, LOADED ON FIRST USE (Story 13.5 review fix F5). The queue
// client and the lobby session hold their tickets and ask about stored ones
// through this; `tabClaim.ts` (the BroadcastChannel half) is its own chunk, so
// a cold page load does not carry it. Calls keep their order (one module
// promise); a chunk that cannot load holds nothing and answers "no one".

import type { Claims, TabClaims } from './tabClaim.js';

let mod: Promise<TabClaims | null> | null = null;

function claims(): Promise<TabClaims | null> {
  mod ??= import('./tabClaim.js').then((m) => m.TAB_CLAIMS).catch(() => null);
  return mod;
}

export const LAZY_CLAIMS: Claims = {
  hold: (t) => void claims().then((c) => c?.hold(t)),
  release: (t) => void claims().then((c) => c?.release(t)),
  heldElsewhere: (tickets) =>
    typeof globalThis.BroadcastChannel !== 'function' ? null : claims().then(async (c) => (await c?.heldElsewhere(tickets)) ?? false),
};
