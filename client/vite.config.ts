import { defineConfig, loadEnv, runnerImport } from 'vite';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
// The PURE half of the ad-tag injection. `src/ads/adsense.ts` is the only file
// that names the vendor's origin or client ID; this config names neither.
import { adsTxtContent, injectAdsHead, isGameIndexPath } from './src/ads/adsHead.js';
// The crawlable documents' builder (Story 13.1) is NOT imported here: its ~35
// client files would join this config's dependency graph (see `crawlablePlugin`).
// Types only — erased, so they load nothing.
import type { CrawlableOptions } from './src/seo/crawlable.js';
import { isMetaUrl } from './src/net/metaUrlRule.js';
import { robotsTxt, sitemapXml } from './src/seo/robots.js';
import { communityLinks } from './src/ui/communityLinks.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf-8'));

/** The connect-style middleware shape the dev server's `use()` takes. Declared
 *  locally so this config needs no `@types/connect` dependency. */
type DevServer = { middlewares: { use: (fn: DevMiddleware) => void } };

type DevMiddleware = (
  req: { url?: string },
  res: { statusCode: number; setHeader: (k: string, v: string) => void; end: () => void },
  next: () => void,
) => void;

/**
 * THE BARE PATHS THAT NEED THE TRAILING-SLASH 301. One entry per static page
 * (Story 7.3 made this a LIST rather than a second copy of the same middleware:
 * two hand-written redirects are two chances for the third page to drift from
 * the second).
 *
 * `/privacy` -> `/privacy/`, the same 301 `express.static` issues in production.
 * The QUERY STRING IS CARRIED (review gate): dropping it made a dev redirect
 * diverge from prod for any link carrying `?utm_source=`, which is exactly the
 * kind of link these pages get shared with. Matches the bare path ONLY, so
 * `/privacyfoo` and every asset under `/privacy/` fall straight through.
 * `/play` is the game document's directory since Story 13.4.
 */
const STATIC_PAGE_PATHS = ['/privacy', '/how-to-play', '/play'] as const;

/** The Rollup emit context `generateBundle` is called with. Declared locally so
 *  this config needs no `rollup` type import. */
type EmitContext = { emitFile: (file: { type: 'asset'; fileName: string; source: string }) => void };

/** The part of a Rollup output bundle the site bundle check reads. */
type OutputBundle = Record<string, { type: 'chunk'; fileName: string; moduleIds: string[] } | { type: 'asset' }>;

/** The dev server's SSR loader, the one piece of it `hc-crawlable` uses. */
type SsrServer = { ssrLoadModule: (url: string) => Promise<Record<string, unknown>> };

type CrawlableModule = typeof import('./src/seo/crawlable.js');

const staticPageRedirect: DevMiddleware = (req, res, next) => {
  const url = req.url ?? '';
  const q = url.indexOf('?');
  const path = q === -1 ? url : url.slice(0, q);
  if (!(STATIC_PAGE_PATHS as readonly string[]).includes(path)) return next();
  res.statusCode = 301;
  res.setHeader('Location', q === -1 ? `${path}/` : `${path}/${url.slice(q)}`);
  res.end();
};

/**
 * THE ADSENSE HEAD INJECTION + `ads.txt` (Story 7.4).
 *
 * Everything this plugin DECIDES lives in `src/ads/adsHead.ts` as pure
 * functions, so it is unit-tested without running a build; what is left here is
 * the two Vite hooks. Both are gated on the publisher ID, so an unconfigured
 * build injects nothing and emits no `ads.txt` — which matters because an
 * `ads.txt` is authoritative BY OMISSION, and a wrong or partial one is strictly
 * worse than none.
 *
 * `order: 'pre'` puts our block in before any other html transform can reorder
 * the head. The page filter is `isGameIndexPath`: the loader ships on the GAME's
 * entry only, so `/privacy` and `/how-to-play` load no Google ADVERTISING or
 * ANALYTICS script, and an EEA visitor reading the policy is shown no dialog and
 * given no cookie there.
 *
 * THE `injected` FLAG IS THE POINT OF THE CLOSURE. The emit used to be gated on
 * the client ID being non-empty, which is a WEAKER statement than the one
 * `ads.txt` makes: `injectAdsHead` never throws and silently returns the html
 * unchanged on a malformed ID or a document with no `</head>`, so a build could
 * publish a file authorising Google to sell inventory on a page carrying no ad
 * code at all. The two are now the same fact — reported by the transform rather
 * than assumed — and it lives per plugin instance rather than at module scope so
 * two builds in one process cannot inherit each other's answer.
 */
function adsensePlugin(adsClient: string) {
  let injected = false;
  return {
    name: 'hc-adsense',
    transformIndexHtml: {
      order: 'pre' as const,
      handler(html: string, ctx: { filename: string }) {
        if (!isGameIndexPath(ctx.filename)) return html;
        const out = injectAdsHead(html, adsClient);
        if (out.injected) injected = true;
        return out.html;
      },
    },
    generateBundle(this: EmitContext) {
      if (!injected) return;
      this.emitFile({ type: 'asset', fileName: 'ads.txt', source: adsTxtContent(adsClient) });
    },
  };
}

/**
 * THE CRAWLABLE DOCUMENTS (Story 13.1).
 *
 * Every served document carries its words, a semantic structure and its head
 * set (canonical, Open Graph, Twitter card) in the HTML the server sends, and
 * every build emits `robots.txt` + `sitemap.xml`. Everything this plugin
 * DECIDES lives in `src/seo/` as pure functions; what is left here is the two
 * hooks. Default order, so it runs after `hc-adsense`'s `pre` transform. The
 * emit is unconditional: unlike `ads.txt`, neither file depends on config.
 *
 * THE BUILDER IS LOADED, NEVER IMPORTED BY THIS FILE. A static import bundled
 * its whole graph (copy, `config.ts`, the console layout, `@salvo/shared`) into
 * the config, so the dev server restarted on any edit to those files and still
 * served the markup the config had loaded at start. Now:
 *   - serve: `ssrLoadModule` through the dev server's own module graph, per
 *     request — always the current markup, and no file of it is a config dep;
 *   - build: `runnerImport` (Vite's module runner) once. Not `import()`: esbuild
 *     bundles a literal dynamic import into the config just the same.
 */
function crawlablePlugin(opts: CrawlableOptions, alias: Record<string, string>, emitFiles: boolean) {
  const MODULE = '/src/seo/crawlable.ts';
  let server: SsrServer | null = null;
  let built: Promise<CrawlableModule> | null = null;
  const load = (): Promise<CrawlableModule> => {
    if (server !== null) return server.ssrLoadModule(MODULE) as Promise<CrawlableModule>;
    built ??= runnerImport<CrawlableModule>(resolve(__dirname, `.${MODULE}`), {
      root: __dirname,
      resolve: { alias },
    }).then((r) => r.module);
    return built;
  };
  return {
    name: 'hc-crawlable',
    configureServer(s: SsrServer) {
      server = s;
    },
    async transformIndexHtml(html: string, ctx: { filename: string }) {
      return (await load()).crawlableDocument(html, ctx.filename, opts);
    },
    generateBundle(this: EmitContext) {
      if (!emitFiles) return; // the game build: the site build already wrote them
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt() });
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml() });
    },
  };
}

/**
 * THE BUILD STAMP (Story 13.3, AC 1(e)): every build emits `build.txt` holding
 * the commit it was built from — HC_BUILD when the builder passes it, else
 * Render's RENDER_GIT_COMMIT, else "dev". The same rule the Meta API and the
 * game server use for the `build` their `/health` reports, so "is the Portal
 * the same build as the servers behind it" is one fetch and a string compare.
 * A plain text file beside the bundle: nothing on any page reads or shows it.
 */
function buildStampPlugin(build: string) {
  return {
    name: 'hc-build-stamp',
    generateBundle(this: EmitContext) {
      this.emitFile({ type: 'asset', fileName: 'build.txt', source: `${build}\n` });
    },
  };
}

/**
 * THE COMMIT A BUILD IS STAMPED WITH — HC_BUILD, else Render's
 * RENDER_GIT_COMMIT, else "dev". ONE function: `build.txt` (above) and the
 * game build's versioned folder `/game/<commit>/` (Story 13.4) both read it,
 * and `scripts/gameBuilds.mjs` reads it back from `build.txt`. It names a URL
 * path segment, so anything but a plain token stops the build.
 */
function buildCommit(): string {
  const commit = (process.env.HC_BUILD ?? '').trim() || (process.env.RENDER_GIT_COMMIT ?? '').trim() || 'dev';
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(commit)) throw new Error(`HC_BUILD / RENDER_GIT_COMMIT "${commit}" is not a plain token`);
  return commit;
}

/**
 * WHICH OF THE TWO BUILDS (Story 13.4, spec R1). `HC_TARGET` unset or `site`:
 * the website (Front, 404, privacy, how-to-play) at `/`. `game`: the game
 * client, versioned by commit under `/game/<commit>/`. `npm run build` runs
 * both, then `scripts/gameBuilds.mjs`. The dev server ignores it.
 */
function buildTarget(): 'site' | 'game' {
  const t = (process.env.HC_TARGET ?? '').trim();
  if (t === '' || t === 'site') return 'site';
  if (t === 'game') return 'game';
  throw new Error(`HC_TARGET must be unset, "site" or "game" (got "${t}")`);
}

/** Absolute path prefixes (and node_modules package dirs) no site chunk may
 *  contain: the renderer, the network game client and the game itself. */
const SITE_FORBIDDEN = [
  '/node_modules/pixi.js/',
  '/node_modules/colyseus.js/',
  '/node_modules/@colyseus/',
  `${resolve(__dirname, 'src/render')}/`,
  `${resolve(__dirname, 'src/stage')}/`,
  `${resolve(__dirname, 'src/app')}/`,
  `${resolve(__dirname, 'src/net/connection')}`,
  `${resolve(__dirname, 'src/main.ts')}`,
].map((p) => p.replace(/\\/g, '/'));

/** The forbidden prefix a module id falls under, or undefined. */
function siteForbiddenHit(id: string): string | undefined {
  const norm = id.replace(/\\/g, '/').replace(/^\0/, '');
  return SITE_FORBIDDEN.find((p) => (p.startsWith('/node_modules/') ? norm.includes(p) : norm.startsWith(p)));
}

/**
 * INTERIM EXCEPTIONS (Story 13.4 wave 1 only): the game-folder modules How to
 * Play reaches TODAY (`how-to-play/pageMarkup.ts` → `render/equipmentIcons.ts`
 * and friends — data and pure markup, no Pixi value import). Story T1's
 * icon-data move takes them out of `render/`; each entry is then STALE, and a
 * stale entry fails the build too, so this list can only shrink to empty and be
 * deleted. Relative to `client/src/`. Nothing in `node_modules` is ever listed.
 */
const SITE_INTERIM_ALLOWED: readonly string[] = [
  'render/hotbarSquares.ts',
  'render/equipmentInfo.ts',
  'render/equipmentIcons.ts',
  'render/console/layout.ts',
  'render/console/readouts.ts',
  'render/radarFalloff.ts',
];

/** Every forbidden module in the site bundle, as `module (chunk)` lines, minus
 *  the interim exceptions; and the exceptions no chunk contains any more. */
function siteBundleFindings(bundle: OutputBundle): { bad: string[]; stale: string[] } {
  const allowed = new Set(SITE_INTERIM_ALLOWED.map((rel) => resolve(__dirname, 'src', rel).replace(/\\/g, '/')));
  const seen = new Set<string>();
  const bad: string[] = [];
  for (const out of Object.values(bundle)) {
    if (out.type !== 'chunk') continue;
    for (const id of out.moduleIds) {
      if (siteForbiddenHit(id) === undefined) continue;
      const norm = id.replace(/\\/g, '/');
      if (allowed.has(norm)) seen.add(norm);
      else bad.push(`${id} (chunk ${out.fileName})`);
    }
  }
  return { bad, stale: [...allowed].filter((a) => !seen.has(a)) };
}

/**
 * THE SITE BUNDLE CHECK (Story 13.4, AC 9, spec R2). No site page may download
 * the game: after Rollup has built the site's graph, every emitted chunk's
 * `moduleIds` is read and the build THROWS if any module is Pixi, Colyseus or
 * the game (`render/`, `stage/`, `app/`, `net/connection*`, `main.ts`), naming
 * each module and its chunk. It reads the bundle graph, not the text, so
 * renamed or minified code cannot slip past it.
 */
function siteBundleCheckPlugin() {
  return {
    name: 'hc-site-bundle-check',
    generateBundle(_opts: unknown, bundle: OutputBundle) {
      const { bad, stale } = siteBundleFindings(bundle);
      if (bad.length > 0) {
        const more = bad.length > 20 ? `\n  …and ${bad.length - 20} more` : '';
        throw new Error(`site pages must not reach Pixi, Colyseus or the game; the site bundle contains:\n  ${bad.slice(0, 20).join('\n  ')}${more}`);
      }
      if (stale.length > 0) {
        throw new Error(`stale SITE_INTERIM_ALLOWED entries (no site chunk contains them; delete them):\n  ${stale.join('\n  ')}`);
      }
    },
  };
}

/** `site` / `game`: one half of `vite build`; `all`: the dev server and
 *  `vite preview`, which serve every page at `/`. */
type Target = 'site' | 'game' | 'all';

/**
 * THE HTML ENTRIES. Naming them is required: the moment `input` is given it
 * REPLACES Vite's default `index.html`. Rollup keys the emitted path off the
 * entry's path relative to `client/`, so `privacy/index.html` lands at
 * `dist/privacy/index.html`, which the Portal serves at `/privacy/` (and 301s
 * a bare `/privacy` to). Vite's DEV server does not do that redirect by itself
 * — see `hc-static-page-dev-url` below.
 *
 * The site build's entries are the website: Front (`index.html`), the 404
 * page, Privacy, How to Play. The game build's single entry is the game
 * document, `play/index.html` (Story 13.4: interim at `/play/` until 13.5).
 */
const SITE_INPUTS = {
  main: resolve(__dirname, 'index.html'),
  404: resolve(__dirname, '404.html'),
  privacy: resolve(__dirname, 'privacy/index.html'),
  'how-to-play': resolve(__dirname, 'how-to-play/index.html'),
};
const GAME_INPUTS = { play: resolve(__dirname, 'play/index.html') };

const INPUTS: Record<Target, Record<string, string>> = {
  site: SITE_INPUTS,
  game: GAME_INPUTS,
  all: { ...SITE_INPUTS, ...GAME_INPUTS },
};

/** The game build is served from `/game/<commit>/`, so a deploy never swaps a
 *  chunk out from under an open tab; everything else is at `/`. The perf
 *  build (Story 7.1, `--mode perf --outDir dist-perf`) is the game alone,
 *  served at its own root by the capture scripts, so it keeps `/`. */
function baseFor(target: Target, commit: string, mode: string): string {
  if (target !== 'game' || mode === 'perf') return '/';
  return `/game/${commit}/`;
}

/**
 * The `build` block per target. The game build writes its own folder beside
 * the site build's output (`dist/game/<commit>`) and never empties anything
 * else; the site build (run first) empties `dist` and writes the Rollup
 * manifest — the record of which chunks each page loads. (The perf build's
 * `--outDir dist-perf --emptyOutDir` on the command line overrides both.)
 */
function buildOptions(target: Target, commit: string) {
  const rollupOptions = { input: INPUTS[target] };
  if (target === 'game') return { rollupOptions, outDir: `dist/game/${commit}`, emptyOutDir: false };
  return { rollupOptions, manifest: target === 'site' };
}

/** `build.txt` belongs to the site (one per deploy, at the root); the bundle
 *  check guards the site build. */
function targetPlugins(target: Target, commit: string) {
  if (target === 'game') return [];
  if (target === 'site') return [buildStampPlugin(commit), siteBundleCheckPlugin()];
  return [buildStampPlugin(commit)];
}

// THE FUNCTION FORM IS LOAD-BEARING (Story 7.1). This took a plain object until
// this cycle; the perf build needs `mode`, which is the ONE input separating a
// measurable build from the shipped one.
export default defineConfig(({ command, mode }) => {
  /**
   * `VITE_META_URL` IS REQUIRED (Story 13.3, AC 18). The Portal is a static
   * site with no server of its own: everything before a match is asked of the
   * Meta API, and its address is baked into the bundle. There is no fallback to
   * guess — the same-host path is gone — so a build (or a dev server) without
   * it, or with anything but an absolute http(s) URL, stops here with one
   * clear line instead of shipping a site that cannot reach anything.
   */
  if (!isMetaUrl(loadEnv(mode, __dirname, 'VITE_').VITE_META_URL)) {
    throw new Error(
      'VITE_META_URL must be the Meta API\'s absolute http(s) URL, e.g. VITE_META_URL=http://localhost:2570 (docker compose sets it; see compose.yml)',
    );
  }

  /**
   * THE ONE SWITCH THE WHOLE AD LAYER HANGS OFF (Story 7.4).
   *
   * `loadEnv` is what makes a Render build and a local `.env` agree: it merges
   * `process.env`'s `VITE_`-prefixed vars with the `.env` files Vite would load
   * anyway, which is exactly the set `import.meta.env.VITE_ADSENSE_CLIENT` will
   * resolve to at runtime. One value, read once, drives the head injection and
   * `ads.txt` alike — an unconfigured build emits neither and is byte-identical
   * to the pre-7.4 artifact.
   */
  const env = loadEnv(mode, __dirname, 'VITE_');
  const adsClient = (env.VITE_ADSENSE_CLIENT ?? '').trim();
  // The home's prerendered community links are the ones the BUILD's env
  // yields, passed explicitly: `communityLinks()`'s default reads
  // `import.meta.env`, which the config bundle does not have (Story 13.1).
  const crawlable: CrawlableOptions = { version: pkg.version, community: communityLinks(env) };
  const alias = { '@salvo/shared': resolve(__dirname, '../shared/src/index.ts') };
  // `serve` (dev server and `vite preview`): everything at `/` — `/` is Front,
  // `/play/` the game. Only `vite build` is split (Story 13.4, R1).
  const target: Target = command === 'serve' ? 'all' : buildTarget();
  const commit = buildCommit();

  return {
  base: baseFor(target, commit, mode),
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    /**
     * THE PERF BUILD (Story 7.1) — true under `vite build --mode perf`, and
     * nowhere else.
     *
     * NFR1's whole-frame verdict was unobtainable BY CONSTRUCTION: the only
     * split sim/render instrument (client/src/stage/worstCase.ts) is reachable
     * only under `import.meta.env.DEV`, while Eric's 2026-08-11 ruling makes a
     * Vite DEV build an invalid basis for the verdict at all ("the dev build
     * runs poorly on my machine"). "Valid basis" and "has an instrument" were
     * mutually exclusive. This define breaks the deadlock: `--mode perf` runs
     * the IDENTICAL Rollup pipeline, the identical minification and the
     * identical folded-away dev branches — one extra define is the whole
     * difference between it and the shipped artifact.
     *
     * IT DEFAULTS TO `false`, WHICH IS THE ENTIRE SAFETY ARGUMENT. In the
     * shipped `npm run build` the stage gate reads `(false || false) && …`, so
     * the branch, its dynamic import and the whole `src/stage/*` module graph
     * behind it are dead-stripped exactly as they were before this existed.
     * That claim is CHECKED, never asserted — `client/scripts/
     * readabilityCapture.mjs --verify-bundle` greps the built assets for
     * `STAGE_MARKER`.
     *
     * The perf build writes to `dist-perf` (see client/package.json), never
     * over the shipped `dist`, so an instrumented artifact cannot be deployed
     * by accident.
     */
    __HC_PERF__: JSON.stringify(mode === 'perf'),
    // (The Story 4.2 `__BLIP_VARIANT_P__` define is retired — cycle 50,
    // amendment 52. The radar grammar is now a SERVER flag announced in the
    // welcome handshake, so a build-time client variant would only repaint a
    // wire that still carried the identity superset.)
  },
  build: buildOptions(target, commit),
  resolve: { alias },
  plugins: [
    {
      /**
       * MAKE `/privacy` MEAN IN DEV WHAT IT MEANS IN PRODUCTION (Story 7.2).
       *
       * `express.static` redirects a bare directory path to its trailing-slash
       * form and serves the index; Vite's dev server instead hands `/privacy`
       * to the SPA html-fallback, which returns Front (`index.html`). The URL Eric ruled on
       * is `/privacy`, and the home link, the privacy policy's own canonical
       * address and any QA pass all use it — so dev has to agree with prod or
       * every check of this feature is run against the wrong page.
       *
       * `apply: 'serve'` keeps this out of every build; it is a dev-server
       * convenience with no shipped counterpart. The redirect is the same 301
       * production issues, so the two behave identically rather than merely
       * both working.
       */
      name: 'hc-static-page-dev-url',
      apply: 'serve' as const,
      configureServer(server: DevServer) {
        server.middlewares.use(staticPageRedirect);
      },
      // `vite preview` serves the BUILT dist and is the closest local stand-in
      // for production, so it needs the same redirect: `apply: 'serve'` covers
      // the dev server only, and without this `/privacy` behaved differently in
      // preview than in either dev or prod (review gate).
      configurePreviewServer(server: DevServer) {
        server.middlewares.use(staticPageRedirect);
      },
    },
    // The ad loader rides the game document only (`isGameIndexPath`), so its
    // `ads.txt` comes out of the game build; scripts/gameBuilds.mjs moves it
    // to the site root.
    adsensePlugin(adsClient),
    crawlablePlugin(crawlable, alias, target !== 'game'),
    ...targetPlugins(target, commit),
  ],
  };
});
