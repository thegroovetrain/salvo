// Pins the `return`-grammar aspect primitive (the radar realism cycle, Eric
// rulings 2026-08-05, amendments 62-68): perpendicularExtent is the ONE
// quantity a return-mode blip carries (`ext`), and the design thesis lives in
// its geometry — a hull's echo width depends on ASPECT. These tests pin the
// aspect geometry (bow-on spans the beam, abeam the length), the
// from-either-side symmetry, and the
// translation-invariance that lets callers pass world-posed polygons.

import { describe, it, expect } from 'vitest';
import {
  SHIP_CLASS_IDS,
  hullEnvelope,
  hullSilhouette,
  perpendicularExtent,
  transformPolygon,
} from '../index.js';

const bb = hullSilhouette('yamato');

describe('perpendicularExtent — the design thesis (AC1)', () => {
  it('a battleship bow-on paints materially SMALLER than the same hull abeam', () => {
    // Local frame: bow at +x. Bearing 0 = observer→target along the hull
    // axis (bow-on) → the echo spans the BEAM; bearing π/2 (abeam) → the
    // echo spans the LENGTH. Normalization pins both spans exactly.
    const { hull } = hullEnvelope('yamato');
    const bowOn = perpendicularExtent(bb, 0);
    const abeam = perpendicularExtent(bb, Math.PI / 2);
    expect(bowOn).toBeCloseTo(hull.beam, 9);
    expect(abeam).toBeCloseTo(hull.length, 9);
    expect(abeam).toBeGreaterThan(bowOn);
  });
});

describe('perpendicularExtent — invariances', () => {
  it('is invariant under bearing + π (a hull is the same width from either side)', () => {
    for (const id of SHIP_CLASS_IDS) {
      const poly = hullSilhouette(id);
      for (const bearing of [0, 0.3, Math.PI / 2, 1.9, 2.7]) {
        expect(perpendicularExtent(poly, bearing + Math.PI)).toBeCloseTo(
          perpendicularExtent(poly, bearing),
          9,
        );
      }
    }
  });

  it('is translation-invariant (world-posed and origin-posed polygons agree)', () => {
    // M2 computes ext off transformPolygon output at the ship's world pose;
    // max−min of the projections cancels the translation exactly.
    const heading = 0.7;
    const bearing = 1.2;
    const atOrigin = transformPolygon(bb, 0, 0, heading);
    const atPose = transformPolygon(bb, 512, -340, heading);
    expect(perpendicularExtent(atPose, bearing)).toBeCloseTo(
      perpendicularExtent(atOrigin, bearing),
      9,
    );
  });
});
