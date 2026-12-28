import test from 'node:test';
import assert from 'node:assert/strict';
import { PHYSICS } from '../src/engine.js';
import { stringifyLevel } from '../src/format.js';
import { mergeSaved, pack, unpack } from '../src/moved.js';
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
  const code = await pack({ [NOTEBOOK]: '{"é":1}', other: 'secret' }, replays);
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
    [NOTEBOOK]: '{"pages":["sample","mine"],"beaten":[false,true],"active":1}',
    [`${NOTEBOOK}:ada`]: '{"pages":["online","unsent"],"beaten":[false,false],"cloud":[{},{"text":null}]}',
    'margin-of-error:page:v1': 'draft',
  }, storage);
  assert.deepEqual(storage.read(PROGRESS), { done: ['a', 'b'], at: 'b' });
  assert.deepEqual(storage.read(`${PROGRESS}:list`), { done: ['m'] });
  assert.equal(storage.getItem('margin-of-error:sound:v1'), 'here');
  assert.equal(storage.getItem('margin-of-error:page:v1'), 'draft');
  assert.deepEqual(storage.read(NOTEBOOK), { pages: ['sample', 'mine', 'unsent'], beaten: [true, true, false], active: 0 });
  assert.deepEqual(storage.read(`${NOTEBOOK}:ada`).pages, ['online']);
});
