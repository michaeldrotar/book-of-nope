// The doors, paths and titles of the starter map, cut from paper.
import { handFont } from './draw.js';
import { bent, ring, star } from './cuts.js';
import { drawDoor, picture, put, sheet } from './paper.js';
import { clamp } from './moves.js';
import { doorway } from './stage.js';
import { middle } from './world.js';

const STRIP = [[-.17, -.045], [.17, -.045], [.17, .045], [-.17, .045]], AROUND = { x: -1.3, y: -1.3, w: 2.6, h: 2.6 };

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
function drawStop(page, stop, { unlocked, shake, next, done }) {
  const { theme, ctx, clock } = page, x = middle(stop), y = stop.y + .5, open = unlocked >= 0;
  // A sunburst stands behind the door to go to next, and a gold star is stuck on one that is done.
  if (next) put(page, picture(page, 'next', AROUND, (ctx, cell) => sheet(ctx, cell, [bent(ring(1.12, 28, .86), 4, .02)], theme.coin)), x, y, { turn: clock * .25 });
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
  const at = [open ? `${stop.number}. ${stop.title}` : String(stop.number), page.x + middle(stop) * cell, page.y + (stop.y - (next ? 1 : .62)) * cell];
  ctx.strokeStyle = theme.page; ctx.lineWidth = size * .28; ctx.strokeText(...at);
  ctx.globalAlpha = open ? 1 : .6; ctx.fillStyle = theme.text; ctx.fillText(...at); ctx.globalAlpha = 1;
}

// `paths` are the dashes of each path with the door it leads to, and `shows` tells whether a box of the page is in view.
export function drawPaperStops(page, { stops, paths, states, shows }) {
  for (const { dashes, to } of paths) {
    const seen = dashes.filter(([, [x, y]]) => shows({ x: x - 1, y: y - 1, w: 2, h: 2 })), inked = clamp(states.get(to.id).inked);
    drawPath(page, inked > 0 && inked < 1 ? dashes : seen, inked);
  }
  for (const stop of stops) {
    if (!shows({ x: middle(stop) - 6, y: stop.y - 2, w: 12, h: 4 })) continue;
    const state = states.get(stop.id);
    drawStop(page, stop, state); write(page, stop, state.unlocked >= 0, state.next);
  }
}
