// THE PAGE STARTERS (Story 13.4, T4): what a page runs while it is the page.
// Keyed by `<main id="page" data-page="…">`. A starter returns its stop, and
// the swap calls the old page's stop before it starts the new one, so no
// listener, poll or timer outlives its page. The frame's own behavior (the
// dropdown, the server tooltip, the setup button) is not here: the frame is
// never swapped.

/** Undo everything a page started. Idempotent. */
export type StopPage = () => void;

/** Start a page's behavior inside its `<main>`; return its stop. */
export type StartPage = (main: HTMLElement) => StopPage;

export type Starters = Readonly<Record<string, StartPage>>;

const NOTHING: StopPage = () => undefined;

/** The running page's stop. */
let running: StopPage = NOTHING;

/** Stop whatever page is running, then start `main`'s page (if it has a
 *  starter). A throwing starter or stop never stops the swap. */
export function runPage(main: HTMLElement | null, starters: Starters): void {
  stopPage();
  const start = main === null ? undefined : starters[main.dataset.page ?? ''];
  if (main === null || start === undefined) return;
  try {
    running = start(main);
  } catch {
    running = NOTHING;
  }
}

/** Stop the running page. */
export function stopPage(): void {
  const stop = running;
  running = NOTHING;
  try {
    stop();
  } catch {
    // a broken stop must not keep the next page from starting
  }
}
