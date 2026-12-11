// THE PRIVACY POLICY, AS DATA.
//
// A SHORT STANDARD-FORM POLICY, APPROVED VERBATIM BY ERIC 2026-12-10 (epic-13
// amendment 22 (f) / 23). The wording below is his; an edit here is a change to
// an approved legal text and needs his say-so. It names no pages (no "game page",
// no "home screen"), so it stays true when pages move. Every claim is still a
// claim about what the shipped code does: if a behaviour moves, this file moves
// with it in the SAME change, because a policy that has drifted from the code is
// a published false statement.
//
// THE POLICY SPEAKS AS HULLCRACKER.IO (ERIC RULING 2026-08-19): no sentence says
// "we", "us" or "our", and the operator's personal identity is deliberately
// absent. A later agent must not "restore" a named operator or a first-person
// voice. POLICY_CONTACT is the route for every request.
//
// Google's AdSense disclosure sentence in ADVERTISING ("Third-party vendors,
// including Google, use cookies to serve ads ...") is a Google requirement, not
// a style choice; do not drop it.
//
// REGISTER: plain English prose. Headings are sentence case. The renderer
// (`pageMarkup.ts`) emits plain text only, so bold lead-ins are plain text.

/** One section of the policy: a heading, prose, and optional bullets. */
export interface PolicySection {
  heading: string;
  paragraphs?: readonly string[];
  bullets?: readonly string[];
  /** Prose that must read AFTER the bullets. */
  trailing?: readonly string[];
}

export const POLICY_TITLE = 'PRIVACY POLICY';

/** The route for every request; it must receive mail. */
export const POLICY_CONTACT = 'contact@hullcracker.io';

/** The AdSense disclosure Google requires (a legal requirement; tests assert it). */
export const POLICY_ADSENSE_DISCLOSURE =
  'Third-party vendors, including Google, use cookies to serve ads based on your prior visits '
  + 'to this website or other websites.';

/** Stamped, not computed: the date the CONTENTS were last changed. */
export const POLICY_UPDATED = 'Last updated 10 December 2026';

export const POLICY_SECTIONS: readonly PolicySection[] = [
  {
    heading: 'Who runs this site',
    paragraphs: [
      'Hullcracker.io runs this site and the game on it. Questions or requests about this policy: '
      + POLICY_CONTACT + '.',
    ],
  },
  {
    heading: 'What is collected',
    paragraphs: ['There is no sign-up, no player account and no player database.'],
    bullets: [
      'In your browser. Your callsign, ship and settings are saved in your browser so they are '
      + 'there next time. They stay on your device and are never sent to Hullcracker.io as a profile.',
      'Your callsign is public. Other players in your match see it. Don’t use your real name or '
      + 'an email address.',
      'Players online. To show how many players are online, your browser sends a random value that '
      + 'identifies the tab. It is kept in memory only, expires about 30 seconds after the last '
      + 'request, and is not linked to your callsign.',
      'Server logs. Hullcracker.io’s servers keep ordinary operational logs with no callsigns and '
      + 'no IP addresses. The hosting provider, Render, keeps its own connection logs under its own '
      + 'privacy policy.',
    ],
  },
  {
    heading: 'Cookies',
    paragraphs: [
      'Hullcracker.io sets no cookies of its own. Google Analytics and Google AdSense may set '
      + 'theirs, as described below.',
    ],
  },
  {
    heading: 'Analytics',
    paragraphs: [
      'Google Analytics counts visits to the site and how the game is used. It never receives your '
      + 'callsign. In the European Economic Area, the United Kingdom and Switzerland, analytics '
      + 'cookies wait until you answer Google’s consent dialog; elsewhere analytics is on unless '
      + 'you turn it off with the Analytics setting in the game’s settings. Your choice is '
      + 'remembered in your browser. Analytics data is kept for up to 14 months.',
    ],
  },
  {
    heading: 'Advertising',
    paragraphs: [
      'Ads are shown through Google AdSense: a full-screen ad when you return to port after a '
      + 'match, and a boxed ad beside the score screen after you are sunk. Never while you are playing.',
      POLICY_ADSENSE_DISCLOSURE + ' Google’s use of advertising cookies enables it and its partners to serve ads to you '
      + 'based on your visit to this site and/or other sites on the Internet.',
      'You can opt out of personalised advertising at https://www.google.com/settings/ads, or opt '
      + 'out of a third-party vendor’s use of cookies for personalised advertising at '
      + 'https://www.aboutads.info/choices. Opting out makes ads non-personalised; it does not '
      + 'remove them. How Google uses data in advertising: https://policies.google.com/technologies/ads.',
      'Google’s ad script loads with every page, because it also shows Google’s consent dialog, so '
      + 'Google receives your IP address on each visit whether or not an ad is shown. In the EEA, '
      + 'UK and Switzerland nothing is stored for advertising until you answer that dialog.',
    ],
  },
  {
    heading: 'Fonts',
    paragraphs: [
      'The site loads its typefaces from Google Fonts, so Google receives your IP address when a '
      + 'page loads.',
    ],
  },
  {
    heading: 'Your choices',
    bullets: [
      'The Global Privacy Control signal is honored: a browser that sends it is treated as '
      + 'declining analytics and advertising consent.',
      'Clearing site data for hullcracker.io removes everything saved in your browser and '
      + 'Google’s cookies for this site.',
      'Depending on where you live, you may have rights to access, correct or delete personal '
      + 'data. With no accounts there is usually nothing to retrieve, but write to '
      + POLICY_CONTACT + ' about anything.',
    ],
  },
  {
    heading: 'Children',
    paragraphs: [
      'The game has no age gate and is not directed at children. If you believe a child has '
      + 'provided personal information, write to ' + POLICY_CONTACT + '.',
    ],
  },
  {
    heading: 'Changes',
    paragraphs: ['When what is collected changes, this page changes and its date moves.'],
  },
  {
    heading: 'Contact',
    paragraphs: [POLICY_CONTACT],
  },
];
