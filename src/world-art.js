// Draws a zone of the starter map: its page of scenery as the game draws it, with paths, doors and titles behind the blob.
import { drawPage, handFont, remember } from './draw.js';
import doodle from './doodle.js';
import { LEAD, PAPER, Pencil, arc, clamp } from './pencil.js';
import { doorway } from './stage.js';
import { middle, trails } from './world.js';

const DESK = '#ded8cc', INK_BLUE = '#365f8d', RED_PEN = '#b6524c', TITLE = '#37343a';
const DASH = .34, DASH_GAP = .3, LIFT = .3, DOORSTEP = .95;
export const UNLOCK_TIME = 1;

// Splits a path into even pencil dashes that stop short of the doors.
const dashes = new WeakMap();
function dashesOf(path) {
  if (dashes.has(path)) return dashes.get(path);
  const { marks } = path, first = marks[0], last = marks.at(-1), made = [], reached = [0];
  for (let i = 1; i < marks.length; i++) reached.push(reached[i - 1] + Math.hypot(marks[i].x - marks[i - 1].x, marks[i].y - marks[i - 1].y));
  let i = 1;
  const at = far => {
    while (i < marks.length - 1 && reached[i] < far) i++;
    const a = marks[i - 1], b = marks[i], mix = (far - reached[i - 1]) / (reached[i] - reached[i - 1] || 1);
    return [a.x + (b.x - a.x) * mix, a.y + (b.y - a.y) * mix - LIFT];
  };
  for (let far = 0; far + DASH <= reached.at(-1); far += DASH + DASH_GAP) {
    const dash = [at(far), at(far + DASH / 2), at(far + DASH)];
    if ([first, last].every(end => Math.hypot(dash[1][0] - end.x, dash[1][1] + LIFT - end.y) > DOORSTEP)) made.push(dash);
  }
  dashes.set(path, made); return made;
}
const routes = new WeakMap();
function pathsOf(zone) {
  if (!routes.has(zone)) routes.set(zone, trails(zone));
  return routes.get(zone);
}
function boxOf({ marks }) {
  const xs = marks.map(({ x }) => x), ys = marks.map(({ y }) => y - LIFT), x = Math.min(...xs) - .5, y = Math.min(...ys) - .5;
  return { x, y, w: Math.max(...xs) + .5 - x, h: Math.max(...ys) + .5 - y };
}

function drawPath(p, path, drawn) {
  for (const [i, points] of dashesOf(path).entries()) {
    const inked = i < drawn * dashesOf(path).length;
    p.start(i + 3); p.color = inked ? INK_BLUE : LEAD;
    p.line(points, inked ? { w: .085, tone: 1, taper: .3 } : { w: .05, tone: .55, taper: .3 });
  }
  p.color = LEAD;
}

function drawDoor(p, stop, { unlocked, shake = 0, leaving }) {
  const lean = Math.sin(shake * 45) * .07 * (1 - clamp(shake / .4));
  p.start(stop.number * 5).with(stop.x + lean, stop.y, 0, 1, 1, () => {
    if (unlocked < 0) return p.faded(.6, () => doodle.door(p, { locked: true }));
    const { sway, ...door } = doorway(unlocked, leaving);
    p.with(.5, 1, sway.x * .5, 1 + sway.y * .45, 1 - sway.y * .7, () => p.with(-.5, -1, 0, 1, 1, () => doodle.door(p, door)));
  });
}

function write(ctx, text, x, y, size, color) {
  ctx.font = handFont(size); ctx.textAlign = 'center'; ctx.lineJoin = 'round';
  ctx.strokeStyle = PAPER; ctx.lineWidth = size * .28; ctx.strokeText(text, x, y);
  ctx.fillStyle = color; ctx.fillText(text, x, y);
}

// `view` is the part of the page on show, in cells. Each door's state says how it looks and how much of the path to it is inked.
const pictures = new Map(), PICTURES = 120;
export function drawWorld(ctx, zone, { view, clock, still, states, blob: { game, stage }, leaving }) {
  const { width, height } = ctx.canvas, { scenery } = zone, cell = width / view.width, boil = still ? 0 : Math.floor(clock * doodle.fps) % 4;
  const at = (x, y) => [(x - view.x) * cell, (y - view.y) * cell];
  const shows = ({ x, y, w, h }) => x < view.x + view.width && x + w > view.x && y < view.y + view.height && y + h > view.y;
  const pencil = (ctx, x, y, frame = boil) => new Pencil(ctx, { cell, x, y, frame, boil: doodle.boil, bold: 1.4 });
  // Draws what fits a box of the page, in cells, once. `name` says everything about how it looks, and then it only moves with the page.
  const stamp = (name, { x, y, w, h }, draw) => {
    const [left, top, right, bottom] = [Math.floor(x * cell), Math.floor(y * cell), Math.ceil((x + w) * cell), Math.ceil((y + h) * cell)], [ox, oy] = at(0, 0).map(Math.round);
    ctx.drawImage(remember(pictures, PICTURES, `${zone.id}:${cell}:${name}`, () => {
      const canvas = document.createElement('canvas'); canvas.width = right - left; canvas.height = bottom - top;
      draw(canvas.getContext('2d'), -left, -top); return canvas;
    }), ox + left, oy + top);
  };
  const drawStop = (p, stop, state) => {
    const x = middle(stop), { y, number } = stop;
    p.color = LEAD; drawDoor(p, stop, state);
    p.start(number); p.color = RED_PEN;
    if (state.next) p.line(arc(x, y + .45, .92, .86, -1.9, 5, 30).map(([px, py], i) => [px + i * .004, py - i * .003]), { w: .07, tone: .95, taper: .5, wob: .04 });
    if (state.done) p.line([[x + .42, y + .1], [x + .64, y + .36], [x + 1.12, y - .42]], { w: .11, tone: 1, taper: .35, smooth: false });
  };
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = DESK; ctx.fillRect(0, 0, width, height);
  const behindBlob = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const p = pencil(ctx, ...at(0, 0));
    for (const path of pathsOf(zone)) {
      const box = boxOf(path), inked = clamp(states.get(path.to.id).inked);
      if (!shows(box)) continue;
      if (inked > 0 && inked < 1) drawPath(p, path, inked);
      else stamp(`path:${path.to.number}:${inked}:${boil}`, box, (ctx, x, y) => drawPath(pencil(ctx, x, y), path, inked));
    }
    for (const stop of zone.stops) {
      const state = states.get(stop.id), { number, title } = stop, open = state.unlocked >= 0, x = middle(stop), y = stop.y, door = { x: x - 1.6, y: y - 1, w: 3.2, h: 2.8 };
      const moves = open && state.unlocked < Infinity || state.shake !== undefined || state.leaving !== undefined;
      if (moves) drawStop(p, stop, state);
      else if (shows(door)) stamp(`door:${number}:${JSON.stringify(state)}:${boil}`, door, (ctx, x, y) => drawStop(pencil(ctx, x, y), stop, state));
      const words = open ? `${number}. ${title}` : String(number), size = cell * (open ? .84 : .76);
      ctx.font = handFont(size);
      // The width tells a font that has just loaded from the one that stood in for it.
      const long = ctx.measureText(words).width / cell + 1, line = { x: x - long / 2, y: y - 1.82, w: long, h: 1.8 };
      if (shows(line)) stamp(`title:${words}:${long}`, line, (ctx, left, top) => write(ctx, words, left + x * cell, top + (y - .62) * cell, size, open ? TITLE : '#8d8478'));
    }
  };
  drawPage(ctx, scenery, { mode: 'play', game, view, behindBlob, ...(!still && { stage }), animationTime: still ? 0 : clock, leaving });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = '#968875'; ctx.lineWidth = Math.max(1, cell * .04);
  ctx.strokeRect(...at(0, 0), scenery.width * cell, scenery.height * cell);
}
