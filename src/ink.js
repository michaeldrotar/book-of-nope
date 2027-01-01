// The blob as real ink: a black lump with a round top, two eyes close together and a shine. He stands on the origin and faces
// right, 94 wide and 82 tall. A pose bends that shape, and `moves.js` makes the poses.
export const INK = '#1d1829', CREAM = '#fff6e2';
const PUPIL = '#14101c', TAU = Math.PI * 2, TALL = 82, HALF = 47;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;

const BODY = Array.from({ length: 36 }, (_, i) => {
  const a = i / 36 * TAU, c = Math.cos(a), s = Math.sin(a), n = s > 0 ? 2.25 : 3;
  return [HALF * Math.sign(c) * Math.abs(c) ** (2 / n), -40 - (s > 0 ? 42 : 40) * Math.sign(s) * Math.abs(s) ** (2 / n)];
});
// An ear that has come all the way up: small and round, like a bear cub's. Its wide foot runs into the body, so it looks pushed
// up out of the ink.
const EAR = [[-19, 5], [-13.5, 1], [-12.5, -5], [-8.5, -11], [0, -13.5], [8.5, -11], [12.5, -5], [13.5, 1], [19, 5], [0, 12]];
const EARS = [{ at: [-22, -71], turn: -24 }, { at: [24, -71], turn: 20 }];
const EYES = [{ x: 4, y: -49, w: 15.5, h: 18.5 }, { x: 30.5, y: -49, w: 12, h: 15 }];
export const REST = Object.freeze({ sx: 1, sy: 1, lean: 0, bulge: 0, look: [.14, .06], lid: 0, low: 0, blink: 0, big: 1, turn: 0, ears: [0, 0], sweep: [0, 0], x: 0, y: 0, drops: [] });

// Runs one smooth line through the points and back to the start.
function smooth(ctx, points) {
  const n = points.length, at = i => points[(i + n) % n];
  ctx.moveTo(...points[0]);
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    ctx.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]);
  }
  ctx.closePath();
}
const round = (ctx, x, y, r, tall = r) => { ctx.moveTo(x + r, y); ctx.ellipse(x, y, r, tall, 0, 0, TAU); };

// A drop that is only just leaving him, or coming back, is still joined to him by a neck of ink.
const NECK = 13;
function neck(ctx, [x, y, r], body) {
  let near = 0, gap = Infinity;
  for (const [i, [bx, by]] of body.entries()) { const far = Math.hypot(x - bx, y - by); if (far < gap) { gap = far; near = i; } }
  const thin = 1 - clamp((gap - r) / NECK), [bx, by] = body[near], middle = body[0][1];
  if (!thin || Math.hypot(x, y - middle) < Math.hypot(bx, by - middle)) return;
  const away = Math.hypot(x - bx, y - by) || 1, nx = (y - by) / away, ny = -(x - bx) / away, foot = r * (.6 + .9 * thin), waist = r * .75 * thin, head = r * .85;
  const mx = (x + bx) / 2, my = (y + by) / 2, ix = bx + 4 * ny, iy = by - 4 * nx;
  ctx.moveTo(ix + nx * foot, iy + ny * foot);
  ctx.quadraticCurveTo(mx + nx * waist, my + ny * waist, x + nx * head, y + ny * head);
  ctx.lineTo(x - nx * head, y - ny * head);
  ctx.quadraticCurveTo(mx - nx * waist, my - ny * waist, ix - nx * foot, iy - ny * foot);
  ctx.closePath();
}

function drawEye(ctx, pose, bend, { x, y, w, h }, side, ink) {
  // Turning round carries his eyes across him, out of sight at the edge and back in on the other side.
  const from = Math.asin(x / HALF), at = from + pose.turn, facing = Math.cos(at) / Math.cos(from);
  if (facing < .12) return;
  const [cx, cy] = bend(Math.sin(at) * HALF * (1 - .22 * Math.sqrt(Math.abs(Math.sin(pose.turn / 2)))), y), blink = Array.isArray(pose.blink) ? pose.blink[side] : pose.blink;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(pose.lean * .4 * Math.PI / 180);
  ctx.scale(lerp(1, pose.sx, .45) * pose.big * Math.min(1, facing), lerp(1, pose.sy, .6) * pose.big);
  if (blink > .55) {
    ctx.beginPath(); ctx.moveTo(-w * .8, 1); ctx.quadraticCurveTo(0, h * .55, w * .8, 1);
    ctx.strokeStyle = CREAM; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.stroke();
  } else {
    // The ink around an eye keeps the two apart.
    ctx.fillStyle = ink; ctx.beginPath(); round(ctx, 0, 0, w + 1.6, h + 1.6); ctx.fill();
    ctx.fillStyle = CREAM; ctx.beginPath(); round(ctx, 0, 0, w, h); ctx.fill();
    const lid = Math.max(pose.lid, blink), [lx, ly] = pose.look;
    ctx.beginPath(); round(ctx, 0, 0, w + .4, h + .4); ctx.clip();
    ctx.fillStyle = PUPIL; ctx.beginPath(); round(ctx, lx * w, ly * h, w * .58, h * .58); ctx.fill();
    ctx.fillStyle = CREAM; ctx.beginPath(); round(ctx, lx * w - w * .17, ly * h - h * .23, w * .18); ctx.fill();
    ctx.fillStyle = ink;
    if (lid > 0) { ctx.beginPath(); ctx.ellipse(0, -h * 2.3 + 2 * h * lid, w * 2.2, h * 1.3, 0, 0, TAU); ctx.fill(); }
    if (pose.low > 0) { ctx.beginPath(); ctx.ellipse(0, h * 2.6 - 2 * h * pose.low, w * 1.7, h * 1.5, 0, 0, TAU); ctx.fill(); }
  }
  ctx.restore();
}

// Draws him with one unit of his drawing to one of the canvas's. `rim` is the width of a pale line around all of his ink.
export function drawInk(ctx, pose, { ink = INK, rim = 0 } = {}) {
  pose = { ...REST, ...pose };
  const { sx, sy, lean, bulge, ears, sweep } = pose;
  const bend = (x, y) => { const up = -y / TALL; return [x * sx * (1 + bulge * (.5 - up) * 1.5) + lean * Math.max(0, up) ** 1.1, y * sy]; };
  const body = BODY.map(([x, y]) => bend(x, y)), shapes = [body];
  for (const [i, { at, turn }] of EARS.entries()) if (ears[i] > .02) {
    const [x, y] = bend(...at), a = (turn + sweep[i] + lean * .5) * Math.PI / 180, wide = Math.min(1, .55 + ears[i] * .45);
    shapes.push(EAR.map(([ex, ey]) => { const u = ex * wide, v = ey > 0 ? ey : ey * ears[i]; return [x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a)]; }));
  }
  ctx.save(); ctx.translate(pose.x, pose.y); ctx.fillStyle = ink; ctx.strokeStyle = CREAM; ctx.lineWidth = rim * 2; ctx.lineJoin = 'round';
  // Each piece is drawn by itself, because shapes that wind opposite ways would leave a hole where they cross. All of the pale line
  // goes under all of the ink, so a drop that is still joined to him has one line around the two.
  const pieces = [...shapes.map(shape => () => smooth(ctx, shape)), ...pose.drops.flatMap(drop => [...(drop[3] ? [() => neck(ctx, drop, body)] : []), () => round(ctx, ...drop.slice(0, 3))])];
  if (rim) for (const piece of pieces) { ctx.beginPath(); piece(); ctx.stroke(); }
  for (const piece of pieces) { ctx.beginPath(); piece(); ctx.fill(); }
  ctx.beginPath(); ctx.moveTo(...bend(-32, -40)); ctx.quadraticCurveTo(...bend(-32, -57), ...bend(-20, -67));
  ctx.strokeStyle = '#ffffff4d'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke();
  for (const [side, eye] of EYES.entries()) drawEye(ctx, pose, bend, eye, side, ink);
  ctx.restore();
}
