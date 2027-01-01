// Things cut from paper and taped onto a page of the site. It is the same paper as in the game.
import { hash } from './hash.js';
import { sheet } from './paper.js';
import './craft.css';

const make = (tag, properties) => Object.assign(document.createElement(tag), properties);

const BLEED = 18, CUTS = 130;
// The edge of a sheet that is cut by hand.
function outline(w, h, seed, wander) {
  const points = [], off = k => (hash(seed * 97 + points.length * 13 + k) - .5) * 2 * wander;
  const side = (x0, y0, x1, y1) => { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / CUTS)); for (let i = 0; i < n; i++) points.push([x0 + (x1 - x0) * i / n + off(0), y0 + (y1 - y0) * i / n + off(5)]); };
  side(0, 0, w, 0); side(w, 0, w, h); side(w, h, 0, h); side(0, h, 0, 0);
  return points;
}
// Puts a sheet of paper behind an element, cut to its size by hand. It is cut again when the size changes. `--cut` has its shape, for what has to
// be cut with it.
export function dress(place, color, { seed = 1, wander = 1.6, lift = 1 } = {}) {
  const canvas = make('canvas', { className: 'paper', ariaHidden: 'true' });
  place.prepend(canvas);
  let was = '';
  new ResizeObserver(() => {
    const w = place.offsetWidth, h = place.offsetHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (!w || !h || was === `${w}:${h}`) return;
    was = `${w}:${h}`;
    canvas.width = Math.round((w + 2 * BLEED) * dpr); canvas.height = Math.round((h + 2 * BLEED) * dpr);
    canvas.style.cssText = `width:${w + 2 * BLEED}px;height:${h + 2 * BLEED}px;left:${-BLEED}px;top:${-BLEED}px`;
    const points = outline(w, h, seed, wander);
    place.style.setProperty('--cut', `polygon(${points.map(point => point.map(v => `${v.toFixed(1)}px`).join(' ')).join()})`);
    const cell = 34 * dpr, ctx = canvas.getContext('2d'); ctx.translate(BLEED * dpr, BLEED * dpr);
    sheet(ctx, cell, [points.map(([x, y]) => [x * dpr / cell, y * dpr / cell])], color, { lift });
  }).observe(place);
}
// Where pieces of tape go, from the top left corner, and how they turn.
const TAPES = [[['0%', '0%', -41], ['100%', '0%', 38]], [['50%', '0%', 3]], [['0%', '0%', -38], ['100%', '100%', -41]], [['20%', '0%', -5], ['82%', '0%', 6]]];
// Tapes an element to the page on its own sheet of paper, a little crooked.
export function tapeOn(place, color, { seed = 1, tilt = 1.2, tapes = TAPES[seed % TAPES.length], ...cut } = {}) {
  place.classList.add('taped');
  place.style.setProperty('--tilt', `${((seed % 2 ? 1 : -1) * tilt * (.45 + .55 * hash(seed * 31))).toFixed(2)}deg`);
  dress(place, color, { seed, ...cut });
  for (const [left, top, turn] of tapes) { const tape = make('span', { className: 'tape', ariaHidden: 'true' }); tape.style.cssText = `left:${left};top:${top};rotate:${turn}deg`; place.append(tape); }
}
export const ONE_TAPE = TAPES[1];
