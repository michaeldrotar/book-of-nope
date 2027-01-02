import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { hugeLevel } from '../perf/scenes.js';
import { STEP, startGame, stepGame } from '../src/engine.js';
import { fromWire } from '../src/format.js';
import { decodeReplay } from '../src/replay-format.js';
import { TYPES, emptyLevel, paintObject } from '../src/level.js';
import { rerunAttempt } from '../src/replay.js';
import { ZONES } from '../src/routes.js';
import { beforeStep, openStage, watchStep } from '../src/stage.js';
import { starterLevel } from '../src/starters.js';
import { layoutWorld, standAt } from '../src/world.js';

// Stands in for the browser's canvas and counts what it is asked to draw. `points` are the corners of lines and shapes, which
// take the processor's time, and `draws` keep the graphics card busy.
const DRAWS = new Set(['fill', 'stroke', 'fillRect', 'drawImage', 'fillText', 'strokeText']);
let draws = 0, points = 0;
function pen(canvas) {
  let now = { a: 1, d: 1, e: 0, f: 0 };
  const saved = [], known = {
    canvas, globalAlpha: 1,
    save() { saved.push([now, known.globalAlpha]); },
    restore() { [now, known.globalAlpha] = saved.pop(); },
    getTransform: () => now,
    setTransform(a, b, c, d, e, f) { now = a.a ? a : { a, d, e, f }; },
    translate(x, y) { now = { ...now, e: now.e + x * now.a, f: now.f + y * now.d }; },
    scale(x, y) { now = { ...now, a: now.a * x, d: now.d * y }; },
    measureText: text => ({ width: 10 * text.length }),
    createImageData: (width, height) => ({ data: new Uint8ClampedArray(4 * width * height) }),
    createPattern: () => ({ setTransform() {} }),
    lineTo() { points++; }, bezierCurveTo() { points++; },
  };
  return new Proxy(known, { get: (known, name) => known[name] ?? (() => { if (DRAWS.has(name)) draws++; }) });
}
function newCanvas(width = 300, height = 150) {
  const canvas = { width, height, clientWidth: width, getContext: () => context }, context = pen(canvas);
  return canvas;
}
globalThis.document = { createElement: () => newCanvas() };
globalThis.Path2D = class { rect() {} moveTo() {} lineTo() { points++; } closePath() {} addPath() {} arc() {} ellipse() {} };
globalThis.DOMMatrix = class {};
const { drawPage } = await import('../src/draw.js'), { drawWorld } = await import('../src/world-art.js'), { playthrough } = await import('../src/scenes.js'), { drawEnding, planEnding } = await import('../src/ending.js');

const FRAME = 1 / 60;
function level(level) {
  const game = startGame(level), stage = openStage(game), ctx = newCanvas(level.width * 60, level.height * 60).getContext();
  return clock => {
    for (let time = 0; time < FRAME; time += STEP) { const before = beforeStep(game); stepGame(game, {}); watchStep(stage, game, before); }
    drawPage(ctx, level, { mode: 'play', game, stage, animationTime: clock });
  };
}
function map() {
  const [zone] = layoutWorld(ZONES).zones, { width, height } = zone.scenery, blob = standAt(zone.stops[0]);
  const ctx = newCanvas(width * 60, height * 60).getContext(), states = new Map(zone.stops.map(({ id }, i) => [id, { unlocked: i ? -1 : Infinity, inked: i ? 0 : 1, done: false, next: !i }]));
  return clock => {
    for (let time = 0; time < FRAME; time += STEP) blob.step();
    drawWorld(ctx, zone, { view: { x: 0, y: 0, width, height }, clock, still: false, states, blob });
  };
}
async function homepage() {
  const scene = playthrough(await decodeReplay(await readFile(new URL('../src/demo.moe-replay', import.meta.url))), { onTear() {} });
  const ctx = newCanvas(1600, 1600 * scene.view.height / scene.view.width).getContext();
  return () => { scene.advance(FRAME); scene.draw(ctx); };
}

// The moments of perf/scenes.js, and the most that a frame of each may take: a tenth more than it does.
for (const [name, open, most] of [
  ['a small level at rest', () => level(starterLevel('baby-steps')), { draws: 20, points: 40 }],
  ['a very large level', () => level(fromWire(hugeLevel())), { draws: 555, points: 218 }],
  ['the map', map, { draws: 60, points: 43 }],
  ['the homepage demo', homepage, { draws: 40, points: 203 }],
]) test(`${name} draws no more than it has to`, async () => {
  const draw = await open();
  let frames = 0;
  // Pictures that are kept get made in the first second.
  for (; frames < 60; frames++) draw(frames * FRAME);
  draws = points = 0;
  for (; frames < 180; frames++) draw(frames * FRAME);
  const each = { draws: draws / 120, points: points / 120 };
  for (const kind in most) assert.ok(each[kind] > 0 && each[kind] <= most[kind], `${each[kind]} ${kind} a frame, and at most ${most[kind]} are fine`);
});

test('a replay that shows some of the attempts still stamps how many there were', () => {
  const level = emptyLevel(20, 10), paint = (type, x) => paintObject(level, level.layers[0].id, type, x, 8); paint(TYPES.SPAWN, 2); paint(TYPES.EXIT, 9);
  const runs = Array.from({ length: 5 }, (_, i) => rerunAttempt(level, [[1, 20 + i]], i)), shown = [runs[1], runs[4]], plan = planEnding(runs, { shown });
  let drawn;
  drawEnding(null, level, plan, plan.total, { draw: (ctx, level, options) => { drawn = options; } });
  assert.equal(drawn.ending.tries, 5);
  assert.deepEqual(drawn.recap.tries.map(({ run }) => run), shown);
});
