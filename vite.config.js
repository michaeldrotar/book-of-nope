import { studio } from 'stay-put-games/local';
import { offline } from 'stubworks/offline';
import { defineConfig } from 'vite';
import { NOW as siteUrl } from './src/first-visit.js';
import { FOOTER, HEADER, PAGES, pageAddress, pageAt, starterAt } from './src/routes.js';
import { starterLevel } from './src/starters.js';
import { updateAt } from './src/updates.js';

// session.js loads the script that goes with it.
const HEADER_STYLE = '<link rel="stylesheet" href="https://www.stayputgames.com/header/header.css">';
// What pages have in common. A page says `%BASICS%` where the basics go.
const PARTS = {
  BASICS: `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#f3ebdc">
  <link rel="icon" type="image/svg+xml" href="/assets/icon.svg">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">`,
  // What a link to the page shows besides the page's own title and description.
  PREVIEW: `<meta property="og:type" content="website">
  <meta property="og:site_name" content="Book of Nope">
  <meta property="og:image" content="${siteUrl}/og-image.png">
  <meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="A blob of ink jumps over an angry saw on a page of construction paper, with spikes ahead and a door behind them, under the name Book of Nope.">
  <meta name="twitter:card" content="summary_large_image">`,
  // The game and the map bring their own styles.
  PAGE_STYLE: `<link rel="preload" as="font" type="font/woff2" href="/node_modules/@fontsource/caveat/files/caveat-latin-700-normal.woff2" crossorigin>
  <link rel="stylesheet" href="/src/home.css">
  ${HEADER_STYLE}`,
  HEADER_STYLE,
  // The strip that every Stay Put Games site shares, with signing in and the account menu, and the game's own header.
  HEADER: `<stay-put-header role="navigation" aria-label="Stay Put Games"><a href="https://www.stayputgames.com/">Stay Put Games</a></stay-put-header>
  ${HEADER}`,
  FOOTER,
  // Search engines and link previews need absolute URLs.
  SITE_URL: siteUrl,
};
const sharedPartsPlugin = {
  name: 'shared-parts',
  transformIndexHtml: { order: 'pre', handler: html => html.replace(/%([A-Z_]+)%/g, (_, part) => PARTS[part]) },
};

const crawlerFilesPlugin = {
  name: 'crawler-files',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'robots.txt', source: `User-agent: *\nAllow: /\nSitemap: ${siteUrl}/sitemap.xml\n` });
    this.emitFile({
      type: 'asset',
      fileName: 'sitemap.xml',
      source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.keys(PAGES).filter(path => !['/admin', '/admin/reference', '/me'].includes(path)).map(path => `<url><loc>${siteUrl}${path}</loc></url>`).join('')}</urlset>\n`,
    });
  },
};

// Gives each address its own HTML file, so search engines and link previews see that address.
// `home.html` is the homepage, `play.html` is the starter map, `levels.html` is the gallery, `player.html` is a player's page, `lists.html` and `list.html` are everyone's lists and one of them, `me.html` is the player's own page, `privacy.html` says what is counted, `whats-new.html` lists the updates of the game and shows each one, `admin.html` is for the site's owner, `reference.html` shows the owner everything the game is made of, `moved.html` brings players from the old addresses, and `index.html` is the game and the editor.
const PAGE_FILES = ['index', 'home', 'play', 'levels', 'player', 'lists', 'list', 'me', 'privacy', 'whats-new', 'admin', 'reference', 'moved'];
const pageFilesPlugin = {
  name: 'page-files',
  enforce: 'post',
  configureServer({ middlewares }) {
    middlewares.use((request, _, next) => {
      const url = new URL(request.url, siteUrl), page = pageAt(url), file = page === 'update' ? 'whats-new' : page;
      // An address that isn't a page's, such as a script's, counts as the homepage too.
      if (url.pathname === '/' || (file !== 'home' && PAGE_FILES.includes(file))) request.url = `/${file}.html${url.search}`;
      next();
    });
  },
  // Every published map opens the same file, and so do every player, list and replay, and the main game's maps that the site didn't come with. vercel.json does this on the site.
  configurePreviewServer({ middlewares }) {
    const files = { level: '/level.html', map: '/map.html', player: '/player.html', list: '/list.html', replay: '/replays.html' };
    middlewares.use((request, _, next) => {
      const url = new URL(request.url, siteUrl);
      if (!PAGES[url.pathname]) request.url = files[pageAt(url)] ?? request.url;
      next();
    });
  },
  generateBundle(_, bundle) {
    const files = {};
    for (const name of ['index', 'home', 'reference']) { files[name] = bundle[`${name}.html`].source; delete bundle[`${name}.html`]; }
    const emit = (name, source) => this.emitFile({ type: 'asset', fileName: `${name}.html`, source });
    files.update = bundle['whats-new.html'].source;
    for (const [path, page] of Object.entries(PAGES)) {
      if (page === 'update') { const { title, line } = updateAt({ pathname: path }); emit(path.slice(1), files.update.replaceAll(`${siteUrl}/whats-new`, `${siteUrl}${path}`).replace('<title>What’s new', `<title>${title}`).replace(/(<meta name="description" content=")[^"]*/, `$1${line}`)); continue; }
      // The other files already have the right names.
      if (!bundle[`${page}.html`]) emit(path.slice(1) || 'index', files[page] ?? files.index.replaceAll(`"${siteUrl}/"`, `"${siteUrl}${path}"`)
        .replaceAll('Book of Nope - a paper trick platformer', `${page === 'editor' ? 'Level editor' : starterLevel(starterAt({ pathname: path })).name} - Book of Nope`));
    }
    // A map or replay that was shared as a link is only for the people who have it.
    for (const name of ['map', 'replays', 'level']) emit(name, files.index.replace(/<link rel="canonical"[^>]*>/, '<meta name="robots" content="noindex">'));
  },
};

// Sends links that open at another address on their way before the page shows.
const oldLinksPlugin = {
  name: 'old-links',
  transformIndexHtml: () => [{
    tag: 'script', injectTo: 'head-prepend',
    children: `{
      const forward = () => { const address = (${pageAddress})(location.href); if (address.pathname !== location.pathname) location.replace(address); };
      forward(); addEventListener('hashchange', forward);
    }`,
  }],
};

// What opens without internet, with the files that vercel.json gives each address. The homepage opens the game's map instead. The page that brings
// players from the old addresses has to stay out, or those addresses would keep a copy too.
const OFFLINE = {
  '/play': 'play.html',
  '/play/*': 'level.html',
  '/editor': 'editor.html',
  '/editor/*': 'map.html',
  '/me': 'me.html',
  '/replays': 'replays.html',
  '/replays/*': 'replays.html',
  '/levels': 'levels.html',
  '/levels/*': 'map.html',
  '/lists': 'lists.html',
  '/lists/*': 'list.html',
  '/players/*': 'player.html',
  '/privacy': 'privacy.html',
  '/whats-new': 'whats-new.html',
  '/whats-new/*': 'whats-new.html',
};

export default defineConfig({
  plugins: [studio(), sharedPartsPlugin, crawlerFilesPlugin, pageFilesPlugin, oldLinksPlugin, offline({ pages: OFFLINE })],
  build: {
    // Scripts that several pages use are in one file, since every file is a request.
    rollupOptions: { input: PAGE_FILES.map(name => `${name}.html`), output: { strictExecutionOrder: true, codeSplitting: { groups: [{ name: 'shared', test: /\.(js|json)$/, minShareCount: 2 }] } } },
  },
});
