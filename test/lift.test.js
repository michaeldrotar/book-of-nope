import test from 'node:test';
import assert from 'node:assert/strict';
import { DEATH_CAUSE, STEP, startGame, stepGame } from '../src/engine.js';
import { gameplayText, packLevel, parseLevel, stringifyLevel, unpackLevel } from '../src/format.js';
import { TYPES, emptyLevel, paintObject, paintTrigger } from '../src/level.js';
import { inkOf, replayFrame, rerunAttempt } from '../src/replay.js';

// A floor along row 6 with the blob on it at 3, standing in a trigger. `add` returns what the trigger moves and where to.
function page(add, { lift = true, speed = 6 } = {}) {
  const level = emptyLevel(16, 9), [layer, events] = level.layers, put = (type, x, y) => paintObject(level, layer.id, type, x, y);
  for (let x = 0; x < 16; x++) for (const y of [6, 7]) put(TYPES.BLOCK, x, y);
  put(TYPES.SPAWN, 3, 5); put(TYPES.EXIT, 15, 1);
  const targets = add(put, (x, y) => layer.objects.find(o => o.x === x && o.y === y));
  Object.assign(paintTrigger(level, events.id, 3, 5), { speed, targets: targets.map(([{ id }, x, y]) => ({ id, x, y, ...(lift && { lift: true }) })) });
  return level;
}
function play(level, seconds, input = {}) {
  const game = startGame(level), events = [];
  for (let i = 0; i < seconds / STEP && game.status === 'playing'; i++) { stepGame(game, input); events.push(...game.events); }
  return Object.assign(game, { events });
}

test('a saw passes over him while it is lifted, and kills him when it slides', () => {
  const over = put => [[put(TYPES.BUZZSAW, 6, 5), 0, 5]];
  assert.equal(play(page(over), 3).status, 'playing');
  assert.equal(play(page(over, { lift: false }), 3).deathCause, DEATH_CAUSE.BUZZSAW);
});

test('a floor holds him while it is torn loose, longer the slower it is, and then lets go', () => {
  const falls = [3, 6, 12].map(speed => { const game = startGame(page((put, at) => [[at(3, 6), 3, 2]], { speed })); let ticks = 0; do { stepGame(game, {}); ticks++; } while (!(game.player.vy > .5 && ticks > 5)); return ticks * STEP; });
  for (const [i, time] of [1 / 3, 1 / 6, 1 / 12].entries()) assert.ok(Math.abs(falls[i] - time) < .04, `${falls}`);
});

test('a saw still kills him while it is torn loose', () => {
  const run = inputs => { const game = startGame(page(put => [[put(TYPES.BUZZSAW, 5, 5), 5, 1]], { speed: 3 })); for (const [ticks, input] of inputs) for (let i = 0; i < ticks; i++) stepGame(game, input); return game.status; };
  assert.equal(run([[60, { right: true }]]), 'dead');
  assert.equal(run([[60, {}], [40, { right: true }]]), 'playing');
});

test('what lifts lands when it would have arrived by sliding', () => {
  const arrives = lift => { const level = page(put => [[put(TYPES.SPIKE_UP, 9, 1), 14, 3]], { lift, speed: 4 }), game = startGame(level), [{ id }] = level.layers[1].triggers[0].targets; let ticks = 0; do { stepGame(game, {}); ticks++; } while (ticks < 5 || game.objects.get(id).motion); return ticks; };
  assert.equal(arrives(true), arrives(false));
});

test('a floor that lifts stops holding him, and one that slides carries him', () => {
  const up = (put, at) => [[at(3, 6), 3, 2]];
  const [lifted, slid] = [true, false].map(lift => play(page(up, { lift }), 2).player);
  assert.ok(Math.abs(lifted.y + lifted.h - 7) < .01 && Math.abs(slid.y + slid.h - 2) < .01, `${lifted.y}, ${slid.y}`);
});

test('what lands on him acts as it always does', () => {
  assert.equal(play(page(put => [[put(TYPES.BLOCK, 3, 1), 3, 5]]), 3).deathCause, DEATH_CAUSE.CRUSH);
  assert.equal(play(page(put => [[put(TYPES.SPIKE_UP, 6, 5), 3, 5]]), 3).deathCause, DEATH_CAUSE.SPIKE);
  assert.equal(play(page(put => [[put(TYPES.ONE_WAY, 3, 1), 3, 5]]), 3).status, 'playing');
});

test('a block that only catches his edge as it lands pushes him aside', () => {
  const level = page(put => [[put(TYPES.BLOCK, 4, 1), 4, 5]]), game = startGame(level);
  for (let i = 0; i < 2 / STEP; i++) stepGame(game, { right: game.player.x < 3.33 });
  assert.equal(game.status, 'playing');
  assert.ok(Math.abs(game.player.x + game.player.w - 4) < .01, `${game.player.x}`);
});

test('he only picks up a coin once it is down', () => {
  assert.equal(play(page(put => [[put(TYPES.COIN, 6, 5), 0, 5]]), 2).coinsRemaining.size, 1);
  assert.equal(play(page(put => [[put(TYPES.COIN, 6, 5), 3, 5]]), 2).coinsRemaining.size, 0);
});

test('lifts are kept with a level, and matter to whether it can be beaten', () => {
  const add = (put, at) => [[at(4, 6), 4, 3], [at(5, 6), 5, 3], [at(6, 6), 6, 3], [put(TYPES.SPIKE_UP, 9, 5), 9, 4]], level = page(add), [slides, lifts] = [page(add, { lift: false }), level].map(gameplayText);
  const moves = copy => copy.layers[1].triggers[0].targets.map(({ id, x, y, speed, lift }) => [id, x, y, speed ?? 6, !!lift]);
  for (const copy of [parseLevel(stringifyLevel(level)), unpackLevel(packLevel(level))]) assert.deepEqual(moves(copy), moves(level));
  assert.notEqual(slides, lifts);
});

test('a replay lifts what the game lifted, and it is down again at the end', () => {
  const level = page(put => [[put(TYPES.BUZZSAW, 6, 5), 0, 5]]), run = rerunAttempt(level, [[1, 200]], 0), [{ id }] = run.tracks;
  const up = time => replayFrame([run], time).terrain.get(id).get(0).up;
  assert.ok(up(.5) === 1 && up(run.duration) === 0, `${up(.5)}, ${up(run.duration)}`);
});

test('what lifts comes up right where it is, and is put down right where the game has it', () => {
  const level = page(put => [[put(TYPES.BUZZSAW, 6, 5), 0, 5]]), run = rerunAttempt(level, [[1, 200]], 0), [{ id }] = run.tracks;
  const at = time => replayFrame([run], time).terrain.get(id).get(0);
  assert.ok(at(.3).up > .3 && Math.abs(at(.3).x - 6) < .8, JSON.stringify(at(.3)));
  assert.ok(at(.9).up < .9 && Math.abs(at(.9).x) < .2, JSON.stringify(at(.9)));
  assert.equal(at(run.duration).x, 0);
});

test('ink misses what is lifted, even when he bursts under it', () => {
  const add = (put, at) => { put(TYPES.SPIKE_UP, 5, 5); return [[put(TYPES.BLOCK, 5, 4), 5, 1]]; }, level = page(add, { speed: 1 }), id = level.layers[1].triggers[0].targets[0].id;
  const stains = inputs => inkOf(rerunAttempt(level, inputs, 0), level).stains.filter(({ on }) => on === id);
  assert.equal(stains([[1, 130], ...Array.from({ length: 3 }, () => [[4, 12], [1, 48]]).flat()]).length, 0);
  assert.equal(stains([[1, 130], [2, 120]]).length, 0);
});
