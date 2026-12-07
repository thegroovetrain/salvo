# Design System: Hullcracker.io website

> Components, tokens, and patterns that grow from actual usage — not upfront planning.

**Created:** 2026-12-04
**Phase:** 7 — Design System (optional)
**Agent:** Freya (Designer)

---

## What Belongs Here

The Design System captures reusable patterns that emerge during UX Design (Phase 4). It is not designed upfront — it crystallizes from real page specifications.

**What goes here:**
- **Design Tokens** — Colors, spacing, typography, shadows
- **Components** — Buttons, inputs, cards, navigation elements
- **Patterns** — Layouts, form structures, content blocks
- **Visual Design** — Mood boards, design concepts, color and typography explorations
- **Assets** — Logos, icons, images, graphics

**What does NOT go here:**
- Page-specific content (that lives in `C-UX-Scenarios/`)
- Business logic or API specs (that's BMM territory)
- Aspirational components nobody uses yet

**When to skip this phase:**
- Using shadcn/ui or Material UI → the library IS your design system
- Simple sites with Tailwind → tokens in `tailwind.config` are enough

**Learn more:**
- WDS Course Module 12: Functional Components — Patterns Emerge
- WDS Course Module 13: Design System

---

## Folder Structure

```
D-Design-System/
├── 00-design-system.md          ← This file (hub + guide)
├── 01-Visual-Design/            [Early design exploration]
│   ├── mood-boards/             [Visual inspiration, style exploration]
│   ├── design-concepts/         [NanoBanana outputs, design explorations]
│   ├── color-exploration/       [Color palette experiments]
│   └── typography-tests/        [Font pairing and hierarchy tests]
├── 02-Assets/                   [Final production assets]
│   ├── logos/                   [Brand logos and variations]
│   ├── icons/                   [Icon sets]
│   ├── images/                  [Photography, illustrations]
│   └── graphics/                [Custom graphics and elements]
└── components/                  [Emerges during Phase 4]
    ├── interactive/             [Buttons, toggles, tabs]
    ├── form/                    [Inputs, selects, checkboxes]
    ├── layout/                  [Containers, grids, sections]
    ├── content/                 [Cards, lists, media blocks]
    ├── feedback/                [Alerts, toasts, progress]
    └── navigation/              [Menus, breadcrumbs, links]
```

**01-Visual-Design/** is used early — before or during scenarios — for exploring visual direction. Mood boards, color palettes, typography tests, and AI-generated design concepts live here.

**02-Assets/** holds final, production-ready assets. Logos, icons, images, and graphics that are referenced from page specifications.

**components/** grows organically during Phase 4 as patterns emerge across page specifications.

---

## For Agents

**Workflow:** `skill:wds-7-design-system`
**Agent trigger:** `DS` (Freya)
**Router:** `./resources/wds-7-design-system/design-system-router.md`
**Templates:** `./resources/wds-7-design-system/templates/`
**Guide:** `./resources/agent-guides/freya/design-system.md`

**Before creating any component:**
1. Check if it already exists in the chosen component library
2. Look at actual usage in `C-UX-Scenarios/` page specs — extract, don't invent
3. Load the component template from the workflow templates folder

**File naming:** Number all documents with a two-digit prefix: `01-design-tokens.md`, `02-button.md`, etc. Update the sections below as each file is created.

**Harm:** Designing an abstract component library before any pages exist. Components without real usage are decoration. They waste time and create maintenance burden for patterns nobody needs.

**Help:** Extracting patterns from real page specs. When three pages use similar card layouts, that's a component. The design system documents what emerged, making future pages faster and more consistent.

---

## Spacing Scale

> **Bring your own or use ours.** If your project already has a design system with a spacing scale (Tailwind, Material, Carbon, your own tokens), use that. Map your token names below so page specs reference them consistently. If you don't have one yet, WDS provides a default 9-token scale to get started.

### Option A: Use your existing design system

Replace the table below with your system's spacing tokens. Any naming convention works — numbered (`spacing-4`), t-shirt (`sm`/`md`/`lg`), or your own. The only rule: page specs reference token names, never raw pixel values.

### Option B: WDS default scale

Nine tokens, symmetric around `space-md` (the baseline). Freya will propose pixel values during the first design session.

`space-md` is to spacing what `text-md` is to typography — the default you reach for first. It's the gap between paragraphs, between form fields, between list items. Everything else is relative to it: `space-sm` is tighter, `space-lg` is more generous.

| Token | Value | Use |
|-------|-------|-----|
| space-3xs | 2px | Hairline gaps (icon-to-label, inline elements) |
| space-2xs | 4px | Minimal spacing (badge padding, tight lists) |
| space-xs | 8px | Tight spacing (within compact groups) |
| space-sm | 12px | Small gaps (between related elements) |
| **space-md** | 16px | **Default element spacing (the baseline)** |
| space-lg | 24px | Comfortable spacing (card padding, form fields) |
| space-xl | 32px | Section padding |
| space-2xl | 48px | Section gaps |
| space-3xl | 64px | Page-level breathing room |

**Proposed by Freya 2026-12-06 (first design session, 1.1 Front):** 8px grid; values match the rendered Front mocks Eric picked from.

### Optical adjustments

Sometimes the math is right but the eye says it's wrong. A circular image leaves white corners, a light element on a light background looks more spaced than it is. When this happens, use token math — not raw pixels:

```
space-lg - space-3xs    → "standard spacing, pulled in by a hairline"
space-xl + space-2xs    → "section padding, nudged out slightly"
```

In page specs, always annotate why:

| Padding top | **space-lg - space-3xs** (optical: circular image adds perceived whitespace) |

**Rules:**
- Adjustments always use token math: `base ± correction`
- Always annotate the reason — future readers need to know this wasn't a mistake
- If adjusting by more than one step, the base token is probably wrong — reconsider

In CSS: `calc(var(--space-lg) - var(--space-3xs))`

<!--
  space-md is typically 16px (on an 8px grid) or 12px (on a 4px grid) — the most common
  default spacing on the web. Same ballpark as body text size, which is not a coincidence.

  The pixel values are yours to define. Common starting points:
  2/4/8/12/16/24/32/48/64 (8px grid) or 4/6/12/16/24/32/48/72.
  You can adjust later — specs stay valid because they reference names, not numbers.
-->

---

## Type Scale

> **Bring your own or use ours.** Same principle as spacing — if your project has a type system, map it here. If not, use the WDS default.

The type scale controls **visual size** — how big text looks. This is separate from semantic level (H1, H2, p) which controls **document structure**. An H2 in a sidebar might be `text-sm`. A tagline might be a `<p>` at `text-2xl`. The semantic level is for accessibility and SEO; the type token is for visual hierarchy.

Headings can have different typefaces, weights, and styles on different pages. A landing page H1 might be a serif display font at `text-3xl` italic. An admin page H1 might be clean sans-serif at `text-lg` medium. Each page spec declares its own typographic treatment — the type scale provides the shared sizing vocabulary.

### Option A: Use your existing type system

Replace the table below with your system's type tokens.

### Option B: WDS default scale

Nine tokens, symmetric around `text-md` (body text). Freya will propose sizes during the first design session.

| Token | Value | Use |
|-------|-------|-----|
| text-3xs | — | not used: no tiny text on this site (Eric) |
| text-2xs | — | not used: no tiny text on this site (Eric) |
| text-xs | 14px | Captions, helper text — the smallest size anywhere |
| text-sm | 15px | Labels, secondary text, footer |
| text-md | 16px | Body text (the baseline) |
| text-lg | 18px | Emphasis, menu, live numbers |
| text-xl | 20px | Lead paragraphs, PLAY |
| text-2xl | 24px | Section titles, wordmark |
| title-post | 40px | The News post title (named variant) |
| title-page | 48px | The H1 on every page |
| text-code | 64px | The lobby code |
| text-hero | 76px | The front headline (poster size); was `text-3xl` until 2026-12-07 |

**Proposed by Freya 2026-12-06 (first design session, 1.1 Front):** Geist throughout, Geist Mono for timers; values match the rendered Front mocks Eric picked from. **Extended 2026-12-07** with the display sizes; off-scale sizes in the mocks folded onto this scale (13 → 14, 17 → 18, 22 → 20, 26 → 24). Full type rules: [tokens.md](tokens.md#type).

<!--
  text-md (body text) is typically 16px or 14px — the most common baseline on the web.
  Common starting points: 11/12/13/14/16/18/20/24/32 or 10/11/12/14/16/18/22/30/40.
  Line heights should align to your spacing grid for vertical rhythm.
-->

---

## Tokens

**All tokens:** [tokens.md](tokens.md): colors, the Phosphor rule, type, spacing and layout constants, radii, the dim, and the fixed control sizes (extracted 2026-12-07 from the picked mocks).

---

## Patterns

<!--
  Patterns are organized BY the spacing, not by object pairs.
  Each spacing value/composition accumulates a list of where it's used.

  When the designer says "more space here", the agent fixes it, reflects
  what it learned, and adds the situation to the relevant pattern below.

  The agent does NOT ask "why?" — it observes and reflects:
  "Got it — large image above a card row needs extra room. I'll remember that."

  EXTRACTION RULES — objects vs spacing:
  - Objects: first use stays in the page spec. Second use → extract here.
  - Spacing: first use → immediately extract here. No waiting.
  Spacing is relational — a decision about two object types is universal from day one.

  CONTEXT RULE: Entries are context-free by default (universal).
  Add context only when the same object pair needs DIFFERENT spacing
  in different situations. When that happens, BOTH entries get context
  so you can tell them apart. Before the first violation, keep it clean.
-->

Spacing objects are first-class — they have IDs in page specs (e.g., `hem-v-space-xl`) and live here organized by value. Each spacing value accumulates the situations where it's used. The list grows from real design decisions.

_Patterns will be documented here as spacing objects recur across pages._

<!--
  Example format (delete when real patterns emerge):

  ### space-sm
  | Above | Below | Why |
  |-------|-------|-----|
  | Heading | Subheading | Tight pair — always read together |
  | Icon | Label (inside button) | Compact inline group |

  ### space-lg
  | Above | Below | Why |
  |-------|-------|-----|
  | Card | Card (grid gap) | Comfortable breathing room |
  | Image | Caption | Standard image-to-text |

  ### space-zero
  | Above | Below | Why |
  |-------|-------|-----|
  | Header | Service menu | One continuous nav unit |
  | Icon bar | Section below | Flush — belongs to the section above |

  ### v-separator-2xl
  | Above | Below | Why |
  |-------|-------|-----|
  | About preview | Trust cards | Gray line, equal space above/below |
-->

---

## Components

Extracted 2026-12-07 (WDS Phase 4 [M]) from the live page specs and their picked mocks. Normalizations N1–N20 are listed in `../_progress/00-design-log.md` → "Agent defaults pending Eric".

| Component | Category | File | Used by |
|-----------|----------|------|---------|
| Top bar | navigation | [components/navigation/top-bar.md](components/navigation/top-bar.md) | every page (`front-top-bar`); 1.1, 2.1, 2.2, 2.3, 3.4, plain pages, News, settings |
| Main menu (+ Guide dropdown) | navigation | [components/navigation/main-menu.md](components/navigation/main-menu.md) | 1.1 `front-top-bar-menu`, `front-top-bar-guide-menu`; 2.3; News |
| Side list | navigation | [components/navigation/side-list.md](components/navigation/side-list.md) | settings `settings-tabs`, 2.3 `guide-side-menu`, News `news-list` |
| Links | navigation | [components/navigation/links.md](components/navigation/links.md) | plain pages, News, 2.3 `guide-crumb`, 1.1 `front-hero-live-howto`, 3.4 `lobby-copy-link`, footer |
| Footer | layout | [components/layout/footer.md](components/layout/footer.md) | every page except the game (`front-footer`) |
| Modal window | layout | [components/layout/modal-window.md](components/layout/modal-window.md) | 2.2 `queue-modal`, 1.1 `front-ship-picker`, `settings-window` |
| Anchored panel | layout | [components/layout/anchored-panel.md](components/layout/anchored-panel.md) | 2.1 `sign-in-panel`, `sign-out-panel`; server tooltip; Guide dropdown |
| Ad gutter | layout | [components/layout/ad-gutter.md](components/layout/ad-gutter.md) | plain pages, News (`plain-ad-gutter`); guide open |
| Setup button | interactive | [components/interactive/setup-button.md](components/interactive/setup-button.md) | 1.1 `front-top-bar-ship`; 3.4 |
| Play slot | interactive | [components/interactive/play-slot.md](components/interactive/play-slot.md) | 1.1 `front-top-bar-play`; 2.2, 2.3, 3.4 |
| Icon button | interactive | [components/interactive/icon-button.md](components/interactive/icon-button.md) | top-bar account and gear; every window's X |
| Button | interactive | [components/interactive/button.md](components/interactive/button.md) | 2.1, 2.2, 3.4, ship picker, settings |
| Tabs | interactive | [components/interactive/tabs.md](components/interactive/tabs.md) | 2.2 `play-tabs`, settings `settings-tabs` |
| Server status | feedback | [components/feedback/server-status.md](components/feedback/server-status.md) | 1.1 `front-top-bar-server` (every page) |
| Shared states | feedback | [components/feedback/states.md](components/feedback/states.md) | disabled, picked, reserved line, two-step confirm, busy: 1.1, 2.1, 2.2, 3.4, settings |
| Control box | form | [components/form/control-box.md](components/form/control-box.md) | settings rows, ship picker fields |
| Text field | form | [components/form/text-field.md](components/form/text-field.md) | ship picker name, 2.2 join code, 3.4 seed |
| Switch | form | [components/form/switch.md](components/form/switch.md) | settings switches, 3.4 bot-fill |
| Tick box | form | [components/form/tick-box.md](components/form/tick-box.md) | 2.2 `queue-modal-size` |
| Ship stat block | content | [components/content/ship-stat-block.md](components/content/ship-stat-block.md) | 1.1 ship picker, 2.3 ship pages |
| Headings and text | content | [components/content/headings-and-text.md](components/content/headings-and-text.md) | every page |
| Key caps | content | [components/content/key-caps.md](components/content/key-caps.md) | settings `settings-row-keys`, 2.3 Controls |

Group C mapping (validation report): C1 top bar · C2 setup button · C3 play slot · C4 server status · C5, C16 icon button · C6 main menu · C7 footer · C8 modal window · C9 anchored panel · C10 control box (+ tick box) · C11 text field · C12 switch · C13 tabs · C14 side list · C15 button · C17 ad gutter · C18 ship stat block · C19 headings and text · C20 key caps · C21 shared states + links.

---

_Created using Whiteport Design Studio (WDS) methodology_
