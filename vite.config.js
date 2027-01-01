import { defineConfig } from 'vite';
import { MIDDLE, NOW as siteUrl, visitOldAddress } from './src/first-visit.js';
import { FOOTER, HEADER, PAGES, pageAddress, pageAt, starterAt } from './src/routes.js';
import { starterLevel } from './src/starters.js';
import { updateAt } from './src/updates.js';

// Search engines and link previews need absolute URLs.
const siteUrlPlugin = {
  name: 'site-url',
  transformIndexHtml: { order: 'pre', handler: (html) => html.replaceAll('%SITE_URL%', siteUrl) },
};

const sharedPartsPlugin = {
  name: 'shared-parts',
  transformIndexHtml: { order: 'pre', handler: html => html.replace('%HEADER%', () => HEADER).replace('%FOOTER%', () => FOOTER) },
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
const pageFilesPlugin = {
  name: 'page-files',
  enforce: 'post',
  configureServer({ middlewares }) {
    middlewares.use((request, _, next) => {
      const url = new URL(request.url, siteUrl), page = pageAt(url);
      if (url.pathname === '/' || ['levels', 'player', 'lists', 'list', 'me', 'privacy', 'whats-new', 'admin', 'reference'].includes(page)) request.url = `/${page}.html${url.search}`;
      else if (page === 'update') request.url = `/whats-new.html${url.search}`;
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
      // The files for the starter map, the gallery, the lists, the player's own page, the privacy page, what's new and the admin page already have the right names.
      if (!['play', 'levels', 'lists', 'me', 'privacy', 'whats-new', 'admin'].includes(page)) emit(path.slice(1) || 'index', files[page] ?? files.index.replaceAll(`"${siteUrl}/"`, `"${siteUrl}${path}"`)
        .replaceAll('Book of Nope - a paper trick platformer', `${page === 'editor' ? 'Level editor' : starterLevel(starterAt({ pathname: path })).name} - Book of Nope`));
    }
    // A map or replay that was shared as a link is only for the people who have it.
    for (const name of ['map', 'replays', 'level']) emit(name, files.index.replace(/<link rel="canonical"[^>]*>/, '<meta name="robots" content="noindex">'));
  },
};

// The strip that every Stay Put Games site shares, with signing in and the account menu.
const studioHeaderPlugin = {
  name: 'studio-header',
  transformIndexHtml: { order: 'pre', handler: html => html.includes('%STUDIO_HEADER%') ? html
    .replace('%STUDIO_HEADER%', '<stay-put-header role="navigation" aria-label="Stay Put Games"><a href="https://www.stayputgames.com/">Stay Put Games</a></stay-put-header>')
    .replace('</head>', '  <link rel="stylesheet" href="https://www.stayputgames.com/header/header.css">\n  <script async type="module" src="https://www.stayputgames.com/header/header.js"></script>\n</head>') : html },
};

// Sends links that open at another address on their way before the page shows, and a browser's first visit to the old address and back.
const oldLinksPlugin = {
  name: 'old-links',
  transformIndexHtml: () => [{
    tag: 'script', injectTo: 'head-prepend',
    children: `{
      const forward = () => { const address = (${pageAddress})(location.href); if (address.pathname === location.pathname) return false; location.replace(address); return true; };
      forward() || (${visitOldAddress})('${siteUrl}', '${MIDDLE}'); addEventListener('hashchange', forward);
    }`,
  }],
};

export default defineConfig({
  plugins: [siteUrlPlugin, sharedPartsPlugin, studioHeaderPlugin, crawlerFilesPlugin, pageFilesPlugin, oldLinksPlugin],
  build: { rollupOptions: { input: ['index.html', 'home.html', 'play.html', 'levels.html', 'player.html', 'lists.html', 'list.html', 'me.html', 'privacy.html', 'whats-new.html', 'admin.html', 'reference.html', 'moved.html'] } },
});
