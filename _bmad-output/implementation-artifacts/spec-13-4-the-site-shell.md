# Spec 13.4 — The Site Shell (build record)

Story: `_bmad-output/implementation-artifacts/13-4-the-site-shell.md` (ACs 1–11, tasks T1–T8, Eric's rulings = epic-13 amendment 20).
Branch: `dev-13-4-the-site-shell` from `development` @ 2f91d4a3. Orchestrated (`/orchestrate`): Opus implements, Fable + Codex review.

This file is the plan every agent works from (§ Plan, § Rulings) and, at PR, the cycle record (§ Record).

## Plan

### Shape of the build (orchestrator ruling R1)

ONE Vite config (`client/vite.config.ts`), TWO builds selected by `HC_TARGET`:

| | site build (`HC_TARGET` unset / `site`) | game build (`HC_TARGET=game`) |
|---|---|---|
| base | `/` | `/game/<commit>/` |
| inputs | `index.html` (Front), `404.html`, `privacy/index.html`, `how-to-play/index.html` | `play/index.html` (today's game document, moved from `client/index.html`) |
| outDir | `dist` (emptied) | `dist/game/<commit>` (not emptied beyond itself) |
| emits | `robots.txt`, `sitemap.xml`, `build.txt` | `ads.txt` (only when the AdSense head was injected), moved to `dist/ads.txt` by the post-build step |

`<commit>` = `HC_BUILD` || `RENDER_GIT_COMMIT` || `dev` (the `hc-build-stamp` rule — one helper, used by both).

`npm run build -w client` = site build → game build → `node scripts/gameBuilds.mjs` (post-build): copies `dist/game/<commit>/play/index.html` to `dist/play/index.html` (its asset URLs already point at `/game/<commit>/…`), moves `ads.txt` to the root, writes `dist/game/builds.json`, and brings in the previous build (R6).

The dev server (`npm run dev`, Compose `:5173`) serves everything at base `/`: `/` is Front, `/play/` is the game. Only builds are split.

### Ownership seams (no two agents in one file)

- **Agent A — build split, game move, deploy** (Opus): `client/vite.config.ts`, `client/package.json` scripts, `client/index.html` → `client/play/index.html` (git mv) + the NEW HTML shells `client/index.html` and `client/404.html` (head + empty body + `<script type="module" src="/src/site/main.ts">`), `client/how-to-play/index.html` + `client/privacy/index.html` script tags, `client/scripts/**` (new `gameBuilds.mjs`, `readabilityCapture.mjs`, `playCheck.mjs` as far as T8 needs), the bundle check plugin, `client/src/ads/adsHead.ts` (`isGameIndexPath` → `play/index.html`), every game-side place that assumes the game lives at `/` (`returnToPort.ts`, resume, `#key=` adoption, `metaUrlRule`, dev redirects), `client/Dockerfile`, `compose*.yml`, `scripts/stackSmoke.mjs`, `render.new.yaml`, `client/src/main.ts` only for path fixes.
- **Agent C — per-server liveness** (Opus): `shared/src/types.ts` (`LivenessPayload`), `shared/src/index.ts` (`PROTOCOL_VERSION` 118 → 119), `meta/src/liveness.ts` (+ registry read it needs), `client/src/net/liveness.ts` (`parseLiveness` accepts the new field), tests in those workspaces. Game-server `/health` CORS for the Portal origin if missing (`server/src/` health route only).
- **Agent B1 — the frame and the pages** (Opus, after A): `client/src/site/**` (new), `client/src/seo/**`, `client/src/how-to-play/**`, `client/src/privacy/**`, the icon-data move out of `client/src/render/equipmentIcons.ts`, `eslint.config.js` (site import block), `client/src/__tests__/tokens.test.ts` + new site tests, the hero image under `client/public/` or `client/src/site/`.
- **Agent B2 — behavior** (Opus, after B1 and C): `client/src/site/**` only: page swap, Guide dropdown keyboard / hover, live count, server tooltip + ping, setup button reading saved setup, site analytics boot.

### Waves

1. A ∥ C. Commit each after verification.
2. B1. Commit.
3. B2. Commit.
4. Review gate: Fable (whole diff) ∥ Codex. Triage, fixes.
5. Visual + smoke on `npm run stack:test` (production build), screenshots into this spec; draft words to Eric with the rendered pages.
6. Records, `npm run check` once, one PR to `development`.

## Rulings (orchestrator, 2026-12-09 — Eric may veto any)

- **R1** Build shape as above. The game document moves to `/play/` (story T3 "interim, until 13.5 settles its URL").
- **R2 Bundle check** = a site-build Rollup plugin whose `generateBundle` reads every emitted chunk's `moduleIds` and THROWS if any id is under `node_modules/pixi.js`, `node_modules/colyseus.js`, `node_modules/@colyseus/`, or `client/src/{render,stage,app}/`, `client/src/net/connection*`, `client/src/main.ts`. It reads the bundle graph, not text. The site build also writes `build.manifest: true`.
- **R3 Site entry**: every site page loads ONE module, `client/src/site/main.ts` (frame behavior + per-page starters chosen from the page's `data-page` attribute on `<main>`). Page content is written at build time by `seo/crawlable.ts` dispatching on the HTML file (one version of every page).
- **R4 Swap region** = the `<main id="page">` element; the header and footer stay mounted. The swap reads the fetched page's served HTML (DOMParser), never a template or JSON.
- **R5 Per-server liveness** — `LivenessPayload.servers: { name: string; status: 'online' | 'maintenance' | 'down'; address: string }[]`. One row per FRESH announcement → `online`. `down` only if the registry can observe a known server whose announcement has gone stale WITHOUT new state; if it cannot, no `down` row is sent (the tooltip's empty / failed state covers it) — the agent reports which. `maintenance` is in the type and never sent. `name` = the region upper-cased (`US`), with ` 1`, ` 2` … appended by sorted address only when two servers share a region — a draft label Eric settles. `address` is the public host[:port] already handed to browsers in seats; nothing ops-related (load, tick, capacity, build, id, matches, players) is added. PV 118 → 119.
- **R6 Previous build**: the post-build step reads `HC_PREVIOUS_BUILDS_FROM` (the live Portal origin; set in `render.new.yaml` for prod and dev Portal, plain public URLs, no keys). Unset → only the current build (local, Compose, CI). Set: fetch `<origin>/game/builds.json` → `{ current: { commit, files: string[] }, previous?: {…} }`; HTTP 404 → first build, log one loud line, only current; any other failure (network, non-JSON, a listed file missing) → the build FAILS. The live `current` (if its commit ≠ ours) is copied file-by-file into `dist/game/<its commit>/` and becomes `previous`. Kept: current + one previous.
- **R7 `/play/` and `/game/*`** carry `noindex` (meta on the document + `X-Robots-Tag` header in `render.new.yaml` and nginx). `404.html` carries `noindex` meta; Render/nginx serve it with status 404 for unknown paths.
- **R8 Home viewers** — the Front's poll sends `?c=<tab id>` like today's home does, because Front is now where a visitor reads before choosing to play, which is today's meaning of "online" (Eric 2026-08-18). Other site pages do not poll. Today's `/play/` home keeps beaconing as it does. (Veto point for Eric.)
- **R9 Draft words** stay drafts in the markup (lead line second half, `<title>`s, "How to play →", 404 text, server names); Eric settles them on the rendered pages at step 5.
- **R10** No `position:absolute` anywhere in site CSS. The bar is `position: fixed`/sticky; the dropdown and tooltip are floats placed by grid/fixed positioning; any exception is justified here.

## Record

(filled at PR: what shipped, deviations, Render 404 answer, hero image bytes, build retention, screenshots, PV bump, open threads)
