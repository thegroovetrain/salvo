// ANOTHER TAB AT SEA (Story 13.5, orchestrator ruling 4). Before Let's go,
// Create, Join and an invite link's join, the site asks whether another tab
// holds the game's session lock; if one does, the button's reserved line says
// so in today's words (`PLAY_DIALOG.atSea`) and the Meta API is not called.
//
// The lock is the game's (`app/sessionLock.ts`, claimed at mount). The site
// never reaches `app/`, so its NAME is duplicated here: keep the two equal
// (`siteSeaLock` in the site tests holds them equal).
//
// Where `navigator.locks` is missing (or `query` fails) the answer is "no":
// the game's own lock still guards the deploy at mount.

/** `app/sessionLock.ts`'s `SESSION_LOCK_NAME` — duplicated, not imported. */
export const SESSION_LOCK_NAME = 'hullcracker.session';

/** The part of `LockManager` this reads. */
export interface LockQuery {
  query(): Promise<{ held?: readonly { name?: string }[] }>;
}

function lockManager(): LockQuery | null {
  const locks = (globalThis.navigator as { locks?: Partial<LockQuery> } | undefined)?.locks;
  return typeof locks?.query === 'function' ? (locks as LockQuery) : null;
}

/** Whether another tab holds the game's session lock (this tab never does:
 *  the site runs only while the game is not mounted). */
export async function atSeaElsewhere(locks: LockQuery | null = lockManager()): Promise<boolean> {
  if (locks === null) return false;
  try {
    const snap = await locks.query();
    return (snap.held ?? []).some((l) => l.name === SESSION_LOCK_NAME);
  } catch {
    return false;
  }
}
