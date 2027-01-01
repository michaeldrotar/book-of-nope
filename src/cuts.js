// The shapes that paper is cut into, in cells. The ink on a piece of paper has the same shape, so it ends where the paper does.
import { hash } from './hash.js';
import { TYPES } from './level.js';
import { spikeTriangles } from './terrain.js';

const TAU = Math.PI * 2;
export const nameOf = ({ x, y }) => `${x},${y}`;
// Which of the theme's two colors a block is in.
export const colorOf = ({ color }) => color ? 'other' : 'block';

// A cut wanders a little, always the same way at the same spot, so the paper around a trap looks the same before and after it goes.
const WANDER = .04;
const crooked = (x, y, much = WANDER) => [x + (hash(x * 131 + y * 7919 + 5) - .5) * 2 * much, y + (hash(x * 977 + y * 401 + 9) - .5) * 2 * much];
const FACET = .32;
// The outlines of some cells, clockwise, with holes the other way round.
export function outlines(cells) {
  const has = new Set(cells.map(nameOf)), edges = new Map();
  const edge = (x, y, dx, dy) => { const key = `${x},${y}`; if (!edges.has(key)) edges.set(key, []); edges.get(key).push([dx, dy]); };
  for (const { x, y } of cells) {
    if (!has.has(`${x},${y - 1}`)) edge(x, y, 1, 0);
    if (!has.has(`${x + 1},${y}`)) edge(x + 1, y, 0, 1);
    if (!has.has(`${x},${y + 1}`)) edge(x + 1, y + 1, -1, 0);
    if (!has.has(`${x - 1},${y}`)) edge(x, y + 1, 0, -1);
  }
  const loops = [];
  for (const [start, ways] of edges) while (ways.length) {
    let [x, y] = start.split(',').map(Number), way = null; const loop = [];
    for (;;) {
      const open = edges.get(`${x},${y}`);
      if (!open?.length) break;
      // Where two corners touch, turning right stays on the same block.
      const rank = way ? ([dx, dy]) => dx === -way[1] && dy === way[0] ? 0 : dx === way[0] && dy === way[1] ? 1 : 2 : () => 0;
      const next = open.reduce((a, b) => rank(b) < rank(a) ? b : a); open.splice(open.indexOf(next), 1);
      loop.push({ x, y, corner: !way || next[0] !== way[0] || next[1] !== way[1] });
      way = next; x += way[0]; y += way[1];
    }
    loops.push(loop);
  }
  return loops;
}
// The corners of a cut, and some of the spots along its straight sides, so that no two sides look alike.
const turns = loop => loop.filter(({ x, y, corner }) => corner || hash(x * 53 + y * 211) < FACET);
export const facets = (loop, cuts) => turns(loop).map(({ x, y }) => cuts?.spots.get(`${x},${y}`) ?? crooked(x, y));
// Paper that reaches the edge of the page runs past it.
const PAST = .3, past = (v, end) => v <= 0 ? -PAST : v >= end ? PAST : 0;
// Cuts some cells out as one sheet. On a `loose` page it stops at the edge.
export function cutOut(cells, level, loose) {
  const { width, height } = level, cuts = loose ? null : cutsOf(level), over = (v, end) => loose ? 0 : past(v, end);
  return outlines(cells).map(loop => turns(loop).map(({ x, y }) => { const [cx, cy] = cuts?.spots.get(`${x},${y}`) ?? crooked(x, y); return [cx + over(x, width), cy + over(y, height)]; }));
}
// How the blocks of a level lie before anything moves. A straight side skips most of its spots, and `spots` tells where the side really
// runs there. A piece that comes loose later has its corners at those, so it leaves exactly along the lines that were there already.
const known = new WeakMap();
export function cutsOf(level) {
  let key = 0; const { width, height } = level, blocks = level.layers?.flatMap(layer => layer.objects.filter(o => o.type === TYPES.BLOCK)) ?? [];
  for (const { x, y, color } of blocks) key = Math.imul(key, 31) + x * 131 + y * 8191 + (color ? 1 : 0) | 0;
  if (known.get(level)?.key === key) return known.get(level);
  const spots = new Map();
  for (const { cells } of restingSheets(blocks)) for (const loop of outlines(cells)) {
    const kept = new Set(turns(loop)), first = loop.findIndex(spot => kept.has(spot)), around = [...loop.slice(first), ...loop.slice(0, first), loop[first]], at = ({ x, y }) => { const [cx, cy] = crooked(x, y); return [cx + past(x, width), cy + past(y, height)]; };
    for (let i = 0; i < around.length - 1;) {
      let j = i + 1; while (!kept.has(around[j])) j++;
      const [[ax, ay], [bx, by]] = [at(around[i]), at(around[j])];
      for (let k = i + 1; k < j; k++) { const { x, y } = around[k], u = (k - i) / (j - i); spots.set(`${x},${y}`, [ax + (bx - ax) * u - past(x, width), ay + (by - ay) * u - past(y, height)]); }
      i = j;
    }
  }
  const cuts = { key, spots }; known.set(level, cuts);
  return cuts;
}
export const bent = (points, seed, much) => points.map(([x, y], i) => [x + (hash(seed * 71 + i * 13) - .5) * 2 * much, y + (hash(seed * 37 + i * 29) - .5) * 2 * much]);
export const ring = (r, n, inner = r, turn = 0) => Array.from({ length: n }, (_, i) => { const a = turn + i * TAU / n, d = i % 2 ? inner : r; return [Math.cos(a) * d, Math.sin(a) * d]; });
export const star = (r, x = 0, y = 0) => ring(r, 10, r * .45, -Math.PI / 2).map(([a, b]) => [a + x, b + y]);
export const arch = (w, h, x = 0) => [[x, 0], [x, -h * .62], [x + w * .1, -h * .85], [x + w * .32, -h * .98], [x + w * .5, -h], [x + w * .68, -h * .98], [x + w * .9, -h * .85], [x + w, -h * .62], [x + w, 0]];

// ---------- things ----------
export const LEDGE = .23;
// A plank `n` cells long that starts at `x`, `y`. Its cut only depends on where it is, so planks that split or join keep their shape.
export const plankCut = (n, { x, y }) => { const along = Array.from({ length: n + 1 }, (_, u) => u); const spot = (u, down) => { const [cx, cy] = crooked(x + u, 3 * y + down, .018); return [cx - x, cy - 3 * y - down + down * LEDGE]; }; return [...along.map(u => spot(u, 0)), ...along.toReversed().map(u => spot(u, 1))]; };
export const spikeSeed = ({ x, y }) => Math.floor(x + y * 3) & 3;
// Each around the point it is drawn at: the middle of its cell, the middle of a plate's top or the foot of the door.
export const SHAPES = {
  plate: bent([[-.47, 0], [.47, 0], [.47, .17], [-.47, .17]], 4, .014),
  spikes: (type, seed, size) => spikeTriangles(type, size).map((triangle, i) => bent(triangle.map(([a, b]) => [a - .5, b - .5]), seed * 5 + i, .014)),
  blade: bent(ring(.5, 26, .385), 3, .008), face: bent(ring(.31, 16), 8, .008), coin: bent(ring(.31, 14), 6, .012),
  frame: bent(arch(.84, 1, -.42), 2, .012), opening: arch(.58, .84, -.29), leaf: arch(.58, .84),
};

// ---------- blocks ----------
// Splits the resting blocks of every layer into sheets of paper. Blocks of one color that touch are one sheet, so no seam gives a trap
// away, and the two colors never join.
export function restingSheets(blocks) {
  const left = new Map(blocks.map(block => [`${nameOf(block)}:${colorOf(block)}`, block])), sheets = [];
  for (const [key, first] of left) {
    left.delete(key);
    const color = colorOf(first), cells = [{ x: first.x, y: first.y }];
    for (const { x, y } of cells) for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (left.delete(`${nx},${ny}:${color}`)) cells.push({ x: nx, y: ny });
    sheets.push({ cells: cells.sort((a, b) => a.y - b.y || a.x - b.x), color });
  }
  return sheets;
}
