import test from 'node:test';
import assert from 'node:assert/strict';
import { startGame, stepGame } from '../src/engine.js';
import { sawLook } from '../src/gaze.js';
import { TYPES, emptyLevel, paintObject, paintTrigger } from '../src/level.js';
import { beforeStep, openStage, watchStep } from '../src/stage.js';

// A floor along row 7 with the blob on it at column 1, and whatever `add` puts there.
function play(add, ticks, keys = () => ({}), x = 1) {
  const level = emptyLevel(18, 10, 'Eyes', ['Under', 'Paper', 'Triggers']), [under, paper, wires] = level.layers;
  for (let column = 0; column < 18; column++) paintObject(level, paper.id, TYPES.BLOCK, column, 7);
  paintObject(level, paper.id, TYPES.SPAWN, x, 6); paintObject(level, paper.id, TYPES.EXIT, 17, 0);
  add({ put: (type, x, y) => paintObject(level, paper.id, type, x, y) ?? paper.objects.find(o => o.x === x && o.y === y), bury: (type, x, y) => paintObject(level, under.id, type, x, y),
    wire: (x, y, more) => Object.assign(paintTrigger(level, wires.id, x, y), more) });
  const game = startGame(level), stage = openStage(game);
  for (let tick = 0; tick < ticks; tick++) { const before = beforeStep(game), input = keys(tick); stepGame(game, input); watchStep(stage, game, before, input); }
  assert.equal(game.status, 'playing');
  return { game, gaze: stage.gaze };
}
const over = tick => ({ right: tick > 12, jump: tick >= 97 && tick < 115 }), saw = ({ put }) => put(TYPES.BUZZSAW, 7, 6);

test('the blob and a saw look at each other as he jumps over it', () => {
  const { game, gaze } = play(saw, 125, over), look = sawLook(game, 7, 6);
  assert.ok(gaze.y > .8, `he looks ${gaze.y} down`);
  assert.ok(look.y < -.8, `it looks ${look.y} up`);
});
test('he looks back at a saw while he runs away from it', () => {
  const { game, gaze } = play(saw, 150, over);
  assert.ok(game.player.vx > 0 && gaze.x < -.5, `he looks ${gaze.x} to the right`);
});
test('a trap far away does not catch his eye', () => assert.ok(play(saw, 60).gaze.much < .01));
test('he looks up at a spike that hangs over him', () => assert.ok(play(({ put }) => put(TYPES.SPIKE_DOWN, 1, 4), 60).gaze.y < -.8));
test('he never gives away a trap under a block or behind one', () => {
  assert.ok(play(({ put, bury }) => { bury(TYPES.BUZZSAW, 3, 6); put(TYPES.BLOCK, 3, 6); }, 60).gaze.much < .01);
  assert.ok(play(({ put }) => { put(TYPES.BLOCK, 2, 6); put(TYPES.BUZZSAW, 3, 6); }, 60).gaze.much < .01);
});
test('he looks at a block that comes at him, but not at one that carries him', () => {
  const move = (x, y, to, at) => ({ put, wire }) => { const { id } = put(TYPES.BLOCK, x, y); wire(...at, { speed: 2, targets: [{ id, ...to }] }); };
  assert.ok(play(move(5, 6, { x: 3, y: 6 }, [1, 6]), 60).gaze.x > .5);
  assert.ok(play(move(1, 7, { x: 9, y: 7 }, [1, 6]), 60).gaze.much < .01);
});
