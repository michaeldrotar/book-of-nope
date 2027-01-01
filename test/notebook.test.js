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

// Joining an account.
const draw = async (names, { beaten } = {}) => {
  const tab = await import(`../src/notebook.js?tab=${++tabs}`), { pages } = tab.readNotebook(null);
  for (const name of names) pages.push(tab.pageDraft(tab.blankLevel(name), null, beaten));
  tab.writeNotebook(null, { pages });
  return tab;
};
const inAccount = async account => { const tab = await import('../src/notebook.js?reader'); return tab.readNotebook(account).pages.map(({ level }) => level.name).sort(); };

test('what was drawn before signing in joins the first account, and no other', async () => {
  storage = {};
  const tab = await draw(['Mine'], { beaten: true });
  await draw(['Untitled level']);
  tab.joinAccount('ada');
  const [mine] = tab.readNotebook('ada').pages;
  assert.deepEqual([await inAccount('ada'), tab.isBeaten(mine), mine.cloud.revision], [['Mine'], true, 0], 'a blank level doesn’t count');
  tab.joinAccount('ben');
  assert.deepEqual([await inAccount('ben'), await names()], [[], []]);
});

test('a map joins once, however often that is interrupted and from every tab', async () => {
  const tab = await import('../src/notebook.js'), other = await import('../src/notebook.js?other'), before = { ...storage };
  tab.joinAccount('ada'); tab.joinAccount('ada');
  // The browser closed before the guest's notebook was emptied.
  Object.assign(storage, before);
  other.joinAccount('ada'); tab.joinAccount('ada');
  assert.deepEqual([await inAccount('ada'), await names()], [['One', 'Two'], []]);
});

test('without room for it in the account’s notebook, a map stays where it is', async () => {
  const tab = await import('../src/notebook.js'), { setItem } = localStorage;
  localStorage.setItem = (key, value) => { if (key.endsWith(':ada')) throw new Error('QuotaExceededError'); setItem(key, value); };
  try { tab.joinAccount('ada'); } finally { localStorage.setItem = setItem; }
  assert.deepEqual([await inAccount('ada'), await names()], [[], ['One', 'Two']]);
});

test('a tab from before signing in can go on with a map that has joined', async () => {
  const guest = await openTab(), tab = await import('../src/notebook.js');
  tab.joinAccount('ada');
  guest.rename('One', 'One, better'); guest.store();
  tab.joinAccount('ada');
  assert.deepEqual([await inAccount('ada'), await names()], [['One, better', 'Two'], []]);
  // Once both have changed it, both versions stay.
  const notebook = tab.readNotebook('ada');
  notebook.pages.find(({ level }) => level.name === 'One, better').level.name = 'One, online'; tab.writeNotebook('ada', notebook);
  guest.rename('One, better', 'One, best'); guest.store();
  tab.joinAccount('ada');
  assert.deepEqual(await inAccount('ada'), ['One, best', 'One, online', 'Two']);
  // The next account gets what is drawn from then on, as a map of its own.
  guest.rename('One, best', 'One, for Ben'); guest.store();
  tab.joinAccount('ben');
  const ids = account => tab.readNotebook(account).pages.map(tab.idOf);
  assert.deepEqual(await inAccount('ben'), ['One, for Ben']);
  assert.ok(!ids('ada').includes(ids('ben')[0]));
});

test('when two tabs send a map that just joined, the one that was changed goes on', async () => {
  const tab = await import('../src/notebook.js');
  tab.joinAccount('ada');
  const [page] = tab.readNotebook('ada').pages, joined = tab.textOf(page), changed = joined.replace('One', 'One, better');
  assert.deepEqual([[changed, joined], [joined, changed], [changed, `${changed} `]].map(versions => tab.sinceJoining(page, ...versions)), [changed, changed, undefined]);
});

test('the player hears once what joined, and why something couldn’t', async () => {
  const tab = await import('../src/notebook.js');
  tab.joinAccount('ada');
  const { pages } = tab.readNotebook('ada'), [one, two] = pages, full = new Map([[tab.idOf(two), 'The account is full.']]);
  assert.equal(tab.joiningNews('ada', pages), '', 'nothing has arrived yet');
  Object.assign(one.cloud, { revision: 1, text: tab.textOf(one) });
  assert.equal(tab.joiningNews('ada', pages, full), '“One” is in your account now. “Two” couldn’t go to your account, and stays on this device. The account is full.');
  assert.equal(tab.joiningNews('ada', pages, full), '');
  Object.assign(two.cloud, { revision: 1, text: tab.textOf(two) });
  assert.equal(tab.joiningNews('ada', pages), '“Two” is in your account now.');
});
