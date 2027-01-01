import test from 'node:test';
import assert from 'node:assert/strict';
import { cutOut, cutsOf, facets, outlines, plankCut } from '../src/cuts.js';
import { TYPES, emptyLevel, paintObject } from '../src/level.js';

const onSide = ([x, y], loops) => loops.some(loop => loop.some(([ax, ay], i) => {
  const [bx, by] = loop[(i + 1) % loop.length], long = Math.hypot(bx - ax, by - ay), along = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long;
  return along > -1e-9 && along < long + 1e-9 && Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / long < 1e-9;
}));

test('a piece that is cut out of the floor keeps the edge the floor had there', () => {
  const level = emptyLevel(24, 12), floor = [];
  for (let x = 0; x < 24; x++) for (const y of [8, 9, 10]) floor.push(paintObject(level, level.layers[0].id, TYPES.BLOCK, x, y));
  const whole = cutOut(floor, level);
  for (let from = 1; from < 19; from++) {
    const piece = floor.filter(({ x, y }) => y === 8 && x >= from && x < from + 4), rest = floor.filter(cell => !piece.includes(cell));
    const tops = [...outlines(piece).map(loop => facets(loop, cutsOf(level))), ...cutOut(rest, level)].flat().filter(([, y]) => y < 8.5);
    assert.ok(tops.length > 4 && tops.every(point => onSide(point, whole)), `cut at ${from}`);
  }
});

test('a plank that splits keeps its shape', () => {
  const near = ([x, y], [a, b]) => Math.hypot(x - a, y - b) < 1e-9, whole = plankCut(5, { x: 3, y: 4 }), part = plankCut(2, { x: 5, y: 4 }).map(([x, y]) => [x + 2, y]);
  assert.ok(part.every(point => whole.some(other => near(point, other))));
});
