import test from 'node:test';
import assert from 'node:assert/strict';
import { PHYSICS } from '../src/engine.js';
import { stringifyLevel, toWire } from '../src/format.js';
import { areDifferent, mergeSaved, pack, unpack } from '../src/moved.js';
import { rerunAttempt } from '../src/replay.js';
import { sampleLevel } from '../src/starters.js';

const NOTEBOOK = 'margin-of-error:notebook:v1', PROGRESS = 'margin-of-error:progress:v1';
const box = start => { const items = new Map(Object.entries(start)); return { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), read: key => JSON.parse(items.get(key)) }; };

test('everything the game saved arrives as it was, and nothing else does', async () => {
  const level = sampleLevel(), run = rerunAttempt(level, [[2, 400], [5, 30], [2, 200]], 0, 7);
  const { inputs, ...poses } = run;
  const altered = { ...run, frames: run.frames.map(value => value + .25) };
  const recordings = [{ level, runs: [run], physics: PHYSICS }, { level, runs: [poses, run], physics: PHYSICS }, { level, runs: [altered], physics: PHYSICS }, { level, runs: [run], physics: 0 }];
  const replays = recordings.map((recording, index) => ({ entry: { id: index + 1, name: 'Désert', date: index, starred: index === 1, recent: true }, recording }));
  const code = await pack({ [NOTEBOOK]: '{"é":1}', 'margin-of-error:moved': '1', other: 'secret' }, replays);
  const arrived = await unpack(code);
  assert.deepEqual(arrived.saved, { [NOTEBOOK]: '{"é":1}' });
  for (const [index, { entry, recording }] of arrived.replays.entries()) {
    assert.deepEqual(entry, replays[index].entry);
    assert.deepEqual(JSON.parse(JSON.stringify(recording.runs)), JSON.parse(JSON.stringify(recordings[index].runs)));
    assert.ok(recording.runs.every(({ frames }) => frames instanceof Float32Array));
    assert.equal(stringifyLevel(recording.level), stringifyLevel(level));
    assert.equal(recording.physics, recordings[index].physics);
  }
});

test('a browser with nothing saved takes nothing along', async () => {
  assert.equal(await pack({ other: 'x' }, []), null);
});

test('what is already at the new address stays, and the rest joins it', () => {
  const storage = box({
    [PROGRESS]: '{"done":["b"],"at":"b"}', 'margin-of-error:sound:v1': 'here',
    [NOTEBOOK]: '{"pages":["sample"],"beaten":[true],"active":0}', [`${NOTEBOOK}:ada`]: '{"pages":["online"],"cloud":[{}]}',
  });
  mergeSaved({
    [PROGRESS]: '{"done":["a","b"],"at":"a"}', [`${PROGRESS}:list`]: '{"done":["m"]}', 'margin-of-error:sound:v1': 'old',
    [NOTEBOOK]: '{"pages":["sample","mine"],"ids":["sample1","mine12"],"beaten":[false,true],"active":1}',
    [`${NOTEBOOK}:ada`]: '{"pages":["online","unsent"],"beaten":[false,false],"cloud":[{},{"text":null}]}',
    'margin-of-error:page:v1': 'draft',
  }, storage);
  assert.deepEqual(storage.read(PROGRESS), { done: ['a', 'b'], at: 'b' });
  assert.deepEqual(storage.read(`${PROGRESS}:list`), { done: ['m'] });
  assert.equal(storage.getItem('margin-of-error:sound:v1'), 'here');
  assert.equal(storage.getItem('margin-of-error:page:v1'), 'draft');
  const { ids, ...notebook } = storage.read(NOTEBOOK);
  assert.deepEqual(notebook, { pages: ['sample', 'mine', 'unsent'], beaten: [true, true, false], active: 0 });
  assert.equal(ids[1], 'mine12');
  assert.equal(new Set(ids).size, 3);
  assert.deepEqual(storage.read(`${NOTEBOOK}:ada`).pages, ['online']);
});

test('a notebook that nobody touched gives way to the one that arrives', () => {
  const theirs = '{"pages":["mine"],"ids":["mine12"],"beaten":[true],"active":0}';
  const storage = box({ [NOTEBOOK]: JSON.stringify({ pages: [toWire(sampleLevel())], ids: ['sample1'], beaten: [false], active: 0 }) });
  mergeSaved({ [NOTEBOOK]: theirs }, storage);
  assert.equal(storage.getItem(NOTEBOOK), theirs);
});

test('an old draft joins the levels that are here', () => {
  const draft = { ...sampleLevel(), name: 'Draft' }, storage = box({ [NOTEBOOK]: '{"pages":["mine"],"ids":["mine12"],"beaten":[true],"active":0}' });
  mergeSaved({ 'margin-of-error:page:v1': stringifyLevel(draft) }, storage);
  assert.deepEqual(storage.read(NOTEBOOK).pages, ['mine', JSON.parse(stringifyLevel(draft))]);
});

test('only things that each side made count as different', () => {
  const side = (done, pages, dates = []) => ({ saved: { [PROGRESS]: JSON.stringify({ done }), [NOTEBOOK]: JSON.stringify({ pages }), 'margin-of-error:sound:v1': Math.random() }, replays: dates.map(date => ({ entry: { date } })) });
  const sample = toWire(sampleLevel());
  assert.equal(areDifferent(side(['a', 'b'], ['mine']), side(['a'], [sample])), false);
  assert.equal(areDifferent(side(['a'], ['mine']), side(['a'], ['mine'])), false);
  assert.equal(areDifferent(side(['a'], []), side(['b'], [])), true);
  assert.equal(areDifferent(side(['a'], ['mine']), side(['a'], ['yours'])), true);
  assert.equal(areDifferent(side([], [], [1, 2]), side([], [], [2, 3])), true);
});
