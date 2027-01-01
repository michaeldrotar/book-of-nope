// Pictures of the blob on his own, one move in each.
import { addPlayer } from './demo-player.js';
import { drawInk } from './ink.js';
import { idles } from './moves.js';
import { DEFAULT_THEME, THEMES } from './themes.js';

const make = (tag, properties, ...children) => { const node = Object.assign(document.createElement(tag), properties); node.append(...children); return node; };
export const IDLES = { ears: 'Hears something', drop: 'Plays with a drop', peek: 'Looks over', doze: 'Nods off', hops: 'Two hops', cool: 'Plays it cool', toss: 'Catches it', dance: 'Little dance' };
const SCALE = .85, FLOOR = 138, PAUSE = .8, { page: PAPER, block: GROUND, other: WALL } = THEMES[DEFAULT_THEME];
export function addPose(place, title, length, pose, { x = 100, wall, air } = {}) {
  const canvas = make('canvas', { width: 480, height: 408, role: 'img', ariaLabel: title }), box = make('div', {}, canvas), ctx = canvas.getContext('2d');
  let time = .7;
  function draw() {
    ctx.setTransform(2.4, 0, 0, 2.4, 0, 0);
    ctx.fillStyle = PAPER; ctx.fillRect(0, 0, 200, 170); ctx.fillStyle = GROUND; ctx.fillRect(0, FLOOR, 200, 32);
    if (wall) { ctx.fillStyle = WALL; ctx.fillRect(158, 70, 42, 68); }
    ctx.translate(x, FLOOR - (air ? 34 : 0)); ctx.scale(SCALE, SCALE); drawInk(ctx, pose(time % length));
  }
  place.append(make('figure', {}, box, make('figcaption', {}, title)));
  draw(); addPlayer(box, title, passed => { time += passed; draw(); });
}
// `names` may call them something else.
export function showIdles(place, names = IDLES) {
  for (const [name, title] of Object.entries(names)) { const { time, pose } = idles[name]; addPose(place, title, time + PAUSE, t => pose(Math.min(t, time)), { x: name === 'drop' ? 78 : 100 }); }
}
