// The page of a level or a replay, with its own name and picture for chat apps, which don't run scripts. vercel.json sends only
// chat apps here. Players get the same page straight from the CDN, without waiting for the database.
import { NOW as siteUrl } from '../src/first-visit.js';
import { find, pictureAddress } from './_find.js';

const KEPT = 'public, max-age=0, s-maxage=300';
const ESCAPED = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
// Players write the names. Characters that turn text around could make the rest of a preview say something else.
const escape = text => text.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu, ' ').replace(/[&<>"]/g, character => ESCAPED[character]);

function titleOf(kind, { level: { name }, makers }) {
  if (kind === 'replays') return `${name} replay`;
  return makers.length ? `${name} by ${new Intl.ListFormat('en').format(makers)}` : name;
}

// Puts the tags for one link where the page has its general ones. There is no description, because it would be the same for every level.
function fill(html, path, kind, found) {
  const title = titleOf(kind, found), { name } = found.level;
  const property = { title, url: siteUrl + path, image: siteUrl + pictureAddress(kind, found), 'image:type': 'image/jpeg', 'image:width': '1200', 'image:height': '630', 'image:alt': `The start of ${name}, made of construction paper.` };
  const tags = [`<title>${escape(`${title} - Book of Nope`)}</title>`, ...Object.entries(property).map(([key, value]) => `<meta property="og:${key}" content="${escape(value)}">`)];
  return html.replace(/<meta (?:property="og:(?:title|description|url|image)|name="description")[^>]*>\s*/g, '').replace(/<title>[^<]*<\/title>/, () => tags.join('\n  '));
}

export default {
  async fetch(request) {
    const { searchParams } = new URL(request.url), section = searchParams.get('section'), id = searchParams.get('id'), kind = section === 'replays' ? 'replays' : 'levels';
    const [html, found] = await Promise.all([
      fetch(new URL('/map', request.url)).then(page => page.text()),
      // Without an answer, the link shows what the rest of the site shows.
      find(kind, id).catch(error => { console.error(error); return null; }),
    ]);
    return new Response(found ? fill(html, `/${section}/${found.id}`, kind, found) : html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': found ? KEPT : 'no-store' } });
  },
};
