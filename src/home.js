import './tear.css';
import { openLoop } from 'stubworks/loop';
import demoFile from './demo.moe-replay?url';
import { drawBrushIcon } from './draw.js';
import { $ } from './elements.js';
import { TYPES } from './level.js';
import { decodeReplay } from './replay-format.js';
import { mapCard } from './cards.js';
import { cloudReady, loadGallery } from './cloud.js';
import { keepTrying } from './connection.js';
import { rate } from './frame-rate.js';
import { beatenMaps } from './progress.js';
import { showSite } from './site.js';
import { closeUp, lesson, lightTable, playthrough } from './scenes.js';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
showSite();
if (cloudReady) keepTrying(loadGallery).then(({ items }) => {
  if (!items.length) return;
  $('maps').append(...items.slice(0, 4).map(map => mapCard(map, { beaten: beatenMaps })));
  document.querySelector('.newest').hidden = false;
}).catch(() => { /* The page is complete without them. */ });
const motion = $('motion'), rewind = $('rewind'), torn = $('torn');

// The canvas text needs the font as well, but a slow font should not hold up the pictures.
const font = document.fonts.load('700 40px Caveat').catch(() => {});
const demo = await decodeReplay(await (await fetch(demoFile)).arrayBuffer());

function tearPage() {
  if (reducedMotion.matches) return;
  const page = $('playthrough');
  torn.width = page.width; torn.height = page.height;
  torn.getContext('2d').drawImage(page, 0, 0);
  // Showing it again restarts the animation.
  torn.hidden = false;
}
torn.addEventListener('animationend', () => { torn.hidden = true; torn.width = torn.height = 0; });

const attempts = lightTable(demo);
const scenes = [
  ['playthrough', playthrough(demo, { onTear: tearPage })],
  ['floor', closeUp(demo, { run: 0, view: { x: 4, y: 10.5, width: 10, height: 7.5 }, from: .5, sprung: 1.4 })],
  ['saw', closeUp(demo, { run: 1, view: { x: 11, y: 8, width: 10, height: 7.5 }, from: 1.9, sprung: 2.7 })],
  ['spikes', closeUp(demo, { run: 2, view: { x: 15, y: 8.5, width: 10, height: 7.5 }, from: 2.1, sprung: 2.66 })],
  ['attempts', attempts],
  ['lesson', lesson()],
].map(([id, scene]) => {
  const canvas = $(id);
  canvas.style.aspectRatio = `${scene.view.width} / ${scene.view.height}`;
  return { scene, canvas, ctx: canvas.getContext('2d') };
});

let moving = !reducedMotion.matches, current = null, last = performance.now();

function draw({ scene, canvas, ctx }) {
  const scale = Math.min(2, devicePixelRatio || 1), width = Math.round(canvas.clientWidth * scale);
  const height = Math.round(width * scene.view.height / scene.view.width);
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  scene.draw(ctx);
}
function drawAll() { for (const item of scenes) draw(item); }

// Only the scene nearest the middle of the screen moves. Scenes side by side take turns.
function nearest() {
  const middle = innerHeight / 2;
  const seen = scenes.map(item => {
    const { top, bottom } = item.canvas.getBoundingClientRect();
    return { item, visible: bottom > 0 && top < innerHeight, far: Math.abs((top + bottom) / 2 - middle) };
  }).filter(({ visible }) => visible);
  const closest = Math.min(...seen.map(({ far }) => far));
  return seen.filter(({ far }) => far - closest < 2).map(({ item }) => item);
}

function frame(now) {
  if (!moving) return Infinity;
  const elapsed = Math.min(.08, Math.max(0, (now - last) / 1000)); last = now;
  const row = nearest();
  if (!row.includes(current)) current = row[0];
  if (current) {
    const held = current.scene === attempts && (rewind.matches(':active') || rewind.matches(':focus-visible'));
    const before = current.scene.holding, done = !held && current.scene.advance(elapsed);
    if (!before || !current.scene.holding) draw(current);
    if (!held && current.scene === attempts) rewind.value = attempts.at * 1000;
    if (done) current = row[(row.indexOf(current) + 1) % row.length];
  }
  return 0;
}
const loop = openLoop(frame, { full: rate.full });

function setMotion(on) {
  moving = on; motion.textContent = on ? 'Pause' : 'Play the demo';
  if (on) { last = performance.now(); loop.wake(); }
}
motion.addEventListener('click', () => setMotion(!moving));
function followPreference() {
  setMotion(!reducedMotion.matches);
  if (reducedMotion.matches) { for (const { scene } of scenes) scene.poster(); rewind.value = attempts.at * 1000; }
  drawAll();
}
reducedMotion.addEventListener('change', followPreference);
rewind.addEventListener('input', () => { attempts.seek(rewind.value / 1000); draw(scenes.find(({ scene }) => scene === attempts)); });
new ResizeObserver(drawAll).observe(document.querySelector('main'));

// The blob on each Play button shuffles its feet while the button is pointed at.
for (const button of document.querySelectorAll('.play')) {
  const mascot = button.querySelector('canvas');
  let start = null;
  const step = now => {
    if (start === null) { drawBrushIcon(mascot, TYPES.SPAWN); return; }
    drawBrushIcon(mascot, TYPES.SPAWN, (now - start) / 1000); requestAnimationFrame(step);
  };
  const go = () => { if (start === null && !reducedMotion.matches) { start = performance.now(); requestAnimationFrame(step); } };
  const stop = () => { start = null; };
  for (const event of ['pointerenter', 'focus']) button.addEventListener(event, go);
  for (const event of ['pointerleave', 'blur']) button.addEventListener(event, stop);
  drawBrushIcon(mascot, TYPES.SPAWN);
}

followPreference();
font.then(drawAll);
