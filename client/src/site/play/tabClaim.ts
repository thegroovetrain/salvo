// WHICH TAB HOLDS A TICKET (Story 13.5 review fix F5). A duplicated tab gets a
// copy of its source's sessionStorage — the stored queue tickets and lobby
// berth with it. Before re-attaching a stored ticket at boot, a tab asks the
// others over `BroadcastChannel('hullcracker.play')`; a tab that holds it (its
// queue runs on it, or its lobby session is live on it) answers at once. An
// answer within CLAIM_WAIT_MS means the copy is not this tab's: it is dropped
// WITHOUT being left (the other tab owns it). No answer: re-attach.
//
// Where BroadcastChannel is missing, `heldElsewhere` answers null and the
// caller re-attaches as before (synchronously).

/** The channel's name. */
export const PLAY_CHANNEL = 'hullcracker.play';
/** How long an ask waits for a holder's answer. */
export const CLAIM_WAIT_MS = 150;

/** The part of BroadcastChannel this uses. */
export interface ClaimChannel {
  postMessage(msg: unknown): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  close(): void;
}

function realChannel(): ClaimChannel | null {
  const Ctor = (globalThis as { BroadcastChannel?: new (name: string) => ClaimChannel }).BroadcastChannel;
  if (typeof Ctor !== 'function') return null;
  try {
    const ch = new Ctor(PLAY_CHANNEL);
    (ch as { unref?: () => void }).unref?.(); // never keeps a test process up
    return ch;
  } catch {
    return null;
  }
}

function ticketsOf(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string') : [];
}

/** What the queue client and the lobby session ask of the claims (injected
 *  through their nets; a test net without one never asks). */
export interface Claims {
  hold(ticket: string): void;
  release(ticket: string): void;
  heldElsewhere(tickets: readonly string[]): Promise<boolean> | null;
}

export class TabClaims implements Claims {
  private readonly held = new Set<string>();
  private channel: ClaimChannel | null | undefined;
  private readonly waiting = new Set<(tickets: string[]) => void>();

  constructor(private readonly open: () => ClaimChannel | null = realChannel) {}

  /** This tab holds `ticket` (answers asks for it until released). */
  hold(ticket: string): void {
    this.held.add(ticket);
    this.ch();
  }

  release(ticket: string): void {
    this.held.delete(ticket);
  }

  /** Whether another tab holds any of `tickets`; null when there is no
   *  channel to ask on (re-attach as before). */
  heldElsewhere(tickets: readonly string[]): Promise<boolean> | null {
    const ch = this.ch();
    if (ch === null) return null;
    const asked = new Set(tickets);
    return new Promise((resolve) => {
      const done = (answer: boolean): void => {
        clearTimeout(timer);
        this.waiting.delete(onHeld);
        resolve(answer);
      };
      const onHeld = (got: string[]): void => {
        if (got.some((t) => asked.has(t))) done(true);
      };
      const timer = setTimeout(() => done(false), CLAIM_WAIT_MS);
      this.waiting.add(onHeld);
      try {
        ch.postMessage({ ask: [...asked] });
      } catch {
        done(false);
      }
    });
  }

  /** Let go of the channel (tests). */
  close(): void {
    this.channel?.close();
    this.channel = undefined;
    this.held.clear();
  }

  private ch(): ClaimChannel | null {
    if (this.channel === undefined) {
      this.channel = this.open();
      if (this.channel !== null) this.channel.onmessage = (e) => this.onMessage(e.data);
    }
    return this.channel;
  }

  private onMessage(data: unknown): void {
    const bag = (typeof data === 'object' && data !== null ? data : {}) as { ask?: unknown; held?: unknown };
    const mine = ticketsOf(bag.ask).filter((t) => this.held.has(t));
    if (mine.length > 0) this.channel?.postMessage({ held: mine });
    const held = ticketsOf(bag.held);
    if (held.length > 0) for (const w of [...this.waiting]) w(held);
  }
}

/** This tab's claims (the queue client and the lobby session register here). */
export const TAB_CLAIMS = new TabClaims();
