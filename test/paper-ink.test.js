import test from 'node:test';
import assert from 'node:assert/strict';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { emptyLevel } from '../src/level.js';
import { soakPage } from '../src/paper-ink.js';

setFlagsFromString('--expose-gc');
const collect = runInNewContext('gc');

test('a new try lets go of the ink of the ones before it', async () => {
  const canvas = { width: 100, height: 100 }, level = emptyLevel(4, 4), him = { ink: '#000', rim: 0 }, kept = [];
  for (let i = 0; i < 5; i++) {
    const page = { ctx: { canvas }, cell: 10, name: 'paper', level, him, clock: 0 };
    soakPage(page, [{ index: 0, owner: {}, ink: { stains: [], drops: [] }, time: 0, him }], 1);
    kept.push(new WeakRef(page.soaked));
  }
  await new Promise(resolve => setTimeout(resolve));
  collect();
  assert.equal(kept.filter(each => each.deref()).length, 1);
});
