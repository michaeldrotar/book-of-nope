// Where eyes go. The blob keeps an eye on the nearest trap he can see, whichever way he is going, and a saw watches him go by. He never
// looks at a trap that is under a block or behind one, because that would give it away.
import { STEP } from './engine.js';
import { TYPES, isSpike } from './level.js';

// How far off he starts to look at a trap and how near it has his full attention, in cells. What is flying right at him he sees sooner.
const FAR = 3.2, CLOSE = 1.8, WARNED = 2, SAW_FAR = 4, SAW_CLOSE = 2.4;
// What he already looks at keeps his eyes until something else is this much nearer.
const LOYAL = .35, QUICK = 18, EYES_UP = .43, LOOK_STEP = .2;
const smooth = t => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
const meet = (a, b, c, d) => a < d && c < b;

export const openGaze = () => ({ x: 0, y: 0, much: 0, id: null });

// Whether a moving thing is on a course that takes it into him.
function comesAt({ x, y }, { vx, vy }, player) {
  const ahead = (v, gap) => v * gap > 0;
  return Math.abs(vx) > Math.abs(vy) ? ahead(vx, player.x + player.w / 2 - x - .5) && meet(y, y + 1, player.y, player.y + player.h)
    : ahead(vy, player.y + player.h / 2 - y - .5) && meet(x, x + 1, player.x, player.x + player.w);
}
function sees(eye, { dx, dy, far }, walls) {
  for (let along = far; along > 0; along -= LOOK_STEP) {
    const x = eye.x + dx * along / far, y = eye.y + dy * along / far;
    if (walls.some(wall => x > wall.x && x < wall.x + 1 && y > wall.y && y < wall.y + 1)) return false;
  }
  return true;
}
// Call after every engine step. `movers` tells where the things that move are shown and how fast they go. While he is `busy` with
// something of his own, only what comes at him gets him to look.
export function watchTraps(gaze, { player, objects }, movers, busy) {
  const eye = { x: player.x + player.w / 2, y: player.y + player.h - EYES_UP }, walls = [], seen = [];
  for (const o of objects.values()) {
    const moving = movers.get(o.id), { x, y } = moving ?? o, dx = x + .5 - eye.x, dy = y + .5 - eye.y, far = Math.hypot(dx, dy);
    if (far > FAR + WARNED + 1) continue;
    const coming = !!moving && (moving.vx || moving.vy) && comesAt({ x, y }, moving, player);
    if (o.type === TYPES.BLOCK && !o.motion) walls.push({ x, y });
    if (coming || !busy && (o.type === TYPES.BUZZSAW || isSpike(o.type))) { const near = far - (coming ? WARNED : 0); if (near < FAR) seen.push({ id: o.id, dx, dy, far, near }); }
  }
  const rank = ({ id, near }) => near - (id === gaze.id ? LOYAL : 0), target = seen.sort((a, b) => rank(a) - rank(b)).find(one => sees(eye, one, walls));
  const much = target ? smooth((FAR - target.near) / (FAR - CLOSE)) : 0, k = 1 - Math.exp(-QUICK * STEP);
  gaze.id = target?.id ?? null;
  gaze.much += (much - gaze.much) * k;
  gaze.x += ((target ? target.dx / target.far * much : 0) - gaze.x) * k;
  gaze.y += ((target ? target.dy / target.far * much : 0) - gaze.y) * k;
}
// How a saw at `x`, `y` looks at him, up to 1 each way.
export function sawLook({ player }, x, y) {
  const dx = player.x + player.w / 2 - x - .5, dy = player.y + player.h / 2 - y - .5, far = Math.hypot(dx, dy) || 1, much = smooth((SAW_FAR - far) / (SAW_FAR - SAW_CLOSE));
  return { x: dx / far * much, y: dy / far * much };
}
