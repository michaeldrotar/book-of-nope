import test from 'node:test';
import assert from 'node:assert/strict';
import { EFFECTS, samplesOf } from '../src/effects.js';
import { RATE, loudness, peak } from '../src/foley.js';
import { SONGS, TYPES, emptyLevel, paintObject, paintTrigger } from '../src/level.js';
import { heardIn, planReplay, rerunAttempt } from '../src/replay.js';
import { replaySounds } from '../src/replay-sounds.js';
import { MUSIC } from '../src/soundtrack.js';

const LEFT = 0, WAIT = 1, RIGHT = 2, JUMP = 4;

// `add` puts more on the page, above a floor that he starts on at 3, 7.
function page(add = () => {}) {
  const level = emptyLevel(20, 12), { id } = level.layers[0], put = (type, x, y, layer = id) => paintObject(level, layer, type, x, y);
  for (let x = 0; x < 20; x++) put(TYPES.BLOCK, x, 8);
  put(TYPES.SPAWN, 3, 7); put(TYPES.EXIT, 18, 7);
  add({ level, id, put });
  return level;
}
// A trigger at 6, 7 that moves the blocks at `from` by `far` cells.
function trap({ level, id, put }, from, [x, y], options = {}) {
  const trigger = paintTrigger(level, id, 6, 7);
  for (const spot of from) trigger.targets.push({ id: put(TYPES.BLOCK, ...spot).id, x: spot[0] + x, y: spot[1] + y, ...options });
}
const heard = (level, inputs) => heardIn(rerunAttempt(level, inputs, 0), level), keys = sounds => sounds.map(({ key }) => key);

test('he sounds like what he does', () => {
  assert.deepEqual(keys(heard(page(), [[JUMP, 10], [WAIT, 120]])), ['jump', 'land']);
  assert.deepEqual(keys(heard(page(({ put }) => { put(TYPES.COIN, 5, 7); put(TYPES.BLOCK, 9, 7); }), [[RIGHT, 200]])), ['coin', 'wall']);
  assert.deepEqual(keys(heard(page(({ put }) => put(TYPES.SPIKE_UP, 6, 7)), [[RIGHT, 200]])), ['spike']);
  assert.deepEqual(keys(heard(page(), [[RIGHT, 400]])), ['door']);
});

test('blocks that move together are one sound, and separate ones start a moment apart', () => {
  const moving = from => heard(page(tools => trap(tools, from, [0, 3])), [[RIGHT, 150]]), all = Array.from({ length: 8 }, (_, i) => i);
  const wall = moving(all.map(i => [8 + i, 1])), apart = moving(all.map(i => [1 + 2 * i, 1]));
  assert.deepEqual(keys(wall), ['slide', 'stop']); assert.equal(wall[0].size, 8);
  for (const key of ['slide', 'stop']) {
    const waits = apart.filter(sound => sound.key === key).map(({ late }) => late);
    assert.equal(waits.length, 8); assert.equal(Math.min(...waits), 0); assert.ok(Math.max(...waits) <= .25); assert.ok(new Set(waits).size > 4);
  }
});

test('what is hidden stays silent until it pops out', () => {
  const level = page(({ level, id, put }) => {
    const spike = put(TYPES.SPIKE_UP, 12, 5); put(TYPES.BLOCK, 12, 5, level.layers[1].id);
    paintTrigger(level, id, 6, 7).targets.push({ id: spike.id, x: 12, y: 4 });
  });
  assert.deepEqual(heard(level, [[RIGHT, 20], [WAIT, 100]]), []);
  assert.deepEqual(keys(heard(level, [[RIGHT, 150]])), ['pop']);
});

test('what is torn loose and put down sounds like it, and a trigger like nothing', () => {
  const sounds = heard(page(tools => trap(tools, [[12, 2]], [0, 3], { lift: true })), [[RIGHT, 150]]);
  assert.deepEqual(keys(sounds), ['tear', 'put']); assert.ok(sounds[0].seconds > 0);
  assert.deepEqual(heard(page(({ level, id }) => paintTrigger(level, id, 6, 7)), [[RIGHT, 150]]), []);
});

test('what was on its way when he died is still heard, more quietly', () => {
  const sounds = heard(page(tools => { trap(tools, [[10, 0]], [0, 6]); tools.put(TYPES.SPIKE_UP, 7, 7); }), [[RIGHT, 200]]);
  assert.deepEqual(keys(sounds), ['slide', 'spike', 'stop']); assert.ok(sounds[2].more < sounds[0].more);
});

test('every effect is heard, never distorts and is over soon', () => {
  for (const [key, { level }] of Object.entries(EFFECTS)) for (let version = 0; version < 4; version++) {
    const samples = samplesOf(key, version, .2);
    assert.ok(Math.abs(loudness(samples) - level) < .5, `${key} is at ${loudness(samples)}`);
    assert.ok(peak(samples) < .5, key); assert.ok(samples.length < .8 * RATE, key);
  }
});

test('a replay has all of the winning run and only what the others did differently', () => {
  const level = page(tools => { trap(tools, [[12, 2]], [0, 2]); tools.put(TYPES.COIN, 5, 7); tools.put(TYPES.SPIKE_UP, 1, 7); });
  const deaths = Array.from({ length: 200 }, (_, i) => rerunAttempt(level, [[RIGHT, 60], [WAIT, 1 + i % 20], [LEFT, 200]], i, i));
  const win = rerunAttempt(level, [[RIGHT, 400]], 200, 200), runs = [...deaths, win], plan = { ...planReplay(runs), runs, intro: .4 };
  const between = replaySounds(plan, level);
  // Each frame of the replay works out some more.
  for (const _ of runs) between(0, 0);
  const sounds = between(0, Infinity), count = key => sounds.filter(sound => sound.key === key).length;
  for (const { key } of heardIn(win, level)) assert.ok(count(key), key);
  assert.equal(count('coin'), 1); assert.equal(count('slide'), 1); assert.equal(count('door'), 1);
  assert.ok(count('spike') > 0 && count('spike') < 8, `${count('spike')} deaths`);
  assert.ok(sounds.every(({ time }) => time >= plan.intro));
});

test('every song a page can choose has music', () => {
  assert.deepEqual(Object.keys(MUSIC), SONGS);
});
