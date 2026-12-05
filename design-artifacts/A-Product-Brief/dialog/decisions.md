# Decisions — Product Brief dialog

Append-only. Each entry: date, step, decision, who, why.

## 2026-12-04 — Step 01 Init
- Fixed input carried in, not re-asked: the forged idea (2026-12-04), Epic 13 amendments, game DESIGN.md, GDD. Eric: "Nothing more, go on."

## 2026-12-04 — Step 01a Client Profile
- Organisation: solo indie; Eric is owner, tech lead and sole sign-off; decisions fast and individual.
- Internal driver: pass ad review; colonist.io-style site; 13.2 reskins and concepts rejected.
- Pressure: no ship date; H5 Games ads approval pending — may have to reapply if not approved within about a week (~2026-12-11). (Eric)

## 2026-12-04 — Step 02 Vision
- Vision confirmed by Eric: the site gets people into Hullcracker, the quick browser naval battle royale he wanted to play, in front of those who will want it too and into a match fast; Play one press away, the rest for reading; the test is people coming back for another match.

## 2026-12-04 — Step 03 Positioning
- Positioning confirmed: browser naval battle royale, simple to get into with real depth; for battle royale, casual and browser-game (OpenFront) players and World of Warships players tired of the grind.
- RULING (Eric): "Ships are earned through play, cash buys cosmetics and cool, not even progression nor power." No pay-to-win, no grind.

## 2026-12-04 — Step 05 Business Model
- **Opening:** agent reflected the known model (free to play; ads; later cosmetics store; no portal) and asked if anything else earns or pays.
- **Eric:** "Yes, though its possible i might do donations/patreon or something like that. I definitely do want to sell a "no ads" package in some form. I almost always buy those for games I play."
- **Decision:** B2C. The player is the user and the only payer.
- **Revenue:** ads (between-match full-screen break + about one unit on most non-game pages; none show before approval); cosmetics-only store with accounts (ships earned by play); a paid **no-ads package** in some form (definite, form open); donations/Patreon possible.
- **Implications:** the site needs a place to buy no-ads and cosmetics (account-bound, later); ad slots must be designed in but sit empty until approval; nothing for sale may touch power or progression. Next step: 07 (no business customers).

## 2026-12-04 — Step 07 Target Users
- Primary: browser-game fan who likes battle royales (Eric: "Mix of 1 and 2"). Secondary: casual players; World of Warships players tired of the grind.
- Situations: quick break, evening session, with friends (all three).
- Discovery: Reddit / Discord posts, search, videos / streamers.
- Frustrations to avoid: ad overload, sign-up walls, dead lobbies, no way to learn.
- RULING (Eric): between-match ads rate-capped by a "marble bag" — e.g. 5 marbles, 2 black, draw after each match, refill only when empty. "I want to make money to pay for the servers, but I don't want to annoy users." Numbers are an example.

## 2026-12-04 — Step 07a Product Concept
- Concept confirmed (from the forge): no play page; Play + ship pinned on every page; pages underneath are for reading; built for the long ranked wait; one press starts the last choice.

## 2026-12-04 — Step 08 Success Criteria
- Eric picked: ads approved, players come back, ranked fills. "Servers paid for" offered, not picked.
- Agent asked which is primary; Eric: "This question is framed poorly, and I don't have an answer." The three are not rivals (a gate, a rate, a consequence) — left unranked.
- Confirmed criteria (no targets until there is data):
  1. **Ads approved** — AdSense / H5 Games approval for hullcracker.io; yes/no; possible reapply ~2026-12-11.
  2. **Players come back** — share of new players who start a second match after their first; tracked from launch.
  3. **Ranked fills** — time for an all-human ranked queue to fire, and how often it fires; tracked once Ranked exists.

## 2026-12-04 — Step 09 Competitive Landscape
- Alternatives: World of Warships (deep; install, grind, pay-to-win); other battle royales (not naval, not in a tab); .io games like OpenFront (instant, shallower, not naval); doing nothing (wins unless the first match is fast and makes them want a second).
- Unfair advantage (Eric picked): **the sensor game** (two-tier fog — true-sight bubble + rotating radar sweep with terrain shadows; hunting and hiding are the game) and **naval BR in a tab**. "Fair by design" and "solo and fast" offered, not picked as moats.
- Reality check: the format can be copied; the sensor game is the moat. Confirmed.

## 2026-12-04 — Step 10 Constraints
- **Timeline:** no ship date; H5 Games ads reapply risk ~2026-12-11; Casual solo, Vs AI and Ranked with accounts before the traffic push.
- **Budget:** solo, self-funded; ~$75/mo dev stack + $25 prod server.
- **Technical:** static HTML + TypeScript via Vite (served HTML is the page; JS only adds); three services (static Portal, Meta API, game servers); Render now, Vultr later via the same Docker images; desktop mouse + keyboard; game page ad-free; Google ad-program rules.
- **Brand / craft:** game DESIGN.md exists (relation is Eric's call, later in Phase 1); American spelling; terse labels; no tiny text; no absolute positioning.
- **FLEXIBLE if the design needs it (Eric):** budget; the site's tech approach (three-service split unchanged); desktop-only — reading pages may be phone-friendly. Fixed: everything else.

## 2026-12-04 — Step 10a Platform Strategy
- **Platform:** responsive web app in the browser; no install, no native app, no PWA asked for.
- **Device priority (Eric, recommended option):** desktop-first. Reading pages (front, guide, news) also work on phones so a phone tap from Reddit / Discord / video lands well; the game stays desktop-only (mouse + keyboard).
- **Rationale:** discovery channels are phone-heavy; the reader can come back at a desk.
- **Offline / native features:** none.

## 2026-12-04 — Step 11 Tone of Voice
- Confirmed (Eric: "Yes, all three"):
  1. **Terse** — the bare word that names the thing; players are not stupid (Eric ruling 2026-11-16).
  2. **Plain** — no slang or nicknames ("torpedo", never "fish"); explanations live in the guide, not in labels.
  3. **Naval tension, playful wrapper** — "Silly Is Sanctioned" (game DESIGN.md): the tension is real, a light touch around it is allowed.
- Illustrative only (not site copy): "PLAY"; "Searching 1:42"; "Server full. Retrying."; "No matches yet."

### Product Brief Synthesis (Step 12)

**Final narrative presented:** yes
**Adjustments during synthesis:** none
**User confirmation:** Confirmed ("Yes, write it")
**Brief generated:** `design-artifacts/A-Product-Brief/01-product-brief.md`
**Completion:** 2026-12-04

### Step 13: Content & Language — Initialization
**Q:** Existing brand guidelines or tone of voice?
**A:** yes — not re-asked: the game DESIGN.md voice ("Silly Is Sanctioned") and the step-11 tone (terse, plain, playful wrapper), plus standing copy rulings.
**Documented in:** 02-content-language.md (initialized)
**Status:** Complete — 2026-12-04

### Step 14: Brand Personality
**Q:** If hullcracker.io were a person talking to the player, who is it?
**A:** "The solo dev" — Eric, honest and direct; news and guide read as one person's voice. (Offered: old captain, no character, arcade buddy.)
**Documented in:** 02-content-language.md (Brand Personality)
**Status:** Complete — 2026-12-04

### Step 15: Tone Spectrum
**A:** Casual 4/5, Playful 2/5, Simple 4/5, Enthusiastic 2/5 — casual one-person voice, serious with a light touch, plain, low-key, no hype. (Agent proposed from prior rulings; Eric: "Yes, that's it".)
**Status:** Complete — 2026-12-04

### Step 16: Language Strategy
**A:** "English now, more later" — English (US) at launch, all pages; pages built so languages can be added when data says so. Translation approach open until then.
**Status:** Complete — 2026-12-04

### Step 17: SEO Strategy
**Q:** Own keywords, or research? **A:** "Research it."
**Eric (mid-step):** "the site as it exists today isn't relevant. it *must* be changed." — map ignores current slugs/titles.
**Result approved ("Yes, take it"):** front = naval / ship battle royale (+ free / browser / no download, games like World of Warships); guide = brand + how to play / ships / tips; news, leaderboard = brand; about/contact/privacy/terms = trust pages. URLs lowercase-hyphen, English at root, language prefix later. Schema VideoGame / FAQPage / Article.
**Status:** Complete — 2026-12-04

### Step 17a: Content Structure
**A:** confirmed ("Yes, that's it"): Front, Guide (how to play, controls, all ships one page), News, About, Contact, Privacy, Terms; later leaderboard, profile, match pages, store. Play + ship pinned; pages for reading; queue survives navigation. Out: play page, per-ship pages / Ships menu item, live matches board, guest records, first-visit extras. Clarity: strong.

### Step 18: Content & Language document
**Ownership (Eric):** "Agents draft, I approve." **News:** "When there's news."
**Document:** `design-artifacts/A-Product-Brief/02-content-language.md` — complete.
**Status:** Complete — 2026-12-04

### Step 19: Inspiration Workshop
**References:** Lichess, chess.com, colonist.io (Eric); GeoGuessr, TETR.IO (agent; TETR.IO blocked, dropped). Lichess/chess.com block automated browsers — not worked around.
**Eric:** "They are clean. Idk." → clean = Play is the center, live activity, one steady menu (not flat and quiet). colonist.io: "I like their older layout better actually… I can't really qualify this." → Wayback snapshots shown → picked 2022–2025 hero + top menu.
**Principles confirmed:** Play center; one steady top menu, sign-in right; the game is the art + one line; live counts near Play; never a sign-up wall.
**Documented in:** 03-inspiration-analysis.md (+ inspiration/ screenshots)
**Status:** Complete — 2026-12-04

### Steps 20–21: Visual Direction init + Existing Brand
**Existing identity:** game DESIGN.md — dark-only phosphor tactical display; void/panel surfaces, phosphor #00FF88 (+ #7FFFC4 wordmark glow); Geist / Geist Mono; text wordmark only; no partner badges. (Inventoried from the doc, not re-asked.)
**Q:** How does the site relate to it? **A:** "Refresh (Recommended)" — same family tuned for reading; exact look as rendered options in step 23.
**Status:** Complete — 2026-12-04

### Step 22: Visual References
**A:** references from step 19. Don't want: portal clutter, generic SaaS, esports hype. Mood: tactical, focused, alive (confirmed).
**Status:** Complete — 2026-12-04

### Steps 23–26: Design Style, Layout & Effects, Imagery, Visual Direction document
**Method:** three front-page styles rendered on one layout (canvas https://claude.ai/artifact/RTaeyTZjbzfa9PGQczV4U9), hero = real Vs AI capture from the 2026-12-04 build (own dev server on :2577/:5183 in this worktree, killed after).
**Eric picked:** C · Night deck. Confirmed: full-bleed real game art darkened under text; bold white Geist 800; phosphor only on PLAY and live numbers; sentence-case menu; ship · mode · PLAY pinned on every page; no glow/parallax/heavy animation; imagery = only real current-build captures, no stock/illustration/AI art; simple line icons.
**Document:** 04-visual-direction.md — complete.
**Status:** Complete — 2026-12-04

### Steps 27–32: Platform Requirements
**Carried in (prior rulings):** static HTML + TS via Vite; three services; Render → Vultr; GA4; AdSense/H5; News as Markdown; Discord/Reddit links; English only. Technical familiarity: very technical.
**NEW (Eric):** Contact = Discord, Reddit, email address as text (no form). Sign-in = Discord + Google.
**Open for architecture:** payment provider; queue persistence across page loads; auth flow.
**Document:** 05-platform-requirements.md — complete.
**Status:** Complete — 2026-12-04
