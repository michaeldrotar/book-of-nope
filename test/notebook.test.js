import test from 'node:test';
import assert from 'node:assert/strict';

// Each import with its own query is a tab of its own, and they all use one browser's storage.
let storage, tabs = 0;
globalThis.localStorage = { getItem: key => storage[key] ?? null, setItem: (key, value) => { storage[key] = value; }, removeItem: key => { delete storage[key]; } };
async function openTab() {
  const tab = await import(`../src/notebook.js?tab=${++tabs}`), notebook = tab.readNotebook(null);
  const find = name => notebook.pages.find(({ level }) => level.name === name);
  return {
    add: name => notebook.pages.push(tab.pageDraft(tab.blankLevel(name))), rename: (name, next) => { find(name).level.name = next; },
    remove: name => notebook.pages.splice(notebook.pages.indexOf(find(name)), 1), store: () => tab.writeNotebook(null, notebook),
  };
}
const names = async () => { const tab = await import('../src/notebook.js?reader'); return tab.readNotebook(null).pages.map(({ level }) => level.name).sort(); };
test.beforeEach(async () => {
  storage = {};
  const first = await openTab();
  first.add('One'); first.add('Two'); first.store();
});

test('two tabs that change different maps keep both changes', async () => {
  const [left, right] = [await openTab(), await openTab()];
  left.rename('One', 'One, better'); left.store();
  right.rename('Two', 'Two, better'); right.add('Three'); right.store();
  left.store();
  assert.deepEqual(await names(), ['One, better', 'Three', 'Two, better']);
});

test('a map deleted in one tab stays deleted, unless the other tab changed it', async () => {
  const [left, right] = [await openTab(), await openTab()];
  left.remove('One'); left.remove('Two'); left.store();
  right.rename('Two', 'Two, better'); right.store(); right.store();
  assert.deepEqual(await names(), ['Two, better']);
});

test('maps from before they had IDs are kept once', async () => {
  const saved = JSON.parse(Object.values(storage)[0]);
  delete saved.ids;
  storage[Object.keys(storage)[0]] = JSON.stringify(saved);
  (await openTab()).store();
  assert.deepEqual(await names(), ['One', 'Two']);
});

test('unsent changes stay comparable with what the account had, unless the browser is full', async () => {
  const { blankLevel, pageDraft, readNotebook, writeNotebook } = await import('../src/notebook.js');
  const page = pageDraft(blankLevel('Edited'), { id: 'abcdefgh12', revision: 3, text: 'what the account had', sending: 'on its way', beaten: false });
  const reopened = () => readNotebook('ada').pages.map(({ level, cloud }) => [level.name, cloud.revision, cloud.text, cloud.sending]);
  assert.ok(writeNotebook('ada', { pages: [page] }));
  assert.deepEqual(reopened(), [['Edited', 3, 'what the account had', 'on its way']]);
  const { setItem } = localStorage;
  localStorage.setItem = (key, value) => { if (value.includes('what the account had')) throw new Error('QuotaExceededError'); setItem(key, value); };
  try { assert.ok(writeNotebook('ada', { pages: [page] })); } finally { localStorage.setItem = setItem; }
  assert.deepEqual(reopened(), [['Edited', 3, null, undefined]]);
});
