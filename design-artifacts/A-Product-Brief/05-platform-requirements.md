---
stepsCompleted: ['step-27-platform-init', 'step-28-tech-stack', 'step-29-integrations', 'step-30-contact-strategy', 'step-31-multilingual', 'step-32-create-platform-document']
status: complete
---

# Platform Requirements: Hullcracker.io website

**Created:** 2026-12-04 · **Related:** [Product Brief](01-product-brief.md) · [Content & Language](02-content-language.md) · [Visual Direction](04-visual-direction.md)
**Technical familiarity:** very technical (Eric). Most entries are prior Eric rulings carried in (Epic 13 amendments, 13.1); new ones are marked.

## Technology Stack

| Area | Decision | Source |
|---|---|---|
| Pages | static HTML + TypeScript, built with Vite; the served HTML is the page, JS only adds (one version of every page) | 13.1 ruling |
| Services | static Portal (pages + versioned game client) · stateless Meta API (play entry, accounts, DB) · game servers (queues, lobbies, matches; never touch the DB) | Epic 13 amendments 9–10 |
| Hosting | Render now (dev stack + prod); later Vultr via the same Docker images; the Portal stays a plain static build, free of host-specific rules | Epic 13 amendment 10 |
| Environments | prod (`main`) and dev (`development`); dev is its own account realm | Epic 13 |
| Styling | custom CSS (no framework); the game's Geist / Geist Mono; tokens per Visual Direction | Phase 0 + Visual Direction |
| Flexible | budget and build approach may change if a design needs it; the three-service split stays | brief step 10 (Eric) |

## Integrations

| Integration | Purpose | Status |
|---|---|---|
| Google Analytics 4 | traffic + the "players come back" measure | live on prod |
| AdSense / H5 Games ads | between-match break (marble-bag cap) + about one unit on most reading pages; nothing shows before approval | wired; approval pending (reapply risk ~2026-12-11) |
| **Sign-in: Discord + Google** | accounts for Ranked, records, store — before the traffic push | **NEW (Eric 2026-12-04)** |
| Payments | no-ads package + cosmetics store, with accounts | later; provider is an architecture decision (open) |
| Discord, Reddit | community links | exist |
| News | Markdown in the repo | Epic 13 (13.7) |

## Contact Strategy (NEW, Eric 2026-12-04)

Contact page shows **Discord**, **Reddit** and an **email address as plain text**. No contact form (nothing to protect from spam, nowhere for messages to go).
UX constraints: the email is readable text (ad reviewers look for a real owner); Contact is reachable from the footer of every page.

## UX Constraints

- Ship · mode · PLAY pinned in the same place on every page; the queue survives moving between pages.
- The game runs on its own ad-free page.
- No sign-up wall: guests play Casual and Vs AI with no account.
- Desktop-first; reading pages (front, guide, news, trust pages) work on phones; the game is desktop-only.
- No ad before a match, never one every match.

## Multilingual

English only at launch (US spelling). Later languages under a path prefix (`/de/…`), with hreflang; no text in images.

## SEO Requirements

Title + description per page; one H1; structured data (VideoGame front, FAQPage guide, Article news, Organization); XML sitemap and robots.txt; self-referencing canonical on every page; custom 404 with navigation; Core Web Vitals targets LCP < 2.5 s, INP < 200 ms, CLS < 0.1 (the full-bleed hero image must be sized and compressed for LCP). Keyword map: [Content & Language](02-content-language.md).

## Maintenance & Ownership

Eric owns everything. Content: agents draft, Eric approves. Code and deploys follow the repo's rules (branch from `development`, PR, staging QA, merge to `main`). Hero captures are refreshed when the game's look changes.

## Development Handoff Notes

- Open for architecture: payment provider; how the pinned strip keeps the queue across page loads (forge plan: swap the served page under the strip); auth flow for Discord + Google against the Meta API.
- The site redesign replaces today's pages (Eric: the current site is not relevant and must change).
