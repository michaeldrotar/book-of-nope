import { UPDATES, updateAddress } from './updates.js';
import firstPages from './zones/first-pages.json' with { type: 'json' };

// The starter levels' map, one zone after another. Each zone places its levels and paths on a page of scenery.
export const ZONES = [firstPages];

// What each address opens. The build writes a file and a sitemap entry for every one.
export const PAGES = {
  '/': 'home',
  '/play': 'play',
  ...Object.fromEntries(ZONES.flatMap(({ levels }) => levels.map(({ id }) => [`/play/${id}`, 'level']))),
  '/editor': 'editor',
  '/levels': 'levels',
  '/lists': 'lists',
  '/me': 'me',
  '/privacy': 'privacy',
  '/whats-new': 'whats-new',
  ...Object.fromEntries(UPDATES.map(update => [updateAddress(update), 'update'])),
  '/admin': 'admin',
  '/admin/reference': 'reference',
};
// The parts of the site that every page links to.
const LINKS = [['/play', 'Play'], ['/levels', 'Levels'], ['/lists', 'Lists'], ['/replays', 'Replays'], ['/editor', 'Create']];
// The same header for every page. On a narrow screen, the links open from the menu button. The build puts this in each page, and `site.js` brings it to life.
export const HEADER = `<header class="site-header">
    <a class="brand" href="/"><img src="/assets/icon.svg" width="30" height="30" alt=""><span>Book of Nope<i>.</i></span></a>
    <nav id="site-nav" class="site-nav" popover aria-label="Site">${LINKS.map(([path, name]) => `<a href="${path}">${name}</a>`).join('')}</nav>
    <button id="site-menu" class="site-menu" type="button" popovertarget="site-nav" aria-label="Menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
  </header>`;
export const FOOTER = `<footer class="site-footer"><span>Book of Nope</span><a href="/whats-new">What’s new</a><a href="/privacy">Privacy</a><a href="https://www.stayputgames.com/terms">Terms</a><a href="https://github.com/michaeldrotar/book-of-nope">Source on GitHub</a><a href="/THIRD_PARTY_NOTICES.txt">Third-party licenses</a></footer>`;
// Which of those links an address belongs to, such as `/levels` for `/levels/7WHD2XQ-stairs`.
export const sectionOf = ({ pathname }) => LINKS.find(([path]) => pathname === path || pathname.startsWith(`${path}/`))?.[0];
// The map of the main game that an address such as `/play/baby-steps` opens.
export const starterAt = ({ pathname }) => pathname.match(/^\/play\/([a-z0-9-]+)$/)?.[1];
// The last part of a published map's address. `/levels/7WHD2XQ-stairs` plays the map, and `/editor/7WHD2XQ-stairs` shows it in the editor.
// `addresses.js` reads the key in it. Older links hold the page's own ID instead, such as `/levels/abcdefgh12`.
export const mapAt = ({ pathname }) => pathname.match(/^\/(?:levels|maps|editor)\/([^/]+)$/)?.[1];
// The same part of the first link in some pasted text, or undefined when it isn't to a map. The link may lack its `https://`.
export function linkedMap(text) {
  const [link] = text.match(/https?:\/\/\S+/) ?? [`https://${text.trim()}`];
  try { return mapAt(new URL(link)); }
  catch { /* It isn't a link. */ }
}
export const inEditor = ({ pathname }) => /^\/editor(\/|$)/.test(pathname);
// The last part of a player's address, such as `/players/7WHD2XQ-ada`. Older links hold only the name, such as `/players/Ada%20L`.
export function playerAt({ pathname }) {
  const name = pathname.match(/^\/players\/([^/]+)$/)?.[1];
  try { return name && decodeURIComponent(name); }
  catch { return name; /* A broken link still opens the page, which says that nobody has that name. */ }
}

// What names a list in its address, such as `/lists/7WHD2XQ-spooky-maps`. A map that is played as part of one has it in the query.
export const listAt = ({ pathname }) => pathname.match(/^\/lists\/([^/]+)$/)?.[1];
export const listAround = ({ search }) => new URLSearchParams(search).get('list');

// Published levels used to be at `/maps`. Links such as `/?play=1` and `/?example=1` name their page in the query, and `#replay=…` holds a replay. This gives the page's own address.
export function pageAddress(href) {
  const url = new URL(href), { searchParams, hash } = url;
  if (url.pathname === '/lists' && searchParams.has('mine')) return new URL('/me?view=lists', url);
  if (hash.startsWith('#replay=')) return new URL(`/replays#${hash.slice('#replay='.length)}`, url);
  url.pathname = url.pathname.replace(/^\/maps(?=\/|$)/, '/levels');
  if (url.pathname !== '/') return url;
  if (searchParams.get('play') === '1') {
    searchParams.delete('play');
    url.pathname = '/play';
  } else if (searchParams.get('example') === '1') url.pathname = '/editor';
  return url;
}

// `/replays#<data>` carries a whole replay, and `/replays/<id>` names one that is kept online.
const isReplay = ({ pathname }) => /^\/replays(\/[^/]+)?$/.test(pathname);
export const pageAt = url => PAGES[url.pathname] ?? (starterAt(url) ? 'level' : mapAt(url) ? 'map' : playerAt(url) ? 'player' : listAt(url) ? 'list' : isReplay(url) ? 'replay' : PAGES['/']);
