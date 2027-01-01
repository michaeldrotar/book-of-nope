import test from 'node:test';
import assert from 'node:assert/strict';
import { openFolds } from '../src/folds.js';
import { matching } from '../src/picker.js';

const named = names => names.map(name => ({ key: name, name }));
const found = (names, text) => matching(named(names), text).map(({ name }) => name);

test('finding by name puts the whole name first, then whole words', () => {
  const names = ['Trigger 20', 'Trigger 12', 'Trigger Group 2', 'Block 2', 'Trigger 2'];
  assert.deepEqual(found(names, ' TRIGGER 2 '), ['Trigger 2', 'Trigger Group 2', 'Trigger 20', 'Trigger 12']);
  assert.deepEqual(found(['Trigger Group 1, trigger 2', 'Trigger Group 1'], 'group 1'), ['Trigger Group 1, trigger 2', 'Trigger Group 1']);
  assert.deepEqual(found(names, ''), names);
  assert.deepEqual(found(names, 'spike'), []);
});

function browser() {
  const saved = new Map();
  globalThis.localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
}
function openAt(id) { const folds = openFolds(); folds.follow(id); return folds; }

test('each level remembers what was folded in it', () => {
  browser();
  const folds = openAt('one');
  folds.fold(['trigger:1', 'trigger:2'], true);
  folds.follow('two');
  assert.equal(folds.isFolded('trigger:1'), false);
  folds.fold(['layer:1'], true);
  folds.follow('one');
  folds.fold(['trigger:2'], false);
  const later = openAt('one');
  assert.deepEqual(['trigger:1', 'trigger:2', 'layer:1'].map(later.isFolded), [true, false, false]);
});

test('an open level that gets a new ID keeps what was folded', () => {
  browser();
  const folds = openFolds(), page = {};
  folds.follow('one', page);
  folds.fold(['trigger:1'], true);
  folds.follow('two', page);
  assert.equal(folds.isFolded('trigger:1'), true);
  assert.deepEqual(['one', 'two'].map(id => openAt(id).isFolded('trigger:1')), [true, true]);
});

test('a part opens while it holds the selection, and folds again after', () => {
  browser();
  const folds = openAt('one');
  folds.fold(['layer:1', 'layer:2'], true);
  folds.show(['g:5'], ['layer:1']);
  assert.deepEqual(['layer:1', 'layer:2'].map(folds.isFolded), [false, true]);
  // Folding it by hand wins until something is selected again.
  folds.fold(['layer:1'], true);
  folds.show(['g:5'], ['layer:1']);
  assert.equal(folds.isFolded('layer:1'), true);
  folds.selectAgain();
  folds.show(['g:5'], ['layer:1']);
  assert.equal(folds.isFolded('layer:1'), false);
  folds.show(['g:6'], ['layer:2'], true);
  assert.deepEqual(['layer:1', 'layer:2'].map(folds.isFolded), [false, false]);
  folds.show([], []);
  assert.deepEqual(['layer:1', 'layer:2'].map(folds.isFolded), [true, true]);
});

test('a fold follows its part when another player’s edit changes the ID', () => {
  browser();
  const folds = openAt('one');
  folds.fold(['trigger:7'], true);
  folds.rename(new Map([[7, 12]]));
  assert.deepEqual(['trigger:7', 'trigger:12'].map(openAt('one').isFolded), [false, true]);
});
