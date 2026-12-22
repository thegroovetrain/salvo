import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.recommended],
    rules: {
      // Enforced: no function may exceed cyclomatic complexity of 10
      'complexity': ['error', 10],
      // Advisory: functions over 50 lines get a warning
      'max-lines-per-function': ['warn', { max: 50, skipBlankLines: true, skipComments: true }],
      // Allow unused vars prefixed with _
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    // THE MEASUREMENT SCRIPTS GET STATIC ANALYSIS TOO (Story 7.1 review).
    // The config scoped to `**/*.ts` only, so `client/scripts/*.mjs` landed
    // entirely unlinted — and shipped a duplicate object key in the audit
    // record's own basis block that nothing could have caught. These files
    // decide what the perf evidence says, so they get at least the correctness
    // rules; `complexity` stays off here because a capture script is a linear
    // recipe and splitting one for a metric would make it harder to read.
    // The repo-root scripts (the stack's opening test, Story 13.3) get the same.
    files: ['client/scripts/**/*.mjs', 'scripts/**/*.mjs'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module' },
    rules: {
      'no-dupe-keys': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-undef': 'off', // node globals; no env plugin is installed and none is worth adding
    },
  },
  {
    // THE COMBAT-BOT PERCEPTION BOUNDARY (Story 6.4, tightened at the review
    // gate): server/src/game/ai/ may import inputs.js, participants.js,
    // signals.js (types), @salvo/shared and its own files — and may NOT
    // reach the world or the fog machinery at all:
    //   * `world.js` is banned OUTRIGHT, types included. The driver holds
    //     the narrow BotWorldPort and receives each bot's own record + a
    //     bound observe() thunk from world.ts every tick (BotTickEntry), so
    //     nothing in ai/ needs — or can hold — a World or a ShipRecord.
    //   * `perception.js` is TYPE-ONLY (PerceptionView). A VALUE import is a
    //     fog bypass: `observeSpectator` — the unfogged omniscient view —
    //     lives in that module, and one lint-clean value import of it would
    //     be a total wallhack. The import-surface pin test in bots.test.ts
    //     enforces the same line from the test side.
    //   * `combat.js` is banned by name: it is `export * from
    //     './equipment/guns.js'`, i.e. a sanctioned re-export that would
    //     bypass the `**/equipment/*` ban below.
    // Built-in rule via the installed typescript-eslint extension — no new
    // dependency.
    files: ['server/src/game/ai/**/*.ts'],
    rules: {
      'no-restricted-imports': 'off',
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/world.js'],
              message: 'ai/ may not reach world.js AT ALL (types included) — world.ts injects the per-bot record and observe thunk (BotTickEntry); state reads go through the BotWorldPort.',
            },
            {
              group: ['**/perception.js'],
              allowTypeImports: true,
              message: 'ai/ may import perception.js types only (PerceptionView) — the fogged view arrives as an injected thunk, and a value import (observe/observeSpectator) is a fog bypass.',
            },
            {
              group: ['**/match.js', '**/frames.js', '**/combat.js', '**/equipment/*', '**/rooms/*'],
              message: 'ai/ is perception-gated: no match/frames/combat/equipment/rooms imports (see game/ai/types.ts).',
            },
          ],
        },
      ],
    },
  },
  {
    // THE META API IS ITS OWN PROGRAM (Story 13.3, AC 5; epic-13 amendment
    // 12). meta/ imports NOTHING from server/ and no Colyseus package; from
    // @salvo/shared it takes CONFIG, types and pure helpers through the barrel
    // only. The patterns catch a relative climb into server/ (`../../server/…`)
    // as well as the workspace name, and a deep import into shared's files.
    files: ['meta/**/*.ts'],
    rules: {
      'no-restricted-imports': 'off',
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@salvo/server', '@salvo/server/*', '**/server/**', '**/server'],
              message: 'meta/ is a separate program: it imports nothing from server/ (Story 13.3, AC 5). Shapes both sides share belong in @salvo/shared as types.',
            },
            {
              group: ['colyseus', 'colyseus/*', '@colyseus/*'],
              message: 'meta/ uses no Colyseus package (Story 13.3, AC 5): the Meta API is plain HTTP; only the game server speaks Colyseus.',
            },
            {
              group: ['@salvo/client', '@salvo/client/*', '**/client/**', '**/client'],
              message: 'meta/ imports nothing from client/ (Story 13.3, AC 5).',
            },
            {
              group: ['@salvo/shared/*', '**/shared/src/**', '**/shared/dist/**'],
              message: 'meta/ takes @salvo/shared through its barrel only (CONFIG, types, pure helpers).',
            },
          ],
          // THE META API HOLDS NO GAME CODE AND RUNS NO MATCH'S WORK (epic-13
          // amendment 12 (b)). A map generation is a full synchronous half
          // second: in this program it would stall every open stream on the
          // copy. A lobby's seed TEXT crosses the link and the map maker
          // turns it into the map seed (maps/src/makeMap.ts).
          paths: [
            {
              name: '@salvo/shared',
              importNames: ['generateMap', 'generateMapCounted', 'MapGenerationError', 'resolveSeedText', 'hashSeedText'],
              message: 'meta/ generates no map and resolves no seed: send the seed TEXT over the link; the map maker names the map (maps/src/makeMap.ts).',
            },
          ],
        },
      ],
    },
  },
  {
    // THE MAP MAKER IS ITS OWN PROGRAM, on the Meta API's terms: maps/ imports
    // NOTHING from server/, meta/ or client/ and no Colyseus package; from
    // @salvo/shared it takes the generator and the contract through the barrel.
    files: ['maps/**/*.ts'],
    rules: {
      'no-restricted-imports': 'off',
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@salvo/server', '@salvo/server/*', '**/server/**', '**/server',
                '@salvo/meta', '@salvo/meta/*', '**/meta/**', '**/meta',
                '@salvo/client', '@salvo/client/*', '**/client/**', '**/client',
              ],
              message: 'maps/ is a separate program: it imports nothing from server/, meta/ or client/. Shapes both sides share belong in @salvo/shared (mapStock.ts).',
            },
            {
              group: ['colyseus', 'colyseus/*', '@colyseus/*'],
              message: 'maps/ uses no Colyseus package: it makes maps and writes them to Redis.',
            },
            {
              group: ['@salvo/shared/*', '**/shared/src/**', '**/shared/dist/**'],
              message: 'maps/ takes @salvo/shared through its barrel only.',
            },
          ],
        },
      ],
    },
  },
  {
    // THE WEBSITE NEVER REACHES THE GAME (Story 13.4, AC 9, T1). The site's
    // browser module (client/src/site/) and every builder that writes a site
    // page at build time — the SEO layer, the content pages, the glyph and
    // damage data they read, and config.ts (which the SEO layer reads) — may
    // not import Pixi, Colyseus or the game's own folders: the renderer
    // (render/), the stage (stage/), the app shell (app/), the game's mount
    // (game/, Story 13.5), the network game client (net/connection*) or the
    // game's entry (main.ts). NO
    // `allowTypeImports`: a type-only import of a game module is still a
    // dependency on it, and the data a page needs lives outside those folders
    // (glyphs/, util/). The build's `hc-site-bundle-check` reads the emitted
    // bundle graph for the same line; this catches it at the import.
    files: [
      'client/src/site/**/*.ts',
      'client/src/seo/**/*.ts',
      'client/src/how-to-play/**/*.ts',
      // The content pipeline (Story 13.7): Markdown pages, placeholders and
      // the km words the guide prints, all build-time.
      'client/src/content/**/*.ts',
      'client/src/util/kmText.ts',
      'client/src/glyphs/**/*.ts',
      'client/src/util/shownDamage.ts',
      'client/src/util/radarFalloff.ts',
      'client/src/config.ts',
      // What site/main.ts reaches outside site/ (analytics boot, the live count
      // and server tooltip's Meta API reads, the setup button's saved setup).
      // client/src/__tests__/siteImportGraph.test.ts walks the graph and fails
      // when a reached file is missing from this list.
      'client/src/analytics/index.ts',
      'client/src/analytics/ga.ts',
      'client/src/analytics/consent.ts',
      'client/src/analytics/consentMarker.ts',
      'client/src/analytics/pageParams.ts',
      'client/src/net/liveness.ts',
      'client/src/net/meta.ts',
      'client/src/net/devKey.ts',
      // The play flow (Story 13.5, spec R7): the queue and lobby clients the
      // site holds, the join options, and the mount contract (types and
      // constants only) the game loader hands the seat through.
      'client/src/net/queue.ts',
      'client/src/net/metaStream.ts',
      'client/src/net/lobbyApi.ts',
      'client/src/net/joinOptions.ts',
      'client/src/play/mountContract.ts',
      'client/src/util/savedSetup.ts',
      'client/src/util/text.ts',
      // Front's random tagline: the game's approved pool (zero imports).
      'client/src/ui/taglines.ts',
      // The ship picker's lazy chunk (Story 13.5; site/picker/**): the horn
      // preview (the horn data and the offline synth that voices it, no game
      // audio engine — engine.ts and tones.ts are reached for types only),
      // the saved volume, and the hull kinematics its speed numbers read.
      'client/src/audio/horns.ts',
      'client/src/audio/engine.ts',
      'client/src/audio/tones.ts',
      'client/src/audio/synth/render.ts',
      'client/src/audio/synth/master.ts',
      'client/src/audio/synth/noise.ts',
      'client/src/audio/synth/reverb.ts',
      'client/src/audio/synth/recipe.ts',
      'client/src/audio/synth/candidates/hornVoices.ts',
      'client/src/audio/synth/candidates/brass.ts',
      'client/src/audio/synth/candidates/parts.ts',
      'client/src/audio/synth/candidates/types.ts',
      'client/src/settings/store.ts',
      'client/src/sim/hullKinematics.ts',
      // The picker draws the game's own ship art (Eric 2026-12-11): the pure
      // hull-art builders, out of render/ (the Pixi painter stays there).
      'client/src/hullArt/**/*.ts',
      'client/src/util/color.ts',
      // The match-found bell's lazy chunk (Story 13.5, amendment 39 g′): the
      // Bell horn's recipe on the same synth and settings as the horn preview.
      'client/src/audio/matchFoundCue.ts',
      // The settings window's lazy chunk (Story 13.6): the gear opens the
      // game's own settings window, one component for site and match.
      'client/src/settings/window/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': 'off',
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['pixi.js', 'pixi.js/*', 'colyseus.js', 'colyseus.js/*', '@colyseus/*'],
              message: 'Site pages load no renderer and no game network client (Story 13.4, AC 9).',
            },
            {
              group: ['**/render/**', '**/render', '**/stage/**', '**/stage', '**/app/**', '**/app', '**/game/**', '**/game', '**/net/connection*', '../main.js', '../../main.js', './main.js'],
              message: 'Site pages never reach the game (render/, stage/, app/, game/, net/connection*, main.ts). Move the pure data a page needs out of the game folder (Story 13.4, T1).',
            },
          ],
        },
      ],
    },
  },
  {
    // THE DAMAGE GATE'S FENCE (Story 8.4, AR47 / placement rule 12): hull hp is
    // decremented in EXACTLY ONE place, `World.applyDamage` in
    // server/src/game/world.ts. Everywhere else in the server an `x.hp -=` is a
    // defect of the same class as a spatial emit outside frames.ts — it routes
    // around no-friendly-fire, the shield, the assist ledger, the sink check
    // and the `dmg` event all at once.
    //
    // A COMPANION GREP TEST (damageGate.test.ts) pins the other half: that
    // world.ts itself contains exactly one such decrement and that
    // applyStorm/hitShip/burnShip contain none. The two are complementary — the
    // lint rule cannot be scoped INSIDE a file, and a grep cannot see the other
    // 60 server files.
    //
    // `mine.hp -=` (World.damageMine) and `beacon.hp -=` (World.damageBeacon —
    // Story 10.8) in world.ts are the two non-hull decrements and are allowed
    // by the same file exception (neither is a ship: no feed line, no dmg
    // event, and neither enters the hull gate).
    files: ['server/src/**/*.ts'],
    ignores: ['server/src/game/world.ts'],
    rules: {
      // FOUR SPELLINGS OF THE SAME DEFECT (Story 8.4 review, P6). `-=` was the
      // only one the fence caught, so `hp--`, `hp = hp - n` and `hp += -n` all
      // walked straight past it. A fence with three known holes is worse than
      // no fence: it certifies what it never checked.
      'no-restricted-syntax': [
        'error',
        {
          selector: "AssignmentExpression[operator='-='] > MemberExpression.left[property.name='hp']",
          message: 'Hull hp is decremented ONLY by World.applyDamage (game/world.ts) — the damage gate (Story 8.4, AR47). Route the damage through it.',
        },
        {
          selector: "UpdateExpression[operator='--'] > MemberExpression[property.name='hp']",
          message: 'Hull hp is decremented ONLY by World.applyDamage (game/world.ts) — the damage gate (Story 8.4, AR47). `hp--` is an `hp -=` in disguise.',
        },
        {
          selector: "AssignmentExpression[operator='='][left.property.name='hp'][right.type='BinaryExpression'][right.operator='-']",
          message: 'Hull hp is decremented ONLY by World.applyDamage (game/world.ts) — the damage gate (Story 8.4, AR47). `hp = hp - n` is an `hp -=` in disguise.',
        },
        {
          selector: "AssignmentExpression[operator='+='][left.property.name='hp'][right.type='UnaryExpression'][right.operator='-']",
          message: 'Hull hp is decremented ONLY by World.applyDamage (game/world.ts) — the damage gate (Story 8.4, AR47). `hp += -n` is an `hp -=` in disguise.',
        },
      ],
    },
  },
  {
    ignores: ['**/dist/**', '**/node_modules/**', '**/*.js', '**/__tests__/**', '.claude/**', '.gstack/**'],
  },
);
