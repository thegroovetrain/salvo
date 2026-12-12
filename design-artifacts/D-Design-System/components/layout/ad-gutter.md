# Ad gutter

**Category:** layout · **Complexity:** simple · **Covers:** C17
**Defined from:** plain frame A and News C mocks; plain-pages spec; Product Brief ("about one unit on most reading pages; no units before approval").

## Purpose

One display ad on a reading page, in a place reserved for it, so nothing moves when it fills.

## Used by

| Spec | Object IDs |
|------|------------|
| Plain pages (About, Contact, Privacy, Terms, 404) | `plain-ad-gutter` |
| News reader | `plain-ad-gutter` |
| 2.3 Guide | 🔴 Open (2.3 Open Q7) |

Not on Front (no display unit on Front) or the game page. The in-game results-card unit is game UI (1.3), not this component.

## Anatomy

A reserved column `size-ad` wide (160) holding one display unit of 160 × 600, top-aligned with the page title (160 × 600 wide skyscraper since 2026-12-11, epic-13 amendment 51).

## Sizes

| Property | Token |
|----------|-------|
| Column | 300 wide, always reserved |
| Unit | `size-ad` (160 × 600; 2026-12-11, amendment 51) |
| Gap to the text column | belongs to each layout (plain frame 80, News 40) |

## States

| State | Shows |
|-------|-------|
| Before ad approval | nothing (the column stays reserved and empty) |
| Waiting / unfilled | nothing |
| Filled | the unit, once Google reports the slot filled (today's rule) |

## Behavior

- Never moves or resizes anything: the column exists whether or not an ad fills.
- **Agent default (not ruled):** not sticky (one impression, one place).

## Accessibility

The slot is marked as an advertisement region (`aria-label="Advertisement"`) so it is skipped meaningfully by screen readers.
