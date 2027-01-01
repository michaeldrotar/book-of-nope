import test from 'node:test';
import assert from 'node:assert/strict';
import { createSync, newPageId, placeholder, unsaved } from '../src/sync.js';

// An account that any number of devices can use.
function account(delay = 20) {
  const maps = new Map(), devices = new Set();
  let failing = null, deaf = false, saves = 0;
  const list = () => [...maps].map(([page, { revision, beaten }]) => ({ page, revision, beaten }));
  const api = {
    async load(id) { const map = maps.get(id); return map?.text === 'garbled' ? { unreadable: true } : map ? { ...map } : null; },
    async save(id, text, base, beaten) {
      if (failing) throw failing;
      if (text === 'huge') throw Object.assign(new Error(), { data: 'Too large.' });
      saves++;
      const map = maps.get(id);
      if (map?.text === text) { map.beaten ||= beaten; return { revision: map.revision }; }
      if (map && map.revision !== base) return { revision: map.revision, conflict: true };
      const revision = (map?.revision ?? 0) + 1;
      maps.set(id, { revision, text, beaten });
      if (deaf) throw new Error('offline');
      return { revision };
    },
    async remove(id) { if (maps.get(id)?.text === 'fixed') throw Object.assign(new Error(), { data: 'Not this one.' }); maps.delete(id); },
  };
  return {
    texts: () => [...maps.values()].map(({ text }) => text).sort(),
    saves: () => saves,
    fail(error) { failing = error; },
    // Saves arrive, but the answers don't.
    loseAnswers(lose) { deaf = lose; },
    device(...pages) {
      const statuses = [];
      const notebook = {
        pages, removed: new Set(), testing: false,
        text: page => page.text, beaten: page => !!page.beaten, drawing: () => false, playing: () => notebook.testing,
        add(text, cloud) { pages.push({ text, cloud }); },
        replace(page, text) { page.text = text; },
        drop(page) { pages.splice(pages.indexOf(page), 1); },
        store() {},
        // Lines that only one side changed go together.
        merge(page, ours, theirs) {
          const [base, here, there] = [page.cloud.text, ours, theirs].map(text => text?.split('/'));
          if (base?.length === here.length && here.length === there.length && here.every((line, index) => line === base[index] || there[index] === base[index])) return here.map((line, index) => line === base[index] ? there[index] : line).join('/');
        },
      };
      const sync = createSync({ api, notebook, pause: 1, retry: 1, delay, onStatus: (...status) => statuses.push(status) });
      const device = { notebook, pages, statuses, editingTogether: sync.editingTogether, edited: sync.edited, receive: () => sync.receive(list()), sync: () => { sync.receive(list()); return sync.flush(); }, texts: () => pages.map(({ text }) => text).sort(), stop: sync.stop };
      devices.add(device);
      return device;
    },
  };
}
const draft = text => ({ text, cloud: unsaved() });

test('a save that is held back for now goes through later, unlike one that is refused', async () => {
  const cloud = account(), laptop = cloud.device(draft('one'));
  cloud.fail(Object.assign(new Error(), { data: { later: 'Paused.' } }));
  await laptop.sync();
  assert.deepEqual([laptop.statuses.at(-1)[0], laptop.statuses.at(-1)[1].data.later], ['failed', 'Paused.']);
  cloud.fail(null);
  while (!cloud.saves()) await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(cloud.texts(), ['one']);
  laptop.stop();
});

test('a page and its edits reach another device', async () => {
  const cloud = account(), laptop = cloud.device(draft('one')), phone = cloud.device({ text: 'blank', cloud: placeholder('blank') });
  await laptop.sync(); await phone.sync();
  assert.deepEqual(phone.texts(), ['one'], 'the placeholder gives way');
  phone.pages[0].text = 'one, edited';
  await phone.sync(); await laptop.sync();
  assert.deepEqual(laptop.texts(), ['one, edited']);
  assert.deepEqual(laptop.statuses.at(-1), ['saved']);
});

test('an untouched placeholder is not saved', async () => {
  const cloud = account(), laptop = cloud.device({ text: 'blank', cloud: placeholder('blank') });
  await laptop.sync();
  assert.deepEqual(cloud.texts(), []);
  laptop.pages[0].text = 'drawn on';
  await laptop.sync();
  assert.deepEqual(cloud.texts(), ['drawn on']);
});

test('edits on two devices at once are both kept', async () => {
  const cloud = account(), laptop = cloud.device(draft('one')), phone = cloud.device();
  await laptop.sync(); await phone.sync();
  laptop.pages[0].text = 'from the laptop'; phone.pages[0].text = 'from the phone';
  await laptop.sync(); await phone.sync(); await laptop.sync();
  const both = ['from the laptop', 'from the phone'];
  for (const texts of [cloud.texts(), phone.texts(), laptop.texts()]) assert.deepEqual(texts, both);
});

test('edits that don’t touch each other are combined, whichever device is first', async () => {
  for (const order of [['laptop', 'phone'], ['phone', 'laptop']]) {
    const cloud = account(), devices = { laptop: cloud.device(draft('floor/door')), phone: cloud.device() };
    await devices.laptop.sync(); await devices.phone.sync();
    devices.laptop.pages[0].text = 'long floor/door'; devices.phone.pages[0].text = 'floor/red door';
    for (const name of [...order, order[0]]) await devices[name].sync();
    for (const texts of [cloud.texts(), devices.laptop.texts(), devices.phone.texts()]) assert.deepEqual(texts, ['long floor/red door']);
  }
});

test('after a clash, a device goes on with its own version', async () => {
  const cloud = account(), laptop = cloud.device(draft('one')), phone = cloud.device();
  await laptop.sync(); await phone.sync();
  const open = phone.pages[0], { id } = open.cloud;
  laptop.pages[0].text = 'from the laptop'; open.text = 'from the phone';
  await laptop.sync(); await phone.sync();
  assert.equal(open.text, 'from the phone');
  assert.notEqual(open.cloud.id, id);
  assert.equal(phone.pages.find(({ cloud }) => cloud.id === id).text, 'from the laptop', 'the address still opens the version that was there first');
});

test('a save whose answer got lost isn’t a clash', async () => {
  for (const reopen of [false, true]) {
    const cloud = account();
    let laptop = cloud.device(draft('one'));
    await laptop.sync();
    cloud.loseAnswers(true);
    laptop.pages[0].text = 'two';
    await laptop.sync();
    cloud.loseAnswers(false);
    laptop.stop();
    if (reopen) laptop = cloud.device(...structuredClone(laptop.pages)); else laptop = cloud.device(...laptop.pages);
    laptop.pages[0].text = 'three';
    await laptop.sync();
    assert.deepEqual([cloud.texts(), laptop.texts()], [['three'], ['three']]);
  }
});

test('a win reaches another device without getting in the way of its edits', async () => {
  const cloud = account(), laptop = cloud.device(draft('one')), phone = cloud.device();
  await laptop.sync(); await phone.sync();
  laptop.pages[0].beaten = true;
  await laptop.sync(); await phone.sync();
  assert.equal(phone.pages[0].cloud.beaten, true);
  laptop.pages[0].beaten = false; laptop.pages[0].text = 'two';
  await laptop.sync(); await phone.sync();
  assert.equal(phone.pages[0].cloud.beaten, false);
  laptop.pages[0].beaten = true; phone.pages[0].text = 'three';
  await laptop.sync(); await phone.sync();
  assert.deepEqual(cloud.texts(), ['three']);
});

test('edits wait and go together, unless the player saves', async () => {
  const cloud = account(), laptop = cloud.device(draft('one'));
  await laptop.sync();
  for (const text of ['two', 'three', 'four']) { laptop.pages[0].text = text; laptop.edited(); await laptop.receive(); }
  assert.deepEqual([cloud.texts(), laptop.statuses.at(-1)], [['one'], ['unsaved']]);
  while (cloud.saves() < 2) await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(cloud.texts(), ['four']);
  laptop.pages[0].text = 'five'; laptop.edited();
  await laptop.sync();
  assert.deepEqual([cloud.texts(), cloud.saves(), laptop.statuses.at(-1)], [['five'], 3, ['saved']]);
  laptop.stop();
});

test('a page deleted on one device goes from the other, unless it has unsent edits', async () => {
  const cloud = account(), laptop = cloud.device(draft('kept'), draft('gone')), phone = cloud.device();
  await laptop.sync(); await phone.sync();
  for (const page of [...laptop.pages]) laptop.notebook.removed.add(page.cloud.id);
  laptop.pages.length = 0;
  phone.pages.find(({ text }) => text === 'kept').text = 'kept, edited';
  await laptop.sync(); await phone.sync();
  assert.deepEqual(phone.texts(), ['kept, edited']);
  assert.deepEqual(cloud.texts(), ['kept, edited']);
});

test('a page being played changes once the player is done', async () => {
  const cloud = account(), laptop = cloud.device(draft('one')), phone = cloud.device();
  await laptop.sync(); await phone.sync();
  laptop.pages[0].text = 'two';
  await laptop.sync();
  phone.notebook.testing = true;
  const synced = phone.sync();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(phone.texts(), ['one']);
  phone.notebook.testing = false;
  await synced;
  assert.deepEqual(phone.texts(), ['two']);
});

test('a play test holds back what would change the page, but not what is sent', async () => {
  const cloud = account(), laptop = cloud.device(draft('one'), draft('other')), phone = cloud.device();
  await laptop.sync(); await phone.sync();
  phone.pages.find(({ text }) => text === 'one').text = 'two';
  await phone.sync();
  laptop.notebook.testing = true;
  laptop.pages.find(({ text }) => text === 'other').text = 'drawn before playing';
  const synced = laptop.sync();
  while (cloud.saves() < 4) await new Promise(resolve => setTimeout(resolve, 2));
  assert.deepEqual([cloud.texts(), laptop.texts()], [['drawn before playing', 'two'], ['drawn before playing', 'one']]);
  laptop.notebook.testing = false;
  await synced;
  assert.deepEqual(laptop.texts(), ['drawn before playing', 'two']);
});

test('a page that can’t be read doesn’t hold up the others', async () => {
  const cloud = account(), laptop = cloud.device(draft('one'), draft('broken later')), phone = cloud.device();
  await laptop.sync(); await phone.sync();
  laptop.pages.find(({ text }) => text === 'broken later').text = 'garbled';
  await laptop.sync();
  phone.pages.find(({ text }) => text === 'one').text = 'two';
  phone.pages.find(({ text }) => text === 'broken later').text = 'edited here';
  await phone.sync();
  assert.deepEqual(cloud.texts(), ['edited here', 'garbled', 'two'], 'edits to it are kept as a page of their own');
  assert.deepEqual(phone.statuses.at(-1), ['saved']);
});

test('unsent edits are only on this device until the account answers', async () => {
  const cloud = account(), laptop = cloud.device(draft('one'));
  laptop.edited();
  assert.deepEqual(laptop.statuses, [['local']]);
  await laptop.sync();
  assert.deepEqual(laptop.statuses.at(-1), ['saved']);
});

test('a refused page is reported without holding up the others', async () => {
  const cloud = account(), laptop = cloud.device(draft('huge'), draft('small'));
  await laptop.sync();
  assert.deepEqual(cloud.texts(), ['small']);
  assert.deepEqual(laptop.statuses.at(-1), ['refused', 'Too large.']);
});

test('a refused deletion brings the page back and does not hold up the others', async () => {
  const cloud = account(), laptop = cloud.device(draft('fixed'), draft('one'));
  await laptop.sync();
  const [gone] = laptop.pages.splice(0, 1);
  laptop.notebook.removed.add(gone.cloud.id);
  laptop.pages[0].text = 'two';
  await laptop.sync();
  assert.deepEqual(cloud.texts(), ['fixed', 'two']);
  assert.deepEqual(laptop.texts(), ['fixed', 'two']);
});

test('a failed save is tried again', async () => {
  const cloud = account(), laptop = cloud.device(draft('one'));
  cloud.fail(new Error('offline'));
  await laptop.sync();
  assert.equal(laptop.statuses.at(-1)[0], 'failed');
  cloud.fail(null);
  while (!cloud.texts().length) await new Promise(resolve => setTimeout(resolve, 2));
  assert.deepEqual(cloud.texts(), ['one']);
  laptop.stop();
});

test('page IDs suit the account and its links', () => assert.match(newPageId(), /^[A-Za-z0-9]{10}$/));

test('simultaneous strokes keep distinct groups and target references when the next write replaces a tile', async () => {
  const { mergeEdits } = await import('../src/merge-edits.js');
  const { emptyLevel, paintObject, paintTrigger, TYPES } = await import('../src/level.js');
  const { stringifyLevel, parseLevel } = await import('../src/format.js');
  const base = stringifyLevel(emptyLevel()), left = parseLevel(base), right = parseLevel(base);
  const block = paintObject(left, 1, TYPES.BLOCK, 2, 3);
  paintTrigger(left, 2, 4, 5).targets.push({ id: block.id, x: 5, y: 6 });
  paintObject(right, 1, TYPES.BLOCK, 7, 8);
  const merge = () => mergeEdits(base, stringifyLevel(left), stringifyLevel(right));
  const combined = parseLevel(merge()), objects = combined.layers[0].objects;
  assert.deepEqual(objects.map(item => item.x), [7, 2]);
  assert.notEqual(objects[0].group, objects[1].group);
  assert.equal(combined.layers[1].triggers[0].targets[0].id, objects[1].id);
  paintObject(right, 1, TYPES.BLOCK, 2, 3);
  const replaced = parseLevel(merge());
  assert.equal(replaced.layers[0].objects.length, 2);
  assert.equal(replaced.layers[1].triggers[0].targets[0].id, replaced.layers[0].objects.find(item => item.x === 2).id);
});

test('only the active shared draft saves faster, and going solo cancels the shorter deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const cloud = account(60_000), shared = draft('game'), other = draft('solo'), editor = cloud.device(shared, other);
  await editor.sync();
  const advance = async ms => { t.mock.timers.tick(ms); await new Promise(resolve => setImmediate(resolve)); };
  shared.text = 'level'; other.text = 'solo edit';
  editor.edited();
  editor.editingTogether(shared.cloud.id);
  await advance(4999);
  assert.deepEqual(cloud.texts(), ['game', 'solo']);
  shared.text = 'level two'; editor.edited();
  await advance(1);
  assert.deepEqual(cloud.texts(), ['level two', 'solo']);
  shared.text = 'level three'; editor.edited();
  editor.editingTogether(null);
  await advance(5000);
  assert.equal(cloud.saves(), 3);
  await advance(50_000);
  assert.deepEqual(cloud.texts(), ['level three', 'solo edit']);
  editor.editingTogether(shared.cloud.id);
  await advance(60_000);
  assert.equal(cloud.saves(), 5);
  editor.stop();
});
