// THE SERVER ICON'S TINT (epic-13 amendment 36: "the icon shows trouble").
// The list behind it is the Meta API (the API row: Online when a `/liveness`
// read succeeded, Down when it failed) and every game server the read lists.
//
//   online       every row Online                      → color-phosphor
//   maintenance  any row Maintenance, none Down         → color-amber
//   down         any row Down, or the list unreadable  → color-red
//
// "Unreadable" is a failed read or a list with no game server (the tooltip's
// "cannot be read" row). The bar's live poll paints it on every page, the
// tooltip open or closed; the tooltip's own read paints it too, so the icon and
// the rows it opens never disagree. Only a data attribute changes — the glyph
// and its slot never do. The served HTML carries no attribute (phosphor).

import type { LivenessPayload } from '@salvo/shared';

export type ServerHealth = 'online' | 'maintenance' | 'down';

/** The tint the list asks for. Pure. */
export function serverHealth(payload: LivenessPayload | null): ServerHealth {
  const servers = payload?.servers ?? [];
  if (servers.length === 0) return 'down';
  if (servers.some((s) => s.status === 'down')) return 'down';
  return servers.some((s) => s.status === 'maintenance') ? 'maintenance' : 'online';
}

/** The server icon's button in the live document, or null. */
export function serverButton(root: ParentNode = document): HTMLElement | null {
  return root.querySelector<HTMLElement>('#server-button');
}

/** Tint the icon from one read (null = the read failed). */
export function paintServerHealth(button: HTMLElement | null, payload: LivenessPayload | null): void {
  if (button !== null) button.dataset.health = serverHealth(payload);
}
