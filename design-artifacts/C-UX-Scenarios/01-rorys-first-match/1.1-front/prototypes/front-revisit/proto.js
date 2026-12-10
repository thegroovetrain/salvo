// Front revisit mocks (2026-12-10): builds one mock page from window.OPT =
// { bar: 'today'|'dock'|'stack'|'menu'|'rail', front: 'a'|'title'|'left'|'side',
//   page: 'front'|'plain', items: 3|6, open: bool }.
// Words: the taglines are the game's own pool (client/src/ui/taglines.ts); the
// game section is Eric's How to Play sentences (client/src/how-to-play/copy.ts);
// the updates are CHANGELOG.md's three newest entries. The section labels and
// the extra menu items (Lobbies, Leaderboard, Store: space test only) are drafts.
(() => {
  const O = Object.assign({ bar: 'today', front: 'a', page: 'front', items: 3, open: 0 }, window.OPT);

  const TAGLINES = ['SEAS THE DAY', 'WATER YOU WAITING FOR?', 'HULL OF A GOOD TIME', 'OH BUOY, HERE WE GO', 'PIER PRESSURE',
    'SHIP HAPPENS', 'NAUTI BY NATURE', "FOR FLOAT'S SAKE", 'RUDDER NONSENSE', 'KEEL WELL SOON', 'SINK OR SWIM. MOSTLY SINK.',
    'ALL HANDS ON DECK. BRIEFLY.', 'ABANDON SHIP RESPONSIBLY', 'YOUR HULL, THEIR PROBLEM', 'WE HAVE A SINKING FEELING',
    'BUOYANCY IS TEMPORARY', 'NO SHIP LASTS FOREVER', 'THE SEA ALWAYS COLLECTS', 'SOMEONE HAS TO SINK FIRST',
    'DAMAGE CONTROL IS A MINDSET'];
  const GAME = ['Many ships, one ocean, one winner. Last hull floating wins.',
    'A nasty storm is closing in. Stay inside the ring or it will drown you.',
    'Islands block sight, radar, and ships. Gunfire clears low ground but not high ground, and special shells arc over everything.'];
  const HOWTO = [...GAME.slice(0, 2),
    'If you run out of HP, you sink. You have 5 seconds to try and snag a revenge kill before you go down with the ship.',
    "You slowly regenerate HP as long as you haven't taken damage in the last 15 seconds.",
    'Shoot a spotted mine with your secondaries to destroy it.', GAME[2], 'Your shells never hurt your own ship.'];
  const UPDATES = [
    ['Nov 12', '0.19.20', 'Shells scatter.', 'Every main-gun and secondary shell now lands at its own spot inside a small oval around your aim point.'],
    ['Nov 12', '0.19.19', 'The engine sound is calmer.', 'A deep rumble with a slow propeller throb: no whine, no hiss, and much quieter.'],
    ['Nov 11', '0.19.18', 'Engine sound for your ship.', 'A steam turbine that follows your throttle, your speed and the Shift boost.']];
  const MENU = ['Home', 'Guide', 'News', 'Lobbies', 'Leaderboard', 'Store'].slice(0, O.items);
  const TOPICS = ['How to play', 'Controls', 'Ships', 'Guns', 'Upgrades', 'Weapons', 'Repair and smoke', 'Ship upgrades', 'Supply drops and airdrops', 'Sight and radar'];
  const SHIPS = ['Yamato', 'Bismarck', 'HMS Warspite', 'USS Iowa'];
  const FOOT = ['About', 'Contact', 'Privacy', 'Terms'];

  const HULL = '<svg class="hull" viewBox="-63.99 -9.92 127.98 19.84" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><polygon points="44.98,-0.14 38.38,-2.92 32.07,-4.27 27.44,-4.42 19.72,-5.77 11.02,-6.63 5.69,-6.63 5.26,-7.05 1.2,-6.63 0.63,-7.2 -0.35,-7.27 -11.72,-7.2 -14.94,-6.63 -17.47,-6.91 -32.2,-5.34 -39.79,-3.06 -44.28,-1.14 -44.98,-0.21 -44.98,0.21 -44.28,1.14 -39.79,3.06 -32.2,5.34 -17.47,6.91 -14.94,6.63 -11.72,7.2 -0.35,7.27 0.63,7.2 1.2,6.63 5.26,7.05 5.69,6.63 11.02,6.63 19.72,5.77 27.44,4.42 32.07,4.27 38.38,2.92 44.98,0.14" fill="currentColor"></polygon><g class="turrets"><circle cx="24.29" cy="0" r="2.47"></circle><circle cx="17.09" cy="0" r="2.47"></circle><circle cx="-21.14" cy="0" r="2.47"></circle><circle cx="-28.34" cy="0" r="2.47"></circle></g></svg>';
  const I = {
    server: '<svg viewBox="0 0 22 22" fill="currentColor" aria-hidden="true"><path d="M3 3h16a1.5 1.5 0 0 1 1.5 1.5v4A1.5 1.5 0 0 1 19 10H3a1.5 1.5 0 0 1-1.5-1.5v-4A1.5 1.5 0 0 1 3 3zm12.2 2.4a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm-3.4 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zM3 12h16a1.5 1.5 0 0 1 1.5 1.5v4A1.5 1.5 0 0 1 19 19H3a1.5 1.5 0 0 1-1.5-1.5v-4A1.5 1.5 0 0 1 3 12zm12.2 2.4a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm-3.4 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2z" fill-rule="evenodd"/></svg>',
    user: '<svg viewBox="0 0 22 22" fill="currentColor" aria-hidden="true"><circle cx="11" cy="6.5" r="4.5"/><path d="M2.5 20.5c0-4.4 3.6-7 8.5-7s8.5 2.6 8.5 7z"/></svg>',
    gear: '<svg viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="8.2" fill="none" stroke="currentColor" stroke-width="3.6" stroke-dasharray="3.22 3.22"/><circle cx="11" cy="11" r="5" fill="none" stroke="currentColor" stroke-width="3.4"/></svg>',
    chev: '<svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 5l4.5 4.5L11.5 5" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>',
    right: '<svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true"><path d="M5 2.5L9.5 7 5 11.5" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>',
    bars: '<svg viewBox="0 0 22 22" aria-hidden="true"><path d="M2 5h18M2 11h18M2 17h18" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/></svg>',
  };

  const lit = O.page === 'front' ? 'Home' : 'Guide';
  const cur = (n) => (n === lit ? ' aria-current="page"' : '');
  const wordmark = '<a class="wordmark" href="#">HULLCRACKER<span class="wordmark-tld">.io</span></a>';
  const menu = (chev) => `<nav aria-label="Main" class="menu"><ul class="menu-list">${MENU.map((n) =>
    `<li><a class="menu-item" href="#"${cur(n)}>${n}</a>${n === 'Guide' ? `<span class="chev">${chev}</span>` : ''}</li>`).join('')}</ul></nav>`;
  const setup = `<a class="setup" href="#"><span class="setup-hull">${HULL}</span><span class="setup-text"><span class="setup-callsign">ADMIRALNELSON1</span><span class="setup-ship">HMS Warspite</span></span></a>`;
  const play = '<a class="play" href="#">PLAY</a>';
  const icons = `<button type="button" class="icon-slot icon-server" aria-label="Server status">${I.server}</button><span class="bar-sep"></span>` +
    `<button type="button" class="icon-slot icon-account" aria-label="Sign in">${I.user}</button>` +
    `<button type="button" class="icon-slot icon-settings" aria-label="Settings">${I.gear}</button>`;
  const footList = `<ul class="footer-list">${FOOT.map((n) => `<li><a class="footer-item" href="#">${n}</a></li>`).join('')}</ul>`;
  const footer = `<footer class="site-footer"><nav aria-label="Site">${footList}</nav></footer>`;

  const BARS = {
    today: () => `<header class="site-bar">${wordmark}${menu(I.chev)}<div class="bar-right">${setup}${play}${icons}</div></header>`,
    dock: () => `<header class="site-bar">${wordmark}${menu(I.chev)}<div class="bar-right">${icons}</div></header>`,
    stack: () => `<header class="site-bar"><div class="bar-left">${wordmark}${menu(I.chev)}</div><div class="bar-right">${setup}${play}${icons}</div></header>`,
    menu: () => {
      const row = (n, more, on) => `<a class="pop-item" href="#"${cur(n)}${on ? ' data-on' : ''}>${n}${more ? I.right : ''}</a>`;
      const top = `<nav aria-label="Main" class="pop-panel">${MENU.map((n) => row(n, n === 'Guide', O.open > 1 && n === 'Guide')).join('')}</nav>`;
      const topics = O.open > 1 ? `<div class="pop-panel" style="margin-top:40px">${TOPICS.map((n) => row(n, n === 'Ships', n === 'Ships')).join('')}</div>` +
        `<div class="pop-panel" style="margin-top:120px">${SHIPS.map((n) => row(n)).join('')}</div>` : '';
      return `<header class="site-bar"><div class="bar-left"><div class="menu-wrap" data-open="${O.open > 0}">` +
        `<button type="button" class="icon-slot icon-menu" aria-label="Menu" aria-expanded="${O.open > 0}">${I.bars}</button>` +
        `<div class="menu-anchor"><div class="menu-cascade">${top}${topics}</div></div></div>${wordmark}</div>` +
        `<div class="bar-right">${setup}${play}${icons}</div></header>`;
    },
    rail: () => `<aside class="rail">${wordmark}${menu(I.right)}${footList}</aside><header class="site-bar"><div class="bar-right">${setup}${play}${icons}</div></header>`,
  };
  const tail = { dock: `<div class="dock">${footList}${setup}${play}</div>`, rail: '' }[O.bar] ?? footer;

  const tagline = `<p class="tagline">${TAGLINES[Math.floor(Math.random() * TAGLINES.length)]}</p>`;
  const live = '<p class="live"><span class="live-n">412</span> online</p>';
  const updates = `<ul class="updates">${UPDATES.map(([d, v, t, b]) =>
    `<li><a href="#"><span class="up-meta">${d} · <b>${v}</b></span><span class="up-title">${t}</span><span class="up-body">${b}</span></a></li>`).join('')}</ul><a class="all-news" href="#">All news</a>`;
  const game = (h) => `<section class="game"><p class="sec-h">The game</p><${h}>Naval battle royale in your browser.</${h}>${GAME.map((p) => `<p>${p}</p>`).join('')}</section>`;
  const news = `<section><p class="sec-h">Latest updates</p>${updates}</section>`;

  const FRONTS = {
    a: () => `<div class="front"><section class="hero"><h1 class="h-hero">Naval battle royale in your browser.</h1><p class="lead">Last hull floating wins.</p>${live}</section></div>`,
    title: () => `<div class="screen1"><h1 class="mark-center">HULLCRACKER<span>.IO</span></h1>${tagline}${live}</div><div class="below">${game('h2')}${news}</div>`,
    left: () => `<div class="screen1"><h1 class="mark-left">HULLCRACKER<span>.io</span></h1>${tagline}${live}</div><div class="below">${game('h2')}${news}</div>`,
    side: () => `<div class="screen1"><div class="title-block"><h1 class="mark-left">HULLCRACKER<span>.io</span></h1>${tagline}${live}</div>` +
      `<aside class="panel"><p class="sec-h">Latest updates</p>${updates}</aside></div><div class="below">${game('h2')}</div>`,
  };
  const plain = () => `<div class="plain"><article class="plain-text"><h1 class="h-page">How to Play</h1>${HOWTO.map((p) => `<p>${p}</p>`).join('')}` +
    `${HOWTO.map((p) => `<p>${p}</p>`).join('')}</article><aside class="ad-gutter" aria-label="Advertisement"></aside></div>`;

  const b = document.body;
  b.dataset.bar = O.bar;
  b.dataset.page = O.page;
  if (O.page === 'front') {
    b.dataset.front = O.front;
    if (O.front !== 'a') b.dataset.scroll = '';
  }
  b.insertAdjacentHTML('afterbegin', `${BARS[O.bar]()}<main>${O.page === 'front' ? FRONTS[O.front]() : plain()}</main>${tail}`);
  const onScroll = () => { if (window.scrollY > 24) b.dataset.scrolled = ''; else delete b.dataset.scrolled; };
  if ('scroll' in b.dataset) { window.addEventListener('scroll', onScroll, { passive: true }); onScroll(); }
  for (const a of document.querySelectorAll('a[href="#"]')) a.addEventListener('click', (e) => e.preventDefault());
  const btn = document.querySelector('.icon-menu');
  if (btn) btn.addEventListener('click', () => { const w = btn.parentElement; w.dataset.open = String(w.dataset.open !== 'true'); });
})();
