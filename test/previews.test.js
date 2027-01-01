import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { convexTest } from 'convex-test';
import { convexToJson, jsonToConvex } from 'convex/values';
import { api } from '../convex/_generated/api.js';
import schema from '../convex/schema.js';
import picture, { drawPicture } from '../api/picture.js';
import preview from '../api/preview.js';
import { recordStroll, strollLevel } from '../e2e/stroll.js';
import { packLevel } from '../src/format.js';
import { TYPES, emptyLevel, paintObject, paintTrigger } from '../src/level.js';
import { starterLevel } from '../src/starters.js';
import vercel from '../vercel.json' with { type: 'json' };

const modules = Object.fromEntries(['_generated/api', 'maps', 'versions', 'replays', 'replayUploads', 'replayShares'].map(name => [`../convex/${name}.js`, () => import(`../convex/${name}.js`)]));
const PAGE = 'abcdefgh12', SITE = 'https://bookofnope.stayputgames.com', DATABASE = 'https://database.test';
const PARTS = { PREVIEW: `<meta property="og:site_name" content="Book of Nope">\n<meta property="og:image" content="${SITE}/og-image.png">\n<meta property="og:image:alt" content="A blob of ink">` };
const general = (await readFile(new URL('../index.html', import.meta.url), 'utf8')).replace(/%([A-Z_]+)%/g, (_, part) => PARTS[part] ?? '');

// The functions reach the site and the database over the network. Here those are the page's file and a test copy of the database.
let guest, online = true;
process.env.VITE_CONVEX_URL = DATABASE;
globalThis.fetch = async (url, options) => {
  if (!String(url).startsWith(DATABASE)) return new Response(general);
  if (!online) throw new Error('The database is down');
  const { path, args: [args] } = JSON.parse(options.body), [file, name] = path.split(':');
  return Response.json({ status: 'success', value: convexToJson(await guest.query(api[file][name], jsonToConvex(args))), logLines: [] });
};
test.beforeEach(t => { guest = convexTest(schema, modules); online = true; t.mock.method(console, 'error', () => {}); });

const ada = () => guest.withIdentity({ subject: 'ada' });
async function save(level, base = 0) {
  const { revision } = await ada().mutation(api.maps.save, { page: PAGE, data: packLevel(level).buffer, base, beaten: true });
  return revision;
}
const publish = (revision, maker = 'Ada') => ada().mutation(api.maps.publish, { page: PAGE, revision, maker });
const addressOf = async () => (await guest.query(api.maps.shared, { page: PAGE })).address;
const open = (section, id) => preview.fetch(new Request(`${SITE}/api/preview?${new URLSearchParams({ section, id })}`));
// What a chat app reads from the page.
const unescape = text => text.replace(/&(amp|lt|gt|quot);/g, (_, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"' })[name]);
async function read(response) {
  const html = await response.text(), tags = {};
  for (const [, name, value] of html.matchAll(/<meta (?:property|name)="([^"]+)" content="([^"]*)">/g)) { assert.ok(!(name in tags), `${name} is there twice`); tags[name] = unescape(value); }
  return { html, tags, title: unescape(html.match(/<title>(.*?)<\/title>/)[1]) };
}
const see = address => picture.fetch(new Request(address));

test('a link to a published level shows its name, maker and picture', async () => {
  await publish(await save(strollLevel('Stroll')));
  const id = await addressOf();
  for (const section of ['levels', 'editor']) {
    const response = await open(section, id), { html, tags, title } = await read(response);
    assert.equal(title, 'Stroll by Ada - Book of Nope');
    assert.equal(tags['og:title'], 'Stroll by Ada');
    assert.equal(tags['og:url'], `${SITE}/${section}/${id}`);
    assert.equal(tags['og:site_name'], 'Book of Nope');
    assert.deepEqual([tags.description, tags['og:description']], [undefined, undefined]);
    assert.match(response.headers.get('cache-control'), /s-maxage=300/);
    // The rest is the page that players get.
    assert.equal(html.split('</head>')[1], general.split('</head>')[1]);
    const image = await see(tags['og:image']), bytes = Buffer.from(await image.arrayBuffer());
    assert.equal(image.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual([bytes.readUInt16BE(0), bytes.length < 300_000], [0xffd8, true]);
  }
});

test('names can’t break out of the page or turn the text around', async () => {
  const name = '"><script>alert(1)</script> $& \u202eevil';
  await publish(await save(strollLevel(name)), '<b>&"A');
  const { html, tags } = await read(await open('levels', await addressOf()));
  assert.equal(tags['og:title'], '"><script>alert(1)</script> $&  evil by <b>&"A');
  assert.ok(!html.includes('<script>alert'));
});

test('a level that isn’t published shows what the rest of the site shows', async () => {
  const revision = await save(strollLevel('Secret'));
  const isGeneral = async id => {
    const response = await open('levels', id);
    assert.equal(await response.text(), general);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  };
  await isGeneral(PAGE); await isGeneral('7WHD2XQ-nothing');
  await publish(revision);
  const id = await addressOf(), { tags } = await read(await open('levels', id));
  await ada().mutation(api.maps.unpublish, { page: PAGE });
  await isGeneral(id); await isGeneral(PAGE);
  assert.equal((await see(tags['og:image'])).headers.get('location'), `${SITE}/og-image.png`);
});

test('publishing again changes the address of the picture, and drafts don’t', async () => {
  await publish(await save(strollLevel('Stroll')));
  const id = await addressOf(), imageOf = async () => (await read(await open('levels', id))).tags['og:image'], first = await imageOf();
  const revision = await save({ ...strollLevel('Stroll'), theme: 'night' }, 1);
  assert.equal(await imageOf(), first);
  await publish(revision);
  const second = await imageOf();
  assert.notEqual(second, first);
  // Chat apps that kept the old address, and addresses that someone made up, are sent to the current one.
  for (const address of [first, `${second}&more=1`]) assert.equal((await see(address)).headers.get('location'), second);
});

test('a database that doesn’t answer leaves the general preview', async () => {
  await publish(await save(strollLevel('Stroll')));
  const id = await addressOf(), { tags } = await read(await open('levels', id));
  online = false;
  assert.equal(await (await open('levels', id)).text(), general);
  assert.equal((await see(tags['og:image'])).headers.get('location'), `${SITE}/og-image.png`);
});

test('a link to a replay shows its level, unless the replay was only sent to someone', async () => {
  const bytes = await recordStroll(strollLevel('Stroll')), upload = forSharing => ada().action(api.replayUploads.upload, { data: bytes.buffer, forSharing });
  const id = await upload(), { tags } = await read(await open('replays', id));
  assert.equal(tags['og:title'], 'Stroll replay');
  assert.equal(tags['og:url'], `${SITE}/replays/${id}`);
  assert.equal((await see(tags['og:image'])).status, 200);
  assert.equal(await (await open('replays', await upload(true))).text(), general);
});

test('the picture gives no trigger or covered trap away', () => {
  const level = starterLevel('mind-the-margin'), plain = structuredClone(level);
  for (const layer of plain.layers) layer.triggers = [];
  assert.ok(drawPicture(level).equals(drawPicture(plain)));

  // A spike under a block, which a trigger uncovers.
  const trap = emptyLevel(16, 9, 'Trap'), [back, front] = trap.layers.map(({ id }) => id);
  paintObject(trap, front, TYPES.SPAWN, 2, 6); paintObject(trap, front, TYPES.EXIT, 13, 6);
  for (let x = 0; x < 16; x++) paintObject(trap, front, TYPES.BLOCK, x, 7, 900);
  const open = structuredClone(trap);
  paintObject(trap, back, TYPES.SPIKE_UP, 7, 7); paintTrigger(trap, back, 6, 6);
  assert.ok(drawPicture(trap).equals(drawPicture(open)));
});

test('only chat apps are sent to the function, and players keep the plain file', () => {
  const [rule] = vercel.rewrites, source = new RegExp(`^${rule.source.replace(':section', '').replace(':id', '[^/]+')}$`), agent = new RegExp(`^${rule.has[0].value}$`);
  for (const path of ['/levels/7WHD2XQ-stroll', '/editor/7WHD2XQ', '/replays/abcdefgh12']) assert.match(path, source);
  for (const path of ['/levels', '/play/baby-steps', '/lists/7WHD2XQ']) assert.doesNotMatch(path, source);
  for (const app of ['facebookexternalhit/1.1 Facebot Twitterbot/1.0', 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)', 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', 'WhatsApp/2.23.20.0', 'TelegramBot (like TwitterBot)', 'Mozilla/5.0 (Windows NT 6.1; WOW64) SkypeUriPreview Preview/0.5']) assert.match(app, agent);
  for (const browser of ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15', 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)']) assert.doesNotMatch(browser, agent);
});
