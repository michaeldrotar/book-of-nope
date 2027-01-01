// The doors, paths and titles of the starter map, cut from paper.
import { handFont } from './draw.js';
import { bent, ring, star } from './cuts.js';
import { drawDoor, picture, put, sheet } from './paper.js';
import { clamp } from './moves.js';
import { doorway } from './stage.js';
import { middle } from './world.js';

// What stands still on the map is drawn once, into a picture for each `owner`. Paper and words can lie between two pixels, so a picture only fits
// while the page is where it was made, and a page that scrolls is drawn afresh. `boxOf` gives the part of the page it needs, in cells.
const standing = new WeakMap(), BETWEEN = 4096;
function stand(page, owner, name, boxOf, draw) {
  const { ctx, cell, theme } = page, [x, y] = [page.x, page.y].map(Math.floor), key = [name, theme.name, cell, Math.round((page.x - x) * BETWEEN), Math.round((page.y - y) * BETWEEN)].join(), before = standing.get(owner);
  if (before?.key !== key) { standing.set(owner, { key }); draw(page); return; }
  if (!before.canvas) {
    const box = boxOf(), left = Math.floor(box.x * cell), top = Math.floor(box.y * cell), canvas = document.createElement('canvas');
    canvas.width = Math.ceil((box.x + box.w) * cell) + 1 - left; canvas.height = Math.ceil((box.y + box.h) * cell) + 1 - top;
    draw({ ...page, ctx: canvas.getContext('2d'), x: page.x - x - left, y: page.y - y - top }); Object.assign(before, { canvas, left, top });
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(before.canvas, x + before.left, y + before.top);
}

const STRIP = [[-.17, -.045], [.17, -.045], [.17, .045], [-.17, .045]], AROUND = { x: -1.3, y: -1.3, w: 2.6, h: 2.6 };

const boxAround = dashes => { const xs = dashes.map(([, [x]]) => x), ys = dashes.map(([, [, y]]) => y), x = Math.min(...xs) - .5, y = Math.min(...ys) - .5; return { x, y, w: Math.max(...xs) + .5 - x, h: Math.max(...ys) + .5 - y }; };
// Lays a strip of paper for every dash of a path. The way to a door that is still locked is only hinted at.
function drawPath(page, dashes, inked) {
  const { ctx, theme } = page, strip = open => picture(page, `strip:${open}`, { x: -.4, y: -.3, w: .8, h: .6 }, (ctx, cell) => sheet(ctx, cell, [STRIP], open ? '#fff6e2' : theme.text, open ? { lift: .4 } : { shadow: false, lit: false }));
  const [near, far] = [strip(true), strip(false)];
  for (const [i, [from, at, to]] of dashes.entries()) {
    const open = i < inked * dashes.length;
    ctx.globalAlpha = open ? 1 : .3; put(page, open ? near : far, ...at, { turn: Math.atan2(to[1] - from[1], to[0] - from[0]) });
  }
  ctx.globalAlpha = 1;
}
// A sunburst turns behind the door to go to next.
const drawNext = (page, stop) => put(page, picture(page, 'next', AROUND, (ctx, cell) => sheet(ctx, cell, [bent(ring(1.12, 28, .86), 4, .02)], page.theme.coin)), middle(stop), stop.y + .5, { turn: page.clock * .25 });
// A gold star is stuck on a door that is done.
function drawStop(page, stop, { unlocked, shake, done }) {
  const { theme, ctx } = page, x = middle(stop), open = unlocked >= 0;
  const lean = shake === undefined ? 0 : Math.sin(shake * 45) * .16 * (1 - clamp(shake / .4)), { sway, ...door } = open ? doorway(unlocked) : { locked: true, sway: { x: 0, y: 0 } };
  if (!open) page.alpha = ctx.globalAlpha = .8;
  drawDoor(page, stop.x, stop.y, { ...door, sway: { x: sway.x + lean, y: sway.y } });
  page.alpha = ctx.globalAlpha = 1;
  if (done) put(page, picture(page, 'done', AROUND, (ctx, cell) => { sheet(ctx, cell, [bent(star(.42), 9, .012)], '#fff6e2'); sheet(ctx, cell, [star(.3)], theme.coin, { shadow: false }); }), x + .5, stop.y + .16, { turn: .2 });
}
// A title sits right above its door, or above the sunburst when there is one.
function write(page, stop, open, next) {
  const { ctx, cell, theme } = page, size = cell * (open ? .84 : .76);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.font = handFont(size); ctx.textAlign = 'center'; ctx.lineJoin = 'round';
  const at = [titleOf(stop, open), page.x + middle(stop) * cell, page.y + (stop.y - (next ? 1 : .62)) * cell];
  ctx.strokeStyle = theme.page; ctx.lineWidth = size * .28; ctx.strokeText(...at);
  ctx.globalAlpha = open ? 1 : .6; ctx.fillStyle = theme.text; ctx.fillText(...at); ctx.globalAlpha = 1;
}

const titleOf = ({ number, title }, open) => open ? `${number}. ${title}` : String(number);
// `paths` are the dashes of each path with the door it leads to, and `shows` tells whether a box of the page is in view.
export function drawPaperStops(page, { stops, paths, states, shows }) {
  const { ctx, cell } = page, measure = words => { ctx.font = handFont(cell); return ctx.measureText(words).width; };
  for (const { dashes, to } of paths) {
    const seen = dashes.filter(([, [x, y]]) => shows({ x: x - 1, y: y - 1, w: 2, h: 2 })), inked = clamp(states.get(to.id).inked);
    if (inked > 0 && inked < 1) drawPath(page, dashes, inked);
    else if (seen.length) stand(page, dashes, inked, () => boxAround(dashes), on => drawPath(on, on === page ? seen : dashes, inked));
  }
  // A font that has just loaded measures differently.
  const font = measure(titleOf(stops[0], true));
  for (const stop of stops) {
    if (!shows({ x: middle(stop) - 6, y: stop.y - 2, w: 12, h: 4 })) continue;
    const state = states.get(stop.id), { unlocked, shake, next, done } = state, open = unlocked >= 0, draw = page => { drawStop(page, stop, state); write(page, stop, open, next); };
    if (next) drawNext(page, stop);
    if (shake !== undefined || open && unlocked < Infinity) draw(page);
    else stand(page, stop, [open, next, done, font], () => { const w = Math.max(3.6, measure(titleOf(stop, open)) / cell + 1); return { x: middle(stop) - w / 2, y: stop.y - 2.1, w, h: 3.5 }; }, draw);
  }
}
