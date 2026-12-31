// The page at `/play`: a drawn world that the blob travels across to reach the main game's maps.
import '@fontsource/caveat/latin-700.css';
import './play.css';
import { sharedKey } from 'stubworks/keys';
import { openLoop } from 'stubworks/loop';
import { BUTTON, buttonsOf, openPads } from 'stubworks/pad';
import { STEP } from './engine.js';
import { loadMainGame } from './main-game.js';
import { followProgress, moveTo, readProgress, saveProgress } from './progress.js';
import { accountMenuOpen, lastPlayer } from './session.js';
import { addSettings, rate, turned } from './frame-rate.js';
import { showSite } from './site.js';
import { UNLOCK_TIME, drawWorld } from './world-art.js';
import { layoutWorld, middle, nextStop, openStops, standAt, zonesFor } from './world.js';

const $ = id => document.getElementById(id);
const canvas = $('world'), ctx = canvas.getContext('2d'), stage = $('stage'), play = $('play-level');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const MIN_CELL = 26, MAX_CELL = 48, DRAG = 8;
const DRAW_TIME = .6, SHAKE_TIME = .4, ENTER_TIME = .55, HURRY = 3, NEARLY_THERE = 1.2;
const loop = openLoop(frame, rate);
const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Home: 'first', End: 'last', Enter: 'go', Space: 'go' };
const BUTTONS = [[BUTTON.leftShoulder, 'first'], [BUTTON.rightShoulder, 'last']];

showSite();
const settings = addSettings(), inSettings = () => settings.menu.matches(':popover-open');
settings.opener.setAttribute('aria-keyshortcuts', 'Escape');
// Esc and Start open the settings unless something else is open.
const settingsClear = () => !accountMenuOpen() && !document.querySelector('dialog[open], .cl-modalBackdrop, :popover-open');

const levels = await loadMainGame(), about = new Map(levels.map(level => [level.id, level]));
const { stops } = layoutWorld(zonesFor(levels.map(({ id }) => id)));
for (const stop of stops) {
  const { title, note } = about.get(stop.id);
  Object.assign(stop, { title, note });
}
const stopAt = id => stops.find(stop => stop.id === id);

let progress, whose, open, at, blob, clock = 0, owed = 0, dirty = true, view = { x: 0, y: 0, width: 1, height: 1 }, cell = MIN_CELL, panned = false, touched = false;
// What is going on: a run, a path being drawn to a new level, a locked door rattling or the blob going in.
let run = null, reveal = null, shake = null, leaving = null, wanted = null;

const links = new Map(stops.map(stop => {
  const item = document.createElement('li'), link = document.createElement('a');
  link.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault(); travel({ to: stop.id, enter: true });
  });
  link.addEventListener('focus', () => { if (link.matches(':focus-visible')) { centre({ x: middle(stop), y: stop.y }); invalidate(); } });
  item.append(link); $('stops').append(item);
  return [stop.id, link];
}));

function invalidate() { dirty = true; loop.wake(); }
const isOpen = id => open.has(id) && !(reveal && reveal.to === id);

function begin() {
  whose = lastPlayer(); progress = readProgress(); open = openStops(stops, progress.done);
  run = reveal = shake = leaving = wanted = null; panned = touched = false;
  at = open.has(progress.at) ? progress.at : nextStop(stops, open, progress.done) ?? stops[0].id;
  blob = standAt(stopAt(at));
  const to = stops[stopAt(progress.fresh)?.number]?.id;
  // Only the player's own moves count as going somewhere, so opening the map doesn't change their place on another device.
  progress = saveProgress({ fresh: undefined });
  if (to && !progress.done.has(to)) {
    if (reducedMotion.matches) arrive(to);
    else reveal = { to, time: -.35 };
  }
  refresh(); resize();
}
// Opens the doors of levels that were finished in another tab or on another device.
function use(latest) { progress = latest; open = openStops(stops, progress.done); }
function save() { use(moveTo(at)); }

function refresh(message) {
  const stop = stopAt(at), { done } = progress, next = nextStop(stops, open, done);
  $('stop-title').textContent = message ?? `${stop.number}. ${stop.title}`;
  $('stop-note').textContent = message ? '' : stop.note ?? '';
  $('tally').textContent = `${stops.filter(({ id }) => done.has(id)).length} of ${stops.length} done`;
  play.href = `/play/${at}`; play.textContent = done.has(at) ? 'Play again' : 'Play';
  for (const { id, number, title } of stops) {
    const link = links.get(id), unlocked = isOpen(id);
    if (unlocked) { link.href = `/play/${id}`; link.removeAttribute('role'); link.removeAttribute('aria-disabled'); }
    else { link.removeAttribute('href'); link.setAttribute('role', 'link'); link.setAttribute('aria-disabled', 'true'); }
    link.setAttribute('aria-label', !unlocked ? `Level ${number}, locked` : `Level ${number}, ${title}${done.has(id) ? ', done' : id === next ? ', next' : ''}`);
    if (id === at) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current');
  }
  invalidate();
}

// Stands the blob at a door without the run there.
function arrive(id) {
  at = id; blob = standAt(stopAt(id));
  save(); refresh(); centre(blob);
}
function rattle(id) {
  const before = beside(id, 'left');
  shake = { id, time: 0 };
  refresh(isOpen(before) ? `Finish ${stopAt(before).title} to open this door.` : 'That door is still locked.');
}
function enter() {
  save();
  if (reducedMotion.matches) location.href = play.href;
  else { leaving = { time: 0 }; blob.goIn(stopAt(at)); }
}
const beside = (id, direction) => stops[stopAt(id).number - 1 + (direction === 'right' ? 1 : -1)]?.id;
const wayTo = id => Math.sign(middle(stopAt(id)) - blob.x);
// The first door the blob comes to on its run.
function ahead() {
  const way = wayTo(run.to), left = stops.filter(stop => stop.zone === stopAt(run.to).zone && (middle(stop) - blob.x) * way > 0 && (middle(stopAt(run.to)) - middle(stop)) * way >= 0);
  return (way > 0 ? left[0] : left.at(-1))?.id ?? run.to;
}

// Heads for a stop, or for the one to the left or right. On a run, a stop further along extends it. For any other, the
// blob stops at the next door first.
function travel({ to, direction, enter: goIn = false }) {
  if (leaving) return;
  touched = true;
  if (reveal) { wanted = { to, direction, enter: goIn }; return; }
  const from = run?.to ?? at;
  to = direction ? beside(from, direction) : to ?? from;
  panned = false; wanted = null;
  if (!to) return;
  if (run) {
    if (!isOpen(to)) { wanted = { to }; return; }
    const next = ahead();
    if (wayTo(to) === wayTo(run.to) && (middle(stopAt(to)) - middle(stopAt(next))) * wayTo(to) >= 0) run = { to, goIn };
    else { run = { to: next }; wanted = { to, enter: goIn }; }
  } else if (!isOpen(to)) rattle(to);
  else if (to === at) { if (goIn) enter(); }
  // A zone is a page of its own, so the blob turns up on the next one.
  else if (reducedMotion.matches || stopAt(to).zone !== stopAt(at).zone) { arrive(to); resize(); if (goIn) enter(); }
  else run = { to, goIn };
}
// Holding a direction keeps the blob running until it reaches a locked door.
function act(action, held = false) {
  if (action === 'left' || action === 'right') {
    if (held && (reveal || wanted || reducedMotion.matches || !isOpen(beside(run?.to ?? at, action)) || (run && Math.abs(middle(stopAt(run.to)) - blob.x) > NEARLY_THERE))) return;
    travel({ direction: action });
  } else if (held) return;
  else if (action === 'go') travel({ enter: true });
  else if (action === 'first') travel({ to: stops[0].id });
  else if (action === 'last') travel({ to: stops.findLast(({ id }) => isOpen(id)).id });
}

const clampView = (value, shown, whole) => shown >= whole ? (whole - shown) / 2 : Math.max(0, Math.min(whole - shown, value));
function place(x, y) {
  const { width, height } = stopAt(at).zone.scenery;
  view.x = clampView(x, view.width, width); view.y = clampView(y, view.height, height);
}
function centre({ x, y }) { place(x - view.width / 2, y - 1 - view.height / 2); }
// A canvas that changes size is blank until it is drawn again.
let cleared = false;
function resize() {
  const { clientWidth: w, clientHeight: h } = stage, scale = Math.min(2, devicePixelRatio || 1);
  if (!w || !h) return;
  // The page is as tall as the screen when that leaves tiles a good size, and the view follows the blob along it.
  cell = Math.max(MIN_CELL, Math.min(MAX_CELL, h / stopAt(at).zone.scenery.height));
  const width = Math.round(w * scale), height = Math.round(h * scale);
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; cleared = true; }
  view.width = w / cell; view.height = canvas.height / canvas.width * view.width;
  centre(blob); invalidate();
}

// Plays the game a tick at a time. A long run plays faster, and slows to the game's own speed for its last door.
function playOn(elapsed) {
  const doors = run ? 1 + Math.abs(stopAt(run.to).number - stopAt(ahead()).number) : 1;
  for (owed += elapsed * doors; owed >= STEP; owed -= STEP) {
    const next = run && ahead(), there = blob.step(run && stopAt(run.to));
    if (!run) continue;
    if (there) { const { to, goIn } = run; run = null; at = to; save(); refresh(); if (goIn) enter(); }
    else if (next !== run.to && ahead() !== next) { at = next; refresh(); }
  }
}

function advance(elapsed) {
  clock += elapsed;
  if (reveal && (reveal.time += elapsed * (wanted ? HURRY : 1)) >= DRAW_TIME + UNLOCK_TIME) {
    const { to } = reveal, next = wanted;
    reveal = null; refresh(); travel({ to });
    if (next) travel(next);
  }
  if (shake && (shake.time += elapsed) >= SHAKE_TIME) shake = null;
  playOn(elapsed);
  if (leaving && !leaving.gone && (leaving.time += elapsed) >= ENTER_TIME) { leaving.gone = true; location.href = play.href; }
  if (!run && !reveal && wanted) travel(wanted);
  if (!panned) {
    const { x, y } = view; centre(blob);
    const ease = Math.min(1, elapsed * 7); place(x + (view.x - x) * ease, y + (view.y - y) * ease);
  }
}

const placed = new Map();
function draw() {
  const { done } = progress, next = nextStop(stops, open, done), { zone } = stopAt(at);
  const states = new Map(zone.stops.map(({ id }) => {
    const opening = reveal?.to === id, unlocked = !open.has(id) ? -1 : opening ? reveal.time - DRAW_TIME : Infinity;
    return [id, { unlocked, inked: opening ? reveal.time / DRAW_TIME : Number(open.has(id)), done: done.has(id), next: id === next && !opening,
      shake: shake?.id === id ? shake.time : undefined, leaving: id === at ? leaving?.time : undefined }];
  }));
  drawWorld(ctx, zone, { view, clock, still: reducedMotion.matches, states, blob, leaving: leaving?.time });
  for (const stop of stops) {
    const link = links.get(stop.id), size = Math.max(44, cell * 1.5);
    link.hidden = stop.zone !== zone;
    const style = `width:${size}px;height:${size}px;transform:translate(${(middle(stop) - view.x) * cell - size / 2}px,${(stop.y + .5 - view.y) * cell - size / 2}px)`;
    if (style !== placed.get(link)) { link.style.cssText = style; placed.set(link, style); }
  }
}

const pads = openPads();
function playWithPad(pad) {
  if (inSettings()) { settings.steer(pad); return; }
  if (pad.pressed[BUTTON.menu] && settingsClear()) { settings.menu.showPopover(); return; }
  if (pad.pressed[buttonsOf(pad.gamepad.id).confirm]) act('go');
  for (const [button, action] of BUTTONS) if (pad.pressed[button]) act(action);
  if (pad.way) act(pad.way, !turned(pad));
}
let last = performance.now();
function frame(now, draws) {
  const elapsed = Math.min(.05, Math.max(0, (now - last) / 1000)); last = now;
  const pad = pads.read(now);
  if (pad) playWithPad(pad);
  const waiting = inSettings();
  if (!reducedMotion.matches && !waiting) { advance(elapsed); dirty = true; }
  if (dirty && (draws || cleared)) { dirty = cleared = false; draw(); }
  return dirty || pads.connected || !reducedMotion.matches ? 0 : Infinity;
}
for (const type of ['keydown', 'pointerdown', 'gamepadconnected']) window.addEventListener(type, loop.wake, true);

window.addEventListener('keydown', event => {
  if (sharedKey(event) === 'menu' && !event.defaultPrevented && settingsClear()) {
    event.preventDefault(); settings.menu.showPopover(); return;
  }
  const action = KEYS[event.code];
  if (!action || event.metaKey || event.ctrlKey || event.altKey || accountMenuOpen() || inSettings()) return;
  // The strip answers its own keys, and a focused link or button answers Enter itself.
  if (action === 'go' && event.target.closest(event.code === 'Enter' ? 'a, button, stay-put-header' : 'stay-put-header')) return;
  event.preventDefault();
  if (action === 'go' && !event.repeat && event.target.closest('a, button')) event.target.click();
  else act(action, event.repeat);
});
play.addEventListener('click', event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault(); act('go');
});

// Dragging looks around the map. A drag that starts on a door does not open it.
let drag = null, dragged = false;
stage.addEventListener('pointerdown', event => { drag = { id: event.pointerId, x: event.clientX, y: event.clientY, from: { ...view } }; dragged = false; });
window.addEventListener('pointermove', event => {
  if (drag?.id !== event.pointerId) return;
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  if (!dragged && Math.hypot(dx, dy) < DRAG) return;
  dragged = panned = true; place(drag.from.x - dx / cell, drag.from.y - dy / cell); invalidate();
});
for (const name of ['pointerup', 'pointercancel']) window.addEventListener(name, event => { if (drag?.id === event.pointerId) drag = null; });
stage.addEventListener('click', event => { if (dragged) { event.preventDefault(); event.stopPropagation(); } }, true);
stage.addEventListener('dragstart', event => event.preventDefault());
stage.addEventListener('wheel', event => {
  event.preventDefault(); panned = true;
  place(view.x + (event.deltaX || event.deltaY) / cell, view.y + (event.deltaX ? event.deltaY : 0) / cell); invalidate();
}, { passive: false });

begin();
new ResizeObserver(resize).observe(stage);
reducedMotion.addEventListener('change', begin);
followProgress(() => {
  const latest = readProgress();
  // The player's place only follows along while they haven't gone anywhere here.
  if (whose !== lastPlayer() || !touched && !leaving && latest.at !== progress.at) begin();
  else { use(latest); refresh(); }
});
// The browser may bring this page back as it was left, before a level was finished.
window.addEventListener('pageshow', event => { if (event.persisted) begin(); });
document.fonts.load('700 40px Caveat').then(invalidate, () => {});
loop.wake();
