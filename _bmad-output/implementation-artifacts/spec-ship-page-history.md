---
title: 'Ship pages: history text and a historical picture of each ship'
type: 'feature'
created: '2026-12-22'
status: 'done'
baseline_revision: 'a9d637be'
final_revision: '957fd0a2'
review_loop_iteration: 0
context: []
warnings: []
---

<intent-contract>

## Intent

**Problem:** The four ship pages (`/guide/ships/<slug>/`) hold only the stat block and a placeholder line, and their meta description is that placeholder.

**Approach:** Add Eric's two history paragraphs and meta description to each page, with one historical photo of the ship in action.

## Boundaries & Constraints

**Always:** Eric's paragraphs and descriptions go in word for word (see the text below); the one change is "honours" → "honors" (his American-spelling rule). Each photo has a documented source and needs no on-page credit; the source goes in an HTML comment, which is not published.

**Block If:** A picture with a sound public-domain basis cannot be found for a ship.

**Never:** Write the in-game paragraph (Eric's; the placeholder line stays where it is). No visible caption, credit line or "where the facts came from" section on the page. No code, style or test changes. No dash or wording "improvements".

</intent-contract>

## Code Map

- `client/content/guide/ships/{yamato,bismarck,hms-warspite,uss-iowa}.md` -- the four pages. Front matter key `description` is already allowed (`client/src/content/manifest.ts`) and overrides the first-sentence default (`content/pages.ts`).
- `client/public/site/guide/ships/*.webp` -- the four pictures, already made (760 px wide, the text's own measure; Iowa is a portrait, 600 px wide, so the whole ship fits a window).
- `client/content/guide/how-to-play.md` -- the existing picture form: `![alt](/site/guide/x.webp)`.

## Tasks & Acceptance

**Execution:**
- [x] the four `.md` files -- add `description:` to the front matter; after the placeholder line add `## History`, a source comment, the picture, then the two paragraphs -- `##` gives the section its row in the side menu, as on every guide page

**Acceptance Criteria:**
- Given a client build, when each ship page is served, then its meta description, picture and both paragraphs are in the HTML, and the source comment is not.
- Given 1366×768 and 1920×1080, when a page is opened, then the picture is no wider than the text and is not cut off.

## Spec Change Log

### 2026-12-22 — Eric's page order (after the first build)

Eric: title, then image (*"Keep these the same size"*), then History, then the in-game paragraph. This replaces the order in the task list and the picture sizes in the Code Map and Auto Run Result: pictures are all 760×570 crops, and the stat block moved below History, with the in-game paragraph. Checked in a browser at 1366×768 and 1920×1080: same order, same picture box and same text position on all four pages. Then he removed the "History" header from all four ("Completely unnecessary"), so the pages have no side-menu row of their own. Then the four in-game paragraphs replaced the placeholder lines, each approved by him in chat (this overrides the intent contract's "Never"). Last, his answers on the review's wording notes: the Warspite sentence stays; "Fully loaded," takes its comma; Yamato's hits read "at least eleven torpedo hits and six bomb hits" ("Whatever is accurate. Verify."): the figure in the Naval History and Heritage Command's H-Gram 044 (read as a search excerpt; the page would not load) and Wikipedia (Garzke & Dulin; Whitley). Other counts run from 7 to 16 torpedoes.

### 2026-12-22 — No Ships page; the side menu is an accordion (same PR, Eric's next ask)

`/guide/ships/` is removed and the guide's side menu headers open and close (epic-13 amendment 72). This is a code change, which the intent contract's "Never" ruled out for the history text alone. Checked in Chromium (1366×768, 1920×1080) and Firefox: arrows, the Ships label, a section link from another page, the keyboard, and the top menu's ships.

## Review Triage Log

### 2026-12-22 — Review pass
- intent_gap: 0
- bad_spec: 0
- patch: 0
- defer: 0
- reject: 11: (high 0, medium 0, low 11)
- addressed_findings:
  - none

Eric's wording is his, so these were told to him rather than changed: the Warspite sentence "In 1947, under tow to the scrapyard, a storm drove her aground" says the storm was under tow; "Fully loaded she displaced" wants a comma; Yamato's hits are "nine torpedoes and ten bombs" here but at least 11 torpedoes and 6 bombs on Wikipedia. Iowa's description is 156 characters against a soft 155.

## Design Notes

Pictures (all from Wikimedia Commons copies, checked 2026-12-22):

| Ship | Shows | Source |
|---|---|---|
| Yamato | under carrier air attack, 7 April 1945 | U.S. Navy photo L42-09.06.05 (US Navy work) |
| Bismarck | firing on HMS Prince of Wales, 24 May 1941, from Prinz Eugen | U.S. Naval History and Heritage Command NH 69730 (copied from the report of Prinz Eugen's officers) |
| HMS Warspite | shelling German batteries off Normandy, 6 June 1944 | Imperial War Museums A 23916, Royal Navy photographer Lt M. H. A. McNeill (Crown copyright expired) |
| USS Iowa | broadside, 15 August 1984 | U.S. Navy photo by PH1 Jeff Hilton (US Navy work) |

The archive's other Bismarck battle frames (Bundesarchiv, Lagemann) are CC BY-SA and would need a credit line; they were not used.

### Text, word for word

**yamato** description: The history of Yamato, the World War II battleship with the largest guns ever put to sea, and her stats in Hullcracker, a free naval battle royale.

The Japanese battleship Yamato was built in secret at Kure and commissioned on 16 December 1941, nine days after the attack on Pearl Harbor. Fully loaded, she displaced about 72,000 tons, and her nine 18.1-inch guns were the largest ever mounted on a warship. She served as Admiral Yamamoto's flagship during the Battle of Midway, but her battle group was too far from the fighting to take part.

She fought enemy ships with her main guns only once, off Samar in October 1944. In April 1945 she was sent toward Okinawa on a one-way mission, with orders to beach herself and fight on as a gun battery. American carrier aircraft caught her on 7 April. After at least eleven torpedo hits and six bomb hits she rolled over and a magazine exploded. About 3,000 of her 3,332 crew died. Her wreck was found in 1985, in two main pieces, under 340 meters of water.

**bismarck** description: The history of Bismarck, the German battleship that sank HMS Hood and was hunted down in 1941, and her stats in Hullcracker, a free naval battle royale.

The German battleship Bismarck was built by Blohm & Voss in Hamburg and commissioned on 24 August 1940. She carried eight 15-inch guns in four twin turrets, named Anton, Bruno, Caesar and Dora, and could make 30 knots. She went on only one combat mission. In May 1941 she sailed with the heavy cruiser Prinz Eugen to raid Allied shipping in the Atlantic.

On 24 May, in the Denmark Strait, a shell from Bismarck hit the British battlecruiser HMS Hood, which exploded and sank within minutes. Only three of Hood's crew survived. The Royal Navy hunted Bismarck for the next three days. A torpedo from a Swordfish biplane, launched from HMS Ark Royal, wrecked her steering, and on 27 May the battleships Rodney and King George V silenced her guns. Her crew set scuttling charges, and torpedoes from the cruiser Dorsetshire struck her before she went down. Fewer than 120 of her more than 2,000 crew survived. An expedition led by Robert Ballard found the wreck in 1989, nearly 4,800 meters down.

**hms-warspite** description: The history of HMS Warspite, the British battleship that fought at Jutland, Narvik and D-Day, and her stats in Hullcracker, a free naval battle royale.

HMS Warspite was a Queen Elizabeth-class battleship, built at Devonport and commissioned in March 1915 with eight 15-inch guns. At the Battle of Jutland in 1916 her steering jammed under heavy German fire, and she turned two full circles before her crew got her back under control. She was hit 15 times and made it home.

She was 24 years old when World War II began, and she fought through most of it. In April 1940 she led destroyers into the fjord at Narvik, where eight German destroyers were sunk. Off Calabria that summer she hit the Italian battleship Giulio Cesare from about 26,000 yards, one of the longest hits ever scored by one moving ship on another. She fought at Matapan, survived bombing off Crete and a guided-bomb attack at Salerno, and opened fire on the Normandy coast at 5 AM on D-Day. Admiral Cunningham called her "the old lady", and she earned 15 battle honors. In 1947, under tow to the scrapyard, a storm drove her aground in Cornwall, and she was broken up on the beach there.

**uss-iowa** description: The history of USS Iowa, the American battleship that served in World War II, Korea and the 1980s, and her stats in Hullcracker, a free naval battle royale.

USS Iowa was the lead ship of her class, built at the New York Navy Yard and commissioned on 22 February 1943. She carried nine 16-inch guns and could make 33 knots. In November 1943 she took President Roosevelt across the Atlantic on his way to the Cairo and Tehran conferences. On the way, the destroyer USS William D. Porter accidentally fired a torpedo at her during a drill. Iowa turned hard, and it exploded astern.

She spent the rest of the war in the Pacific and was in Tokyo Bay for the Japanese surrender. She came back into service for the Korean War, and again in 1984 with Tomahawk and Harpoon missiles added to her guns. In April 1989 an explosion in her Number Two turret killed 47 of her crew. She was decommissioned for the last time in 1990, and since July 2012 she has been a museum ship at the Port of Los Angeles.

## Verification

**Commands:**
- `npm run check:changed` -- expected: passes
- client build + the four served pages read back and looked at in a browser at both window sizes

## Auto Run Result

- **Built:** the four ship pages (`description`, `## History`, picture, two paragraphs) and four pictures in `client/public/site/guide/ships/`. No code changed.
- **Reviews:** two Fable passes (one with a web fact check) and Codex: no confirmed factual error, no rendering defect, pictures match their sources.
- **Verified:** lint, client type-check and client tests pass; the site build's four pages carry the description, picture and text and not the source comments; in a browser at 1366×768 and 1920×1080 every picture is within the 760 px text width with no sideways scroll.
- **Residual:** pictures push the text down as they load, as on How to Play.
