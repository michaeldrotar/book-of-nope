import test from 'node:test';
import assert from 'node:assert/strict';
import { STEP, startGame, stepGame } from '../src/engine.js';
import { REST } from '../src/ink.js';
import { idles } from '../src/moves.js';
import { beforeStep, openStage, watchStep } from '../src/stage.js';
import { starterLevel } from '../src/starters.js';

const SHAPE = ['x', 'y', 'sx', 'sy', 'lean', 'bulge', 'lid', 'low', 'big'];
for (const [name, { time, pose }] of Object.entries(idles)) test(`${name} starts and ends with the blob standing as he was`, () => {
  for (const t of [0, time]) {
    const { look, drops, ...now } = { ...REST, ...pose(t) };
    for (const part of SHAPE) assert.ok(Math.abs(now[part] - REST[part]) < (part === 'lean' ? 2.5 : .07), `${part} is ${now[part]} at ${t}`);
    look.forEach((value, i) => assert.ok(Math.abs(value - REST.look[i]) < .08, `he looks at ${look} at ${t}`));
    assert.deepEqual(drops, []);
  }
});

test('the blob counts as waiting until the first press of a key', () => {
  const game = startGame(starterLevel('baby-steps')), stage = openStage(game);
  const play = (input, ticks) => { for (let i = 0; i < ticks; i++) { const before = beforeStep(game); stepGame(game, input); watchStep(stage, game, before, input); } };
  play({}, 3 / STEP);
  assert.ok(stage.rest > 2.8, `${stage.rest}`);
  play({ right: true }, 1);
  assert.equal(stage.rest, 0);
});
