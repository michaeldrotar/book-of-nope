import test from 'node:test';
import assert from 'node:assert/strict';
import { startGame, stepGame } from '../src/engine.js';
import { TYPES, emptyLevel, paintObject, paintTrigger } from '../src/level.js';
import { inkOf, replayFrame, rerunAttempt } from '../src/replay.js';
import { BEAD_FIELDS, PAGE } from '../src/splatter.js';
import { beforeStep, openStage, watchStep } from '../src/stage.js';

const LEFT = 0, WAIT = 1, RIGHT = 2, JUMP = 4;
// A floor from 2 to 9 with a wall at its left end and nothing to its right, and the blob `high` above it.
function yard(high = 0) {
  const level = emptyLevel(20, 14), [layer] = level.layers;
  for (let x = 2; x < 10; x++) paintObject(level, layer.id, TYPES.BLOCK, x, 11, 1);
  for (let y = 8; y < 11; y++) paintObject(level, layer.id, TYPES.BLOCK, 2, y, 1);
  paintObject(level, layer.id, TYPES.SPAWN, 8, 10 - high); paintObject(level, layer.id, TYPES.EXIT, 18, 2);
  return level;
}
const inkIn = (level, inputs) => inkOf(rerunAttempt(level, inputs, 0), level), jumps = times => Array.from({ length: times }, () => [[JUMP, 12], [WAIT, 48]]).flat();
const blots = ({ stains }) => stains.filter(({ to, splat }) => to === undefined && splat === undefined), runs = ({ stains }) => stains.filter(({ to }) => to !== undefined);

test('running leaves no ink, a jump leaves a little, and a longer fall leaves more', () => {
  const run = inkIn(yard(), [[WAIT, 20], [LEFT, 40], [WAIT, 60]]);
  assert.deepEqual([run.drops, run.stains], [[], []]);
  const much = (level, inputs) => inkIn(level, inputs).drops.reduce((sum, { size }) => sum + size ** 2, 0);
  const jump = much(yard(), [[WAIT, 20], ...jumps(1)]), fall = much(yard(8), [[WAIT, 200]]);
  assert.ok(jump > 0 && jump < fall, `${jump}, ${fall}`);
});

test('running into a wall leaves the mark of his face on it, and nothing on the floor', () => {
  const marks = blots(inkIn(yard(), [[LEFT, 160]]));
  assert.ok(marks.some(({ x, y, w, h }) => x + w > 2.9 && x <= 3 && h > w && y - h > 10 && y + h < 11));
  assert.ok(marks.every(({ x, y }) => x < 3.01 && y < 11));
});

test('ink stays where there is something to hold it, never in the air beside it', () => {
  const level = yard(), blocks = level.layers[0].objects.filter(({ type }) => type === TYPES.BLOCK);
  const marks = blots(inkIn(level, Array.from({ length: 12 }, () => [[RIGHT, 6], [WAIT, 4], [JUMP, 20], [WAIT, 60], [LEFT, 6]]).flat()));
  assert.ok(marks.length > 40);
  for (const { x, y, w } of marks) for (const at of [x - w, x, x + w]) assert.ok(blocks.some(block => at >= block.x && at <= block.x + 1 && y >= block.y && y <= block.y + 1), `${at}, ${y}`);
});

test('ink lands on spikes, springs, saws, coins and doors too', () => {
  const level = emptyLevel(20, 14), [layer] = level.layers, under = [TYPES.SPIKE_UP, TYPES.SPRING, TYPES.BUZZSAW, TYPES.COIN, TYPES.EXIT].map((type, i) => paintObject(level, layer.id, type, 3 + i, 9));
  for (let x = 2; x < 10; x++) paintObject(level, layer.id, TYPES.ONE_WAY, x, 6);
  paintObject(level, layer.id, TYPES.SPAWN, 3, 5);
  const { stains } = inkIn(level, [[WAIT, 20], ...Array.from({ length: 5 }, () => [...jumps(24), [RIGHT, 18], [WAIT, 12]]).flat()]);
  for (const { id, type } of under) assert.ok(stains.some(({ on }) => on === id), `type ${type}`);
});

test('ink soaks through a platform and drips on to what is below', () => {
  const level = yard(), ledges = [7, 8, 9].map(x => paintObject(level, level.layers[0].id, TYPES.ONE_WAY, x, 7));
  Object.assign(level.layers[0].objects.find(({ type }) => type === TYPES.SPAWN), { x: 8, y: 6 });
  const below = times => inkIn(level, [[WAIT, 20], ...jumps(times)]).stains.filter(({ on, x }) => on === null && x >= 7 && x <= 10).length;
  assert.ok(below(48) > below(4) + 10, `${below(4)}, ${below(48)}`);
  assert.ok(ledges.every(({ id }) => inkIn(level, [[WAIT, 20], ...jumps(48)]).stains.some(({ on }) => on === id)));
});

test('jumping on one spot soaks the paper deeper, but only so far', () => {
  const level = yard(), depth = times => Math.max(0, ...runs(inkIn(level, [[WAIT, 20], ...jumps(times)])).map(({ to }) => to));
  for (let y = 12; y < 14; y++) for (let x = 2; x < 10; x++) paintObject(level, level.layers[0].id, TYPES.BLOCK, x, y);
  assert.ok(depth(3) > 11 && depth(3) < depth(40) && depth(40) < 12, `${depth(3)}, ${depth(40)}`);
});

test('ink that is already there takes no more to draw, however long he jumps on it', () => {
  const at = minutes => inkIn(yard(), [[WAIT, 20], ...jumps(minutes * 120)]).stains.length, two = at(2), ten = at(10);
  assert.ok(ten < two * 1.5, `${two}, ${ten}`);
});

// A block of the floor that a trigger can move.
function loose(level, x, y) {
  const trigger = paintTrigger(level, level.layers.at(-1).id, 1, 1), piece = level.layers.flatMap(({ objects }) => objects).find(o => o.x === x && o.y === y);
  trigger.targets = [{ id: piece.id, x, y: 13 }];
  return piece;
}
test('ink on something that can move goes with it, and matches what stays where the two meet', () => {
  const level = yard(), { id } = loose(level, 8, 11), { stains } = inkIn(level, [[WAIT, 20], ...jumps(24)]);
  const own = stains.filter(({ on }) => on === id), across = own.filter(({ x, w }) => x - w < 0 && x > 0);
  assert.ok(across.length);
  for (const { x, w, made } of across) assert.ok(stains.some(other => other.on === null && other.made === made && other.w === w && Math.abs(other.x - 8 - x) < 1e-9));
});

test('ink soaks through a block to what can come out from under it', () => {
  const level = emptyLevel(20, 14, 'Hidden', ['Under', 'Over', 'Triggers']), [under, over] = level.layers;
  for (let x = 2; x < 10; x++) paintObject(level, over.id, TYPES.BLOCK, x, 11);
  const [stays, comes] = [7, 8].map(x => paintObject(level, under.id, TYPES.SPIKE_UP, x, 11));
  paintObject(level, over.id, TYPES.SPAWN, 8, 10); paintObject(level, over.id, TYPES.EXIT, 18, 2);
  loose(level, 8, 11);
  const { stains } = inkIn(level, [[WAIT, 20], ...jumps(12)]);
  assert.ok(stains.some(({ on }) => on === comes.id) && !stains.some(({ on }) => on === stays.id));
});

test('he bursts over the page and everything near him', () => {
  const level = yard(), [layer] = level.layers, spike = paintObject(level, layer.id, TYPES.SPIKE_UP, 5, 10), far = paintObject(level, layer.id, TYPES.SPIKE_UP, 15, 10);
  const splats = inkIn(level, [[LEFT, 300]]).stains.filter(({ splat }) => splat !== undefined).map(({ on }) => on);
  assert.ok([PAGE, null, spike.id].every(on => splats.includes(on)) && !splats.includes(far.id));
});

// The marks on the page itself after he left it, and how long after.
const leftBehind = (run, level) => inkOf(run, level).stains.filter(({ on, made }) => on === PAGE && made >= run.duration).map(({ x, y, made }) => ({ x, y, since: made - run.duration }));
test('off the page he is out of sight for a moment, and then splashes back from there', () => {
  const level = yard(), [layer] = level.layers, fell = leftBehind(rerunAttempt(level, [[RIGHT, 300]], 0), level);
  assert.ok(fell.length > 15 && fell.every(({ since }) => since > .2) && fell.some(({ y }) => y < 10), 'up from below');
  for (let x = 0; x < 20; x++) paintObject(level, layer.id, TYPES.BLOCK, x, 11);
  const aside = leftBehind(rerunAttempt(level, [[RIGHT, 300]], 0), level);
  assert.ok(aside.length > 15 && aside.every(({ x, since }) => x > 13 && since > .2) && aside.some(({ x }) => x < 18), 'in from the side');
  // The older rules lose him while he can still be seen, so he bursts right there.
  level.rules = 1;
  assert.ok(leftBehind(rerunAttempt(level, [[RIGHT, 300]], 0), level).some(({ x }) => x > 18));
});

test('an old replay without the pressed keys still shows where he burst', () => {
  const level = yard(); paintObject(level, level.layers[0].id, TYPES.SPIKE_UP, 5, 10);
  for (const keys of [[[LEFT, 300]], [[RIGHT, 300]]]) { const { inputs, ...run } = rerunAttempt(level, keys, 0); assert.ok(inputs && run.outcome === 'dead' && leftBehind(run, level).length); }
});

test('a replay has the ink of the game', () => {
  const level = yard(4), game = startGame(level), stage = openStage(game);
  for (const [{ left = false, right = false, jump = false }, ticks] of [[{}, 49], [{ jump: true }, 20], [{ left: true }, 160]]) for (let i = 0; i < ticks; i++) {
    const before = beforeStep(game), input = { left, right, jump }; stepGame(game, input); watchStep(stage, game, before, input);
  }
  const shape = ({ x, y, w, to }) => [x, y, w, to].map(v => v?.toFixed(4)).join(), { stains } = inkIn(level, [[WAIT, 49], [JUMP, 20], [LEFT, 160]]);
  assert.ok(stage.ink.stains.length > 5);
  // The replay also has what came down after the last tick.
  assert.deepEqual(stains.slice(0, stage.ink.stains.length).map(shape), stage.ink.stains.map(shape));
});

test('he bursts once, however long the page plays on after it', () => {
  const level = yard(); paintObject(level, level.layers[0].id, TYPES.SPIKE_UP, 5, 10);
  const game = startGame(level), stage = openStage(game);
  for (let i = 0; i < 400; i++) { const before = beforeStep(game), input = { left: true }; stepGame(game, input); watchStep(stage, game, before, input); }
  assert.equal(game.status, 'dead');
  assert.equal(stage.ink.stains.filter(({ on, splat }) => on === PAGE && splat !== undefined).length, 1);
});

// The beads that are left of him once he has settled, as [x, y].
function rest(level, inputs) {
  const { stains } = inkIn(level, inputs), { x, y, spots } = stains.find(({ on, splat }) => on === PAGE && splat !== undefined) ?? { spots: [] };
  return spots.map(([dx, dy]) => [x + dx, y + dy]);
}
const walled = add => { const level = yard(), [layer, wires] = level.layers; add((type, x, y) => paintObject(level, layer.id, type, x, y), (piece, x, y) => { (wires.triggers[0] ?? paintTrigger(level, wires.id, 8, 10)).targets.push({ id: piece.id, x, y }); }); return level; };

test('he runs down a spike into a puddle, and the spike is covered in him', () => {
  const level = walled(put => put(TYPES.SPIKE_UP, 5, 10)), spike = level.layers[0].objects.at(-1), left = rest(level, [[LEFT, 200]]);
  assert.ok(left.length > 30 && left.every(([, y]) => y > 10.5 && y < 11));
  const own = blots(inkIn(level, [[LEFT, 200]])).filter(({ on }) => on === spike.id);
  assert.ok(own.some(({ x }) => x > .55) && own.some(({ y }) => y < .45) && own.some(({ y }) => y > .7));
});

test('a saw is covered in him and flings him far', () => {
  const level = walled(put => put(TYPES.BUZZSAW, 5, 10)), saw = level.layers[0].objects.at(-1), { stains } = inkIn(level, [[LEFT, 200]]), own = blots({ stains }).filter(({ on }) => on === saw.id);
  for (const [low, high] of [[0, .4], [.6, 1]]) assert.ok(own.some(({ x }) => x > low && x < high) && own.some(({ y }) => y > low && y < high));
  assert.ok(blots({ stains }).some(({ on, x, y }) => on === PAGE && Math.hypot(x - 5.5, y - 10.5) > 1.5));
});

test('a block that comes down on him squeezes him out on both sides, and one from the side squeezes him up', () => {
  const inputs = [[WAIT, 200]], down = rest(walled((put, move) => { for (const x of [7, 8, 9]) move(put(TYPES.BLOCK, x, 7), x, 11); }), inputs);
  assert.ok(down.some(([x]) => x < 7) && down.every(([x, y]) => x < 7 || x > 10 || y < 11));
  const highest = (level, inputs) => Math.min(...inkOf(rerunAttempt(level, inputs, 0), level).body.frames.flatMap(beads => [...beads].filter((v, i) => i % BEAD_FIELDS === 1 && beads[i + 1])));
  const aside = walled((put, move) => { put(TYPES.BLOCK, 9, 10); move(put(TYPES.BLOCK, 6, 10), 9, 10); });
  assert.ok(highest(aside, inputs) < 9.5);
});

test('what was on its way still gets there after he is gone', () => {
  const level = walled((put, move) => move(put(TYPES.BLOCK, 8, 6), 8, 11)), { id } = level.layers[0].objects.at(-1), run = rerunAttempt(level, [[WAIT, 200]], 0);
  inkOf(run, level);
  const at = time => replayFrame([run], time, { timings: [{ start: 0, end: run.duration, stain: run.stain }] }).terrain.get(id).get(0).y;
  assert.ok(at(run.duration) < 10.5); assert.equal(at(run.duration + 1), 11);
});

test('what is put down on him stays clean, and he squirts out on all sides of it', () => {
  const level = yard(), [layer, wires] = level.layers, block = paintObject(level, layer.id, TYPES.BLOCK, 4, 10), trigger = paintTrigger(level, wires.id, 8, 10);
  trigger.targets = [{ id: block.id, x: 8, y: 10, speed: 8, lift: true }];
  const run = rerunAttempt(level, [[WAIT, 200]], 0), { stains, body } = inkOf(run, level), flew = body.frames.flatMap(beads => [...beads.keys()].filter(i => i % BEAD_FIELDS === 0 && beads[i + 2]).map(i => [beads[i], beads[i + 1]]));
  assert.equal(run.outcome, 'dead');
  assert.ok(flew.some(([x]) => x < 7.9) && flew.some(([x]) => x > 9.1) && flew.some(([, y]) => y < 9.9));
  assert.ok(blots({ stains }).filter(({ on }) => on === block.id).every(({ x, y }) => Math.min(x, 1 - x, y, 1 - y) < .4));
});
