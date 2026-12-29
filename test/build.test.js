import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'vite';
import { PAGES } from '../src/routes.js';

test('the site has a file for every address, each with a title of its own', async () => {
  const { output } = await build({ logLevel: 'silent', build: { write: false } });
  const files = output.map(({ fileName }) => fileName).filter(name => name.endsWith('.html'));
  assert.deepEqual(files.sort(), [...Object.keys(PAGES).map(path => `${path.slice(1) || 'index'}.html`), 'level.html', 'list.html', 'map.html', 'moved.html', 'player.html', 'replays.html'].sort());
  // Search results tell pages apart by their titles.
  const titles = Object.keys(PAGES).map(path => output.find(({ fileName }) => fileName === `${path.slice(1) || 'index'}.html`).source.match(/<title>(.*?)<\/title>/)[1]);
  assert.equal(new Set(titles).size, titles.length, titles.join('\n'));
});
