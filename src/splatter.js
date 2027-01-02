// The ink that the blob leaves when he hits something. It flies off him, lands on whatever is in its way, soaks in, runs down and drips on
// to what is below, and it stays for the whole attempt. It steps along with the game and never changes it, so a replay works out the same
// ink again from the pressed keys.
import { DEATH_CAUSE, PLAYER, STEP, dangerSize, inAir, overlaps, playOn } from './engine.js';
import { flow, pour } from './fluid.js';
import { hash } from './hash.js';
import { SPRING_SURFACE, TYPES, isSpike, isSpring, rotation, triggers } from './level.js';
import { solidRect, spikeTriangles } from './terrain.js';

const PULL = 34, LEDGE = .23, PLATE = .17, SOFT = 3, TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

// ---------- what ink lands on ----------
const round = r => [Array.from({ length: 16 }, (_, i) => [.5 + Math.cos(i * TAU / 16) * r, .5 + Math.sin(i * TAU / 16) * r])];
const box = (x, y, w, h) => [[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]];
const turned = (loops, turns) => loops.map(loop => loop.map(([x, y]) => [[x, y], [1 - y, x], [1 - x, 1 - y], [y, 1 - x]][turns]));
const DOOR = [[[.08, 1], [.08, .38], [.16, .15], [.35, .02], [.5, 0], [.65, .02], [.84, .15], [.92, .38], [.92, 1]]];
const forms = new Map();
// The outline of a thing within its cell. Ink stops on the face of something `flat`, and lands anywhere on the rest.
export function formOf(type, size = 1) {
  const key = `${type}:${size}`;
  if (!forms.has(key)) forms.set(key, type === TYPES.BLOCK ? { flat: true, loops: box(0, 0, 1, 1) }
    : type === TYPES.ONE_WAY ? { flat: true, loops: box(0, 0, 1, LEDGE) }
      : isSpring(type) ? { flat: true, loops: turned(box(.03, SPRING_SURFACE, .94, PLATE), rotation(type)) }
        : isSpike(type) ? { loops: spikeTriangles(type, size) }
          : type === TYPES.BUZZSAW ? { loops: round(.48 * size), spins: true }
            : type === TYPES.COIN ? { loops: round(.31) } : type === TYPES.EXIT ? { loops: DOOR } : null);
  return forms.get(key);
}
const within = (loops, x, y) => loops.some(loop => {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [ax, ay] = loop[i], [bx, by] = loop[j];
    if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
});
// How far down a thing goes below `x`.
function footOf(loops, x) {
  let foot = -Infinity;
  for (const loop of loops) for (const [i, [ax, ay]] of loop.entries()) {
    const [bx, by] = loop[(i + 1) % loop.length];
    if (x >= Math.min(ax, bx) && x <= Math.max(ax, bx)) foot = Math.max(foot, ax === bx ? Math.max(ay, by) : ay + (by - ay) * (x - ax) / (bx - ax));
  }
  return foot;
}

const targets = new WeakMap();
function movesIn(level) {
  if (!targets.has(level)) targets.set(level, new Set(triggers(level).flatMap(trigger => trigger.targets.map(({ id }) => id))));
  return targets.get(level);
}

// ---------- how much ink there is ----------
// A hit leaves `MUCH` of the ink that it could. A column of paper takes ink down between the two `DEPTHS`, at `SEEPS` cells a second and about
// `WIDE`, and `PASSES` of it goes on from the foot of a thing. On wet paper some of it lands up to `SINKS` deeper. It dries with a soft
// edge that reaches `CREEP` further.
const MUCH = .375, SINKS = .12, DEPTHS = [.06, .34], SEEPS = .35, WIDE = .19, PASSES = .4;
export const CREEP = .07;

// ---------- the ink of one attempt ----------
// `drops` are the ones that fly, and `stains` is all that ends up on things, in order. A stain is a blot, or a run from `from` down to `to`.
// Its place is measured from the corner of the thing it is `on`, or from the corner of the page when it is on blocks that never move.
// `made` is when it began, `at` when it shows and `until` when it is done. The big one that he leaves when he bursts is a `splat`, and it is
// on the page itself, `PAGE`, as well as on all that it reaches. A `live` one forgets the drops that landed.
export const PAGE = 'page';
export function openInk({ level, objects }, live = false) {
  const movers = movesIn(level), layers = new Map(level.layers.map(({ id }, i) => [id, i])), cells = new Map(), moving = [];
  for (const object of objects.values()) {
    const form = formOf(object.type, dangerSize(level, object.type));
    if (!form) continue;
    const thing = { object, form, home: { x: object.x, y: object.y }, moves: movers.has(object.id), rank: layers.get(object.layer) * 2 + Number(object.type !== TYPES.BLOCK), x: object.x, y: object.y, keys: [] };
    settle(cells, thing);
    if (thing.moves) moving.push(thing);
  }
  // A block that never moves shares its picture with the others like it, unless something can come out from between them.
  for (const things of cells.values()) for (const thing of things) thing.fixed = thing.object.type === TYPES.BLOCK && !thing.moves && ![...things].some(other => other.moves && other.object.type === TYPES.BLOCK);
  const fixed = new Set(); for (const things of cells.values()) for (const thing of things) if (thing.fixed) fixed.add(thing.object.id);
  return { fixed, ticks: 0, hits: 0, live, level, cells, moving, drops: [], forgot: 0, stains: [], air: [], due: [] };
}
const ROW = 4096;
// Files a thing under every cell it touches. What is lifted off the page touches none.
function settle(cells, thing) {
  const { object } = thing;
  for (const key of thing.keys) cells.get(key).delete(thing);
  thing.x = object.x; thing.y = object.y; thing.keys = []; thing.up = inAir(object);
  if (thing.up) return;
  for (let y = Math.floor(object.y); y < object.y + 1; y++) for (let x = Math.floor(object.x); x < object.x + 1; x++) {
    const key = y * ROW + x; thing.keys.push(key);
    if (!cells.has(key)) cells.set(key, new Set());
    cells.get(key).add(thing);
  }
}
// What can be seen at a spot. Something buried is out of reach.
function topAt({ cells }, coins, x, y) {
  let top = null;
  for (const thing of cells.get(Math.floor(y) * ROW + Math.floor(x)) ?? []) {
    if ((!top || thing.rank >= top.rank) && within(thing.form.loops, x - thing.x, y - thing.y) && (thing.object.type !== TYPES.COIN || coins.has(thing.object.id))) top = thing;
  }
  return top;
}

// Which parts of a thing are black already, so that more ink there adds nothing to draw.
const FINE = 12, SPECKS = 4;
function covers(thing, x, y, w, h) {
  thing.black ??= new Uint8Array(FINE * FINE);
  const { black } = thing, at = (px, py) => clamp(Math.floor(py * FINE), 0, FINE - 1) * FINE + clamp(Math.floor(px * FINE), 0, FINE - 1);
  const fresh = [[0, 0], [w * .85, 0], [-w * .85, 0], [0, h * .85], [0, -h * .85]].some(([dx, dy]) => black[at(x + dx, y + dy)] < SPECKS);
  if (!fresh) return false;
  black[at(x, y)]++;
  for (let j = Math.max(0, Math.floor((y - h) * FINE)); j < Math.min(FINE, (y + h) * FINE); j++) for (let i = Math.max(0, Math.floor((x - w) * FINE)); i < Math.min(FINE, (x + w) * FINE); i++) {
    if ((((i + .5) / FINE - x) / w) ** 2 + (((j + .5) / FINE - y) / h) ** 2 <= 1) black[j * FINE + i] = SPECKS;
  }
  return true;
}

// An uneven blot reaches this much further than its size.
const SPREADS = .07, REACHES = 1.3;
// Paper of the same kind that touches a thing at a spot.
const besideAt = (ink, coins, thing, x, y) => { const next = topAt(ink, coins, x, y); return next && next !== thing && next.object.type === thing.object.type && (Math.abs(next.y - thing.y) < .02 || Math.abs(next.x - thing.x) < .02) ? next : null; };
// All that a stain on `thing` is on, given its corners: the paper of the same kind that continues it, and what lies under a block and can
// come out from there one day. Ink soaks through to that, and shows when it does.
const inLine = (a, b) => Math.abs(a - b - Math.round(a - b)) < .02;
function reached({ cells }, thing, left, top, right, bottom) {
  const near = new Set(), on = new Set([thing]);
  for (let y = Math.floor(top); y < bottom; y++) for (let x = Math.floor(left); x < right; x++) for (const other of cells.get(y * ROW + x) ?? []) if (right > other.x && left < other.x + 1 && bottom > other.y && top < other.y + 1) near.add(other);
  for (const other of near) if (other.object.type === thing.object.type && inLine(other.x, thing.x) && inLine(other.y, thing.y)) on.add(other);
  if (thing.object.type === TYPES.BLOCK) for (const over of [...on]) for (const other of near) if (other.rank < over.rank && (over.moves || other.moves) && Math.abs(other.x - over.x) < 1 && Math.abs(other.y - over.y) < 1) on.add(other);
  return [...on];
}
// Leaves a stain on some things. All that never moves gets it together.
function leave(ink, stain, things) {
  let fixed = false;
  for (const thing of things) {
    if (thing.fixed) { if (!fixed) ink.stains.push({ ...stain, on: null }); fixed = true; continue; }
    const { x, y } = thing, down = stain.to === undefined ? { y: stain.y - y } : { from: stain.from - y, start: stain.start - y, to: stain.to - y };
    ink.stains.push({ ...stain, ...down, on: thing.object.id, x: stain.x - x });
  }
}
// Leaves a blot at a spot on `thing`, which reaches onto the paper beside it. `normal` points out of the face it landed on. With a `shape`, as
// how far it goes along that face and into it, it is pressed on right there.
function blot(ink, coins, thing, x, y, [nx, ny], size, seed, shape) {
  const { form } = thing, at = ink.ticks * STEP, r = i => hash(seed + i);
  let [wide, tall] = shape ?? [size * (1.3 + 1.1 * r(3)), size * (.85 + .5 * r(4))], px = x, py = y;
  const beside = (dx, dy) => besideAt(ink, coins, thing, dx, dy);
  if (form.flat) {
    // It stays on the face, as far as the paper goes. The wetter the paper is, the deeper some of it lands.
    const [left, top] = form.loops[0].reduce(([a, b], [c, d]) => [Math.min(a, c), Math.min(b, d)], [1, 1]), [right, bottom] = form.loops[0].reduce(([a, b], [c, d]) => [Math.max(a, c), Math.max(b, d)], [0, 0]);
    const across = ny !== 0, deep = across ? bottom - top : right - left, wet = thing.columns?.[Math.floor(clamp(x - thing.x, 0, .999) * COLUMNS)]?.wet ?? 0;
    tall = Math.min(tall, deep * .46);
    const sunk = shape ? 0 : Math.min(deep - tall * .7, tall * .8 + (deep < .5 ? .1 * r(8) : .3 * r(8) ** 3 + Math.min(SINKS, wet * .5) * r(10)));
    const fit = (v, from, to, before, after) => { const low = from + (before ? -1 : .03), high = to + (after ? 1 : -.03); wide = Math.min(wide, (high - low) / 2); return clamp(v, low + wide, high - wide); };
    if (across) { py = thing.y + (ny < 0 ? top + sunk : bottom - sunk); px = fit(x, thing.x + left, thing.x + right, beside(thing.x + left - .5, py), beside(thing.x + right + .5, py)); }
    else { px = thing.x + (nx < 0 ? left + sunk : right - sunk); py = fit(y, thing.y + top, thing.y + bottom, beside(px, thing.y + top - .5), beside(px, thing.y + bottom + .5)); [wide, tall] = [tall, wide]; }
  }
  const far = wide * REACHES + CREEP, deep = tall * REACHES + CREEP, on = form.flat ? reached(ink, thing, px - far, py - deep, px + far, py + deep) : [thing];
  // Where all of it is black already there is nothing to add.
  if (on.filter(each => covers(each, px - each.x, py - each.y, wide, tall)).length) leave(ink, { made: at, at, until: at + SPREADS, x: px, y: py, w: wide, h: tall, bump: r(9) - .5 }, on);
  if (!shape) soak(ink, thing, px - thing.x, py - thing.y, size);
}

// Leaves a small spot right where it hit.
function dab(ink, thing, x, y, w, h, seed) {
  const at = ink.ticks * STEP, far = Math.max(w, h) * REACHES + CREEP, on = reached(ink, thing, x - far, y - far, x + far, y + far);
  if (on.filter(each => covers(each, x - each.x, y - each.y, w, h)).length) leave(ink, { made: at, at, until: at + SPREADS, x, y, w, h, bump: hash(seed + 9) - .5 }, on);
}

// ---------- soaking ----------
// A run is wider at its `HEAD`, where the ink landed.
export const HEAD = 1.5;
const COLUMNS = 6, DRIP = .05, LEAST = .015;
// From 0 to 1, and close to what it is nearby.
const wave = (along, seed) => { const at = along / 5, i = Math.floor(at), u = at - i, r = k => hash((i + k) * 389 + seed * 7919); return r(0) + (r(1) - r(0)) * u * u * (3 - 2 * u); };
// A column of paper drinks some ink before any of it runs. After that it runs further down each time. Columns line up from one block to the
// next, so a run that crosses them doesn't show where they meet.
function columnAt(thing, x) {
  thing.columns ??= [];
  const near = clamp(Math.floor(x * COLUMNS), 0, COLUMNS - 1);
  for (const i of [near, near + 1, near - 1, near + 2, near - 2]) {
    if (i < 0 || i >= COLUMNS) continue;
    if (!thing.columns[i]) {
      const { x: hx, y: hy } = thing.home, across = k => hash((hx * COLUMNS + i) * 613 + k), r = k => hash((hx * COLUMNS + i) * 613 + hy * 7919 + k), at = (i + .5 + (across(1) - .5) * .7) / COLUMNS, foot = footOf(thing.form.loops, at);
      thing.columns[i] = { x: at, end: foot, wet: 0, dry: .04 + .22 * r(2), flows: 2 + 3 * r(3), thick: .65 + .7 * across(4), even: wave(hx * COLUMNS + i, hy), reach: r(5), foot: null, from: 0, over: 0, passed: 0, free: 0 };
    }
    if (thing.columns[i].end > -Infinity) return thing.columns[i];
  }
  return null;
}
function soak(ink, thing, x, y, amount, through) {
  const column = columnAt(thing, x), now = ink.ticks * STEP;
  if (!column) return;
  column.wet += amount;
  if (thing.form.spins) column.foot = column.end;
  else if (column.foot === null || y > column.foot + .12) { column.foot = column.from = Math.min(y, column.end); column.fresh = !through; }
  if (column.wet < column.dry && !through) return;
  const deep = DEPTHS[0] + (DEPTHS[1] - DEPTHS[0]) * (.85 * column.even + .15 * column.reach), stop = Math.min(column.end, column.from + deep);
  // The deeper it has gone, the more it takes to go further.
  let to = Math.min(stop, column.foot + (stop - column.foot) * (1 - Math.exp(-2 * amount * column.flows)));
  if (stop - to < 2 * LEAST) to = stop;
  const start = Math.max(now, column.free), until = start + (to - column.foot) / SEEPS;
  if (!thing.form.spins && to - column.foot > LEAST) {
    const top = Math.max(column.from, column.foot - .1), w = WIDE * column.thick, px = thing.x + column.x, out = w * HEAD + CREEP;
    const on = reached(ink, thing, px - out, thing.y + top - out, px + out, thing.y + to + out);
    leave(ink, { made: now, at: start, until, x: px, from: thing.y + top, ...(column.fresh && top === column.from && { head: true }), start: thing.y + column.foot, to: thing.y + to, w }, on);
    column.foot = to; column.free = until;
  }
  if (thing.object.type !== TYPES.BLOCK && column.foot >= stop - 1e-9 && stop === column.end) column.over += amount * PASSES;
  if (column.over < 1e-6 || column.over < DRIP && !below(ink, thing, column)) return;
  ink.due.push({ at: until, thing, column, amount: column.over }); column.over = 0;
}

// The block that touches the bottom of another. Ink goes straight on into it, and only drips from anything else once enough has gathered.
const below = ({ cells }, thing, { x, end }) => thing.object.type === TYPES.BLOCK && [...cells.get(Math.floor(thing.y + 1.01) * ROW + Math.floor(thing.x + x)) ?? []].some(next => next.object.type === TYPES.BLOCK && next !== thing && Math.abs(next.y - thing.y - end) < .02);

// ---------- flying ----------
const FLYING = 300, SHOWN = 3000, HANGS = .1, HOLDS = .3;
// One that hits the `paper` itself does so after that many seconds.
function fling(ink, x, y, vx, vy, size, seed, at = ink.ticks * STEP, paper = Infinity) {
  if (ink.air.length >= FLYING) return;
  const drop = { at, until: Infinity, x, y, vx, vy, size };
  if (ink.live && ink.drops.length >= 2 * FLYING) { ink.drops.splice(0, FLYING); ink.forgot += FLYING; }
  // A very long attempt stops remembering how its drops flew. They still land.
  if (ink.live || ink.drops.length < SHOWN) ink.drops.push(drop);
  ink.air.push({ drop, seed, px: x, py: y, deep: 0, reach: HOLDS * hash(seed + 21), paper });
}
// Where a drop is, `since` he lost it.
export const dropAt = ({ x, y, vx, vy }, since) => ({ x: x + vx * since, y: y + vy * since + PULL * since * since / 2, turn: Math.atan2(vy + PULL * since, vx), speed: Math.hypot(vx, vy + PULL * since) });

function fly(ink, coins) {
  const now = ink.ticks * STEP, { width, height } = ink.level;
  ink.air = ink.air.filter(flight => {
    const { drop, seed, px, py } = flight, since = now - drop.at;
    if (since <= 0) return true;
    const x = drop.x + drop.vx * since, y = drop.y + drop.vy * since + PULL * since * since / 2;
    flight.px = x; flight.py = y;
    if (y > height + .5 || x < -.5 || x > width + .5) { drop.until = now; return false; }
    const hit = topAt(ink, coins, x, y) ?? (y > py ? ledgeAcross(ink, px, py, x, y) : null);
    if (!hit && since >= flight.paper) {
      // The faster it is, the longer the mark.
      const fast = Math.hypot(drop.vx, drop.vy + PULL * since), long = 1.1 + Math.min(1.9, fast * .11 * (.5 + hash(seed + 3)));
      ink.stains.push({ made: now, at: now, until: now + .03, x, y, w: drop.size * long, h: drop.size, bump: hash(seed + 9) - .5, tilt: Math.atan2(drop.vy + PULL * since, drop.vx), creep: .25, on: PAGE });
      drop.until = now; return false;
    }
    if (!hit) { flight.deep = 0; return true; }
    let normal = [0, -1];
    if (hit.form.flat) {
      const [lx, ly] = [px - hit.x, py - hit.y], ledge = hit.object.type === TYPES.ONE_WAY;
      // A ledge lets everything through from below, just as it does with him.
      if (ledge && (drop.vy + PULL * since < 0 || ly > .02)) return true;
      if (within(hit.form.loops, lx, ly)) normal = [0, -1];
      else if (!ledge) normal = ly <= footTop(hit) ? [0, -1] : ly >= footOf(hit.form.loops, .5) ? [0, 1] : [lx < .5 ? -1 : 1, 0];
    } else if ((flight.deep += Math.hypot(x - px, y - py)) < flight.reach) return true;
    drop.until = now;
    blot(ink, coins, hit, x, y, normal, drop.size, seed);
    return false;
  });
}
const footTop = ({ form }) => Math.min(...form.loops[0].map(([, y]) => y)) + .001;
// A fast drop can cross a thin ledge in one tick.
function ledgeAcross({ cells }, px, py, x, y) {
  for (let row = Math.floor(py); row <= Math.floor(y); row++) for (const thing of cells.get(row * ROW + Math.floor(x)) ?? []) {
    if (thing.object.type === TYPES.ONE_WAY && py <= thing.y && y >= thing.y && x >= thing.x && x <= thing.x + 1) return thing;
  }
  return null;
}
// Ink that came through a thing goes on into what touches it from below, or falls.
function pass(ink, coins, { thing, column, amount }) {
  const x = thing.x + column.x, y = thing.y + column.end, seed = Math.round(x * 512) * 31 + Math.round(y * 512) * 17 + column.passed++ * 7919;
  if (thing.object.type === TYPES.COIN && !coins.has(thing.object.id)) return;
  const next = topAt(ink, coins, x, y + .03);
  if (next && next !== thing) soak(ink, next, x - next.x, Math.max(0, y - next.y), amount, true);
  else if (y < ink.level.height) fling(ink, x, y + .02, 0, 0, clamp(.03 + amount * .5, .035, .085), seed, ink.ticks * STEP + HANGS * hash(seed));
}

// ---------- hitting things ----------
// How fast he comes down from a jump on even ground. Faster than that, he leaves up to half as much as he could.
const JUMPED = 11;
// What he hit in one tick, given how he was moving before it. `normal` points away from what he hit, `power` is from 0 to 1, and `share` is how
// much of the ink for that he leaves.
function impacts({ vx, vy, grounded }, { player, events = [] }) {
  const middle = player.x + PLAYER.w / 2, feet = player.y + PLAYER.h, found = [], add = (x, y, normal, power, share = 1) => found.push({ x, y, normal, power: clamp(power), share });
  const kinds = new Set(events.map(({ type }) => type));
  if (kinds.has('bounce')) {
    const up = Math.abs(player.vy) > Math.abs(player.vx), way = Math.sign(up ? player.vy : player.vx);
    if (up) add(middle, way < 0 ? feet : player.y, [0, way], .6); else add(way > 0 ? player.x : player.x + PLAYER.w, player.y + PLAYER.h / 2, [way, 0], .6);
    return found;
  }
  if (kinds.has('jump')) add(middle, feet, [0, -1], .08);
  if (player.grounded && !grounded && vy > SOFT) add(middle, feet, [0, -1], (vy - SOFT) / 22, 1 - .5 * clamp((vy - JUMPED) / 5));
  else if (vy < -SOFT && player.vy === 0 && !player.grounded) add(middle, player.y, [0, 1], (-vy - SOFT) / 22);
  // Letting go of the keys never stops him from this speed in one tick.
  if (Math.abs(vx) > SOFT && player.vx === 0) add(vx > 0 ? player.x + PLAYER.w : player.x, player.y + PLAYER.h * .52, [-Math.sign(vx), 0], (Math.abs(vx) - 1) / 18);
  return found;
}
// How much of a wall his face covers, up and down and into it.
const FACE = [.31, .24], SPLATTERS = 7;
function splash(ink, coins, { x, y, normal: [nx, ny], power, share }) {
  const seed = Math.round(x * 512) * 31 + Math.round(y * 512) * 17 + ink.hits++ * 104729, r = i => hash(seed + i * 7919);
  if (nx) { smash(ink, coins, x, y, nx, clamp(power / .3, .4, 1), seed); return; }
  const many = Math.max(1, Math.round((2 + 13 * power ** .9) * MUCH * share)), half = PLAYER.w / 2;
  for (let i = 0; i < many; i++) {
    // Drops shoot out low to both sides, and a few go up.
    const side = i % 2 ? 1 : -1, out = side * (.35 + .75 * r(i * 9 + 1)) * (i % 5 === 4 ? .3 : 1), speed = (2.6 + 8.5 * power ** .7) * (.55 + .6 * r(i * 9 + 2)), size = (.028 + .05 * r(i * 9 + 3) ** 2) * (.8 + .9 * power);
    fling(ink, x + side * half * r(i * 9 + 4), y + ny * .04, Math.sin(out) * speed, ny * Math.cos(out) * speed, size, seed + i * 131);
  }
  for (let i = 0; i < 1 + Math.round(3 * power * MUCH * share); i++) {
    const px = x + (r(i * 5 + 501) - .5) * 1.7 * half, py = y - ny * .06, thing = topAt(ink, coins, px, py);
    if (thing) blot(ink, coins, thing, px, py, [nx, ny], (.045 + .12 * power * MUCH * share) * (.7 + .6 * r(i * 5 + 502)), seed + i * 977);
  }
}
// He runs into a wall with his face. It leaves its mark there with splashes around it, and nothing falls to the floor.
function smash(ink, coins, x, y, nx, hard, seed) {
  const r = i => hash(seed + i * 7919), thing = topAt(ink, coins, x - nx * .06, y);
  if (thing) blot(ink, coins, thing, x - nx * .06, y, [nx, 0], .05, seed, [FACE[0] * hard, FACE[1] * hard]);
  for (let i = 0; i < Math.round(SPLATTERS * hard); i++) {
    const along = (i % 2 ? 1 : -1) * (.24 + .42 * r(i * 5 + 1)) * hard, py = y + along, px = x - nx * (.03 + .26 * r(i * 5 + 2) ** 1.5), size = (.022 + .05 * r(i * 5 + 3) ** 2) * (.6 + .4 * hard), on = topAt(ink, coins, px, py);
    // Only where the wall can be seen from his side.
    if (on?.form.flat && !topAt(ink, coins, x + nx * .1, py)?.form.flat) dab(ink, on, px, py, size, size * (1 + .6 * r(i * 5 + 4)), seed + i * 977);
  }
}
// The way out between what presses him: along x when it came from above or below, and every way from `under` something that was put down on him.
function gapOf(objects, player) {
  let least = Infinity, turn = null;
  for (const object of objects) {
    const b = !inAir(object) && solidRect(object);
    if (!b || !overlaps(player, b)) continue;
    const across = Math.min(player.x + player.w - b.x, b.x + b.w - player.x), down = Math.min(player.y + player.h - b.y, b.y + b.h - player.y);
    if (Math.min(across, down) < least) { least = Math.min(across, down); turn = across < down ? 'y' : 'x'; }
  }
  // What slides at him is never this deep into him before it kills him, but what comes down on him is.
  return least < .2 ? turn : 'under';
}
function burst(ink, game) {
  const { player, deathCause, objects } = game, { width, height } = ink.level, x = clamp(player.x + PLAYER.w / 2, .22, width - .22), y = clamp(player.y + PLAYER.h / 2, .22, height - .22);
  const gap = deathCause === DEATH_CAUSE.CRUSH && objects ? gapOf(objects.values(), player) : null;
  spillBody(ink, game, x, Math.round(x * 512) * 31 + Math.round(y * 512) * 17 + ink.hits++ * 104729, gap);
}

// ---------- his body ----------
// Anything that pops him sets free what he is made of. From then on he is a liquid that runs down, splashes and settles. `frames` has where its
// beads are, as x, y, size and how flat they lie, every `EVERY` ticks. Once it has settled, by `until`, it is a stain like any other.
export const EVERY = 2, BEAD_FIELDS = 4;
const SETTLES = 1.15, BEAD = .068, SKIN = .035, FASTEST = 17, SQUIRTS = 9, LEAPS = 4.5, STRAYS = 2.2, STILL = .9, HITS = .15, LIES = .14, SPLASHED = 12;
function spillBody(ink, { player, deathCause, objects }, x, seed, gap) {
  const at = ink.ticks * STEP, r = i => hash(seed + i * 7919), beads = pour({ x, foot: player.y + PLAYER.h, w: PLAYER.w, h: PLAYER.h, vx: clamp(player.vx ?? 0, -9, 9), vy: clamp(player.vy ?? 0, -12, 14) });
  const middle = player.y + PLAYER.h / 2, off = deathCause === DEATH_CAUSE.FALL ? [0, 1] : deathCause === DEATH_CAUSE.EDGE ? beyond(ink.level, player) : null, body = { at, until: at + SETTLES, frames: [], beads, seed, gap };
  for (const [i, bead] of beads.entries()) Object.assign(bead, { i, size: BEAD * (.72 + .6 * r(i)), lies: 0, vx: bead.vx + (r(i + 99) - .5) * 1.6, vy: bead.vy + (r(i + 199) - .5) * 1.6, left: 0 });
  if (deathCause === DEATH_CAUSE.BUZZSAW && objects) {
    const far = ({ x: sx, y: sy }) => (sx + .5 - x) ** 2 + (sy + .5 - middle) ** 2, { id } = [...objects.values()].filter(({ type }) => type === TYPES.BUZZSAW).sort((a, b) => far(a) - far(b))[0];
    for (const things of ink.cells.values()) for (const thing of things) if (thing.object.id === id) body.saw = thing;
  }
  // He is pressed against what doesn't move.
  if (gap === 'under') {
    // Under it he shoots out to every side that is near and open.
    const ways = Array.from({ length: AROUND }, (_, i) => { const way = (i + .5) / AROUND * TAU; let far = 0; while (far < WAY && blockAt(ink, x + Math.cos(way) * far, middle + Math.sin(way) * far)) far += .05; return { way, far }; }), near = Math.min(...ways.map(({ far }) => far));
    body.ways = ways.filter(({ far }) => far < WAY && far <= near * 1.8 + .35).map(({ way }) => way); body.middle = { x, y: middle };
  } else if (gap) { const still = (px, py) => blockAt(ink, px, py)?.moving === false; body.seam = seamOf(still, gap, x, middle); }
  if (off) leavePage(body, player, off, x, middle);
  // What bursts against the edge comes back off it.
  else if (deathCause === DEATH_CAUSE.EDGE) for (const bead of beads) { bead.vx *= -.5; bead.vy *= player.y < 0 ? -.5 : 1; }
  ink.body = body; frame(body);
  // A little of it splashes back from where he hit.
  if (deathCause === DEATH_CAUSE.SPIKE) for (let i = 0; i < SPLASHED; i++) {
    const vx = player.vx ?? 0, vy = player.vy ?? 0, fast = Math.hypot(vx, vy) || 1, way = Math.atan2(-vy / fast - .5, -vx / fast) + (r(i * 5 + 300) - .5) * 2.4, speed = 2.5 + 4.5 * r(i * 5 + 301);
    fling(ink, x + vx / fast * .3, middle + vy / fast * .3, Math.cos(way) * speed, Math.sin(way) * speed, .02 + .032 * r(i * 5 + 302) ** 2, seed + i * 977, at + .05 * r(i * 5 + 303), r(i * 5 + 304) < .4 ? .06 + .14 * r(i * 5 + 305) : Infinity);
  }
}
// Off the page he hits something out there. What splashes back over the edge is all there is to see of that. It comes `BACK` along with the
// splash in the sound of a fall.
const BACK = .27, BURSTS = .16, FAN = 1.15, NARROW = .75, SPLATS = [.5, .7];
// The way to the side of the page that all of him is beyond. Older rules lose him as soon as he touches it, and then he bursts right there.
const beyond = ({ width }, { x, y }) => x <= -PLAYER.w ? [-1, 0] : x >= width ? [1, 0] : y <= -PLAYER.h ? [0, -1] : null;
function leavePage(body, { vx = 0, vy = 0 }, [nx, ny], x, y) {
  const fast = clamp(vx * nx + vy * ny, 9, 20), falls = ny > 0;
  body.off = { nx, ny, x, y, hard: clamp(fast / 16, .75), back: body.at + BACK };
  // He falls on until he is out of sight.
  for (const bead of body.beads) Object.assign(bead, { leaves: true, hidden: !falls, vx: falls ? clamp(vx, -4, 4) : 0, vy: falls ? fast : 0 });
}
function splashBack(ink, bead, now) {
  const { off: { nx, ny, x, y, hard, back }, seed } = ink.body, { width, height } = ink.level, r = k => hash(seed + bead.i * 131 + k * 7919), late = BURSTS * r(20) ** 1.5;
  if (now < back + late) {
    bead.x += bead.vx * STEP; bead.y += bead.vy * STEP;
    bead.hidden ||= bead.y > height;
    return;
  }
  // The first of it goes the furthest. From below it has to come up out of the hole that he fell down.
  const up = ny > 0, turn = (r(21) + r(22) - 1) * (up ? NARROW * (1.3 - .6 * r(23)) : FAN), speed = (up ? 10 + 13 * r(23) : 5 + 11 * r(23)) * hard * (1 - .4 * late / BURSTS), c = Math.cos(turn) * speed, s = Math.sin(turn) * speed;
  const px = nx ? (nx > 0 ? width : 0) + nx * .1 : clamp(x + (r(24) - .5) * .5, .1, width - .1), py = ny ? (ny > 0 ? height : 0) + ny * .1 : y + (r(24) - .7) * .5, vx = -nx * c + ny * s, vy = -ny * c + nx * s - Math.abs(nx) * 4;
  bead.leaves = bead.hidden = false;
  if (r(25) < SPLATS[+up]) { fling(ink, px, py, vx, vy, .032 + .085 * r(26) ** 2, seed + bead.i * 53, now, .04 + (up ? .5 : .34) * r(27)); bead.gone = true; return; }
  Object.assign(bead, { x: px, y: py, vx, vy });
}
const frame = ({ beads, frames }) => { const places = new Float32Array(beads.length * BEAD_FIELDS); for (const [i, { x, y, size, lies, hidden, gone }] of beads.entries()) places.set([x, y, hidden || gone ? 0 : size, lies], i * BEAD_FIELDS); frames.push(places); };
// The line along which what presses him closes, just outside what stays where it is.
function seamOf(still, gap, x, y) {
  for (let far = 0; far < .9; far += .02) for (const way of [1, -1]) if (gap === 'x' ? still(x, y + far * way) : still(x + far * way, y)) return (gap === 'x' ? y : x) + far * way - way * SKIN;
  return null;
}
function blockAt({ cells }, x, y) {
  for (const thing of cells.get(Math.floor(y) * ROW + Math.floor(x)) ?? []) if (thing.object.type === TYPES.BLOCK && x >= thing.x && x <= thing.x + 1 && y >= thing.y && y <= thing.y + 1) return { thing, moving: !!thing.object.motion || !!(thing.vx || thing.vy) };
  return null;
}
// The sides of a spike that ink can run down, each with the way out of it.
function slopesOf(form) {
  return form.slopes ??= form.loops.map(loop => {
    const [mx, my] = [0, 1].map(k => (loop[0][k] + loop[1][k] + loop[2][k]) / 3);
    return loop.map(([ax, ay], i) => {
      const [bx, by] = loop[(i + 1) % 3], far = Math.hypot(bx - ax, by - ay), side = (bx - ax) * (my - ay) - (by - ay) * (mx - ax) > 0 ? 1 : -1;
      // The side it grows from runs along the edge of its cell.
      return { ax, ay, nx: side * (by - ay) / far, ny: -side * (bx - ax) / far, foot: ax === bx || ay === by };
    });
  });
}
// What a bead is touching, as how deep it is in and the way out.
function touching(ink, { x, y, py }, thing) {
  const { type } = thing.object, lx = x - thing.x, ly = y - thing.y;
  if (type === TYPES.BLOCK) {
    if (lx <= -SKIN || lx >= 1 + SKIN || ly <= -SKIN || ly >= 1 + SKIN) return null;
    const open = [[lx + SKIN, -1, 0], [1 + SKIN - lx, 1, 0], [ly + SKIN, 0, -1], [1 + SKIN - ly, 0, 1]].filter(([, nx, ny]) => !blockAt(ink, thing.x + (nx ? (nx > 0 ? 1.03 : -.03) : clamp(lx, .01, .99)), thing.y + (ny ? (ny > 0 ? 1.03 : -.03) : clamp(ly, .01, .99))));
    const [deep, nx, ny] = open.sort(([a], [b]) => a - b)[0] ?? [];
    return deep < .35 ? { deep, nx, ny } : null;
  }
  if (type === TYPES.ONE_WAY || type === TYPES.SPRING) {
    const top = (type === TYPES.ONE_WAY ? 0 : SPRING_SURFACE) - SKIN;
    return lx > 0 && lx < 1 && ly > top && py - thing.y <= top + .03 ? { deep: ly - top, nx: 0, ny: -1 } : null;
  }
  if (isSpike(type)) {
    for (const slopes of slopesOf(thing.form)) {
      const deep = slopes.map(({ ax, ay, nx, ny }) => SKIN - (lx - ax) * nx - (ly - ay) * ny);
      if (deep.some(v => v <= 0)) continue;
      const i = deep.reduce((best, v, i) => slopes[i].foot || best >= 0 && deep[best] <= v ? best : i, -1);
      return { deep: deep[i], nx: slopes[i].nx, ny: slopes[i].ny };
    }
    return null;
  }
  if (type === TYPES.BUZZSAW) { const dx = lx - .5, dy = ly - .5, far = Math.hypot(dx, dy) || 1e-3, deep = sawSize(thing) + SKIN - far; return deep > 0 ? { deep, nx: dx / far, ny: dy / far } : null; }
  return null;
}
const sawSize = ({ form }) => form.loops[0][0][0] - .5;
// Ink stays where a bead touched something, and along the way that it slides there.
const COATS = .1, MOST = 9;
function wet(ink, coins, bead, thing, x, y, normal, size) {
  if (bead.on === thing && Math.hypot(bead.lx - x + thing.x, bead.ly - y + thing.y) < COATS || bead.left > (thing.form.flat ? 2 : MOST)) return;
  Object.assign(bead, { on: thing, lx: x - thing.x, ly: y - thing.y, left: bead.left + 1 });
  blot(ink, coins, thing, x, y, normal, size, ink.body.seed + bead.i * 977 + bead.left * 131);
}
// How fast a saw takes ink around with it, and throws it.
export const SPINS = 7;
const KEEPS = .62, GRABS = .22, DRAWS = 75;
function onSaw(ink, coins, bead, now) {
  const { saw, seed, at } = ink.body, r = k => hash(seed + bead.i * 131 + k * 7919), cx = saw.x + .5, cy = saw.y + .5;
  bead.angle += SPINS * STEP; bead.x = cx + Math.cos(bead.angle) * bead.out; bead.y = cy + Math.sin(bead.angle) * bead.out;
  if (now < bead.stays) return;
  // It lets go along the way that it spins.
  const c = Math.cos(bead.angle), s = Math.sin(bead.angle), hard = 1 - .45 * clamp((now - at) / KEEPS);
  for (let i = 0; i < 2; i++) { const speed = (5 + 11 * r(20 + i)) * hard, out = 1 + 3 * r(30 + i); fling(ink, bead.x, bead.y, -s * speed + c * out, c * speed + s * out - 1, (i ? .022 : .034) + .034 * r(40 + i) ** 2, seed + bead.i * 53 + i * 7, now, r(50 + i) < .72 ? .05 + .27 * r(60 + i) : Infinity); }
  bead.gone = true;
}
function grab(ink, coins, bead, { nx, ny }, now) {
  const { saw, seed, at } = ink.body, r = k => hash(seed + bead.i * 131 + k * 7919), size = sawSize(saw);
  Object.assign(bead, { caught: true, angle: Math.atan2(ny, nx), out: size * (.72 + .34 * r(1)), stays: now + .05 + KEEPS * r(2) ** 1.4 });
  // It is smeared around the blade as well.
  for (const [angle, out, much] of [[bead.angle, size * .9, .1], [bead.angle + (r(3) - .5) * TAU * clamp(.25 + (now - at) * 6), size * (.45 + .5 * r(4)), .06 + .05 * r(5)]]) blot(ink, coins, saw, saw.x + .5 + Math.cos(angle) * out, saw.y + .5 + Math.sin(angle) * out, [nx, ny], much, seed + bead.i * 977 + Math.round(out * 99));
}
// What is caught where two blocks have closed shoots along between them to the nearer end, and some of it to the other.
const SHOOTS = 20, WAY = 4, AROUND = 24;
function fromUnder(ink, bead, now) {
  const { ways, middle, seed } = ink.body, r = k => hash(seed + bead.i * 131 + k * 7919);
  if (!bead.hidden) {
    if (!ways.length) { bead.gone = true; return; }
    Object.assign(bead, { hidden: true, way: ways[bead.i % ways.length] + (r(7) - .5) * .2, out: .1 + .2 * r(8), fast: 7 + 13 * r(9) });
  }
  const c = Math.cos(bead.way), s = Math.sin(bead.way);
  bead.out += bead.fast * STEP; bead.x = middle.x + c * bead.out; bead.y = middle.y + s * bead.out; bead.vx = bead.vy = 0;
  if (blockAt(ink, bead.x, bead.y)) { if (bead.out > WAY) bead.gone = true; return; }
  const speed = 2 + .32 * bead.fast;
  // Some of it hits the page right there.
  if (r(10) < .35) { fling(ink, bead.x, bead.y, c * speed * 1.4, s * speed * 1.4, .025 + .035 * r(11), seed + bead.i * 53, now, .03 + .12 * r(12)); bead.gone = true; return; }
  bead.hidden = false; bead.vx = c * speed; bead.vy = s * speed - 1;
}
function inSeam(ink, bead, now) {
  if (ink.body.gap === 'under') { fromUnder(ink, bead, now); return; }
  const { gap, seam, seed } = ink.body, along = gap, across = gap === 'x' ? 'y' : 'x', r = k => hash(seed + bead.i * 131 + k * 7919), shut = v => gap === 'x' ? blockAt(ink, v, seam) : blockAt(ink, seam, v);
  if (!bead.hidden) {
    const ends = [-1, 1].map(way => { for (let far = .05; far < WAY; far += .1) if (!shut(bead[along] + far * way)) return far; return Infinity; }), [back, on] = ends.map(far => 1 / (far + .6));
    if (seam === null || back + on === 0) { bead.gone = true; return; }
    Object.assign(bead, { hidden: true, way: r(7) < on / (back + on) ? 1 : -1, since: now });
  }
  bead[across] = seam; bead[along] += bead.way * SHOOTS * STEP; bead.vx = bead.vy = 0;
  if (shut(bead[along])) { if (now - bead.since > .5) bead.gone = true; return; }
  // The first of it shoots out the furthest.
  const fast = bead.way * (1.5 + 5.5 * Math.exp(-(now - ink.body.at) * 6) + 2.5 * r(8)), up = -(1 + 4 * r(9));
  bead.hidden = false; bead.vx = gap === 'x' ? fast : (r(10) - .5) * 3; bead.vy = gap === 'x' ? up : fast;
}
function stepBody(ink, coins) {
  const { body } = ink, now = ink.ticks * STEP, { beads, saw } = body, free = beads.filter(bead => !bead.caught && !bead.hidden && !bead.gone && !bead.leaves), { width, height } = ink.level;
  // A saw pulls him in at first.
  if (saw && now - body.at < GRABS) for (const bead of free) { const dx = saw.x + .5 - bead.x, dy = saw.y + .5 - bead.y, far = Math.hypot(dx, dy) || 1; bead.vx += dx / far * DRAWS * STEP; bead.vy += dy / far * DRAWS * STEP; }
  flow(free, STEP, PULL);
  for (const bead of free) {
    // It never splashes back up far, except from between two walls, and then it hardly goes to the sides.
    const up = body.off ? FASTEST : body.gap === 'y' || body.gap === 'under' ? SQUIRTS : body.gap || now - body.at > HITS ? LEAPS : FASTEST, aside = body.gap === 'y' ? STRAYS : body.gap ? SQUIRTS : FASTEST;
    if (bead.vy < -up) { bead.vy = -up; bead.y = bead.py - up * STEP; }
    if (Math.abs(bead.vx) > aside) { bead.vx = aside * Math.sign(bead.vx); bead.x = bead.px + bead.vx * STEP; }
    bead.rests = false;
    const fast = Math.hypot(bead.vx, bead.vy); if (fast > FASTEST) { bead.vx *= FASTEST / fast; bead.vy *= FASTEST / fast; bead.x = bead.px + bead.vx * STEP; bead.y = bead.py + bead.vy * STEP; }
    for (let round = 0; round < 2; round++) for (const thing of thingsBy(ink, bead)) {
      const hit = touching(ink, bead, thing);
      if (!hit) continue;
      if (thing === saw) { grab(ink, coins, bead, hit, now); break; }
      const { deep, nx, ny } = hit, { vx = 0, vy = 0, form: { flat } } = thing; bead.x += nx * deep; bead.y += ny * deep;
      const into = (bead.vx - vx) * nx + (bead.vy - vy) * ny, along = (bead.vx - vx) * -ny + (bead.vy - vy) * nx, back = Math.max(0, into);
      // It drags along a floor, and a slope stops most of what runs up it.
      const tx = along * (flat ? .8 : along * nx < 0 ? .6 : .985);
      bead.vx = vx + nx * back - ny * tx; bead.vy = vy + ny * back + nx * tx; bead.rests ||= flat && ny < 0;
      wet(ink, coins, bead, thing, bead.x - nx * (SKIN + .03), bead.y - ny * (SKIN + .03), [nx, ny], flat ? .018 : .085);
    }
    bead.lies = clamp(bead.lies + (bead.rests ? 1 : -2) * STEP / LIES);
    if (!bead.caught && body.gap && blockAt(ink, bead.x, bead.y)) inSeam(ink, bead, now);
    if (bead.y > height + .3 || bead.x < -.3 || bead.x > width + .3) bead.gone = true;
  }
  for (const bead of beads) if (!bead.gone) { if (bead.leaves) splashBack(ink, bead, now); else if (bead.caught) onSaw(ink, coins, bead, now); else if (bead.hidden && !free.includes(bead)) inSeam(ink, bead, now); }
  if ((ink.ticks - Math.round(body.at / STEP)) % EVERY === 0) frame(body);
  // It can settle sooner.
  if (now - body.at > SETTLES / 2 && beads.every(({ gone, hidden, caught, vx, vy }) => gone || !hidden && !caught && Math.abs(vx) + Math.abs(vy) < STILL)) body.until = now;
  if (now >= body.until) settleBody(ink, coins);
}
function thingsBy({ cells }, { x, y }) {
  const found = [], left = Math.floor(x - SKIN), right = Math.floor(x + SKIN), foot = Math.floor(y + SKIN);
  for (let cy = Math.floor(y - SKIN); cy <= foot; cy++) for (let cx = left; cx <= right; cx++) { const things = cells.get(cy * ROW + cx); if (things) for (const thing of things) if (!found.includes(thing)) found.push(thing); }
  return found;
}
// What is left of him is a stain on the page and on everything that it is in front of.
function settleBody(ink, coins) {
  const { body } = ink, { beads, seed } = body, at = ink.ticks * STEP, left = beads.filter(bead => !bead.gone && !bead.hidden && !bead.caught), falls = ({ lies, vx, vy }) => !lies && Math.hypot(vx, vy) > 1.5, rest = left.filter(bead => !falls(bead));
  for (const bead of left) if (falls(bead)) fling(ink, bead.x, bead.y, bead.vx, bead.vy, bead.size, seed + bead.i * 977);
  body.done = true; body.beads = [];
  if (!rest.length) return;
  const x = rest.reduce((sum, bead) => sum + bead.x, 0) / rest.length, y = rest.reduce((sum, bead) => sum + bead.y, 0) / rest.length, spots = rest.map(bead => [bead.x - x, bead.y - y, bead.size, bead.lies]), near = new Set();
  for (const bead of rest) for (const dy of [-BEAD, BEAD]) for (const dx of [-BEAD, BEAD]) { const thing = topAt(ink, coins, bead.x + dx, bead.y + dy); if (thing) near.add(thing); }
  const stain = { made: at, at, until: at, splat: seed, spots, reach: Math.max(...spots.map(([a, b]) => Math.hypot(a, b))), x, y };
  ink.stains.push({ ...stain, on: PAGE }); leave(ink, stain, near);
}

const LANDS = 3;
const settled = ({ air, due, body }) => !air.length && !due.length && (!body || body.done);
// When an attempt is over, the rest of its ink comes down right away, with the times it will take. After a death the page plays on until then,
// and `each` is called for every tick of that.
export function drainInk(ink, game, each, until = Infinity) {
  const dead = game.status === 'dead'; ink.end ??= ink.ticks + LANDS / STEP;
  while (ink.ticks < ink.end && !(settled(ink) && !(dead && ink.moving.some(({ object }) => object.motion)))) {
    if (until < Infinity && performance.now() >= until) return false;
    if (dead) { playOn(game); each?.(); }
    ink.ticks++; follow(ink); advance(ink, game.coinsRemaining);
  }
  return true;
}
// The ink of a death that nothing else is known about. `time` is when it was.
export function spill(game, { x, y }, time, deathCause) {
  const ink = openInk(game);
  ink.ticks = Math.round(time / STEP); ink.over = true;
  burst(ink, { player: { x: x - PLAYER.w / 2, y: y - PLAYER.h / 2 }, coinsRemaining: game.coinsRemaining, deathCause, objects: deathCause === DEATH_CAUSE.BUZZSAW ? game.objects : null }); drainInk(ink, game);
  return ink;
}
// Call after every engine step. `before` is how he was moving before it.
export function stepInk(ink, before, game) {
  const { player, events = [], status, coinsRemaining: coins } = game;
  ink.ticks++;
  const hit = !ink.over && (events.length || player.vx !== before.vx || player.vy !== before.vy) ? impacts(before, game) : [], died = status === 'dead' && !ink.over;
  if (ink.moving.length) follow(ink);
  if (!hit.length && !died && settled(ink)) return;
  if (died) burst(ink, game); else for (const each of hit) splash(ink, coins, each);
  ink.over = status !== 'playing';
  advance(ink, coins);
}
// Keeps up with what moved.
function follow(ink) {
  for (const thing of ink.moving) {
    const { object } = thing; thing.vx = (object.x - thing.x) / STEP; thing.vy = (object.y - thing.y) / STEP;
    if (thing.up || inAir(object)) thing.vx = thing.vy = 0;
    if (thing.x !== object.x || thing.y !== object.y || thing.up !== inAir(object)) settle(ink.cells, thing);
  }
}
function advance(ink, coins) {
  const now = ink.ticks * STEP;
  if (ink.body && !ink.body.done && now > ink.body.at) stepBody(ink, coins);
  fly(ink, coins);
  // Nothing drips from what is lifted off the page.
  for (let i = 0; i < ink.due.length;) if (ink.due[i].at <= now && !inAir(ink.due[i].thing.object)) pass(ink, coins, ink.due.splice(i, 1)[0]); else i++;
}
