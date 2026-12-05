---
stepsCompleted: ['step-20-visual-init', 'step-21-existing-brand', 'step-22-references', 'step-23-design-style', 'step-24-layout-effects', 'step-25-imagery', 'step-26-create-visual-document']
status: complete
---

# Visual Direction: Hullcracker.io website

**Created:** 2026-12-04 · **Related:** [Product Brief](01-product-brief.md) · [Content & Language](02-content-language.md) · [Inspiration](03-inspiration-analysis.md)

## Existing Brand Assets

Source: the game's design source of truth, `_bmad-output/planning-artifacts/ux-designs/ux-Hullcracker.io-2026-07-16/DESIGN.md` ("CIC Tactical Display, Evolved").

| Asset | What exists | Decision |
|---|---|---|
| Identity | dark-only phosphor tactical display; dark is the identity | **Refresh** — same family, tuned for reading pages |
| Colors | surfaces `void #050807`, `panel #0A0F0D`; signature `phosphor #00FF88`, `phosphor-bright #7FFFC4` (wordmark glow); text `#E2E8F0` / `#8B95A5`; amber `#FFB800`, storm `#7B2FBE`; own cyan `#00e8ff` / enemy red `#ff2a2a` | **Refresh** |
| Typography | Geist (display, body); Geist Mono uppercase letter-spaced for labels and numbers (tabular) | **Refresh** (no tiny text on the site) |
| Logo | no image logo; wordmark "HULLCRACKER" + ".io" in phosphor-bright | **Refresh** |
| Imagery | the game itself (real renders) | the game is the art (inspiration principle 3) |
| Partners / badges | none | — |

**Decision (Eric, 2026-12-04):** Refresh — keep the family (dark, phosphor accent, Geist, the wordmark), tuned for reading. Exact look shown as rendered options (step 23). Why: the front page shows the real game; a different palette would clash with its own hero picture. The in-game UI is unchanged.

## Visual References

From the inspiration workshop ([03-inspiration-analysis.md](03-inspiration-analysis.md)): Lichess, chess.com (clean = Play at the center, live activity, one steady menu); colonist.io 2022–2025 (top menu, the game as hero art, one line + live counts + Play). Counter-example: GeoGuessr's sign-up wall.

**Don't want (Eric):** portal clutter (CrazyGames / Poki thumbnail walls, ads everywhere, loud colors); generic SaaS (gradients, rounded cards, stock 3D blobs); esports hype (huge glowing type, aggressive angles, autoplay trailers). Retro / pixel offered, not picked.

**Mood keywords (Eric confirmed):** TACTICAL · FOCUSED · ALIVE.

## Design Style — "Night deck" (Eric picked, 2026-12-04)

Chosen from three rendered front-page styles on one layout (A Radar room · B Chart room · C Night deck): https://claude.ai/artifact/RTaeyTZjbzfa9PGQczV4U9 . Reference copy of the chosen board: `visual-references/night-deck-front.dc.html`; hero art: `visual-references/hero-capture-2026-12-04.jpg` (a real Vs AI frame from the build of 2026-12-04).

- **UI style:** the real game is the page — full-bleed capture, darkened under the text side; flat controls; no glow.
- **Aesthetic:** tactical, focused, alive — a night ocean seen through the game's own radar.

## Color Direction

| Role | Value |
|---|---|
| Ground | black `#000000` and the game capture itself |
| Ink | white `#FFFFFF`; secondary `#C9CED6` |
| Accent | phosphor `#00FF88` — only PLAY and the live numbers (and the `.io` of the wordmark) |
| Overlays | black gradients over art (~92% → 10%) so text always reads |

Dark only (the game's identity). Contrast: white on the darkened side, never text over bright art.

## Typography Direction

- **Display:** Geist 800, large (front headline ~72px), tight leading.
- **Body / menu:** Geist 400–600, 15–20px, sentence case.
- **Geist Mono:** small details only (no tracked-capital menus). No tiny text.

## Layout Direction

- **Hero:** full-bleed real game capture; headline, one line, live counts and "How to play" on the dark side.
- **Navigation:** simple top menu (Home · Guide · News · Leaderboard), sign-in right; **ship · mode · PLAY pinned on every page** (the product concept).
- **Content pages:** desktop-first; reading pages stack on phones.

## Visual Effects

Only the darkening gradient over art. No glow, no parallax, no heavy animation, no autoplay video.

## Imagery

Only real captures from the current build (matches, ships), refreshed when the game changes. No stock photos, no illustration, no AI art. Icons: simple line icons.
