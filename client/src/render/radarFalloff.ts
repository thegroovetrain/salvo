// THE ONE RETURN MODEL lives in `util/radarFalloff.ts` (pure math, no Pixi),
// moved there in Story 13.4 so `config.ts` — which the website's build-time
// pages read — reaches nothing under `render/`. Re-exported here unchanged.

export * from '../util/radarFalloff.js';
