// Draws a zone of the starter map: its page of scenery as the game draws it, with paths, doors and titles behind the blob.
import { drawPage } from './draw.js';
import { drawPaperStops } from './paper-world.js';
import { trails } from './world.js';

const DESK = '#ded8cc';
const DASH = .34, DASH_GAP = .3, LIFT = .3, DOORSTEP = .95;
export const UNLOCK_TIME = 1;

// Splits a path into even dashes that stop short of the doors.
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
// `view` is the part of the page on show, in cells. Each door's state says how it looks and how much of the path to it is inked.
export function drawWorld(ctx, zone, { view, clock, still, states, blob: { game, stage } }) {
  const { width, height } = ctx.canvas, { scenery } = zone, cell = width / view.width;
  const at = (x, y) => [(x - view.x) * cell, (y - view.y) * cell];
  const shows = ({ x, y, w, h }) => x < view.x + view.width && x + w > view.x && y < view.y + view.height && y + h > view.y;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = DESK; ctx.fillRect(0, 0, width, height);
  const paperStops = page => drawPaperStops(page, { stops: zone.stops, paths: pathsOf(zone).map(path => ({ dashes: dashesOf(path), to: path.to })), states, shows });
  drawPage(ctx, scenery, { mode: 'play', game, view, behindBlob: paperStops, ...(!still && { stage }), animationTime: still ? 0 : clock });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = '#968875'; ctx.lineWidth = Math.max(1, cell * .04);
  ctx.strokeRect(...at(0, 0), scenery.width * cell, scenery.height * cell);
}
