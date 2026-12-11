// Procedural equipment icons (Story 2.2) — the PIXI half.
//
// THE GLYPHS THEMSELVES ARE DATA in `glyphs/equipmentGlyphs.ts` (moved there
// in Story 13.4, unchanged, so the website's build-time pages draw them
// without reaching this folder). This module keeps only what strokes them into
// a Pixi Graphics, and re-exports the data module, so every existing import of
// `render/equipmentIcons` reads exactly what it did. The design history of the
// glyph set lives at the top of `glyphs/equipmentGlyphs.ts`.

import type { Graphics, StrokeInput } from 'pixi.js';
import { glyphPaths, type GlyphPart, type GlyphPoint } from '../glyphs/equipmentGlyphs.js';

export * from '../glyphs/equipmentGlyphs.js';

/**
 * The EMPTY slot's centred `—` (an em-dash rule), drawn in the same linework
 * family as every equipment glyph.
 *
 * IT REPLACED A `+` IN STORY 8.5 (UX-DR41). The plus said "add something here",
 * which was fair when exactly one slot was fillable and a refit was always
 * pending; with seven empty slots at 0:00 it read as seven invitations. The
 * ruled empty state is a dashed outline and a dash — *"the empty IS the state"*
 * — with no words beside it.
 */
export function drawDashGlyph(g: Graphics, cx: number, cy: number, size: number, style: StrokeInput): void {
  const r = size / 2;
  g.moveTo(cx - r, cy).lineTo(cx + r, cy);
  g.stroke(style);
}

/** Draw one glyph centered at (cx, cy) inside a `size`-px box. An id with no
 *  glyph (the stub DEPTH CHARGE) draws nothing and throws nothing (ruling 15:
 *  no crash, no word, no invented art). */
export function drawEquipmentIcon(
  g: Graphics,
  id: string,
  cx: number,
  cy: number,
  size: number,
  style: StrokeInput,
): void {
  const parts = glyphPaths(id);
  if (parts === null) return;
  const r = size / 2;
  const at = (p: GlyphPoint): [number, number] => [cx + p[0] * r, cy + p[1] * r];
  for (const part of parts) {
    if (part.kind === 'circle') g.circle(...at(part.c), part.r * r);
    else if (isLinework(part)) tracePolyline(g, part.pts.map(at));
  }
  g.stroke(style);
  const alpha = styleAlpha(style);
  for (const part of parts) {
    if (part.kind === 'path') paintTinted(g, part, at, r, alpha);
  }
}

type PathPart = Extract<GlyphPart, { kind: 'path' }>;

/** A part drawn in the CALLER's colour (no colour of its own). */
function isLinework(part: PathPart): boolean {
  return part.fill === undefined && part.ink === undefined;
}

/** moveTo/lineTo along already-placed points. */
function tracePolyline(g: Graphics, pts: readonly (readonly [number, number])[]): void {
  pts.forEach(([x, y], i) => {
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  });
}

/** The alpha a stroke style carries (1 when it names none) — a coloured head
 *  dims with the glyph around it (a wipe, a zero-stock square, a blocked drop). */
function styleAlpha(style: StrokeInput): number {
  return typeof style === 'object' && style !== null && 'alpha' in style && typeof style.alpha === 'number'
    ? style.alpha
    : 1;
}

/** A part with a colour of its own: a filled outline, or an inked line. */
function paintTinted(
  g: Graphics,
  part: PathPart,
  at: (p: GlyphPoint) => [number, number],
  r: number,
  alpha: number,
): void {
  if (part.fill !== undefined) {
    g.poly(part.pts.flatMap(at), true).fill({ color: part.fill, alpha });
    return;
  }
  if (part.ink === undefined) return;
  tracePolyline(g, part.pts.map(at));
  g.stroke({ width: (part.inkW ?? 0) * r, color: part.ink, alpha, join: 'round', cap: 'butt' });
}
