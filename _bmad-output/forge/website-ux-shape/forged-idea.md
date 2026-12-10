# Forged: the website around Hullcracker

Forged 2026-12-04 from `_bmad-output/brainstorming/brainstorm-website-ux-shape-2026-12-03/`. Outcome: HARDENED. Full record: `.memlog.md` here. Feeds the 13.2 design pass, the Epic 13 amendments, `bmad-spec` / `bmad-prd`.

*Amended 2026-12-07 — `sprint-change-proposal-2026-12-07.md`, epic-13 amendment 11 (Eric): ranked queues and leaderboards come when there is a player count to support them, so "Ranked with accounts before the traffic push" no longer holds and the Play dialog has no Ranked button; Play opens the dialog (design pick 2026-12-06), not "one press starts the last-used choice"; each ship has its own guide page (design pick 2026-12-06).*

## Decided (Eric)

- **Shape.** No play page. Play and the ship sit in the same place on every page; the pages underneath are for reading.
- **The wait.** Short now, long later. The long wait is the ranked queue, and the site is shaped for it from day one.
- **Play.** One press starts the last-used choice (Casual solo the first time). A label beside Play shows the choice and opens the dialog.
- **Play dialog.** One kind (Ranked or Casual or Vs AI), then tick sizes (solo / duo / trio) inside it; first match wins. Mechabellum is the reference. No locked future rows.
- **Queue order.** Casual solo, Vs AI, and Ranked with accounts all exist before the traffic push. Duos and trios later.
- **Ranked.** All humans, however long it takes. No AI fill, no smaller matches.
- **Ship.** Committed at the Play press. Ship text lives on a guide page (all ships, one page); the big ship window shows that same content.
- **Friends, first build.** Invite link or join code (both kept) into a waiting room for one private match; gone when the match ends.
- **Party.** A lasting group arrives with team modes. Until then a group can only start private matches, never enter the public queue together.
- **First visit.** Nothing extra. The front page (what the game is, into the quick guide) serves everyone. Measure first match to second match; add a nudge only if the number says so.
- **Ads (plans).** The full-screen break between matches, plus about one unit on most non-game pages. Placement is not part of the approval review: no units show before approval.
- **Match pages.** With accounts, when the result store arrives.
- **Guests.** No record. Amendment 9(k) stands; a record is what an account gives.

## Rejected

- Ticking across kinds (Vs AI would win every time).
- Friends queueing together into the public every-ship-for-itself match (teaming).
- A lasting party in the first build; a page per ship; a Ships menu item.
- Toast, popup or forced Vs AI for first-timers.
- Match pages and guest records at launch.
- "It already exists today" as an argument: the whole UX is being rebuilt.

## Coach plans, not rulings (for architecture)

- In-site clicks swap the served page under the pinned strip, so the queue place survives. One version of every page.
- The game runs on its own ad-free page; a match ending is a real load of the page the player was reading. Needs the Epic 13 line "the seat is consumed in the same page" amended.
- The live matches board waits for a later build.

## Still open

- At about 20 online a ranked queue may never fire. Accepted, unsolved.
- Duo and trio queues will split the player base again when they arrive.
- The Epic 13 record lags Eric's 12-03 inputs (guests on production, store, ranked before traffic). Amend it.
- No numbers exist yet on first-match drop-off.
