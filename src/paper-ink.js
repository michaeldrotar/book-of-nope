// Draws the ink that comes off the blob. Ink that landed is painted once, into a picture that stays: one of the page itself, one of all the
// blocks that never move, and one for each other thing it is on, which is drawn wherever that thing goes. However much ink there is, a
// frame only paints what is new.
import { SHAPES, cutOut, nameOf, plankCut, restingSheets, spikeSeed } from './cuts.js';
import { hash } from './hash.js';
import { CREAM } from './ink.js';
import { STEP, dangerSize } from './engine.js';
import { TYPES, isSpike, isSpring, rotation } from './level.js';
import { inkOf } from './replay.js';
import { BEAD_FIELDS, CREEP, EVERY, HEAD, PAGE, REACH, SPINS, dropAt } from './splatter.js';

const TAU = Math.PI * 2, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
// Dyed paper still shows its grain and the light on its edges, and a `THING` keeps enough of its own color to be told apart in a big splat.
const DYE = .86;
export const THING = .72;
// The ink of a page that is bigger than this many pixels is drawn smaller and stretched.
const MOST = 6e6;
export const SAW_REST = .2;

// ---------- pictures ----------
const pathOf = loops => { const path = new Path2D(); for (const loop of loops) { loop.forEach(([x, y], i) => i ? path.lineTo(x, y) : path.moveTo(x, y)); path.closePath(); } return path; };
const canvasOf = (width, height) => { const canvas = document.createElement('canvas'); canvas.width = Math.max(1, width); canvas.height = Math.max(1, height); return canvas; };
// The parts of a thing that are drawn by themselves, each with its shape. `origin` is the spot in its cell that a part is drawn around, and
// `turn` is how far it is turned at rest.
function partsOf({ type, id, x, y }, size) {
  const middle = [.5, .5], round = loop => loop.map(([a, b]) => [a * size, b * size]);
  if (type === TYPES.BUZZSAW) return [{ name: 'blade', shape: [round(SHAPES.blade)], origin: middle, turn: SAW_REST + id % 4 }, { name: 'face', shape: [round(SHAPES.face)], origin: middle }];
  if (type === TYPES.EXIT) return [{ name: 'frame', shape: [SHAPES.frame, SHAPES.opening], origin: [.5, 1] }, { name: 'leaf', shape: [SHAPES.leaf], origin: [.21, 1] }];
  if (isSpike(type)) return [{ name: 'all', shape: SHAPES.spikes(type, spikeSeed({ x, y }), size), origin: middle }];
  if (isSpring(type)) { const turn = rotation(type) * Math.PI / 2; return [{ name: 'plate', shape: [SHAPES.plate], origin: [.5 - .15 * Math.sin(turn), .5 + .15 * Math.cos(turn)], turn }]; }
  return [{ name: 'coin', shape: [SHAPES.coin], origin: middle }];
}
// A picture that ink is painted into, which is cut out just like the paper it is on.
function openPart({ name, shape, origin: [ox, oy], turn = 0 }, cell) {
  const spots = shape.flat(), xs = spots.map(([x]) => x), ys = spots.map(([, y]) => y), left = Math.floor(Math.min(...xs) * cell) - 1, top = Math.floor(Math.min(...ys) * cell) - 1;
  const canvas = canvasOf(Math.ceil(Math.max(...xs) * cell) + 1 - left, Math.ceil(Math.max(...ys) * cell) + 1 - top), ctx = canvas.getContext('2d');
  ctx.translate(-left, -top); ctx.scale(cell, cell); const edge = { path: pathOf(shape), at: ctx.getTransform() }; ctx.clip(edge.path, 'evenodd'); ctx.rotate(-turn); ctx.translate(-ox, -oy);
  return { name, canvas, left, top, ctx, edge };
}
// Blocks and ledges meet along whole pixels, so ink that crosses from one to the next shows no line there. Paper hangs a little over the
// sides where nothing touches it.
const HANGS = .08, SIDES = [[-1, 0], [1, 0], [0, -1], [0, 1]];
function boxOf({ x, y, type }, touched, cell) {
  const [left, right, top, bottom] = SIDES.map(([dx, dy]) => touched.has(`${type}:${x + dx},${y + dy}`) ? 0 : HANGS * cell);
  return [Math.round(x * cell) - left, Math.round(y * cell) - top, Math.round((x + 1) * cell) + right, Math.round((y + 1) * cell) + bottom].map(Math.round);
}
function openBox(soaked, object) {
  const { cell } = soaked, [x0, y0, x1, y1] = boxOf(object, soaked.touched, cell), canvas = canvasOf(x1 - x0, y1 - y0), ctx = canvas.getContext('2d');
  ctx.translate(-x0, -y0); ctx.scale(cell, cell); const edge = { path: soaked.shown(), at: ctx.getTransform() };
  if (object.type === TYPES.BLOCK) ctx.clip(soaked.paper());
  else { let { x } = object, n = 1; const has = at => soaked.touched.has(`${object.type}:${at},${object.y}`); while (has(x - 1)) x--; while (has(x + n)) n++; edge.path = pathOf([plankCut(n, { x, y: object.y }).map(([a, b]) => [a + x, b + object.y])]); }
  ctx.translate(object.x, object.y);
  return { name: 'all', canvas, left: x0 - Math.round(object.x * cell), top: y0 - Math.round(object.y * cell), ctx, edge, painted: 0 };
}

// ---------- the big splat ----------
// A pool, fingers that shoot out of it with a bead at each end, and loose drops thrown further. Angles are from the way the ink goes.
const splats = new Map();
const LOOSE = 8;
const spread = (n, r, far) => Array.from({ length: n }, (_, i) => { const a = (i + r(-.42, .42)) / n * TAU, at = a > Math.PI ? a - TAU : a; return { a: at, far: far(at), thin: r(.07, .15), bead: r(.03, .06) }; });
function splatOf(seed) {
  if (splats.has(seed)) return splats.get(seed);
  if (splats.size > 300) splats.clear();
  let k = 0; const r = (a, b) => a + (b - a) * hash(seed + ++k * 7919), strong = r(0, TAU), pool = .29, fingers = spread(11 + Math.floor(r(0, 5)), r, a => r(.01, .06) + r(.02, .17) * (.55 + .45 * Math.cos(a - strong)) ** 1.5);
  const edge = Array.from({ length: 180 }, (_, i) => {
    const a = i / 180 * TAU, near = b => Math.abs(((a - b) % TAU + TAU + Math.PI) % TAU - Math.PI);
    return { a, pool: pool * (1 + .08 * Math.sin(a * 3 + seed % 7) + .06 * Math.sin(a * 5 + seed % 11)), out: fingers.reduce((far, finger) => Math.max(far, finger.far * Math.exp(-((near(finger.a) / finger.thin) ** 2))), 0) };
  });
  // The longest fingers throw the most, in line with themselves.
  const drops = fingers.flatMap(({ a, far }) => { let out = pool + far + r(.05, .1); return Array.from({ length: Math.round(far * 7 + r(-.4, 1)) }, (_, i) => { const made = { a: a + r(-.05, .05), far: out, size: r(.018, .042) * (1 - .16 * i), long: r(1.1, 1.8) }; out += r(.06, .13); return made; }); });
  for (let i = 0; i < LOOSE; i++) drops.push({ a: r(0, TAU), far: r(.45, .7), size: r(.012, .032), long: r(1, 1.4) });
  const made = { edge, beads: fingers.map(({ a, far, bead }) => ({ a, far: pool + far, size: bead })), drops: drops.filter(({ far, size, long }) => far + size * long + .02 < REACH), whole: new Map() };
  splats.set(seed, made);
  return made;
}
// It bursts out from the middle. `done` goes from 0 to 1. The whole of it is made once, however many things it is on.
export function splatPath(seed, done, more, { spots } = {}) {
  if (spots) return bodyPath(spots, more);
  const splat = splatOf(seed), known = done === 1 && splat.whole.get(more);
  if (known) return known;
  const { edge, drops, beads } = splat, path = new Path2D(), out = 1 - (1 - done) ** 3, grown = .5 + .5 * out;
  edge.forEach(({ a, pool, out: far }, i) => { const d = pool * grown + far * out + more, x = Math.cos(a) * d, y = Math.sin(a) * d; if (i) path.lineTo(x, y); else path.moveTo(x, y); }); path.closePath();
  // What flies off it shows where it lands, so that it leaves no trail.
  if (done === 1) for (const { a, far, size } of beads) { const x = Math.cos(a) * far, y = Math.sin(a) * far, r = size + more; path.moveTo(x + r, y); path.arc(x, y, r, 0, TAU); }
  for (const { a, far, size, long } of drops) if (done >= far / REACH) { const x = Math.cos(a) * far, y = Math.sin(a) * far, r = size * long + more; path.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); path.ellipse(x, y, r, size + more, a, 0, TAU); }
  if (done === 1) splat.whole.set(more, path);
  return path;
}
// The beads that his body came apart into, each joined to the ones close to it. What lies on a floor is a flat pool, and what flies is drawn out.
const JOINS = .185, RUNS_ON = .32, POOLS = .95, SINKS = .16;
function bodyPath(spots, more) {
  const path = new Path2D();
  for (const [i, [x, y, size, lies = 0, way = 0, fast = 0]] of spots.entries()) {
    const long = size * (1 + POOLS * lies + fast) + more, thin = size * (1 - SINKS * lies) / Math.sqrt(1 + fast) + more, turn = lies ? 0 : way;
    path.moveTo(x + Math.cos(turn) * long, y + Math.sin(turn) * long); path.ellipse(x, y, long, thin, turn, 0, TAU);
    for (let j = i + 1; j < spots.length; j++) {
      const [ox, oy, other, flat = 0] = spots[j], dx = ox - x, dy = oy - y, far = Math.hypot(dx, dy);
      const reach = lies > .5 && flat > .5 && Math.abs(dy) < .05 ? RUNS_ON : JOINS;
      if (far > reach || far < .01) continue;
      // The further apart, the thinner what joins them.
      const much = (1 - .62 * (far / reach) ** 2.5) * (1 - SINKS * Math.max(lies, flat)), nx = -dy / far, ny = dx / far, a = size * much + more, b = other * much + more;
      path.moveTo(x - nx * a, y - ny * a); path.lineTo(ox - nx * b, oy - ny * b); path.lineTo(ox + nx * b, oy + ny * b); path.lineTo(x + nx * a, y + ny * a); path.closePath();
    }
  }
  return path;
}
// Where the beads are at a moment.
function beadsAt({ at, frames }, time) {
  const along = clamp((time - at) / STEP / EVERY, 0, frames.length - 1), i = Math.floor(along), u = along - i, a = frames[i], b = frames[Math.min(frames.length - 1, i + 1)], spots = [];
  for (let k = 0; k < a.length; k += BEAD_FIELDS) if (a[k + 2]) {
    const on = b[k + 2] ? u : 0, dx = b[k] - a[k], dy = b[k + 1] - a[k + 1];
    spots.push([a[k] + dx * on, a[k + 1] + dy * on, a[k + 2], a[k + 3] + (b[k + 3] - a[k + 3]) * on, Math.atan2(dy, dx), on === u ? Math.min(1.5, Math.hypot(dx, dy) * 6) : 0]);
  }
  return spots;
}

// ---------- painting ----------
// A blot spreads as it lands, and a run makes its way down. Of a run, only what is new since `before` is traced, because painting an edge
// again makes it thicker. `more` makes all of it that much bigger.
const doneAt = ({ at, until }, time) => until > at ? clamp((time - at) / (until - at)) : 1, BROW = .17;
function trace(ctx, stain, time, before, more = 0) {
  const done = doneAt(stain, time);
  if (stain.to !== undefined) {
    const { x, w, from, start, to, head, fade = 0, thins } = stain, fresh = before < stain.at, top = fresh ? from : start + (to - start) * doneAt(stain, before), end = start + (to - start) * done;
    const wideAt = y => w * (1 - fade * Math.max(0, y - thins || 0)) + more, a = wideAt(top), b = wideAt(end);
    if (fresh && head) { const wide = a * HEAD; ctx.moveTo(x + wide, top); ctx.ellipse(x, top, wide, Math.min(wide, BROW), 0, 0, TAU); }
    ctx.moveTo(x - a, top); ctx.lineTo(x + a, top); ctx.lineTo(x + b, end); ctx.arc(x, end, b, 0, Math.PI);
    ctx.closePath();
    return;
  }
  // Paper drinks unevenly, so a blot is never quite round.
  const size = .4 + .6 * done, { x, y, bump, tilt = 0 } = stain, c = Math.cos(tilt), s = Math.sin(tilt), w = stain.w * size + more, h = stain.h * size + more, turn = bump * 40;
  const around = w + h > .3 ? 36 : 14;
  for (let i = 0; i <= around; i++) { const a = i / around * TAU, far = 1 + .1 * Math.sin(2 * a + turn) + .08 * Math.sin(3 * a - turn * 1.7) + .05 * Math.sin(5 * a + turn * 2.3), px = Math.cos(a) * w * far, py = Math.sin(a) * h * far; if (i) ctx.lineTo(x + px * c - py * s, y + px * s + py * c); else ctx.moveTo(x + px * c - py * s, y + px * s + py * c); }
  ctx.closePath();
}
// Ink creeps a little further into paper as it dries. On a dark page, a pale line goes around it instead, and where the ink gets to the
// edge of a thing the line runs along that.
const CREEPS = [[.25, .5], [.55, .3], [1, .16]];
// The paper around some stains, along whole pixels. Drawing a line again makes it thicker, so it is only drawn where there is new ink.
function around(stains, line, ctx) {
  const path = new Path2D(), { a, b, e, f } = ctx.getTransform();
  for (const { x, y, w, h, from, to, splat, reach = REACH } of stains) {
    if (splat !== undefined || b) { const far = reach + 1; path.rect(x - far, (y ?? from) - far, 2 * far, 2 * far); continue; }
    const wide = w * (to === undefined ? 1.23 : HEAD) + line, [top, foot] = to === undefined ? [y - h * 1.23 - line, y + h * 1.23 + line] : [from - wide, to + wide];
    const [x0, y0] = [Math.floor((x - wide) * a + e), Math.floor(top * a + f)], [x1, y1] = [Math.ceil((x + wide) * a + e), Math.ceil(foot * a + f)];
    path.rect((x0 - e) / a, (y0 - f) / a, (x1 - x0) / a, (y1 - y0) / a);
  }
  return path;
}
// Ink that lands on a blade stays on the part of it that was there at the time.
const spun = new WeakMap();
function paint(part, { him, stains }, time, before, line, clock) {
  const { ctx, edge } = part; part.painted++;
  const small = stains.filter(({ splat }) => splat === undefined), big = stains.filter(({ splat }) => splat !== undefined), blade = part.name === 'blade';
  const placed = (stain, draw) => { if (!blade) { draw(); return; } if (!spun.has(stain)) spun.set(stain, clock * SPINS); ctx.save(); ctx.translate(.5, .5); ctx.rotate(-spun.get(stain)); ctx.translate(-.5, -.5); draw(); ctx.restore(); };
  const all = (stains, from, more = 0) => { ctx.beginPath(); for (const stain of stains) placed(stain, () => trace(ctx, stain, time, from, more * (stain.creep ?? 1))); };
  const alone = (stain, more, draw) => placed(stain, () => { ctx.translate(stain.x, stain.y); draw(splatPath(stain.splat, doneAt(stain, time), more, stain)); ctx.translate(-stain.x, -stain.y); });
  const fill = path => ctx.fill(path);
  ctx.fillStyle = him.ink; ctx.globalCompositeOperation = 'source-over';
  if (small.length) { all(small, before); ctx.fill(); }
  for (const stain of big) alone(stain, 0, fill);
  ctx.globalCompositeOperation = 'destination-over';
  if (line) {
    ctx.strokeStyle = CREAM; ctx.lineWidth = 2 * line; ctx.lineJoin = 'round';
    if (small.length) { all(small, before); ctx.stroke(); }
    for (const stain of big) alone(stain, 0, path => ctx.stroke(path));
    if (edge) { ctx.save(); ctx.globalCompositeOperation = 'source-atop'; ctx.clip(around(stains, line, ctx)); ctx.setTransform(edge.at); ctx.stroke(edge.path); ctx.restore(); }
    return;
  }
  const isDry = ({ until }) => until <= time && until > before, dry = small.filter(isDry), whole = big.filter(isDry);
  for (const [more, alpha] of CREEPS) {
    ctx.globalAlpha = alpha;
    if (dry.length) { all(dry, -1, more * CREEP); ctx.fill(); }
  }
  ctx.globalAlpha = .4; for (const stain of whole) alone(stain, .015, fill);
  ctx.globalAlpha = 1;
}

const pages = new WeakMap(), kinds = new WeakMap();
const objectsOf = level => { if (!kinds.has(level)) kinds.set(level, new Map(level.layers.flatMap(({ objects }) => objects.map(object => [object.id, object])))); return kinds.get(level); };
// Going back in time, or showing something else, starts with a clean page.
function openPage({ ctx: { canvas }, cell, name, level }, tries) {
  const key = [name, cell, canvas.width, canvas.height].join(), before = pages.get(canvas);
  if (before?.key === key && before.owner === tries[0]?.owner && tries.every(({ index, time }) => !(before.seen.get(index)?.time > time + 1e-6))) return before;
  const objects = level.layers.flatMap(layer => layer.objects), blocks = objects.filter(({ type }) => type === TYPES.BLOCK);
  let paper, shown;
  const made = { key, owner: tries[0]?.owner, cell, level, page: null, blocks: null, things: new Map(), seen: new Map(), touched: new Set(objects.map(object => `${object.type}:${nameOf(object)}`)),
    paper: () => paper ??= pathOf(restingSheets(blocks).flatMap(({ cells }) => cutOut(cells, level))),
    // The edges of the blocks that can be seen. One that is buried mustn't show through.
    shown: () => shown ??= pathOf(restingSheets([...new Map(blocks.map(block => [nameOf(block), block])).values()]).flatMap(({ cells }) => cutOut(cells, level))) };
  pages.set(canvas, made);
  return made;
}
// A picture as big as the page. `fixed` are the blocks it is for.
function openWhole({ level: { width, height }, cell, touched, paper, shown }, fixed) {
  const scale = width * height * cell * cell > MOST ? Math.floor(Math.sqrt(MOST / (width * height))) : cell, canvas = canvasOf(Math.round(width * scale), Math.round(height * scale)), ctx = canvas.getContext('2d');
  if (fixed) { const path = new Path2D(); for (const block of fixed) { const [x0, y0, x1, y1] = boxOf(block, touched, scale); path.rect(x0, y0, x1 - x0, y1 - y0); } ctx.clip(path); }
  ctx.scale(scale, scale); if (fixed) ctx.clip(paper());
  return { canvas, ctx, ...(fixed && { edge: { path: shown(), at: ctx.getTransform() } }) };
}
// Each of the `tries` has its `ink`, the `time` it has got to and the ink `him`. Paints what landed since the last frame.
export function soakPage(page, tries, unit) {
  const { clock } = page, line = page.him.rim * unit, soaked = page.soaked = openPage(page, tries); soaked.line = line;
  for (const { index, ink, time, him } of tries) {
    if (!ink) continue;
    if (!soaked.seen.has(index)) soaked.seen.set(index, { stains: 0, drops: 0, flying: [], growing: [], time: -1 });
    const seen = soaked.seen.get(index), { stains, drops, forgot = 0 } = ink, before = seen.time;
    seen.time = time; seen.him = him; seen.body = ink.body;
    while (seen.stains < stains.length && stains[seen.stains].made <= time + 1e-6) seen.growing.push(stains[seen.stains++]);
    for (seen.drops = Math.max(seen.drops, forgot); seen.drops - forgot < drops.length && drops[seen.drops - forgot].at <= time + .2; seen.drops++) seen.flying.push(drops[seen.drops - forgot]);
    seen.flying = seen.flying.filter(({ until }) => until > time);
    if (!seen.growing.length) continue;
    const by = new Map();
    for (const stain of seen.growing) if (stain.at <= time) { if (!by.has(stain.on)) by.set(stain.on, []); by.get(stain.on).push(stain); }
    for (const [on, stains] of by) {
      const mine = { him, stains };
      if (on === PAGE) paint(soaked.page ??= openWhole(soaked), mine, time, before, line);
      else if (on === null) paint(soaked.blocks ??= openWhole(soaked, [...objectsOf(soaked.level).values()].filter(object => ink.fixed.has(object.id))), mine, time, before, line);
      else {
        if (!soaked.things.has(on)) { const object = objectsOf(soaked.level).get(on); soaked.things.set(on, object.type === TYPES.BLOCK || object.type === TYPES.ONE_WAY ? [openBox(soaked, object)] : partsOf(object, dangerSize(soaked.level, object.type)).map(part => openPart(part, soaked.cell))); }
        for (const part of soaked.things.get(on)) paint(part, mine, time, before, line, clock);
      }
    }
    seen.growing = seen.growing.filter(({ until }) => until > time);
  }
}
// The ink on one part of a thing, or nothing when it is clean.
export const inkOn = ({ soaked }, id, name) => { const parts = soaked?.things.get(id); return parts && (name ? parts.find(part => part.name === name) : parts[0]); };
// The ink on a block that has come loose. The line then also runs along the sides that were joined to other blocks before.
export function looseInkOn({ soaked }, { x, y, id }, { key, cut }) {
  const ink = inkOn({ soaked }, id), { line, cell } = soaked ?? {};
  if (!ink || !line) return ink;
  if (ink.loose?.key !== key || ink.loose.painted !== ink.painted) {
    const { canvas: { width, height } } = ink, canvas = ink.loose?.canvas ?? canvasOf(width, height), ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'copy'; ctx.drawImage(ink.canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-atop'; ctx.setTransform(cell, 0, 0, cell, -Math.round(x * cell) - ink.left, -Math.round(y * cell) - ink.top);
    ctx.strokeStyle = CREAM; ctx.lineWidth = 2 * line; ctx.lineJoin = 'round'; ctx.stroke(pathOf(cut()));
    ink.loose = { key, painted: ink.painted, canvas, left: ink.left, top: ink.top };
  }
  return ink.loose;
}
// Draws with the ink that dyes paper.
export function dyed(ctx, draw, much = DYE) { const { globalAlpha } = ctx; ctx.globalAlpha = globalAlpha * much; draw(); ctx.globalAlpha = globalAlpha; }
// The ink on the page itself, or the ink on the `blocks` that never move.
export function drawSoaked({ ctx, cell, x, y, level: { width, height }, soaked }, which) {
  if (!soaked?.[which]) return;
  const { canvas } = soaked[which], px = Math.round(x), py = Math.round(y), w = Math.round(width * cell), h = Math.round(height * cell);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // Only the part of a big page that shows.
  const left = clamp(-px, 0, w), top = clamp(-py, 0, h), wide = clamp(ctx.canvas.width - px, 0, w) - left, tall = clamp(ctx.canvas.height - py, 0, h) - top;
  if (wide > 0 && tall > 0) dyed(ctx, () => ctx.drawImage(canvas, left * canvas.width / w, top * canvas.height / h, wide * canvas.width / w, tall * canvas.height / h, px + left, py + top, wide, tall));
}
// Where a block has gone, the line also runs around the hole it left in the inked blocks that never move.
let ring;
export function drawHoles({ ctx, cell, x: px, y: py, level: { width }, soaked }, holes) {
  if (!soaked?.blocks || !soaked.line) return;
  const { canvas } = soaked.blocks, { line } = soaked, scale = canvas.width / width, m = Math.ceil(2 * line * cell) / cell, size = Math.round((1 + 2 * m) * cell);
  ring ??= canvasOf(1, 1);
  if (ring.width !== size) ring.width = ring.height = size;
  const on = ring.getContext('2d');
  for (const { x, y } of holes) {
    on.globalCompositeOperation = 'copy'; on.fillStyle = CREAM; on.fillRect(0, 0, size, size);
    const [near, far] = [Math.round((m - line) * cell), Math.round((1 + m + line) * cell)], path = new Path2D(); path.rect(0, 0, size, size); path.rect(near, near, far - near, far - near);
    on.globalCompositeOperation = 'destination-out'; on.fill(path, 'evenodd');
    on.globalCompositeOperation = 'destination-in'; on.drawImage(canvas, (x - m) * scale, (y - m) * scale, size / cell * scale, size / cell * scale, 0, 0, size, size);
    ctx.setTransform(1, 0, 0, 1, 0, 0); dyed(ctx, () => ctx.drawImage(ring, Math.round(px) + Math.round(x * cell) - Math.round(m * cell), Math.round(py) + Math.round(y * cell) - Math.round(m * cell)));
  }
}
const DRIES = .3;
// The drops that are in the air, and his body once it is ink.
export function drawDrops({ ctx, cell, x: px, y: py, him: { rim }, soaked }, unit) {
  ctx.setTransform(cell, 0, 0, cell, px, py);
  for (const under of rim ? [true, false] : [false]) for (const { flying, body, time, him } of soaked.seen.values()) {
    // What he came apart into, until it has dried.
    const left = body && time >= body.at ? 1 - clamp((time - body.until) / DRIES) : 0;
    if (left) { ctx.globalAlpha = left; ctx.fillStyle = under ? CREAM : him.ink; ctx.fill(bodyPath(beadsAt(body, time), under ? rim * unit : 0)); ctx.globalAlpha = 1; }
    if (!flying.length) continue;
    ctx.beginPath();
    for (const drop of flying) {
      if (drop.at > time) continue;
      const { x, y, turn, speed } = dropAt(drop, time - drop.at), long = 1 + Math.min(.7, speed * .05), { size } = drop;
      ctx.moveTo(x + Math.cos(turn) * size * long, y + Math.sin(turn) * size * long); ctx.ellipse(x, y, size * long, size / Math.sqrt(long), turn, 0, TAU);
    }
    if (under) { ctx.strokeStyle = CREAM; ctx.lineWidth = 2 * rim * unit; ctx.stroke(); } else { ctx.fillStyle = him.ink; ctx.fill(); }
  }
}

// The attempts of a replay, ready for `soakPage`. A few are worked out at a time, so a long replay doesn't wait for them.
export function triesOf(tries, level, inkFor) {
  const until = performance.now() + 5, owner = tries[0]?.run;
  return tries.map(({ index, run, time }) => ({ index, owner, ink: inkOf(run, level, performance.now() < until), time, him: inkFor(index) }));
}
