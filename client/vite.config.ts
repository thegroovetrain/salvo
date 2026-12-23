import { defineConfig, loadEnv, runnerImport } from 'vite';
import { readFileSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
// The PURE half of the ad-tag injection. `src/ads/adsense.ts` is the only file
// that names the vendor's origin or client ID; this config names neither.
import { adsTxtContent, injectAdsHead } from './src/ads/adsHead.js';
import { isServedDocumentPath } from './src/ads/servedDocuments.js';
// The crawlable documents' builder (Story 13.1) is NOT imported here: its ~35
// client files would join this config's dependency graph (see `crawlablePlugin`).
// Types only — erased, so they load nothing.
import type { CrawlableOptions } from './src/seo/crawlable.js';
import { isMetaUrl } from './src/net/metaUrlRule.js';
import { isUnknownPage } from './src/seo/devNotFound.js';
import { robotsTxt, sitemapXml } from './src/seo/robots.js';
import { sitePages } from './src/seo/site.js';
import { CONTENT_ROOT } from './src/content/manifest.js';
import { writeShells } from './src/content/shells.js';
import { communityLinks } from './src/ui/communityLinks.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf-8'));

/** The connect-style middleware shape the dev and preview servers' `use()`
 *  takes. Declared locally so this config needs no `@types/connect`
 *  dependency. */
type DevServer = { middlewares: { use: (fn: DevMiddleware) => void } };

type DevMiddleware = (
  req: { url?: string; method?: string },
  res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (body?: string) => void },
  next: (err?: unknown) => void,
) => void;

/** The dev server, as far as the 404 handler uses it. */
type DevServerWithHtml = DevServer & { transformIndexHtml: (url: string, html: string) => Promise<string> };

/** The preview server, as far as the 404 handler uses it. */
type PreviewServer = DevServer & { config: { root: string; build: { outDir: string } } };

/**
 * THE BARE PATHS THAT NEED THE TRAILING-SLASH 301. One entry per static page
 * (Story 7.3 made this a LIST rather than a second copy of the same middleware:
 * two hand-written redirects are two chances for the third page to drift from
 * the second).
 *
 * `/privacy` -> `/privacy/`, the same 301 the Portal issues in production.
 * The QUERY STRING IS CARRIED (review gate): dropping it made a dev redirect
 * diverge from prod for any link carrying `?utm_source=`, which is exactly the
 * kind of link these pages get shared with. Matches the bare path ONLY, so
 * `/privacyfoo` and every asset under `/privacy/` fall straight through.
 * `/play` is the game document's directory since Story 13.4; `/lobby` the
 * lobby page's since Story 13.5. Since Story 13.7 every content page's bare
 * path comes from the site table (the Markdown files), read per request.
 */
function staticPagePaths(): string[] {
  const content = sitePages()
    .filter((p) => p.key === 'content')
    .map((p) => p.path.slice(0, -1));
  return ['/play', '/lobby', ...content];
}

/**
 * THE OLD HOW-TO-PLAY ADDRESSES (Story 13.7, AC 2): both 301 to the guide's
 * home, as `render.new.yaml`'s Portal routes and the Compose nginx do.
 */
const MOVED_PAGES: Readonly<Record<string, string>> = {
  '/how-to-play': '/guide/',
  '/how-to-play/': '/guide/',
  '/guide/how-to-play': '/guide/',
  '/guide/how-to-play/': '/guide/',
};

/**
 * THE ONE-DOCUMENT DIRECTORIES (Story 13.5, R4): a match is `/play/<room id>`
 * and a lobby `/lobby/<code>`, each answered with its directory's one
 * document. Production does this with `render.new.yaml`'s `routes` rewrites and
 * the Compose Portal with nginx (`client/Dockerfile`); the dev and preview
 * servers with `documentRewrite` below. A path that names a real file (the
 * document itself, Vite's `?html-proxy` modules) is never rewritten.
 */
const DOCUMENT_DIRS = ['/play/', '/lobby/'] as const;

/** The document a path under a one-document directory is answered with, or
 *  undefined when the path is the directory itself or not under one. */
function rewrittenDocument(path: string): string | undefined {
  const dir = DOCUMENT_DIRS.find((d) => path.startsWith(d) && path !== d);
  return dir === undefined ? undefined : `${dir}index.html`;
}

/** Rewrites `/play/<anything>` and `/lobby/<anything>` that is not a file to
 *  that directory's document, the query kept (the browser's URL is unchanged,
 *  as with a production rewrite). */
function documentRewrite(isFile: (path: string) => boolean): DevMiddleware {
  return (req, _res, next) => {
    const url = req.url ?? '';
    const q = url.indexOf('?');
    const path = q === -1 ? url : url.slice(0, q);
    const doc = rewrittenDocument(path);
    if (doc !== undefined && !isFile(path)) req.url = q === -1 ? doc : `${doc}${url.slice(q)}`;
    next();
  };
}

/** The Rollup emit context `generateBundle` is called with. Declared locally so
 *  this config needs no `rollup` type import. */
type EmitContext = { emitFile: (file: { type: 'asset'; fileName: string; source: string }) => void };

/** The part of a Rollup output bundle the site bundle check reads. */
type OutputBundle = Record<string, { type: 'chunk'; fileName: string; moduleIds: string[] } | { type: 'asset' }>;

/** The dev server's SSR loader, the one piece of it `hc-crawlable` uses. */
type SsrServer = { ssrLoadModule: (url: string) => Promise<Record<string, unknown>> };

type CrawlableModule = typeof import('./src/seo/crawlable.js');

/** Where a bare or moved page path 301s to, or undefined. */
function redirectFor(path: string): string | undefined {
  if (Object.hasOwn(MOVED_PAGES, path)) return MOVED_PAGES[path];
  return staticPagePaths().includes(path) ? `${path}/` : undefined;
}

const staticPageRedirect: DevMiddleware = (req, res, next) => {
  const url = req.url ?? '';
  const q = url.indexOf('?');
  const path = q === -1 ? url : url.slice(0, q);
  const to = redirectFor(path);
  if (to === undefined) return next();
  res.statusCode = 301;
  res.setHeader('Location', q === -1 ? to : `${to}${url.slice(q)}`);
  res.end();
};

/** Whether a URL path names a file under any of `dirs`. */
function fileIn(dirs: string[]): (path: string) => boolean {
  return (path) =>
    dirs.some((dir) => {
      try {
        return statSync(resolve(dir, `.${path}`)).isFile();
      } catch {
        return false;
      }
    });
}

/**
 * THE 404 IN DEV AND PREVIEW (Story 13.4, R7): an unknown page path answers
 * status 404 with the 404 page, as production does (`src/seo/devNotFound.ts`
 * decides which paths). Installed AFTER Vite's own handlers (the function
 * `configureServer` / `configurePreviewServer` return), so every file, module
 * and HTML entry is already served; with `appType: 'mpa'` nothing is rewritten
 * to Front first. `page()` reads the 404 document per request.
 */
function notFoundPage(isFile: (path: string) => boolean, page: () => Promise<string>): DevMiddleware {
  return (req, res, next) => {
    const method = req.method ?? 'GET';
    if ((method !== 'GET' && method !== 'HEAD') || !isUnknownPage(req.url ?? '/', isFile)) return next();
    page().then(
      (html) => {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(method === 'HEAD' ? undefined : html);
      },
      (err: unknown) => next(err),
    );
  };
}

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
 * the head. The page filter is `isServedDocumentPath`: the head belongs to the
 * WEBSITE (Eric 2026-12-10), so every served document — Front, How to Play,
 * Privacy, the 404 page, and the game at `/play/` — carries the same consent
 * defaults and loader, and so the same consent setup. No ad unit comes with it.
 *
 * `ads.txt` IS THE SITE BUILD'S (`emitAdsTxt`): it sits at the dist root, which
 * the site build writes; the game build (under `dist/game/<commit>/`) injects
 * the head into its one document and emits no file.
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
function adsensePlugin(adsClient: string, emitAdsTxt: boolean) {
  let injected = false;
  return {
    name: 'hc-adsense',
    transformIndexHtml: {
      order: 'pre' as const,
      handler(html: string, ctx: { filename: string }) {
        if (!isServedDocumentPath(ctx.filename)) return html;
        const out = injectAdsHead(html, adsClient);
        if (out.injected) injected = true;
        return out.html;
      },
    },
    generateBundle(this: EmitContext) {
      if (!emitAdsTxt || !injected) return;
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
/** The `@salvo/shared` aliases, exact-match (see `alias` in the config). */
type SharedAlias = { find: RegExp; replacement: string }[];

function crawlablePlugin(opts: CrawlableOptions, alias: SharedAlias, emitFiles: boolean) {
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
 * THE CONTENT FILES IN DEV (Story 13.7): the dev server renders a page's
 * Markdown on every request, so an edit shows on the next reload; this reloads
 * the browser on any change under `client/content/`, and on a file added or
 * removed rewrites the shells first (a new page needs its entry).
 */
function contentDevPlugin() {
  return {
    name: 'hc-content-dev',
    apply: 'serve' as const,
    configureServer(server: { watcher: { add: (p: string) => void; on: (ev: string, fn: (p: string) => void) => void }; ws: { send: (m: { type: 'full-reload' }) => void } }) {
      server.watcher.add(CONTENT_ROOT);
      const inContent = (file: string): boolean => file.startsWith(CONTENT_ROOT);
      const reload = (rewrite: boolean) => (file: string): void => {
        if (!inContent(file)) return;
        if (rewrite) contentInputs();
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('change', reload(false));
      server.watcher.on('add', reload(true));
      server.watcher.on('unlink', reload(true));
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
 * the website (Front, 404, the lobby page and every Markdown page) at `/`. `game`: the game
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
  `${resolve(__dirname, 'src/game')}/`,
  `${resolve(__dirname, 'src/net/connection')}`,
  `${resolve(__dirname, 'src/net/mapBuild')}`,
  `${resolve(__dirname, 'src/net/mapWorker')}`,
  `${resolve(__dirname, 'src/main.ts')}`,
].map((p) => p.replace(/\\/g, '/'));

/** The forbidden prefix a module id falls under, or undefined. */
function siteForbiddenHit(id: string): string | undefined {
  const norm = id.replace(/\\/g, '/').replace(/^\0/, '');
  return SITE_FORBIDDEN.find((p) => (p.startsWith('/node_modules/') ? norm.includes(p) : norm.startsWith(p)));
}

/** Every forbidden module in the site bundle, as `module (chunk)` lines. */
function siteBundleFindings(bundle: OutputBundle): string[] {
  const bad: string[] = [];
  for (const out of Object.values(bundle)) {
    if (out.type !== 'chunk') continue;
    for (const id of out.moduleIds) {
      if (siteForbiddenHit(id) !== undefined) bad.push(`${id} (chunk ${out.fileName})`);
    }
  }
  return bad;
}

/**
 * THE SITE BUNDLE CHECK (Story 13.4, AC 9, spec R2). No site page may download
 * the game: after Rollup has built the site's graph, every emitted chunk's
 * `moduleIds` is read and the build THROWS if any module is Pixi, Colyseus or
 * the game (`render/`, `stage/`, `app/`, `game/`,
 * `net/connection*`, the map's build, `main.ts`), naming
 * each module and its chunk. It reads the bundle graph, not the text, so
 * renamed or minified code cannot slip past it.
 */
function siteBundleCheckPlugin() {
  return {
    name: 'hc-site-bundle-check',
    generateBundle(_opts: unknown, bundle: OutputBundle) {
      const bad = siteBundleFindings(bundle);
      if (bad.length > 0) {
        const more = bad.length > 20 ? `\n  …and ${bad.length - 20} more` : '';
        throw new Error(`site pages must not reach Pixi, Colyseus or the game; the site bundle contains:\n  ${bad.slice(0, 20).join('\n  ')}${more}`);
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
 * page, Privacy, How to Play, and the lobby page (`/lobby/<code>`, Story 13.5).
 * The game build's entries are below (`GAME_INPUTS`).
 */
const SITE_INPUTS = {
  main: resolve(__dirname, 'index.html'),
  404: resolve(__dirname, '404.html'),
  lobby: resolve(__dirname, 'lobby/index.html'),
};

/**
 * THE CONTENT PAGES' ENTRIES (Story 13.7): one generated shell per Markdown
 * page (`src/content/shells.ts`), rewritten from the site table every time
 * the config is loaded, keyed by its served path.
 */
function contentInputs(): Record<string, string> {
  const paths = sitePages()
    .filter((p) => p.key === 'content')
    .map((p) => p.path);
  const files = writeShells(__dirname, paths);
  return Object.fromEntries(paths.map((p, i) => [`page${p.replace(/\//g, '-').replace(/-$/, '')}`, files[i]]));
}
/** The game build's entries: the game document (`/play/<room id>` after a
 *  reload), and THE MOUNT (Story 13.5, R1) — `src/game/mount.ts`, which the
 *  site imports in-page when a seat arrives, at the stable name
 *  `/game/<commit>/mount.js` (`gameOutput`). */
const GAME_INPUTS = {
  play: resolve(__dirname, 'play/index.html'),
  mount: resolve(__dirname, 'src/game/mount.ts'),
};

/** The mount entry's file name, at the root of `dist/game/<commit>/`. The site
 *  names the same file (`src/play/mountContract.ts` `MOUNT_FILE`). */
const MOUNT_FILE_NAME = 'mount.js';

/**
 * The game build's output naming: the mount entry keeps the stable name the
 * site imports; every other entry and chunk keeps Vite's hashed default.
 * `preserveEntrySignatures: 'exports-only'` keeps `mountGame` exported from
 * it (Vite's app default, `false`, may drop an entry's exports).
 */
const GAME_ROLLUP = {
  preserveEntrySignatures: 'exports-only' as const,
  output: {
    entryFileNames: (chunk: { name: string }): string => (chunk.name === 'mount' ? MOUNT_FILE_NAME : 'assets/[name]-[hash].js'),
  },
};

/** The entries of a target. The site's include the content shells, which
 *  this writes (the game build writes none). */
function inputsFor(target: Target): Record<string, string> {
  if (target === 'game') return GAME_INPUTS;
  const site = { ...SITE_INPUTS, ...contentInputs() };
  return target === 'site' ? site : { ...site, ...GAME_INPUTS };
}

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
 * else; the site build (run first) empties `dist`. No Vite manifest is
 * written: the site bundle check reads Rollup's `moduleIds`, and nothing else
 * reads one. (The perf build's `--outDir dist-perf --emptyOutDir` on the
 * command line overrides both.)
 */
function buildOptions(target: Target, commit: string) {
  const rollupOptions = { input: inputsFor(target) };
  if (target === 'game') return { rollupOptions: { ...rollupOptions, ...GAME_ROLLUP }, outDir: `dist/game/${commit}`, emptyOutDir: false };
  return { rollupOptions };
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
  // Exact matches (Story 13.5): `@salvo/shared/metaApi` (and `/lobbyRules`)
  // let the site's eager net files take their wire constants WITHOUT the barrel, which would drag
  // the sim (catalog, stats, CONFIG) into Front's main chunk.
  const alias: SharedAlias = [
    { find: /^@salvo\/shared\/metaApi$/, replacement: resolve(__dirname, '../shared/src/metaApi.ts') },
    { find: /^@salvo\/shared\/lobbyRules$/, replacement: resolve(__dirname, '../shared/src/lobbyRules.ts') },
    { find: /^@salvo\/shared$/, replacement: resolve(__dirname, '../shared/src/index.ts') },
  ];
  // `serve` (dev server and `vite preview`): everything at `/` — `/` is Front,
  // `/play/` the game. Only `vite build` is split (Story 13.4, R1).
  const target: Target = command === 'serve' ? 'all' : buildTarget();
  const commit = buildCommit();

  return {
  base: baseFor(target, commit, mode),
  // Several HTML documents, no SPA fallback: an unknown path is NOT answered
  // with Front (the 404 handler in `hc-static-page-dev-url` answers it).
  appType: 'mpa' as const,
  // `public/` holds the website's static files (the Front capture, Story
  // 13.4); Vite copies it into the outDir, so the game build (written into
  // `dist/game/<commit>/`) takes none of it.
  publicDir: target === 'game' ? false : 'public',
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
  // The map worker (src/net/mapWorker.ts) is started as a module, so it is
  // built as one: a single file in the game build's `assets/`.
  worker: { format: 'es' as const },
  resolve: { alias },
  plugins: [
    {
      /**
       * MAKE `/privacy` MEAN IN DEV WHAT IT MEANS IN PRODUCTION (Story 7.2).
       *
       * `express.static` redirects a bare directory path to its trailing-slash
       * form and serves the index; Vite's dev server does not (and, before
       * `appType: 'mpa'`, handed `/privacy` to the SPA fallback, i.e. Front). The URL Eric ruled on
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
      configureServer(server: DevServerWithHtml) {
        server.middlewares.use(staticPageRedirect);
        server.middlewares.use(documentRewrite(fileIn([__dirname, resolve(__dirname, 'public')])));
        const page404 = resolve(__dirname, '404.html');
        const page = async (): Promise<string> => server.transformIndexHtml('/404.html', readFileSync(page404, 'utf-8'));
        // Returned: installed after Vite's own middlewares (the last resort).
        return () => server.middlewares.use(notFoundPage(fileIn([__dirname, resolve(__dirname, 'public')]), page));
      },
      // `vite preview` serves the BUILT dist and is the closest local stand-in
      // for production, so it needs the same redirect: `apply: 'serve'` covers
      // the dev server only, and without this `/privacy` behaved differently in
      // preview than in either dev or prod (review gate). Likewise the 404.
      configurePreviewServer(server: PreviewServer) {
        server.middlewares.use(staticPageRedirect);
        const dist = resolve(server.config.root, server.config.build.outDir);
        server.middlewares.use(documentRewrite(fileIn([dist])));
        const page = async (): Promise<string> => readFileSync(resolve(dist, '404.html'), 'utf-8');
        return () => server.middlewares.use(notFoundPage(fileIn([dist]), page));
      },
    },
    // The ad head rides every served document (`isServedDocumentPath`);
    // `ads.txt` comes out of the site build, at the dist root.
    contentDevPlugin(),
    adsensePlugin(adsClient, target !== 'game'),
    crawlablePlugin(crawlable, alias, target !== 'game'),
    ...targetPlugins(target, commit),
  ],
  };
});
