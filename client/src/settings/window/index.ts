// THE SETTINGS WINDOW (Story 13.6; settings-window.md). ONE component, opened
// from the top bar's gear on every site page (`site/settingsGear.ts`, a lazy
// chunk) and by Esc in a live match (`game/mount.ts`). The same window in both
// places; only the layer differs (site: the page dimmed under the bar; match:
// the running game left visible, amendment 48 (b)).
//
// Every value is read from and written to `settings/store.ts` at once (no Save
// button); the window owns only which tab is open and which danger action is
// armed. It never pauses the game.
//
// KEYS. Focus lives inside the window (the open tab on open), so the game's
// keyboard chokepoint — which leaves every key native while a button or select
// has focus — never sees a key aimed at it. The window's own capture-phase
// listener takes every keydown whose target is inside it and stops it there,
// so no sim key reaches the game: Esc closes, Tab wraps, Up/Down move between
// tabs, M mutes through `onMuteKey` (the game's own mute, present only in a
// match), Enter fires an armed Reset. Everything else keeps its native meaning
// (a dropdown's arrows, a slider's arrows, a button's Space).
//
// ABANDON MATCH ASKS FIRST (Eric 2026-12-11, epic-13 amendment 50): it opens a
// confirm / deny dialog over the window (deny focused). In it Esc denies, Tab
// wraps inside it, M still mutes, Enter / Space press the focused button; a
// click on the dim keeps focus in it, so the game never takes a key meanwhile.
// A key with focus outside the window (the player clicked the empty layer) is
// the game's: its focused-overlay rule holds sim keys off and routes Esc /
// Enter / M as before.

import type { Settings, SettingsStore } from '../store.js';
import type { ConsentDeps, RowContext } from './controls.js';
import { dangerLabel } from './copy.js';
import { nextArmed, TAB_IDS, type DangerAction, type TabId } from './model.js';
import { ensureSettingsStyles } from './styles.js';
import { buildWindow, type Place, type WindowEls } from './view.js';

export type { ConsentDeps } from './controls.js';

/** Everything the window needs from its host (late-bound thunks). */
export interface SettingsWindowDeps {
  store: SettingsStore;
  /** True while the player is in a LIVE match: shows Abandon match. */
  inMatch: () => boolean;
  /** A confirmed Abandon match. */
  onAbandon: () => void;
  /** The viewport width (the 125% UI-scale gate). */
  viewportWidth: () => number;
  /** The analytics row's consent callbacks. */
  consent?: ConsentDeps;
  /** M pressed inside the window: the game's mute (match only). */
  onMuteKey?: () => void;
  /** Where focus returns on close (site: the gear). None: focus is let go. */
  returnFocus?: HTMLElement | null;
  /** Called after every close (site: forget the open window). */
  onClose?: () => void;
}

const FOCUSABLE = 'button:not([disabled]),input:not([disabled]),select:not([disabled])';

export class SettingsWindow {
  private els: WindowEls | null = null;
  private shown = false;
  private armed: DangerAction | null = null;
  /** Abandon match's confirm / deny dialog is up. */
  private asking = false;
  private tab: TabId = 'display';
  private unsubscribe: (() => void) | null = null;
  private readonly onKey = (e: KeyboardEvent): void => this.key(e);
  private readonly onResize = (): void => this.paintRows();

  constructor(
    private readonly deps: SettingsWindowDeps,
    private readonly place: Place,
  ) {}

  get visible(): boolean {
    return this.shown;
  }

  open(): void {
    if (this.shown) return;
    this.shown = true;
    this.armed = null;
    const els = this.ensure();
    ensureSettingsStyles();
    document.body.appendChild(els.layer);
    this.unsubscribe = this.deps.store.subscribe(() => this.paintRows());
    window.addEventListener('resize', this.onResize);
    document.addEventListener('keydown', this.onKey, true);
    this.select('display', true); // opens on Display, remembers nothing (amendment 48 (a))
    this.paintRows();
    this.paintFoot();
  }

  close(): void {
    if (!this.shown) return;
    this.shown = false;
    this.armed = null;
    this.hideAsk();
    const els = this.els;
    const hadFocus = els !== null && els.layer.contains(document.activeElement);
    els?.layer.remove();
    this.unsubscribe?.();
    this.unsubscribe = null;
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('keydown', this.onKey, true);
    this.restoreFocus(hadFocus);
    this.deps.onClose?.();
  }

  toggle(): void {
    if (this.shown) this.close();
    else this.open();
  }

  /** Enter from the game's chokepoint (focus outside the window): fire an
   *  armed Reset, if any. Never Abandon — only its dialog's own button leaves
   *  the match. True when it consumed the key. */
  confirmArmed(): boolean {
    if (this.asking || this.armed === null) return false;
    this.press(this.armed);
    return true;
  }

  destroy(): void {
    this.close();
    this.els = null;
  }

  private ensure(): WindowEls {
    if (this.els !== null) return this.els;
    const ctx: RowContext = {
      read: () => this.deps.store.current,
      write: (patch) => this.write(patch),
      viewportWidth: () => this.deps.viewportWidth(),
      consent: this.deps.consent,
    };
    const els = buildWindow(this.place, ctx);
    els.close.addEventListener('click', () => this.close());
    for (const [id, t] of els.tabs) t.addEventListener('click', () => this.select(id, false));
    els.reset.addEventListener('click', () => this.press('reset'));
    els.abandon.addEventListener('click', () => this.ask());
    els.confirm.yes.addEventListener('click', () => this.abandon());
    els.confirm.no.addEventListener('click', () => this.deny());
    // While it asks, a click anywhere but a button keeps focus where it is.
    els.layer.addEventListener('mousedown', (e) => {
      const onButton = e.target instanceof Element && e.target.closest('.sw-confirm button') !== null;
      if (this.asking && !onButton) e.preventDefault();
    });
    this.els = els;
    return els;
  }

  private restoreFocus(hadFocus: boolean): void {
    const to = this.deps.returnFocus;
    if (to?.isConnected === true) to.focus();
    else if (hadFocus && document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  /** Show one tab's pane. */
  private select(id: TabId, focus: boolean): void {
    this.tab = id;
    const els = this.els;
    if (els === null) return;
    for (const [tid, t] of els.tabs) {
      const on = tid === id;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      els.panes.get(tid)!.hidden = !on;
    }
    if (focus) els.tabs.get(id)?.focus();
  }

  private paintRows(): void {
    if (!this.shown || this.els === null) return;
    for (const r of this.els.rows) r.paint();
  }

  private paintFoot(): void {
    const els = this.els;
    if (els === null) return;
    els.reset.textContent = dangerLabel('reset', this.armed);
    els.abandon.textContent = dangerLabel('abandon', this.armed);
    // Live match only; on a site page its spot stays, empty (the spec).
    els.abandon.hidden = !this.deps.inMatch();
  }

  /** A control changed: write it through, and disarm (attention moved). */
  private write(patch: Partial<Settings>): void {
    if (this.armed !== null) {
      this.armed = null;
      this.paintFoot();
    }
    this.deps.store.set(patch);
  }

  /** Reset settings was pressed: arm it, or fire it if it was armed. */
  private press(action: DangerAction): void {
    const next = nextArmed(this.armed, action);
    this.armed = next.armed;
    this.paintFoot();
    if (!next.fire) return;
    this.deps.store.reset();
    this.paintRows(); // reset repaints even when nothing changed
  }

  /** Abandon match was pressed: ask in the dialog (an armed Reset disarms). */
  private ask(): void {
    const els = this.els;
    if (els === null || !this.deps.inMatch()) return;
    this.armed = null;
    this.paintFoot();
    this.asking = true;
    setBehind(els, true);
    els.confirm.dim.hidden = false;
    els.confirm.no.focus();
  }

  /** Deny: back to the window, focus on Abandon match, nothing changed. */
  private deny(): void {
    this.hideAsk();
    this.els?.abandon.focus();
  }

  /** Confirm: leave the match through the way out — if it can still be left
   *  (it may have ended while the question was up: then just stop asking). */
  private abandon(): void {
    if (!this.deps.inMatch()) {
      this.deny();
      return;
    }
    this.close();
    this.deps.onAbandon();
  }

  private hideAsk(): void {
    this.asking = false;
    if (this.els === null) return;
    this.els.confirm.dim.hidden = true;
    setBehind(this.els, false);
  }

  private key(e: KeyboardEvent): void {
    const els = this.els;
    if (els === null || !this.owns(e.target, els)) return;
    e.stopPropagation(); // the game never sees a key aimed at the window
    this.windowKey(e, els);
  }

  /** Is this key the window's? On a site page every key is (nothing else
   *  listens while it is open); in a match only a key aimed inside it — a key
   *  with focus on the empty layer is the game's (see the header). */
  private owns(target: EventTarget | null, els: WindowEls): boolean {
    if (this.place === 'site') return true;
    return target instanceof Node && els.layer.contains(target);
  }

  private windowKey(e: KeyboardEvent, els: WindowEls): void {
    if (this.asking) {
      this.askKey(e, els);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (!e.repeat) this.close(); // a held Esc never runs on past one close
    } else if (e.key === 'Tab') {
      trapTab(els.win, e);
    } else if (this.muteKey(e)) {
      return;
    } else if (e.key === 'Enter' && this.armed !== null && !(e.target instanceof HTMLButtonElement)) {
      // A focused button presses itself (Enter on Abandon asks, never resets).
      e.preventDefault();
      this.confirmArmed();
    } else {
      this.tabKey(e);
    }
  }

  /** Keys while the dialog asks: Esc denies, Tab wraps inside it, M mutes;
   *  Enter / Space press the focused button natively. */
  private askKey(e: KeyboardEvent, els: WindowEls): void {
    if (e.repeat && (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault(); // a held key answers once, never flips the dialog
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.deny();
    } else if (e.key === 'Tab') {
      trapTab(els.confirm.box, e);
    } else {
      this.muteKey(e);
    }
  }

  /** M is the game's mute (match only). True when it took the key. */
  private muteKey(e: KeyboardEvent): boolean {
    if (e.code !== 'KeyM' || this.deps.onMuteKey === undefined || e.repeat) return false;
    e.preventDefault();
    this.deps.onMuteKey();
    return true;
  }

  /** Up / Down on a tab move between tabs. */
  private tabKey(e: KeyboardEvent): void {
    if (!(e.target instanceof HTMLElement) || e.target.getAttribute('role') !== 'tab') return;
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const i = TAB_IDS.indexOf(this.tab);
    this.select(TAB_IDS[(i + step + TAB_IDS.length) % TAB_IDS.length], true);
  }
}

/** While the dialog asks, everything behind it is inert (no focus, no press,
 *  hidden from assistive tech); the dim and its box stay live. */
function setBehind(els: WindowEls, inert: boolean): void {
  for (const child of els.win.children) {
    if (child === els.confirm.dim || !(child instanceof HTMLElement)) continue;
    child.toggleAttribute('inert', inert);
  }
}

/** Tab and Shift+Tab wrap inside the window (or the dialog). */
function trapTab(win: HTMLElement, e: KeyboardEvent): void {
  const items = [...win.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (x) => x.tabIndex >= 0 && x.closest('[hidden]') === null,
  );
  if (items.length === 0) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (!(active instanceof Node) || !win.contains(active)) {
    e.preventDefault();
    first.focus();
  } else if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

let current: SettingsWindow | null = null;

/** The site's opener: one window at a time (a second gear press while it is
 *  open returns the open one). */
export function openSettingsWindow(deps: SettingsWindowDeps): SettingsWindow {
  if (current?.visible === true) return current;
  const w = new SettingsWindow(
    {
      ...deps,
      onClose: () => {
        if (current === w) current = null;
        deps.onClose?.();
      },
    },
    'site',
  );
  current = w;
  w.open();
  return w;
}
