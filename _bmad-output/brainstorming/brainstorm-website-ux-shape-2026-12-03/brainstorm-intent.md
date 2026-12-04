# The Website Around Hullcracker: Brainstorm Write-up for the Forge

Brainstorm of 2026-12-03. Nothing here is decided. This is the pile of ideas to pressure-test in the forge session. Full record: `.memlog.md` in this folder.

## Fixed inputs (Eric's, not up for brainstorm)

- The in-game UI and UX do not change. Everything else about the site is open, and the current home page is treated as if it does not exist.
- The site has to pass Google AdSense review. No ads are live today and Eric is not yet an approved publisher. The last review said "low value content", because Google could not crawl the page. H5 game ads are wired and ready for after approval.
- No portal distribution, ever. Eric keeps ownership of the game and the servers.
- The game has a high skill ceiling, a lot of information to track and many keyboard and mouse controls. A tutorial is planned (eventually), plus a decently informative game guide.
- Guests play casual (unranked) and vs-AI matches with free-to-play ship classes and abilities.
- Accounts will eventually unlock a cosmetics store that also distributes new unlockable ships, progression, and ranked queues with a rating per queue and leaderboards. Eventually, but planned for now.
- The no-ads option is sold through accounts. Eric expects to sell a decent amount of it.
- How Eric judges: not by taste. It has to be right, he will know it when he sees it, and until then the argument is data.

## Approval rules that shape any design (from Google's own pages)

- A game canvas alone is not content. The game counts only inside a larger page with text.
- The page the reviewer lands on must carry real text about the game, in the HTML the server sends.
- No ads on screens that are only navigation or waiting: queue, lobby, loading, login, error. No ads inside the game.
- Ads keep clear of the game and of Play buttons (150px strongly recommended).
- Full-screen ads only at natural breaks, through the H5 call: between matches.
- No links to unfinished pages. Leaderboards, Store and ranked pages stay out of the menu until they are real.
- Only a Privacy page is required, with Google's wording on ad cookies and the opt-out link.

## The pile, by spot

"Eric" marks an idea he raised himself. "Ticked" marks a suggestion he said sparked something. "Not ticked" means no spark; it is not ruled out.

### The always-there spot

- Eric: Play is on every page, in the same predictable place. It does not have to be the header; it could be a sidebar.
- Eric: ship select is pinned right next to Play.
- Ticked: queue status lives there once you are queued.
- Ticked: your party lives there, with an invite link.
- Ticked: you live there: a generated guest name, later your account, rating and the no-ads option.
- Ticked: a live players-online count.

### The Play panel

- Eric: the "play screen" is whatever opens from Play. It is a panel or modal, not a page.
- Eric: you tick every queue you want (imagine solo, duo and trio) and get the first available match in any of them.
- Ticked: each queue shows how many are waiting in it.
- Ticked: Vs AI sits in the same list and always starts at once.
- Ticked: Ranked shows locked for guests, with "log in to play".
- Not ticked: create lobby and join by code inside the same panel.

### The site between games

- Eric: the rest of the site is explorable between games and while queued.
- Ticked: when a match is found, a short countdown runs before the game takes over the screen.
- Ticked: the tab calls you back with a sound and a title change.
- Ticked: after the match, the site reopens on the page you were reading.
- Ticked: the queues you ticked stay ticked, and one press puts you back in line with the same ship.
- Ticked: the finished match has its own page with final placings and a link to share.
- Not ticked: a last chance to switch ship during the countdown; the result naming what sank you with a guide link; the no-ads offer shown at the between-match ad.

### Your ship

- Eric: clicking your ship shows stats, a picture of the ship, a way to choose the special ability, and a way to choose a cosmetic skin once those exist. "Maybe it's a big modal."
- Ticked: one short line on what each ship is good at.
- Ticked: locked ships show in the same list with a padlock and how to get them.
- Ticked: each ship remembers the ability and skin you last chose for it.
- Ticked: your record with each ship.
- Not ticked: a small quick picker; a link to a full page per ship; two ships side by side; a "take it out vs AI" button.

### Friends

- Ticked: the invite link puts a friend straight into your party, on whatever page they landed.
- Ticked: the party leader ticks queues and presses Play once for everyone.
- Ticked: the party shows which ship each friend has chosen.
- Ticked: the party can start a private match (party plus invited others or AI).

### You

- Eric: a generated, editable guest name is liked.
- Ticked: a guest renames in place, with no dialog.
- Ticked: with an account, a link to your own public page.
- Not ticked: a panel listing what an account adds; your overall record.

### First visit

- Eric: nothing interrupts the player before the first match when they open the site.
- Eric: the site may not need to do anything special for a first-timer. Maybe a toast or small popup. Undecided.
- Eric: the current How to Play is already the one long quick guide, which is smart, and may be where a first-timer ends up.
- Eric: ship select as the default page was "potentially on the right track" before the pinned-ship idea took over.
- Not liked: landing first-timers on the guide by rule, pre-ticking Vs AI, ending the guide at the ships, showing controls while waiting.

### Pages to wander

- Ticked: what changed lately (patch notes and news, with changes since you last played first).
- Ticked: matches happening now (ships left, how far the storm has closed).
- Ticked: who is on top (a leaderboard per ranked queue, player pages behind the names), once ranked exists.
- Ticked: the quick guide stays, with deeper pages behind it, one per topic.
- Ticked: any game term on the site shows a short plain meaning when you point at it.
- Not ticked: a separate page for each ship; the tutorial as an entry in the Play panel; a controls sheet one click away.

### The page at the site's address

- Ticked: what the game is, in short text and pictures, leading into the quick guide.
- Ticked: what changed lately.
- Not ticked: the live matches board leading the page; reopening where you left off as the front page.

### When few players are online

- Ticked: a queue short of players starts anyway, with AI ships making up the numbers.
- Not ticked: matches at set times; a weekly night; "tell me when it fills".

### Ads and the no-ads option

- Ticked: one fixed ad spot on reading pages, showing the site's own notice when there is no ad.
- Ticked: ads only between matches, none on site pages.
- Ticked: a supporter mark by the name of players who bought no-ads.
- Not ticked: a "remove ads" link on every ad.

## Contradictions left in on purpose

- One fixed ad spot on reading pages, against ads only between matches.
- Nothing special for a first-timer, against a toast or popup, against "nothing interrupts before the first match".
- Where lobbies live: not in the Play panel, yet the party can start a private match.
- When the ship is committed: the ship is always in view before queueing; a last-second switch at match found drew no spark.

## Connections the coach noticed (observations, not decisions)

- The pile describes a site with no play page. Play, ship, party and queue status form one layer that sits over every page, and the pages underneath are for reading.
- That dissolves the earlier "is the first screen the play screen or an explanation?" question. The front page can be text about the game, which is what the reviewer needs, without adding a click before play.
- Queueing while browsing means the wait happens on reading pages. Google forbids ads on a dedicated queue screen. Whether an ad may sit on a reading page while a queue bar is showing needs checking against the policy before anyone relies on it.
- The big ship modal took the place of ship pages. A modal has no address of its own, so its text gives the reviewer nothing to read. If ships are to count as content, they need pages too, or the modal's content needs to exist at an address.
- AI filling short queues, live numbers per queue and ticking several queues at once all attack the same problem: a small player base.

## What the pile needs that does not exist yet

For the forge to weigh against the three-service plan:

- A party that persists from page to page and queues together.
- Several queues ticked at once, first match wins.
- Queue state that survives moving between site pages.
- Stored match results, for match pages, per-ship records and player pages.
- A live feed of matches in progress.
- Ability and skin choice remembered per ship.

## Reference material

- Game website shapes, 56 screenshots from about 80 sites: https://claude.ai/artifact/KJaChTwiYZayJZFPzVP84H
- Two first-screen arrangements and two ship-pick timings, with evidence: https://claude.ai/artifact/ETHdrLsTpWyLonKGpC12ZV
- 77 site ideas, background only: https://claude.ai/artifact/8nw2t8r6XQw2qDLrfA567N
- AdSense, news and server research of 2026-11-30: https://claude.ai/artifact/SV31HRN3GNNGZsL89DtDqz
