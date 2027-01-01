// What can't be seen in a level that is played: its triggers, and the shapes that decide what touches what.
import { themeOf } from './draw.js';
import { FEEL, dangerSize, inAir, roundOf } from './engine.js';
import { BUZZSAW_RADIUS, TYPES, isSpike } from './level.js';
import { spikeTriangles } from './terrain.js';

// An arrow that goes around, or a 1.
const AGAIN = new Path2D('M.207.075A.22.22 0 1 1 .169-.141M.19-.31V-.12H0'), ONCE = new Path2D('M-.1-.12 .03-.23V.23M-.1.23H.16');
const SHEER = .35;
// The triggers in `lit` have gone off. All of it can be seen through, because he is often inside one. With `kinds`, the ones that repeat have
// an arrow and the ones that go off once have a 1.
export function drawTriggers(ctx, { shown, lit, kinds }, view) {
  const unit = ctx.canvas.width / view.width, color = themeOf(shown)?.text ?? '#35607f';
  ctx.setTransform(unit, 0, 0, unit, -view.x * unit, -view.y * unit); ctx.lineCap = ctx.lineJoin = 'round';
  for (const { id, cells, repeat } of shown.layers.flatMap(layer => layer.triggers)) for (const { x, y } of cells) {
    const on = lit.has(id);
    ctx.beginPath(); ctx.roundRect(x + .06, y + .06, .88, .88, .12);
    ctx.fillStyle = on ? '#ffd60a' : '#ffffff'; ctx.globalAlpha = SHEER; ctx.fill();
    ctx.strokeStyle = on ? '#d3200f' : color; ctx.lineWidth = .08; ctx.stroke();
    if (kinds) { ctx.save(); ctx.translate(x + .5, y + .5); ctx.stroke(repeat ? AGAIN : ONCE); ctx.restore(); }
  }
  ctx.globalAlpha = 1; ctx.lineCap = 'butt';
}
// Outlines what saws and spikes feel: a circle in the middle of him, or his box under the older rules. And the saws and spikes themselves.
// A dark edge keeps the yellow line clear on paper of any color.
export function drawShapes(ctx, { level, players, objects }, view) {
  const unit = ctx.canvas.width / view.width, { round } = FEEL[level.rules];
  ctx.setTransform(unit, 0, 0, unit, -view.x * unit, -view.y * unit); ctx.lineJoin = 'round';
  const line = () => { for (const [color, wide] of [['#14101c', .13], ['#ffd60a', .07]]) { ctx.strokeStyle = color; ctx.lineWidth = wide; ctx.stroke(); } };
  for (const object of objects) {
    // What is off the page touches nothing.
    if (inAir(object) || object.up) continue;
    const { type, x, y } = object, size = dangerSize(level, type);
    ctx.beginPath();
    if (type === TYPES.BUZZSAW) ctx.arc(x + .5, y + .5, BUZZSAW_RADIUS * size, 0, 2 * Math.PI);
    else if (isSpike(type)) for (const loop of spikeTriangles(type, size)) { for (const [i, j] of loop) ctx.lineTo(x + i, y + j); ctx.closePath(); }
    line();
  }
  for (const player of players) {
    ctx.beginPath();
    if (round) { const { x, y, r } = roundOf(player, round); ctx.arc(x, y, r, 0, 2 * Math.PI); } else ctx.rect(player.x, player.y, player.w, player.h);
    line();
  }
}
