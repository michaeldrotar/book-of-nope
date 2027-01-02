// Draws a level as cut construction paper with the ink blob on it. Everything but him is a sheet of grainy paper with slightly
// crooked scissor cuts and a soft shadow. A sheet is drawn once and kept, and then only copied to where it is.
import { CELL, convoys, drawEndingAction, drawReaction, headingOf, handFont, stampPage, staplePages } from './draw.js';
import { dangerSize, inAir } from './engine.js';
import { CREAM, INK, REST, drawInk } from './ink.js';
import { LEDGE, SHAPES, bent, colorOf, cutOut, cutsOf, facets, nameOf, outlines, plankCut, restingSheets, ring, spikeSeed, star } from './cuts.js';
import { TYPES, brushType, canRotateTile, isSpike, isSpring, rotation } from './level.js';
import { sawLook } from './gaze.js';
import { blend, breathing, clamp, flying, idles, pushing, running } from './moves.js';
import { SAW_REST, THING, drawDrops, drawHoles, drawSoaked, dryPage, dyed, inkOn, looseInkOn, soakPage, triesOf } from './paper-ink.js';
import { hash } from './hash.js';
import { FIRST_WAIT, doorway, flexed, mood, popAge, recoil, sinceBounce, sinceLanding, sprung } from './stage.js';
import { SPINS } from './splatter.js';
import { attemptInks } from './themes.js';

const TAU = Math.PI * 2, STILL = { x: 0, y: 0 };
// How many cells one unit of the blob's own drawing is.
const BLOB = .0088;
const atRest = ({ x, y }) => Number.isInteger(x) && Number.isInteger(y);

// ---------- paper ----------
// Rough paper lit from the upper left, with a few pale fibers in it. It only darkens and lightens, so it works on every color.
const GRAIN = 512, FIBERS = 420;
let grain;
function grainAt(cell) {
  if (!grain) {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = GRAIN;
    const ctx = canvas.getContext('2d'), image = ctx.createImageData(GRAIN, GRAIN), height = new Float32Array(GRAIN * GRAIN);
    // Bumps a couple of pixels across, on top of wider and softer ones. They meet themselves at the edges.
    for (const [size, much] of [[256, 1], [128, .7], [32, .5]]) {
      const step = GRAIN / size, spots = Float32Array.from({ length: size * size }, (_, i) => hash(i + size * 7919)), at = (i, j) => spots[(j % size) * size + i % size];
      for (let y = 0; y < GRAIN; y++) for (let x = 0; x < GRAIN; x++) {
        const i = Math.floor(x / step), j = Math.floor(y / step), u = x / step - i, v = y / step - j;
        height[y * GRAIN + x] += much * ((at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v);
      }
    }
    for (let i = 0; i < height.length; i++) {
      const x = i % GRAIN, y = Math.floor(i / GRAIN), slope = height[i] - height[(y + 1) % GRAIN * GRAIN + (x + 1) % GRAIN];
      image.data.set(slope > 0 ? [0, 0, 0, Math.min(40, slope * 44)] : [255, 255, 255, Math.min(40, -slope * 42)], i * 4);
    }
    ctx.putImageData(image, 0, 0);
    ctx.lineCap = 'round';
    for (let i = 0; i < FIBERS; i++) {
      const [x, y, a, far, tone] = [1, 2, 3, 4, 5].map(k => hash(i * 37 + k * 7001)), turn = a * TAU, long = 1 + far * 4;
      ctx.strokeStyle = tone < .8 ? `rgb(255 255 255 / ${.14 + far * .16})` : 'rgb(0 0 0 / .1)'; ctx.lineWidth = .9 + a * .8;
      ctx.beginPath(); ctx.moveTo(6 + x * (GRAIN - 12), 6 + y * (GRAIN - 12)); ctx.lineTo(6 + x * (GRAIN - 12) + Math.cos(turn) * long, 6 + y * (GRAIN - 12) + Math.sin(turn) * long); ctx.stroke();
    }
    grain = ctx.createPattern(canvas, 'repeat');
  }
  const size = cell / 50; grain.setTransform(new DOMMatrix([size, 0, 0, size, 0, 0]));
  return grain;
}
const pathOf = (loops, cell) => {
  const path = new Path2D();
  for (const points of loops) { points.forEach(([x, y], i) => i ? path.lineTo(x * cell, y * cell) : path.moveTo(x * cell, y * cell)); path.closePath(); }
  return path;
};
// While this is off, paper is drawn without its shadow.
let casting = true;
const shadowless = draw => { casting = false; try { return draw(); } finally { casting = true; } };
// What paper casts in one go, given in the canvas's own pixels, whatever its scale. `lift` is how far off the page it is.
const cast = (ctx, path, px, lift, far = 0) => { for (const [x, y, blur, tone] of [[1, 1.5, 1.2, '#00000055'], [3 * lift, 5 * lift, 8 * lift, '#00000040']]) { Object.assign(ctx, { shadowColor: tone, shadowOffsetX: x * px + far, shadowOffsetY: y * px, shadowBlur: blur * px }); ctx.fill(path); } };
// One piece of paper, in cells.
export function sheet(ctx, cell, loops, color, { lift = 1, lit = true, shadow = true } = {}) {
  const path = pathOf(loops, cell), px = cell / 50;
  ctx.save(); ctx.fillStyle = color;
  if (shadow && casting) cast(ctx, path, px, lift);
  ctx.shadowColor = 'transparent'; ctx.fill(path);
  ctx.fillStyle = grainAt(cell); ctx.fill(path);
  if (lit) {
    // Light catches the cut on the side that faces it.
    const edge = new Path2D(); edge.rect(-1e4, -1e4, 2e4, 2e4); edge.addPath(path, new DOMMatrix([1, 0, 0, 1, 1.5 * px, 1.7 * px]));
    ctx.clip(path); ctx.fillStyle = '#ffffff5e'; ctx.fill(edge, 'evenodd');
  }
  ctx.restore();
}
// Only the shadow of some paper. The paper itself is drawn out of sight.
const AWAY = 1e4;
function shade(ctx, cell, loops) {
  const path = new Path2D(); path.addPath(pathOf(loops, cell), new DOMMatrix([1, 0, 0, 1, -AWAY, 0]));
  ctx.save(); ctx.fillStyle = '#000'; cast(ctx, path, cell / 50, 1, AWAY); ctx.restore();
}
// Pictures are kept while they fit in this many pixels. What was just on show always stays.
const ROOM = 4e7, RECENT = 40, pictures = new Map();
let used = 0, opened = 0;
function keep(key, make) {
  let made = pictures.get(key);
  if (made?.opened === opened) return made;
  if (made) pictures.delete(key);
  else { made = make(); used += made.canvas.width * made.canvas.height; }
  made.opened = opened; pictures.set(key, made);
  for (const [old, { canvas, opened: last }] of pictures) { if (used <= ROOM || last > opened - RECENT) break; used -= canvas.width * canvas.height; pictures.delete(old); }
  return made;
}
// Draws `box`, in cells around the origin, once for each `key`.
export function picture({ theme, cell }, key, { x, y, w, h }, draw) {
  return keep(`${theme.name}:${cell}:${casting ? '' : 'bare:'}${key}`, () => {
    const canvas = document.createElement('canvas'), left = Math.floor(x * cell), top = Math.floor(y * cell);
    canvas.width = Math.max(1, Math.ceil((x + w) * cell) - left); canvas.height = Math.max(1, Math.ceil((y + h) * cell) - top);
    const ctx = canvas.getContext('2d'); ctx.translate(-left, -top); draw(ctx, cell);
    return { canvas, left, top };
  });
}
// Puts a picture on the page with its origin at `x`, `y`. `turn`, `wide` and `tall` bend it about that point.
export function put(page, { canvas, left, top }, x, y, bend) { bendTo(page, x, y, bend); page.ctx.drawImage(canvas, left, top); }
function bendTo(page, x, y, { turn = 0, wide = 1, tall = 1, skew = 0 } = {}) {
  const { ctx, cell, x: e, y: f } = page, still = !turn && !skew && wide === 1 && tall === 1;
  let px = e + x * cell, py = f + y * cell;
  if (still) { px = Math.round(px); py = Math.round(py); }
  const c = Math.cos(turn), s = Math.sin(turn);
  ctx.setTransform(c * wide, s * wide, (skew * c - s) * tall, (skew * s + c) * tall, px, py);
}

// ---------- the page ----------
export function drawBackground(page) {
  const { theme, level: { width, height } } = page;
  put(page, picture(page, `page:${width}:${height}`, { x: 0, y: 0, w: width, h: height }, (ctx, cell) => {
    ctx.fillStyle = theme.page; ctx.fillRect(0, 0, width * cell, height * cell);
    ctx.fillStyle = grainAt(cell); ctx.fillRect(0, 0, width * cell, height * cell);
    if (theme.sky !== 'stars') return;
    // Stars stay close to the color of the page, so nobody takes one for a coin.
    ctx.globalAlpha = theme.dark ? .34 : .4;
    for (let i = 0; i < width * height / 34; i++) {
      const x = hash(i * 17 + 3) * width, y = hash(i * 29 + 7) ** 1.3 * height * .72, r = .09 + hash(i * 41) * .13;
      sheet(ctx, cell, [bent(star(r, x, y), i, .01)], '#fff6d8', { shadow: false, lit: false });
    }
    // A crescent is what one circle leaves of another.
    const R = 1.45, r = 1.2, far = .72, wide = Math.acos((far * far + R * R - r * r) / (2 * far * R)), narrow = Math.acos((far * far + r * r - R * R) / (2 * far * r)), steps = Array.from({ length: 15 }, (_, i) => i / 14);
    const moon = [...steps.map(u => { const a = wide + (TAU - 2 * wide) * u; return [Math.cos(a) * R, Math.sin(a) * R]; }), ...steps.map(u => { const a = Math.PI + narrow - 2 * narrow * u; return [far + Math.cos(a) * r, Math.sin(a) * r]; })]
      .map(([a, b]) => [width * .8 + a * .9 + b * .43, height * .17 - a * .43 + b * .9]);
    ctx.globalAlpha = .5; sheet(ctx, cell, [moon], '#fff6d8', { lit: false, shadow: false });
  }), 0, 0);
}
export function drawHeading(page, { unit, left, available, rows }) {
  const { ctx, theme } = page;
  ctx.setTransform(page.base);
  ctx.textAlign = 'left'; ctx.fillStyle = theme.text;
  for (const [i, { text, size, baseline }] of rows.entries()) {
    ctx.font = handFont(size); ctx.globalAlpha = i && size < 36 * unit ? .85 : 1; ctx.fillText(text, left, baseline, available);
  }
  ctx.globalAlpha = 1;
}

// ---------- blocks ----------
const SPILL = .3;
const boundsOf = (points, more = 0) => { const xs = points.map(([x]) => x), ys = points.map(([, y]) => y); return [Math.min(...xs) - more, Math.min(...ys) - more, Math.max(...xs) + more, Math.max(...ys) + more]; };
const meet = ([a, b, c, d], [e, f, g, h]) => a < g && e < c && b < h && f < d;
// All blocks that lie flat cast one shadow, on the page behind every one of them. So a block that slides in among others takes its shadow
// with it behind them, and none shows where they touch. The part around `moving` blocks is drawn afresh.
const SHADED = .45;
// What a sheet is called and how it is cut, worked out once.
const namesIn = sheet => sheet.names ??= sheet.cells.map(nameOf).join(' '), cutFrom = (page, sheet) => sheet.cut ??= cutOut(sheet.cells, page.level);
function castBlocks(page, sheets, loose) {
  const { ctx, cell, level: { width, height } } = page, x = Math.round(page.x), y = Math.round(page.y), moving = loose.filter(({ still }) => !still), parked = loose.filter(({ still }) => still);
  const rest = () => [...sheets.flatMap(sheet => cutFrom(page, sheet)), ...parked.flatMap(({ loops }) => loops)];
  const made = (sheets.length || parked.length) && picture(page, `shade:${page.cuts?.key}:${sheets.map(namesIn).join('|')}:${parked.map(({ name, off }) => `${name}@${nameOf(off)}`).join('|')}`, { x: 0, y: 0, w: width, h: height }, (ctx, cell) => shade(ctx, cell, rest()));
  let fresh = moving.map(({ loops }) => boundsOf(loops.flat(), SHADED).map((v, i) => (i < 2 ? Math.floor : Math.ceil)(v * cell)));
  for (let i = 0; i < fresh.length; i++) for (let j = i + 1; j < fresh.length; j++) if (meet(fresh[i], fresh[j])) {
    const [[a, b, c, d], [e, f, g, h]] = [fresh[i], fresh[j]]; fresh[i] = [Math.min(a, e), Math.min(b, f), Math.max(c, g), Math.max(d, h)]; fresh.splice(j, 1); i = -1; break;
  }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, x, y);
  if (made) {
    ctx.save(); const old = new Path2D(); old.rect(0, 0, Math.ceil(width * cell), Math.ceil(height * cell)); for (const [a, b, c, d] of fresh) old.rect(a, b, c - a, d - b);
    if (fresh.length) ctx.clip(old, 'evenodd');
    ctx.drawImage(made.canvas, made.left, made.top); ctx.restore();
  }
  for (const [a, b, c, d] of fresh) {
    ctx.save(); ctx.beginPath(); ctx.rect(a, b, c - a, d - b); ctx.clip();
    const near = [a, b, c, d].map((v, i) => v / cell + (i < 2 ? -SHADED : SHADED));
    shade(ctx, cell, [...rest(), ...moving.flatMap(({ loops }) => loops)].filter(loop => meet(boundsOf(loop), near))); ctx.restore();
  }
  ctx.restore();
}
// Draws the resting blocks of one layer. A sheet that also has blocks on other layers is cut along whole pixels.
function drawResting(page, parts, sheets) {
  const { ctx, cell } = page;
  for (const [i, { cells: all, color }] of sheets.entries()) {
    const here = parts[i];
    if (!here.length) continue;
    const xs = all.map(c => c.x), ys = all.map(c => c.y), x = Math.min(...xs), y = Math.min(...ys), box = { x: x - SPILL, y: y - SPILL, w: Math.max(...xs) - x + 1 + 2 * SPILL, h: Math.max(...ys) - y + 1 + 2 * SPILL };
    // Where the two colors meet, one lies a little higher than the other.
    const lower = page.cast ? sheets.slice(0, i).filter(other => other.color !== color) : [];
    const made = picture(page, `mass:${page.cuts?.key}:${color}:${!!page.loose}:${page.cast ? `on ${lower.map(({ cells }) => nameOf(cells[0]) + cells.length)}` : ''}:${namesIn(sheets[i])}`, box, (ctx, cell) => {
      const cut = cutOut(all, page.level, page.loose);
      if (lower.length) { ctx.save(); ctx.clip(pathOf(lower.flatMap(sheet => cutFrom(page, sheet)), cell)); shade(ctx, cell, cut); ctx.restore(); }
      sheet(ctx, cell, cut, page.theme[color], { shadow: !page.cast });
    });
    if (here.length === all.length) { put(page, made, 0, 0); continue; }
    const filled = new Set(all.map(nameOf)), path = new Path2D();
    for (const c of here) {
      const past = (dx, dy) => filled.has(`${c.x + dx},${c.y + dy}`) ? 0 : SPILL;
      const [x0, x1, y0, y1] = [c.x - past(-1, 0), c.x + 1 + past(1, 0), c.y - past(0, -1), c.y + 1 + past(0, 1)].map(v => Math.round(v * cell));
      path.rect(x0, y0, x1 - x0, y1 - y0);
    }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, Math.round(page.x), Math.round(page.y)); ctx.clip(path); put(page, made, 0, 0); ctx.restore();
  }
}
// The blocks that move together are one sheet. It stays flat and square, so it is always drawn right where it can be touched. `cut` is how it is cut around its foot, and `loops` is where that is on the page.
function movingSheets(page, blocks) {
  return ['block', 'other'].flatMap(color => [...convoys(blocks.filter(block => colorOf(block) === color), o => moodIn(page, o))]).map(({ off, first, cells }) => {
    const unique = [...new Map(cells.map(c => [nameOf(c), c])).values()], [left, , right, bottom] = boundsOf(cells.flatMap(({ x, y }) => [[x, y], [x + 1, y + 1]])), x = (left + right) / 2;
    const cut = outlines(unique).map(loop => facets(loop, page.cuts)).map(loop => loop.map(([px, py]) => [px - x, py - bottom]));
    return { color: colorOf(first), cells, still: atRest(first) && !first.motion, hidden: page.out?.get(first), name: unique.map(nameOf).join(' '), x, bottom, off, cut, loops: cut.map(loop => loop.map(([px, py]) => [px + x + off.x, py + bottom + off.y])) };
  });
}
function drawMoving(page, blocks) {
  const { ctx, cell } = page;
  for (const { color, cells, hidden, name, x, bottom, off, cut, loops } of movingSheets(page, blocks)) {
    const under = page.cast ? page.sheets.filter(other => other.color !== color).flatMap(sheet => cutFrom(page, sheet)).filter(loop => meet(boundsOf(loop), boundsOf(loops.flat(), SHADED))) : [];
    if (under.length) { ctx.save(); ctx.setTransform(1, 0, 0, 1, Math.round(page.x), Math.round(page.y)); ctx.clip(pathOf(under, cell)); shade(ctx, cell, loops); ctx.restore(); }
    const [left, top, right, foot] = boundsOf(cut.flat(), SPILL);
    const draw = () => put(page, picture(page, `moving:${page.cuts?.key}:${color}:${name}`, { x: left, y: top, w: right - left, h: foot - top }, (ctx, cell) => sheet(ctx, cell, cut, page.theme[color])), x + off.x, bottom + off.y);
    if (page.cast) shadowless(draw); else draw();
    if (cells.some(({ id }) => inkOn(page, id))) {
      ctx.save(); bendTo(page, x + off.x, bottom + off.y); ctx.clip(pathOf(cut, cell));
      wearBoxes(page, cells, x, bottom, { key: name, cut: () => cut.map(loop => loop.map(([px, py]) => [px + x, py + bottom])) }); ctx.restore();
    }
    // A block on top of it casts a shadow on it, which is gone by the time it is all the way out.
    if (!page.cast || !hidden) continue;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, Math.round(page.x), Math.round(page.y)); ctx.clip(pathOf(loops, cell)); ctx.globalAlpha = clamp(3 * (1 - hidden.much)); shade(ctx, cell, outlines(hidden.over).map(loop => facets(loop, page.cuts))); ctx.restore();
  }
}

// Draws the ink on a part of a thing the way the part itself is drawn.
const wear = (page, id, x, y, bend, part) => { const ink = inkOn(page, id, part); if (ink) dyed(page.ctx, () => put(page, ink, x, y, bend), THING); };
// Draws the ink on blocks or ledges, given where on the page they belong and which spot there the page is moved to.
const wearBoxes = ({ ctx, cell, soaked }, cells, x = 0, y = 0, loose) => dyed(ctx, () => { for (const c of cells) { const ink = loose ? looseInkOn({ soaked }, c, loose) : inkOn({ soaked }, c.id); if (ink) ctx.drawImage(ink.canvas, Math.round(c.x * cell) - Math.round(x * cell) + ink.left, Math.round(c.y * cell) - Math.round(y * cell) + ink.top); } });

function drawLedges(page, ledges) {
  const { stage, game, ctx, cell, theme } = page, planks = [];
  let ride = 0;
  for (const { off, cells } of convoys(ledges, o => moodIn(page, o))) {
    cells.sort((a, b) => a.y - b.y || a.x - b.x);
    for (let i = 0; i < cells.length;) {
      let n = 1; while (cells[i + n]?.y === cells[i].y && cells[i + n].x === cells[i].x + n) n++;
      const plank = cells.slice(i, i += n), ids = plank.map(c => c.id), at = { x: plank[0].x + off.x, y: plank[0].y + off.y };
      const bend = stage ? flexed(sinceLanding(stage, ids)) * Math.min(1, .4 + n / 5) * .2 : 0, sag = u => bend * Math.sin(clamp(u / n) * Math.PI);
      if (stage && ids.includes(stage.perch)) { const { player } = game; ride = sag(player.x + player.w / 2 - at.x); }
      planks.push({ n, plank, ids, at, sag, flat: Math.abs(bend) < .004, cut: plankCut(n, plank[0]) });
    }
  }
  // Once a plank has moved, all their shadows come first, so none falls on another plank.
  for (const pass of casting && ledges.some(o => nameOf(o) !== nameOf(o.home ?? o)) ? ['shadow', 'paper'] : ['both']) for (const { n, plank, ids, at, sag, flat, cut } of planks) {
    const paper = (ctx, cell, loop) => pass === 'shadow' ? shade(ctx, cell, [loop]) : sheet(ctx, cell, [loop], theme.helper, { shadow: pass === 'both' });
    if (flat) put(page, picture(page, `ledge:${pass}:${n}:${nameOf(plank[0])}`, { x: -SPILL, y: -SPILL, w: n + 2 * SPILL, h: LEDGE + 2 * SPILL }, (ctx, cell) => paper(ctx, cell, cut)), at.x, at.y);
    else { ctx.setTransform(1, 0, 0, 1, page.x + at.x * cell, page.y + at.y * cell); paper(ctx, cell, cut.map(([x, y]) => [x, y + sag(x)])); }
    if (pass === 'shadow' || !ids.some(id => inkOn(page, id))) continue;
    ctx.save();
    bendTo(page, at.x, at.y); ctx.clip(pathOf([cut.map(([x, y]) => [x, y + sag(x)])], cell));
    if (flat) wearBoxes(page, plank, plank[0].x, plank[0].y);
    else for (const [u, c] of plank.entries()) { ctx.setTransform(1, sag(u + 1) - sag(u), 0, 1, page.x + (at.x + u) * cell, page.y + (at.y + sag(u)) * cell); wearBoxes(page, [c], c.x, c.y); }
    ctx.restore();
  }
  return ride;
}

// ---------- things ----------
const HALF = { x: -.8, y: -.8, w: 1.6, h: 1.6 };
function drawSpike(page, type, x, y, id, home = { x, y }) {
  const turn = rotation(type), seed = spikeSeed(home), size = page.danger(type);
  put(page, picture(page, `spike:${type}:${seed}:${size}`, HALF, (ctx, cell) => {
    // A spike's shadow doesn't fall on what it grows out of.
    const [left, top, right, bottom] = [turn === 1 ? -.52 : -.8, turn === 2 ? -.52 : -.8, turn === 3 ? .52 : .8, turn === 0 ? .52 : .8].map(v => v * cell);
    ctx.beginPath(); ctx.rect(left, top, right - left, bottom - top); ctx.clip();
    for (const triangle of SHAPES.spikes(type, seed, size)) sheet(ctx, cell, [triangle], page.theme.danger);
  }), x + .5, y + .5);
  wear(page, id, x + .5, y + .5);
}
// Its whole face turns toward what it looks at, and its eyes go a little further.
const TURNS = .062, GLANCES = .1;
function drawSaw(page, x, y, angle, seed, id, look = STILL) {
  const { theme } = page, danger = page.danger(TYPES.BUZZSAW), shape = (name, draw) => picture(page, `saw:${name}:${danger}`, HALF, (ctx, cell) => draw(ctx, cell * danger));
  put(page, shape('shadow', (ctx, cell) => sheet(ctx, cell, [ring(.45, 24)], theme.danger)), x + .5, y + .5);
  put(page, shape('blade', (ctx, cell) => sheet(ctx, cell, [SHAPES.blade], theme.danger, { shadow: false, lit: false })), x + .5, y + .5, { turn: angle + seed });
  wear(page, id, x + .5, y + .5, { turn: angle + seed }, 'blade');
  const rocks = { turn: Math.sin(angle * 2) * .06 }, pen = draw => (ctx, cell) => { ctx.save(); ctx.scale(cell, cell); ctx.strokeStyle = ctx.fillStyle = INK; ctx.lineWidth = .045; ctx.lineCap = 'round'; ctx.beginPath(); draw(ctx); ctx.restore(); };
  const face = (ctx, cell) => sheet(ctx, cell, [SHAPES.face], '#fff6e4', { lift: .3 }), scowl = pen(ctx => {
    ctx.moveTo(-.18, -.14); ctx.lineTo(-.04, -.06); ctx.moveTo(.18, -.14); ctx.lineTo(.04, -.06);
    ctx.moveTo(-.14, .16); ctx.quadraticCurveTo(-.07, .06, 0, .16); ctx.quadraticCurveTo(.07, .26, .14, .16); ctx.stroke();
  }), eyes = pen(ctx => { for (const side of [-1, 1]) { ctx.moveTo(side * .1 + .042, .01); ctx.arc(side * .1, .01, .042, 0, TAU); } ctx.fill(); });
  const part = (name, draw, far = 0) => put(page, shape(name, draw), x + .5 + look.x * far * danger, y + .5 + look.y * far * danger, rocks);
  // Most saws aren't looking at anything, and theirs is one picture.
  if (look.x || look.y) { part('face', face); part('scowl', scowl, TURNS); part('eyes', eyes, GLANCES); }
  else part('at rest', (ctx, cell) => { face(ctx, cell); scowl(ctx, cell); eyes(ctx, cell); });
  wear(page, id, x + .5, y + .5, rocks, 'face');
}
const coinPicture = page => picture(page, 'coin', HALF, (ctx, cell) => {
  sheet(ctx, cell, [SHAPES.coin], page.theme.coin);
  // A star that shows up on pale coins as well.
  const pale = parseInt(page.theme.coin.slice(5), 16) > 0xd0; ctx.globalAlpha = pale ? .45 : .8; sheet(ctx, cell, [star(.17)], pale ? page.theme.block : '#ffffff', { shadow: false, lit: false });
});
function drawSpring(page, type, x, y, { ext = 0, wag = 0 }, id) {
  const { ctx, cell, theme } = page, turn = rotation(type) * Math.PI / 2, top = .15 - ext, plate = picture(page, 'plate', { x: -.8, y: -.3, w: 1.6, h: .7 }, (ctx, cell) => sheet(ctx, cell, [SHAPES.plate], theme.helper));
  const c = Math.cos(turn), s = Math.sin(turn), wire = theme.dark ? '#e6e0f5' : '#4b4350';
  ctx.setTransform(cell * c, cell * s, -cell * s, cell * c, page.x + (x + .5) * cell, page.y + (y + .5) * cell);
  ctx.strokeStyle = wire; ctx.lineWidth = .06; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath();
  for (let i = 0; i <= 3; i++) { const v = i / 3, at = [(i % 2 ? .3 : -.3) + wag * Math.sin(v * Math.PI), .47 + (top + .19 - .47) * v]; i ? ctx.lineTo(...at) : ctx.moveTo(...at); }
  ctx.stroke();
  const at = [x + .5 - top * s, y + .5 + top * c, { turn }];
  put(page, plate, ...at); wear(page, id, ...at);
}
const darker = (color, much) => `#${[1, 3, 5].map(i => Math.round(parseInt(color.slice(i, i + 2), 16) * (1 - much)).toString(16).padStart(2, '0')).join('')}`;
// The door itself swings on its left side.
function drawLeaf(page, foot, open, lean, id) {
  const { theme } = page;
  const swing = Math.max(.16, Math.cos(open * 1.4));
  put(page, picture(page, 'leaf', { x: -.2, y: -1.2, w: 1.1, h: 1.4 }, (ctx, cell) => {
    ctx.beginPath(); ctx.rect(-cell, -2 * cell, 3 * cell, 2 * cell); ctx.clip();
    sheet(ctx, cell, [SHAPES.leaf], darker(theme.helper, .14), { lift: .5 }); sheet(ctx, cell, [ring(.045, 9).map(([a, b]) => [a + .46, b - .36])], theme.coin, { lift: .3 });
  }), foot[0] - .29, foot[1], { ...lean, wide: swing });
  wear(page, id, foot[0] - .29, foot[1], { ...lean, wide: swing }, 'leaf');
}
export function drawDoor(page, x, y, { open = 0, locked = false, unlock = 0, sway }, id) {
  const { theme, ctx } = page, box = { x: -.9, y: -1.4, w: 1.8, h: 1.7 }, foot = [x + .5, y + 1], lean = sway ? { skew: -sway.x * .5, wide: 1 + sway.y * .5, tall: 1 - sway.y * .5 } : {};
  put(page, picture(page, 'door', box, (ctx, cell) => {
    ctx.beginPath(); ctx.rect(-cell, -2 * cell, 2 * cell, 2.02 * cell); ctx.clip();
    sheet(ctx, cell, [SHAPES.frame], theme.helper); sheet(ctx, cell, [SHAPES.opening], darker(theme.helper, .55), { shadow: false, lit: false });
  }), ...foot, lean);
  wear(page, id, ...foot, lean, 'frame');
  drawLeaf(page, foot, open, lean, id);
  if (!locked) return;
  const strain = clamp(unlock / .5), drop = clamp((unlock - .5) / .5);
  ctx.globalAlpha *= 1 - drop ** 3;
  put(page, picture(page, `lock:${unlock > .4}`, HALF, (ctx, cell) => {
    ctx.strokeStyle = theme.dark ? '#e6e0f5' : '#4b4350'; ctx.lineWidth = .06 * cell; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, (-.03 - (unlock > .4 ? .09 : 0)) * cell, .1 * cell, Math.PI, TAU); ctx.stroke();
    sheet(ctx, cell, [bent([[-.18, -.03], [.18, -.03], [.17, .24], [-.17, .24]], 7, .012)], theme.coin); ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(0, .1 * cell, .035 * cell, 0, TAU); ctx.fill();
  }), foot[0] + drop * .12, foot[1] - .42 - Math.sin(drop * 2.4) * .16 + drop * drop * .6, { turn: Math.sin(unlock * 70) * .16 * strain * (1 - drop) + drop * 1.4 });
  ctx.globalAlpha = page.alpha;
}

const sawAngle = clock => SAW_REST + clock * SPINS;
// How a thing is behaving. Once it is back at rest it is as still as the things around it.
function moodIn(page, o) {
  const { stage, game, lifting, moods } = page;
  if (lifting) return { wake: 1 };
  if (!stage) return { wake: o.wake ?? 0 };
  if (!moods.has(o)) { const now = mood(stage, game, o); moods.set(o, now.home ? { ...now, wake: 0 } : now); }
  return moods.get(o);
}
// Sorts a list by how its things are drawn. `still` are the blocks that make up the `sheets`, and `parts` is what is in the list of each sheet.
function sortOut(list, still, sheets = []) {
  const blocks = list.filter(o => o.type === TYPES.BLOCK), resting = blocks.filter(o => still?.has(o)), mine = new Set(resting.map(o => `${nameOf(o)}:${colorOf(o)}`));
  return { resting, moving: blocks.filter(o => !resting.includes(o)), others: list.filter(o => o.type !== TYPES.BLOCK), parts: sheets.map(({ cells, color }) => cells.filter(c => mine.has(`${nameOf(c)}:${color}`))) };
}
// Draws things in the order they are in. Returns how far the plank under the blob bends. `out` tells how far each one that isn't
// all in the open is out from under the blocks on top of it.
const drawThings = (page, list) => drawSorted(page, sortOut(list));
function drawSorted(page, { resting, moving, others, parts }, sheets, out) {
  const { stage, clock } = page;
  if (resting.length) {
    drawResting(page, parts, sheets);
    // The ink on blocks that never move covers every layer, so it waits for the last of them.
    if (parts === page.lowest) { drawSoaked(page, 'blocks'); drawHoles(page, page.holes); }
    const wet = resting.filter(({ id }) => inkOn(page, id));
    if (wet.length) {
      const has = new Set([...page.resting].map(o => `${nameOf(o)}:${colorOf(o)}`)), beside = o => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => Number(has.has(`${o.x + dx},${o.y + dy}:${colorOf(o)}`))).join('');
      page.ctx.setTransform(1, 0, 0, 1, Math.round(page.x), Math.round(page.y));
      for (const o of wet) wearBoxes(page, [o], 0, 0, { key: `${nameOf(o)}:${beside(o)}`, cut: () => sheets.flatMap(({ cells }) => cutOut(cells, page.level, page.loose)) });
    }
  }
  if (moving.length) drawMoving(page, moving);
  // What lies right under a block casts no shadow of its own. As it comes out, its shadow grows with it.
  const hiding = out?.size ? others.filter(o => out.has(o)) : [];
  if (hiding.length) {
    for (const each of new Set(hiding.map(o => out.get(o).much))) { page.alpha = page.ctx.globalAlpha = each; drawThings(page, hiding.filter(o => out.get(o).much === each)); }
    page.alpha = page.ctx.globalAlpha = 1;
    const ride = shadowless(() => drawThings(page, hiding));
    return ride + drawThings(page, others.filter(o => !out.has(o)));
  }
  const ledges = others.filter(o => o.type === TYPES.ONE_WAY), ride = ledges.length ? drawLedges(page, ledges) : 0;
  for (const o of others) {
    const { type, x, y, id } = o;
    if (type === TYPES.ONE_WAY || type === TYPES.SPAWN) continue;
    if (isSpike(type)) drawSpike(page, type, x, y, id, o.home);
    else if (type === TYPES.BUZZSAW) drawSaw(page, x, y, sawAngle(clock), id % 4, id, stage ? sawLook(page.game, x, y) : STILL);
    else if (type === TYPES.COIN) { const turn = Math.cos(clock * 2.6 + (o.home ?? o).x); const flip = clock ? { wide: Math.max(.14, Math.abs(turn)) } : {}; put(page, coinPicture(page), x + .5, y + .5, flip); wear(page, id, x + .5, y + .5, flip); }
    else if (isSpring(type)) { const since = stage ? sinceBounce(stage, id) : -1; drawSpring(page, type, x, y, since >= 0 && since < .95 ? sprung(since) : {}, id); }
    else if (type === TYPES.EXIT) {
      const door = stage ? doorway(stage.unlocked === null ? -1 : stage.time - stage.unlocked) : page.locked ? { locked: true } : { open: 1 };
      drawDoor(page, x, y, door, id);
    }
  }
  return ride;
}

// ---------- the blob ----------
// While he waits, he does something every few seconds. Each page starts with a different one.
const BETWEEN = 1.8, acts = Object.values(idles), round = acts.reduce((sum, { time }) => sum + time + BETWEEN, 0), luck = new WeakMap();
function idling(stage, rest) {
  if (rest < FIRST_WAIT) return null;
  if (!luck.has(stage)) luck.set(stage, Math.floor(Math.random() * acts.length));
  let since = (rest - FIRST_WAIT) % round;
  // Skipping ahead three at a time mixes them up, and still comes past every one.
  for (let i = luck.get(stage) + stage.rests; ; i += 3) {
    const { time, pose } = acts[i % acts.length];
    if (since < time + BETWEEN) return since < time ? pose(since) : null;
    since -= time + BETWEEN;
  }
}
const FULL_SPEED = 6.75, JUMP_SPEED = 10.65, WAKES = .12;
// His eyes are on a trap, and a little wider.
const REACH = .42;
function watching(pose, { x, y, much }, facing) {
  const [lx, ly] = pose.look ?? REST.look;
  return { ...pose, look: [lx * (1 - much) + x * facing * REACH, ly * (1 - much) + y * REACH], lid: (pose.lid ?? 0) * (1 - much), big: (pose.big ?? 1) + .06 * much };
}
function acting(stage, { vx, vy, grounded, facing }) {
  const { x, y, sit } = stage.body, pace = clamp(Math.abs(vx) / FULL_SPEED), standing = grounded || stage.time < .1;
  let pose = !standing ? flying(-vy / JUMP_SPEED) : stage.push > .02 ? pushing(clamp(stage.push / .08), stage.time) : pace > .07 ? running(stage.run, pace) : idling(stage, stage.rest) ?? breathing(stage.time);
  const { woke } = stage;
  if (woke && stage.time - woke.at < WAKES) { const before = idling(stage, woke.rest); if (before) pose = blend(before, pose, (stage.time - woke.at) / WAKES); }
  if (stage.gaze?.much > .01) pose = watching(pose, stage.gaze, facing);
  const squash = clamp(y, -.25, .4);
  return { ...pose, sy: clamp((pose.sy ?? 1) * (1 - .65 * squash), .6, 1.34), sx: (pose.sx ?? 1) * (1 + .5 * squash), bulge: (pose.bulge ?? 0) + .25 * Math.max(0, squash), lean: (pose.lean ?? 0) + clamp(x * facing * 40 * (1 - .7 * sit), -12, 12),
    blink: y > .3 ? 1 : pose.blink ?? 0 };
}
// On a dark page a pale line runs around all of his ink, `rim` wide.
const inkOf = theme => ({ ink: INK, rim: theme.dark ? 3 : 0 });
function inkAt(page, x, y, facing, pose, size = 1) {
  const { ctx, cell, him } = page, unit = BLOB * cell * size;
  ctx.setTransform(unit * facing, 0, 0, unit, page.x + x * cell, page.y + y * cell);
  drawInk(ctx, pose, him);
}
// Once he has won, he stands in the doorway. `since` is how long ago that was.
const SETTLES = .12;
const standing = (since, foot, door, pose) => { const u = clamp(since / SETTLES); return [foot + ((door ?? foot) - foot) * u, blend(pose, {}, u)]; };
const stepOf = things => { const door = [...things].find(o => o.type === TYPES.EXIT); return door && door.y + 1; };
function drawBlob(page, ride) {
  const { stage, game: { player, objects }, leaving } = page, x = player.x + player.w / 2, y = player.y + player.h + ride;
  if (!stage) return inkAt(page, x, y, player.facing, {});
  const pose = acting(stage, player), [foot, now] = leaving < 0 ? [y, pose] : standing(leaving, y, stepOf(objects.values()), pose);
  inkAt(page, x, foot, player.facing, now);
}
// ---------- the replay ----------
// Each attempt has an ink of its own, so its blob, its stain and its words go together.
const inkFor = ({ inks, him }, { index }) => ({ ...him, ink: inks[index % inks.length] });
// Where things were in the attempts that didn't make it is in the ink of the attempt. What is somewhere else in the winning one is see-through.
const IN_OTHERS = .6, SEE_THROUGH = .3;
function inInk(page, index) {
  const ink = page.inks[index], { theme } = page;
  return { ...page, soaked: null, cast: false, out: null, alpha: IN_OTHERS, theme: { ...theme, name: `${theme.name}:${ink}`, block: ink, other: ink, helper: ink, danger: ink, coin: ink } };
}
function drawAttempts(page, lists, { terrain, sheetCount, ghosts, tries = [] }) {
  const { ctx } = page, winner = sheetCount - 1, elsewhere = new Map(), unsure = [], going = new Set(ghosts.map(({ index }) => index));
  const settled = lists.map((list, layer) => list.flatMap(object => {
    const poses = terrain.get(object.id);
    if (!poses) return [object];
    const at = poses.get(winner) ?? object, seen = new Set([nameOf(at)]), mine = { ...object, home: object, x: at.x, y: at.y, up: at.up, turn: at.turn, moved: true };
    for (let i = 0; i < winner; i++) {
      // What an attempt never moved doesn't matter any more once it is over.
      const spot = poses.get(i) ?? (going.has(i) ? object : null);
      if (!spot || seen.has(nameOf(spot))) continue;
      seen.add(nameOf(spot));
      // Attempts share a few inks, and what has the same one is drawn together.
      const ink = i % page.inks.length; if (!elsewhere.has(ink)) elsewhere.set(ink, []);
      elsewhere.get(ink).push({ ...object, home: object, x: spot.x, y: spot.y, up: spot.up, turn: spot.turn, layer });
    }
    // He goes through the door in the end, so that one stays solid.
    if (seen.size === 1 || object.type === TYPES.EXIT) return [mine];
    unsure.push(mine); return [];
  }));
  // Things wear the ink of every attempt.
  soakPage(page, triesOf(tries, page.level, index => index === winner ? page.him : inkFor(page, { index })), BLOB);
  drawSoaked(page, 'page');
  page.alpha = ctx.globalAlpha = SEE_THROUGH; drawThings(page, unsure.filter(o => !o.up)); page.alpha = ctx.globalAlpha = 1;
  const { lifted } = drawLayers(page, settled), { aboves } = arrangementOf(page, settled).blocks;
  for (const [index, things] of elsewhere) {
    const inked = inInk(page, index), shown = things.map(o => [o, o.up ? 1 : outOf(aboves[o.layer], o).much]);
    for (const much of new Set(shown.map(([, much]) => much))) if (much) { inked.alpha = ctx.globalAlpha = IN_OTHERS * much; drawThings(inked, shown.filter(([o, each]) => each === much && !o.up).map(([o]) => o)); }
  }
  ctx.globalAlpha = 1;
  drawDrops(page, BLOB);
  const ghostOf = ghost => { const ink = inkFor(page, ghost); return picture(page, `ghost:${ink.ink}:${ink.rim}`, { x: -.8, y: -1.1, w: 1.6, h: 1.4 }, (ctx, cell) => { ctx.scale(BLOB * cell, BLOB * cell); drawInk(ctx, { look: [.3, .05] }, ink); }); };
  const foot = ({ x, y, w, h }) => [x + w / 2, y + h];
  ctx.globalAlpha = .8;
  for (const ghost of ghosts) if (!ghost.won) put(page, ghostOf(ghost), ...foot(ghost), { wide: ghost.facing * (1 + ghost.sway.y * .5), tall: 1 - ghost.sway.y * .65, skew: -ghost.sway.x * .6 });
  ctx.globalAlpha = 1;
  for (const ghost of ghosts) if (ghost.won) {
    const [x, y] = foot(ghost), [step, pose] = standing((tries.find(({ index }) => index === ghost.index)?.time ?? 0) - ghost.t, y, stepOf(settled.flat()), acting({ body: ghost.sway, time: Math.max(1, ghost.t), run: ghost.run, rest: 0, push: 0 }, ghost));
    inkAt(page, x, step, ghost.facing, pose);
  }
  for (const [index, things] of elsewhere) { ctx.globalAlpha = IN_OTHERS; drawLifted(inInk(page, index), things.filter(({ up }) => up)); }
  ctx.globalAlpha = SEE_THROUGH; drawLifted(page, unsure.filter(({ up }) => up)); ctx.globalAlpha = 1;
  drawLifted(page, lifted);
}

// How much of a thing is out from under the blocks that rest on top of it, from 0 to 1, and which blocks are `over` it.
function outOf(above, { x, y }) {
  let much = 1; const over = [];
  for (let cy = Math.floor(y); cy < y + 1; cy++) for (let cx = Math.floor(x); cx < x + 1; cx++) if (above.has(`${cx},${cy}`)) { much -= (1 - Math.abs(x - cx)) * (1 - Math.abs(y - cy)); over.push({ x: cx, y: cy }); }
  return { much: much < 1e-6 ? 0 : much > 1 - 1e-6 ? 1 : much, over };
}
// How things lie is only worked out again once one of them moves, and the sheets that blocks make only once a block does. It takes longer than
// drawing them.
const arranged = new WeakMap(), cutBefore = new WeakMap();
const sameThing = (o, was) => o.x === was.x && o.y === was.y && (o.home ?? o) === (was.home ?? was);
function sheetsOf({ cuts }, blocks) {
  const before = cutBefore.get(cuts);
  if (before?.blocks.length === blocks.length && blocks.every((o, i) => sameThing(o, before.blocks[i]))) return before.sheets;
  const sheets = restingSheets(blocks); cutBefore.set(cuts, { blocks, sheets });
  return sheets;
}
function arrangementOf(page, all) {
  const { stage, cuts } = page, before = arranged.get(cuts), lies = o => { const seen = stage?.movers.get(o.id); return !o.motion && !o.up && !seen?.flight; };
  // Whether the blocks lie still, and the other things, and whether they are where they were.
  const as = before?.all.length === all.length && all.every((list, i) => list.length === before.all[i].length), still = { blocks: true, others: true }, kept = { blocks: as, others: as };
  for (const [i, list] of all.entries()) for (const [j, o] of list.entries()) { const kind = o.type === TYPES.BLOCK ? 'blocks' : 'others'; if (!lies(o)) still[kind] = false; else if (kept[kind]) kept[kind] = sameThing(o, before.all[i][j]); }
  const same = kind => kept[kind] && still[kind] && before.still[kind];
  if (same('blocks') && same('others')) return before;
  const blocks = same('blocks') ? before.blocks : arrangeBlocks(page, all), made = { all, still, blocks, ...arrange(page, all, blocks) };
  arranged.set(cuts, made);
  return made;
}
// What is all the way under a block can't be seen. Notes what is lifted, and what is partly under the blocks `above`.
function inSight(page, o, above, out, flights) {
  const flight = page.stage ? moodIn(page, o).flight : (o.up || inAir(o)) && { up: 1, turn: 0, ...o };
  if (flight) { flights.set(o, { ...o, x: flight.x, y: flight.y, up: flight.up, turn: flight.turn }); return false; }
  const { much, over } = outOf(above, o); if (much < 1) out.set(o, { much, over });
  return much > 0;
}
function arrangeBlocks(page, all) {
  const out = new Map(), flights = new Map(), aboves = []; let above = new Set();
  const lists = all.toReversed().map(list => {
    aboves.unshift(above); const seen = list.filter(o => o.type === TYPES.BLOCK && inSight(page, o, above, out, flights));
    above = new Set(above); for (const o of seen) if (atRest(o) && !o.motion) above.add(nameOf(o));
    return seen;
  }).reverse();
  // Blocks are one sheet with those that never moved, right away when they come to rest beside them. The others keep the shape they were cut in.
  const still = new Map(); for (const o of lists.flat()) if (atRest(o) && !o.motion) { const key = `${nameOf(o)}:${colorOf(o)}`; still.set(key, [...still.get(key) ?? [], o]); }
  const resting = new Set([...still.values()].flat().filter(o => nameOf(o) === nameOf(o.home ?? o)));
  for (const o of resting) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) for (const next of still.get(`${o.x + dx},${o.y + dy}:${colorOf(o)}`) ?? []) resting.add(next);
  const filled = new Set([...resting].map(nameOf)), holes = all.flat().flatMap(({ type, x, y, home }) => type === TYPES.BLOCK && home && (home.x !== x || home.y !== y) && !filled.has(nameOf(home)) ? [home] : []);
  const sheets = sheetsOf(page, [...resting]), sorted = lists.map(list => sortOut(list, resting, sheets));
  return { out, flights, aboves, sorted, resting, sheets, holes, lowest: sorted.findLast(({ resting }) => resting.length)?.parts, first: lists.findIndex(list => list.length), apart: lists.flat().filter(o => !resting.has(o)) };
}
function arrange(page, all, { sorted, aboves, ...blocks }) {
  const out = new Map(blocks.out), flights = new Map(blocks.flights), lists = sorted.map((list, i) => ({ ...list, others: all[i].filter(o => o.type !== TYPES.BLOCK && inSight(page, o, aboves[i], out, flights)) }));
  return { lists, out, lifted: all.toReversed().flat().reverse().flatMap(o => flights.get(o) ?? []) };
}
// Returns how far the plank under the blob bends, and what is `lifted` off the page and still has to be drawn, in front of him.
function drawLayers(page, all) {
  const { lists, out, lifted, blocks } = arrangementOf(page, all), { first, apart, sheets, resting, lowest, holes } = blocks;
  Object.assign(page, { out, sheets, resting, lowest, holes, cast: true });
  return { ride: lists.reduce((ride, list, i) => { if (i === first) castBlocks(page, sheets, movingSheets(page, apart)); return ride + drawSorted(page, list, sheets, out); }, 0), lifted };
}

// ---------- lifted off the page ----------
// Splits things into pieces that hang together, so each grows around its own middle.
function piecesOf(things) {
  const left = new Set(things), pieces = [], touch = (a, b) => Math.abs(Math.abs(a.x - b.x) + Math.abs(a.y - b.y) - 1) < .02 && (Math.abs(a.x - b.x) < .02 || Math.abs(a.y - b.y) < .02) || Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < .02;
  for (const first of left) {
    left.delete(first); const piece = [first];
    for (const one of piece) for (const other of left) if (other.up === one.up && touch(one, other)) { left.delete(other); piece.push(other); }
    pieces.push(piece);
  }
  return pieces;
}
// Paper that is picked up comes closer, so it gets bigger and tips a little, and moves up and away from its shadow. The shadow stays on the
// page, right where it would be put down. A wide piece grows and tips less, so its ends move about as far as those of a small one.
const GROWS = .3, AT_MOST = 1.3, TIPS = .11, EDGE = .24, AROUND = .5, FLOATS = [-.12, -.28], FALLS_AT = [.3, .5];
let table;
function drawLifted(page, things) {
  const { ctx, cell } = page, order = new Map(things.map((o, i) => [o, i]));
  for (const piece of piecesOf(things)) {
    const { up, turn: tip = 0 } = piece[0], [x, y, right, bottom] = boundsOf(piece.flatMap(o => [[o.x, o.y], [o.x + 1, o.y + 1]])), w = right - x, h = bottom - y, big = Math.max(w, h);
    // All of it is put together first, so that it casts one shadow.
    const wide = Math.ceil((w + 2 * AROUND) * cell), tall = Math.ceil((h + 2 * AROUND) * cell); table ??= document.createElement('canvas');
    if (table.width < wide || table.height < tall) { table.width = Math.max(table.width, wide); table.height = Math.max(table.height, tall); }
    const on = table.getContext('2d'); on.setTransform(1, 0, 0, 1, 0, 0); on.globalAlpha = 1; on.clearRect(0, 0, table.width, table.height); on.save();
    shadowless(() => drawThings({ ...page, ctx: on, lifting: true, cast: false, alpha: 1, x: (AROUND - x) * cell, y: (AROUND - y) * cell }, piece.sort((a, b) => order.get(a) - order.get(b))));
    on.restore();
    const size = 1 + up * Math.min(GROWS, AT_MOST / big), turn = tip * Math.min(TIPS, EDGE / big) * (piece[0].id % 2 ? 1 : -1), c = Math.cos(turn) * size, s = Math.sin(turn) * size, px = cell / 50, { globalAlpha } = ctx;
    ctx.save(); ctx.setTransform(c, s, -s, c, page.x + (x + w / 2 + FLOATS[0] * up) * cell, page.y + (y + h / 2 + FLOATS[1] * up) * cell);
    const drop = (color, dx, dy, blur, much) => { Object.assign(ctx, { globalAlpha: globalAlpha * much, shadowColor: color, shadowOffsetX: dx, shadowOffsetY: dy, shadowBlur: blur * px }); ctx.drawImage(table, 0, 0, wide, tall, -wide / 2, -tall / 2, wide, tall); };
    if (up < 1) drop('#00000055', px, 1.5 * px, 1.2, 1 - up);
    drop(`rgb(0 0 0 / ${.25 + .15 * up})`, 3 * px + FALLS_AT[0] * up * cell, 5 * px + FALLS_AT[1] * up * cell, 8 + 5 * up, 1);
    ctx.restore();
  }
}

const inks = new WeakMap();
// Everything the drawing needs to know about a page. The canvas is already scaled and moved to where the page goes.
function openPage(ctx, level, theme, more) {
  const base = ctx.getTransform(), him = inkOf(theme); opened++;
  if (!inks.has(theme)) inks.set(theme, attemptInks(theme, him.ink));
  return { ctx, level, theme, him, danger: type => level.rules ? dangerSize(level, type) : 1, inks: inks.get(theme), name: `${theme.name}:${him.ink}:${him.rim}`, base, cell: base.a * CELL, x: base.e, y: base.f, clock: 0, leaving: -1, alpha: 1, moods: new Map(), cuts: more?.loose || !level.layers ? null : cutsOf(level), ...more };
}

// Draws the game in the colors of a theme, given the same options as `drawPage`. `behindBlob` gets the page to draw on.
export function drawPaperPage(ctx, level, theme, { game, stage, recap, ending, behindBlob, leaving = -1, animationTime: clock = 0, view = { x: 0, y: 0, width: level.width, height: level.height } }) {
  const scale = ctx.canvas.width / (view.width * CELL), w = level.width * CELL, h = level.height * CELL;
  ctx.setTransform(scale, 0, 0, scale, -view.x * CELL * scale, -view.y * CELL * scale); ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
  if (ending) {
    const thud = ending.stamp >= .42 ? Math.max(0, 1 - (ending.stamp - .42) / .29) : 0, snap = ending.staple >= .51 ? Math.max(0, 1 - (ending.staple - .51) / .22) : 0;
    ctx.translate(0, ending.layout.unit * (2 * thud + snap));
  }
  const page = openPage(ctx, level, theme, { game, stage, clock, leaving });
  const shows = o => o.type !== TYPES.COIN || (recap ? !recap.collectedCoins.has(o.id) : game.coinsRemaining.has(o.id));
  page.locked = level.layers.some(layer => layer.objects.some(o => o.type === TYPES.COIN && shows(o)));
  drawBackground(page);
  if (!ending) drawHeading(page, headingOf(ctx, level, w, h));
  if (recap) drawAttempts(page, level.layers.map(layer => layer.objects.filter(shows)), recap);
  else {
    if (stage) soakPage(page, [{ index: 0, owner: stage, ink: stage.ink, time: stage.time + Math.max(0, leaving), him: page.him }], BLOB);
    drawSoaked(page, 'page');
    const { ride, lifted } = drawLayers(page, level.layers.map(layer => layer.objects.filter(shows).map(o => ({ ...game.objects.get(o.id), home: o }))));
    for (const pop of stage?.pops ?? []) { const age = popAge(stage, pop); if (age >= 1) continue; ctx.globalAlpha = 1 - age ** 3; put(page, coinPicture(page), pop.x + .5, pop.y + .5 - (1 - (1 - age) ** 3) * .7, { turn: Math.sin(age * 9) * .25, wide: 1 + .3 * age, tall: 1 + .3 * age }); ctx.globalAlpha = 1; }
    behindBlob?.(page);
    if (stage) drawDrops(page, BLOB);
    if (game.status !== 'dead') drawBlob(page, ride);
    drawLifted(page, lifted);
  }
  ctx.setTransform(page.base);
  if (ending) {
    const { layout, stamp, staple, actions, focused, circle, tries } = ending, colors = { ink: theme.text, paper: theme.page };
    const occupied = [layout.stamp, layout.staple, ...Object.values(layout.actions)];
    for (const reaction of recap?.reactions ?? []) drawReaction(ctx, reaction, w, h, occupied, { ...colors, ink: reaction.cause ? page.inks[reaction.index % page.inks.length] : page.him.ink, ...(page.him.rim && { paper: CREAM }) });
    stampPage(ctx, layout.stamp, layout.unit, stamp, tries);
    staplePages(ctx, layout.staple, layout.unit, staple);
    for (const [id, progress] of actions) drawEndingAction(ctx, id, layout.actions[id], layout.unit, progress, focused === id ? circle : 0, colors);
  }
  ctx.restore();
}

// ---------- the editor ----------
// The paper of the page in the editor, and its words.
export function openPaperEditor(ctx, level, theme) {
  const page = openPage(ctx, level, theme);
  dryPage(ctx.canvas); ctx.save(); drawBackground(page); ctx.restore();
  return page;
}
// Draws some of what is on a page in the editor.
export function drawPaperTiles(ctx, theme, level, list) {
  const page = openPage(ctx, level, theme, { loose: true, alpha: ctx.globalAlpha }), flat = list.filter(o => !o.up), blocks = flat.filter(o => o.type === TYPES.BLOCK && atRest(o));
  const sheets = restingSheets(blocks); page.resting = new Set(blocks);
  ctx.save(); drawSorted(page, sortOut(flat, page.resting, sheets), sheets); drawLifted(page, list.filter(o => o.up));
  for (const { type, x, y } of list) if (type === TYPES.SPAWN) inkAt(page, x + .5, y + 1, 1, {});
  ctx.restore();
}

// Icons sit on the pale buttons of the site, so he needs no line around him there. `time` animates them, and `color` is a block's.
const ICONS = new Map([[TYPES.COIN, 1.35], [TYPES.SPAWN, 1.1], [TYPES.ONE_WAY, .92]]);
export function drawPaperIcon(canvas, type, theme, time, color) {
  const ctx = canvas.getContext('2d'), size = canvas.width, live = time !== undefined, now = time ?? 0, zoom = ICONS.get(brushType(type)) ?? .86, cell = size * zoom;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, size, size);
  ctx.setTransform(cell / CELL, 0, 0, cell / CELL, size * (.5 - zoom / 2), size * (.5 - zoom / 2)); ctx.save();
  const page = openPage(ctx, { width: 1, height: 1 }, { ...theme, name: `${theme.name}:icon`, dark: false }), piece = (key, loop, color, y = 0) => put(page, picture(page, key, { x: -.3, y: -.3, w: 1.6, h: 1.6 }, (ctx, cell) => sheet(ctx, cell, [loop], color)), 0, y);
  // Small spikes hug one side of their cell, so they move to the middle.
  const turn = canRotateTile(type) ? rotation(type) * Math.PI / 2 : 0, off = [TYPES.SMALL_SPIKE_UP, TYPES.SPIKE_LINE_UP].includes(brushType(type)) ? .24 : 0;
  if (type === TYPES.BLOCK) piece(`block:${colorOf({ color })}`, bent([[0, 0], [1, 0], [1, 1], [0, 1]], 3, .02), theme[colorOf({ color })]);
  else if (type === TYPES.ONE_WAY) piece('ledge', bent([[0, 0], [1, 0], [1, LEDGE], [0, LEDGE]], 3, .018), theme.helper, .38 + (live ? .1 * flexed(now % 1.1) : 0));
  else if (isSpike(type)) drawSpike(page, type, Math.sin(turn) * off, -Math.cos(turn) * off);
  else if (type === TYPES.BUZZSAW) drawSaw(page, 0, 0, sawAngle(now), 1);
  else if (type === TYPES.COIN) put(page, coinPicture(page), .5, .5, { wide: live ? Math.max(.14, Math.abs(Math.cos(now * 3))) : 1 });
  else if (isSpring(type)) drawSpring(page, type, 0, 0, { ...(live && sprung(now % 1)), ext: .15 + (live ? recoil(now % 1) * .5 : 0) });
  else if (type === TYPES.EXIT) drawDoor(page, 0, 0, { open: live ? .5 - .5 * Math.cos(now * 3) : 0 });
  else if (type === TYPES.SPAWN) inkAt(page, .5, .92, 1, live ? running(now * 4, .8) : {});
  ctx.restore();
}
