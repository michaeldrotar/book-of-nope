import { TYPES, BUZZSAW_RADIUS, COIN_RADIUS, isSpike, isMovable, objectKey, triggerItemKey, destination } from './level.js';
import { overlaps } from './engine.js';
import { spikeTriangles } from './terrain.js';
import { drawHandwriting, layoutHandwriting } from './handwriting.js';
import { drawPaperIcon, drawPaperPage, drawPaperTiles, drawHeading as drawPaperHeading, openPaperEditor } from './paper.js';
import { Pencil } from './pencil.js';
import { DEFAULT_THEME, THEMES } from './themes.js';

export const CELL = 30;
const GRAPHITE = '#514c51', INK = '#1e1923', RED = '#b6524c', BLUE = '#365f8d';
const SHEET_TINTS = ['#ad5363', '#3c718a', '#98652d', '#716293', '#42796a', '#9e5840'];
export const sheetTint = index => SHEET_TINTS[index % SHEET_TINTS.length];
const FONT = '"Caveat", "Bradley Hand", "Segoe Print", "Marker Felt", "Comic Sans MS", cursive';
export const handFont = size => `700 ${size}px ${FONT}`;
const random = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

function pencilLine(ctx, points, color = GRAPHITE, width = 1.5, seed = 1) {
  const rng = random(seed);
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); points.forEach(([x, y], i) => { const dx = (rng() - .5) * .9, dy = (rng() - .5) * .9; if (!i) ctx.moveTo(x + dx, y + dy); else ctx.lineTo(x + dx, y + dy); }); ctx.stroke();
}

// The words keep their places until they, the page or the font change. A font that has just loaded measures differently.
let headingCache;
export function headingOf(ctx, { name, note }, width, height) {
  ctx.save(); ctx.font = handFont(40);
  const key = [name, note, width, height, ctx.measureText(name || note || '').width].join('\n');
  ctx.restore();
  if (headingCache?.key !== key) headingCache = { key, ...layoutHeading(ctx, { name, note }, width, height) };
  return headingCache;
}
function layoutHeading(ctx, { name, note }, width, height) {
  const unit = Math.min(width / 960, height / 315);
  const left = Math.max(58, 64 * unit), available = width - left - 20 * unit;
  let baseline = 43 * unit;
  const rows = [];
  ctx.save();
  for (const [text, size, color] of [[name, 40, BLUE], [note, 33, '#485d73']]) {
    if (!text) continue;
    ctx.font = handFont(size * unit); ctx.fillStyle = color;
    const lines = [];
    let line = '';
    for (const word of text.trim().split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > available) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
    for (const text of lines) {
      rows.push({ text, size: size * unit, color, baseline });
      baseline += size * .88 * unit;
    }
  }
  ctx.restore();
  return { unit, left, available, rows, bottom: baseline };
}

// Every level is construction paper in the colors of its theme.
export const themeOf = level => THEMES[level?.theme] ?? THEMES[DEFAULT_THEME];

export function drawLayerThumbnail(canvas, level, layer) {
  const ctx = canvas.getContext('2d'), theme = themeOf(level);
  ctx.fillStyle = theme.page; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(canvas.width / level.width, canvas.height / level.height);
  for (const o of layer.objects) {
    if (isSpike(o.type)) drawSpike(ctx, o, theme.danger, null, 1);
    else if (o.type === TYPES.BUZZSAW || o.type === TYPES.COIN) {
      const coin = o.type === TYPES.COIN;
      ctx.fillStyle = coin ? theme.coin : theme.danger; ctx.beginPath();
      ctx.arc(o.x + .5, o.y + .5, coin ? COIN_RADIUS : BUZZSAW_RADIUS, 0, 2 * Math.PI); ctx.fill();
    } else {
      const mark = o.type !== TYPES.BLOCK;
      ctx.fillStyle = o.type === TYPES.SPAWN ? INK : mark ? theme.helper : o.color ? theme.other : theme.block;
      ctx.fillRect(o.x - (mark ? .3 : 0), o.y - (mark ? .3 : 0), mark ? 1.6 : 1, mark ? 1.6 : 1);
    }
  }
  ctx.fillStyle = RED;
  for (const trigger of layer.triggers) for (const c of trigger.cells) ctx.fillRect(c.x - .2, c.y - .2, 1.4, 1.4);
}

function registrationMarks(ctx, w, h, sheets) {
  for (let i = 0; i < Math.min(sheets, 5); i++) {
    const offset = 16 + i * 4, color = `${sheetTint(i)}90`;
    for (const [x, y] of [[w - offset, offset], [offset, h - offset]]) {
      pencilLine(ctx, [[x - 5, y], [x + 5, y]], color, 1, i + 9);
      pencilLine(ctx, [[x, y - 5], [x, y + 5]], color, 1, i + 6);
    }
  }
}

function drawSpike(ctx, object, fill, outline = '#48444a', scale = CELL, width = 1.05) {
  for (const triangle of spikeTriangles(object.type)) {
    const points = triangle.map(([x, y]) => [(object.x + x) * scale, (object.y + y) * scale]);
    if (fill) {
      ctx.fillStyle = fill; ctx.beginPath();
      points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.closePath(); ctx.fill();
    }
    if (outline) pencilLine(ctx, [...points, points[0]], outline, width, object.id);
  }
}

function cellOutline(ctx, x, y, color, dashed = false) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.setLineDash(dashed ? [4, 3] : []); ctx.strokeRect(x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2); ctx.restore();
}

// A trigger is a dashed square with a bolt in it, drawn by hand on top of the paper. `lit` fills the bolt.
const marks = new Map();
function drawMark(p, lit = 0) {
  const mix = (a, b, t) => a + (b - a) * t;
  for (const [a, b] of [[[.1, .1], [.9, .1]], [[.9, .1], [.9, .9]], [[.9, .9], [.1, .9]], [[.1, .9], [.1, .1]]]) for (let i = 0; i < 4; i++) {
    const u = i / 4 + .03, at = t => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
    p.line([at(u), at(u + .15)], { w: .038, tone: .8, wob: .008, taper: .15 });
  }
  const bolt = [[.56, .18], [.3, .55], [.49, .54], [.41, .84], [.71, .42], [.52, .43], [.56, .18]];
  if (lit) p.shade(bolt, .45 * lit);
  p.line(bolt, { w: .045, tone: .9, smooth: false, taper: .1, wob: .008 });
}
function triggerIcon(ctx, x, y, active) {
  ctx.save(); ctx.translate(x * CELL, y * CELL);
  ctx.fillStyle = `#bc554b${active ? '30' : '19'}`; ctx.fillRect(2, 2, CELL - 4, CELL - 4);
  const { a } = ctx.getTransform(), cell = a * CELL;
  const picture = remember(marks, 20, cell, () => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = Math.ceil(2 * cell);
    drawMark(new Pencil(canvas.getContext('2d'), { cell, x: cell / 2, y: cell / 2, color: RED }).start(5)); return canvas;
  });
  ctx.drawImage(picture, -CELL / 2, -CELL / 2, 2 * CELL, 2 * CELL);
  ctx.restore();
}

// A slide goes straight there, and a lift goes over in a curve.
function movementArrow(ctx, from, to, lift) {
  if (from.x === to.x && from.y === to.y) return;
  const x = (from.x + .5) * CELL, y = (from.y + .5) * CELL, tx = (to.x + .5) * CELL, ty = (to.y + .5) * CELL;
  const far = Math.hypot(tx - x, ty - y), high = lift ? Math.min(3 * CELL, .45 * far + .6 * CELL) : 0, side = tx < x ? -1 : 1, bx = (x + tx) / 2 + (ty - y) / far * high * side, by = (y + ty) / 2 - (tx - x) / far * high * side;
  const angle = lift ? Math.atan2(ty - by, tx - bx) : Math.atan2(ty - y, tx - x);
  ctx.save(); ctx.strokeStyle = `${RED}9a`; ctx.lineWidth = 1.4; ctx.setLineDash([4, 5]); ctx.beginPath(); ctx.moveTo(x, y); if (lift) ctx.quadraticCurveTo(bx, by, tx, ty); else ctx.lineTo(tx, ty); ctx.stroke(); ctx.setLineDash([]);
  pencilLine(ctx, [[tx - 9 * Math.cos(angle - .45), ty - 9 * Math.sin(angle - .45)], [tx, ty], [tx - 9 * Math.cos(angle + .45), ty - 9 * Math.sin(angle + .45)]], RED, 1.8, 5); ctx.restore();
}

export const remember = (cache, limit, key, make) => {
  let value = cache.get(key);
  if (value) cache.delete(key);
  else { value = make(); if (cache.size >= limit) cache.delete(cache.keys().next().value); }
  cache.set(key, value); return value;
};

// Tiles that share a motion move as one drawing.
export function convoys(list, moodOf) {
  const groups = new Map();
  for (const o of list) {
    const home = o.home ?? { x: Math.floor(o.x), y: Math.floor(o.y) }, off = { x: o.x - home.x, y: o.y - home.y };
    const key = `${Math.round(off.x * 1000)},${Math.round(off.y * 1000)},${moodOf(o).wake > 0}`;
    if (!groups.has(key)) groups.set(key, { off, first: o, cells: [] });
    groups.get(key).cells.push({ ...home, id: o.id });
  }
  return groups.values();
}

// Traces one outline around an item's cells, so a selected group reads as one shape and separate items keep their own boxes.
function itemOutline(ctx, cells, color, inset = 2) {
  const unique = new Map(cells.map(cell => [`${cell.x},${cell.y}`, cell])), has = (x, y) => unique.has(`${x},${y}`), half = CELL / 2;
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.lineCap = 'square'; ctx.beginPath();
  for (const { x, y } of unique.values()) for (const [nx, ny] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    if (has(x + nx, y + ny)) continue;
    // Each edge stops short at an outer corner, reaches past an inner corner and runs straight into a neighbor's edge.
    const reach = side => {
      const ax = x - side * ny, ay = y + side * nx;
      return !has(ax, ay) ? half - inset : has(ax + nx, ay + ny) ? half + inset : half;
    };
    const cx = (x + .5) * CELL + nx * (half - inset), cy = (y + .5) * CELL + ny * (half - inset);
    ctx.moveTo(cx + ny * reach(-1), cy - nx * reach(-1));
    ctx.lineTo(cx - ny * reach(1), cy + nx * reach(1));
  }
  ctx.stroke(); ctx.restore();
}

const SELECTED = { wash: '#dfeef8da', fill: '#8db9d6', ink: BLUE }, IN_THE_WAY = { wash: '#f8e0dbf0', fill: '#e2a199', ink: RED };
const ACTIVE_TRIGGER = { wash: '#f4d6cedb', fill: '#e2a199', ink: RED };
// Highlighted shapes draw above everything else in their cells so they read through any stack.
function drawSelection(ctx, level, tiles, triggerCells, { wash, fill, ink } = SELECTED) {
  if (!tiles.length && !triggerCells.length) return;
  const cells = new Map(), items = new Map();
  for (const cell of [...tiles, ...triggerCells]) {
    cells.set(`${cell.x},${cell.y}`, cell);
    const key = cell.trigger ? triggerItemKey(cell.trigger) : objectKey(cell.group);
    items.set(key, [...items.get(key) ?? [], cell]);
  }
  ctx.save();
  ctx.fillStyle = wash;
  for (const { x, y } of cells.values()) ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
  drawPaperTiles(ctx, themeOf(level), level, tiles);
  // Paper keeps its own colors, so the highlight goes over it.
  ctx.fillStyle = `${fill}8c`; for (const { x, y } of tiles) ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
  for (const { x, y } of triggerCells) triggerIcon(ctx, x, y, true);
  for (const itemCells of items.values()) itemOutline(ctx, itemCells, ink);
  ctx.restore();
}

// An icon for a tool, in the colors of a `level`. `time` animates it, and `color` is a block's.
export function drawBrushIcon(canvas, type, time, { level, color } = {}) {
  if (type !== 'trigger') { drawPaperIcon(canvas, type, themeOf(level), time, color); return; }
  const size = canvas.width, zoom = .9, ctx = canvas.getContext('2d'), now = time ?? 0;
  ctx.clearRect(0, 0, size, size);
  const p = new Pencil(ctx, { cell: size * zoom, x: size * (.5 - zoom / 2), y: size * (.5 - zoom / 2), frame: Math.floor(now * 6) % 4, color: RED, bold: 1.45 / zoom });
  drawMark(p.start(5), time === undefined ? 0 : .5 + .5 * Math.sin(now * 6));
}

export function drawReaction(ctx, { cause, x, y, writing, inkTime, index }, width, height, occupied, { ink, paper }) {
  const scale = cause ? 1.6 : 1.45;
  const wordWidth = writing.width * scale;
  const anchor = x * CELL;
  const sides = [anchor + 17, anchor - wordWidth - 17];
  if (anchor + wordWidth + 32 >= width) sides.reverse();
  const candidates = [0, -48, 48, -96, 96].flatMap(offset => sides.map(beside => {
    const left = Math.max(14, Math.min(width - wordWidth - 14, beside));
    const baseline = Math.max(42, Math.min(height - 19, y * CELL - 19 + offset));
    const box = { x: left - 4, y: baseline - 40, w: wordWidth + 8, h: 54 };
    return { left, baseline, box };
  }));
  const { left, baseline, box } = candidates.find(option => !occupied.some(other => overlaps(other, option.box))) ?? candidates[0];
  occupied.push(box);
  ctx.save();
  ctx.translate(left, baseline);
  ctx.rotate(index % 2 ? .06 : -.09);
  ctx.scale(scale, scale);
  drawHandwriting(ctx, writing, inkTime, ink, paper);
  ctx.restore();
}

const ENDING_WORDS = {
  'watch-replay': layoutHandwriting('Replay'),
  'skip-replay': layoutHandwriting('Skip'),
  'retry-level': layoutHandwriting('Try again'),
  'open-map': layoutHandwriting('Carry on'),
  'open-maps': layoutHandwriting('More levels'),
  'next-map': layoutHandwriting('Next level'),
  'open-list': layoutHandwriting('To the list'),
};

// `onward` leaves room for what comes after the level, such as `next-map`.
export function endingLayout(level, displayWidth, { onward } = {}) {
  const width = level.width * CELL, height = level.height * CELL;
  const unit = Math.min(width / 820, height / 154);
  const touchHeight = Math.min(height * .42, 44 * width / Math.max(1, displayWidth));
  const primary = { x: width - 221 * unit, y: 14 * unit, w: 194 * unit, h: Math.max(56 * unit, touchHeight) };
  const secondary = { ...primary, y: primary.y + primary.h + 3 * unit, h: Math.max(47 * unit, touchHeight) };
  const third = { ...secondary, y: secondary.y + secondary.h + 3 * unit };
  const stamp = { x: width * .46 - 121 * unit, y: 17 * unit, w: 242 * unit, h: 74 * unit };
  return {
    width, height, unit, stamp,
    staple: { x: 17 * unit, y: 17 * unit, w: 66 * unit, h: 32 * unit },
    actions: { 'watch-replay': primary, 'skip-replay': primary, 'retry-level': secondary, ...(onward && { [onward]: third }) },
  };
}

function firstTryStars(ctx, ink, progress) {
  for (const x of [-91, 91]) {
    const star = Array.from({ length: 11 }, (_, i) => {
      const angle = i * Math.PI / 5 - Math.PI / 2;
      const radius = i % 2 ? 3.5 : 8;
      return [x + Math.cos(angle) * radius, -13 + Math.sin(angle) * radius];
    });
    pencilLine(ctx, star, ink, 1.85, x + 100);
  }
  const burst = Math.min(1, (progress - .42) / .43);
  if (burst < 1) {
    ctx.save();
    ctx.globalAlpha *= 1 - burst;
    for (const side of [-1, 1]) for (const y of [-20, 1, 22]) {
      const x = side * (126 + 13 * burst);
      pencilLine(ctx, [[x, y], [x + side * 10, y * 1.3]], ink, 2.4, y + 26);
    }
    ctx.restore();
  }
}

// Once the stamp has left its mark, the mark is one picture.
let stampMark;
export function stampPage(ctx, box, unit, progress, tries) {
  const { a, e, f } = ctx.getTransform(), key = [a, box.x, box.y, unit, tries].join();
  if (progress < 1 || !Number.isInteger(e) || !Number.isInteger(f)) { stampMark = null; drawStamp(ctx, box, unit, progress, tries); return; }
  const [left, top, right, bottom] = [box.x - box.w * .1, box.y - box.h * .5, box.x + box.w * 1.1, box.y + box.h * 1.5].map(value => Math.round(value * a));
  if (stampMark?.key !== key) {
    const canvas = document.createElement('canvas'), ink = canvas.getContext('2d'); canvas.width = right - left; canvas.height = bottom - top;
    ink.setTransform(a, 0, 0, a, -left, -top); drawStamp(ink, box, unit, progress, tries); stampMark = { key, canvas };
  }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(stampMark.canvas, e + left, f + top); ctx.restore();
}
function drawStamp(ctx, box, unit, progress, tries) {
  const firstTry = tries === 1, ink = firstTry ? '#98651e' : '#a6453e';
  ctx.save();
  ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
  ctx.scale(unit, unit);
  ctx.rotate(-.105);
  if (progress >= .42) {
    const impact = Math.max(0, 1 - (progress - .42) / .22);
    ctx.save();
    ctx.scale(1 + .06 * impact, 1 - .1 * impact);
    ctx.globalAlpha = .89;
    pencilLine(ctx, [[-120,-30],[-42,-31],[49,-30],[120,-31],[119,29],[30,30],[-63,29],[-120,30],[-120,-30]], ink, 3.7, 21);
    pencilLine(ctx, [[-114,-25],[114,-25],[113,24],[-113,24],[-114,-25]], `${ink}83`, 1.15, 87);
    ctx.font = 'bold 25px ui-monospace, monospace';
    ctx.textAlign = 'center'; ctx.fillStyle = ink; ctx.fillText(firstTry ? 'FIRST TRY!' : 'PAGE COMPLETE', 0, tries ? -4 : 7);
    if (tries) pencilLine(ctx, [[-105,2],[105,2]], `${ink}8a`, 1.15, 24);
    ctx.font = 'bold 15px ui-monospace, monospace';
    if (tries) ctx.fillText(firstTry ? 'PAGE COMPLETE' : `${tries} TRIES`, 0, 19);
    if (firstTry) firstTryStars(ctx, ink, progress);
    const wear = random(624);
    ctx.fillStyle = '#f7f0db70';
    for (let i = 0; i < 150; i++) ctx.fillRect(wear() * 241 - 120, wear() * 62 - 31, .5 + wear() * 3, .7);
    ctx.fillStyle = `${ink}58`;
    for (let i = 0; i < 8; i++) {
      const x = i % 2 ? -122 - wear() * 11 : 122 + wear() * 13;
      ctx.fillRect(x, wear() * 56 - 28, 1 + wear() * 2, 1 + wear() * 1.6);
    }
    ctx.restore();
  }
  if (progress < .93) {
    const lift = Math.max(0, (progress - .5) / .43);
    const distance = 1 - Math.min(1, progress / .42) ** 2 + lift ** 2;
    ctx.fillStyle = `rgba(53,34,34,${.22 * (1 - lift)})`;
    ctx.beginPath(); ctx.ellipse(5 + distance * 26, 7 + distance * 21, 126, 31 + distance * 12, 0, 0, 2 * Math.PI); ctx.fill();
    ctx.translate(-24 * distance, -49 * distance);
    ctx.scale(1 + .22 * distance, 1 + .22 * distance);
    ctx.globalAlpha = Math.min(1, .3 + 5 * progress) * (1 - lift ** 2);
    ctx.fillStyle = '#563b39'; ctx.beginPath(); ctx.roundRect(-125, -18, 250, 53, 5); ctx.fill();
    ctx.fillStyle = '#a47b60'; ctx.beginPath(); ctx.roundRect(-124, -24, 248, 49, 5); ctx.fill();
    pencilLine(ctx, [[-119,18],[-39,17],[23,19],[113,17]], '#c39973', 1.8, 44);
    ctx.fillStyle = '#503d38'; ctx.beginPath(); ctx.ellipse(0, -.5, 30, 17, 0, 0, 2 * Math.PI); ctx.fill();
    ctx.fillStyle = '#765949'; ctx.beginPath(); ctx.ellipse(-3, -5, 26, 14, 0, 0, 2 * Math.PI); ctx.fill();
  }
  ctx.restore();
}

export function staplePages(ctx, box, unit, progress) {
  if (progress === 0) return;
  ctx.save();
  ctx.translate(box.x + box.w * .4, box.y + box.h / 2);
  ctx.rotate(-.44);
  ctx.scale(unit, unit);
  if (progress >= .51) {
    pencilLine(ctx, [[-14,2],[-12,0],[11,0],[14,2]], '#565557', 4.8, 672);
    pencilLine(ctx, [[-12,-.5],[0,-1.3],[12,-.8]], '#e3e5dd', 2, 672);
  }
  if (progress < 1) {
    const leave = Math.max(0, (progress - .55) / .45);
    const distance = (1 - Math.min(1, progress / .5)) ** 2 + leave ** 2;
    ctx.translate(-58 * distance, -29 * distance);
    ctx.rotate(-.12 * distance);
    ctx.globalAlpha = Math.min(1, progress * 9) * (1 - leave ** 2);
    ctx.fillStyle = '#363840'; ctx.beginPath(); ctx.roundRect(-38, -5, 79, 14, [4, 8, 4, 4]); ctx.fill();
    ctx.translate(0, -9 * distance);
    ctx.fillStyle = '#43515b'; ctx.beginPath(); ctx.roundRect(-37, -17, 76, 15, [4, 9, 5, 3]); ctx.fill();
    pencilLine(ctx, [[-29,-14],[4,-15],[28,-14]], '#829197', 1.6, 86);
  }
  ctx.restore();
}

export function drawEndingAction(ctx, id, box, unit, progress, circle, { ink, paper }) {
  const writing = ENDING_WORDS[id], primary = id === 'watch-replay';
  const skip = id === 'skip-replay';
  const scale = (skip ? 1.44 : 2.05) * unit;
  ctx.save();
  ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
  ctx.rotate(primary ? -.073 : -.043);
  ctx.save();
  ctx.translate(-writing.width * scale / 2, 8 * unit);
  ctx.scale(scale, scale);
  drawHandwriting(ctx, writing, progress * writing.duration, ink, paper);
  ctx.restore();
  if (primary && progress === 1) {
    const x = writing.width * scale / 2 + 13 * unit;
    pencilLine(ctx, [[x,2*unit],[x+9*unit,2*unit],[x+13*unit,-3*unit],[x+11*unit,-10*unit],[x,-11*unit],[x+5*unit,-6*unit]], ink, 2 * unit, 55);
  } else if (progress === 1) {
    pencilLine(ctx, [[-writing.width * scale * .47,17*unit],[0,16*unit],[writing.width * scale * .51,17*unit]], ink, 1.1 * unit, 85);
  }
  if (circle > 0) {
    const rx = writing.width * scale / 2 + (primary ? 25 : 16) * unit;
    const ry = (primary ? 24 : 19) * unit;
    const points = Array.from({ length: 43 }, (_, i) => {
      const t = i / 42 * circle, angle = -.77 + t * 6.65;
      const ripple = 1 + .04 * Math.sin(angle * 4);
      return [Math.cos(angle) * rx * ripple + (primary ? 8 : 0) * unit, Math.sin(angle) * ry * ripple - 3 * unit];
    });
    pencilLine(ctx, points, ink, 2.1 * unit, 99);
  }
  ctx.restore();
}

// A page that is played or replayed, or a page in the editor.
export function drawPage(ctx, level, options = {}) {
  const theme = themeOf(level);
  if (options.mode === 'play') { drawPaperPage(ctx, level, theme, options); return; }
  const { hidden = new Set(), selected = new Set(), activeLayer, layerView, trigger, triggerTool, showPath,
    drag, draggingTargets, hover, connectionOutline, brushPreview, marquee, inTheWay = [], suggested = [],
    view = { x: 0, y: 0, width: level.width, height: level.height } } = options;
  const light = layerView === 'light', w = level.width * CELL, h = level.height * CELL, scale = ctx.canvas.width / (view.width * CELL);
  ctx.setTransform(scale, 0, 0, scale, -view.x * CELL * scale, -view.y * CELL * scale); ctx.save();
  const left = view.x * CELL, top = view.y * CELL, right = left + view.width * CELL, bottom = top + view.height * CELL;
  ctx.fillStyle = '#ded8cc'; ctx.fillRect(left, top, right - left, bottom - top);
  const paper = openPaperEditor(ctx, level, theme);
  ctx.strokeStyle = theme.dark ? '#ffffff2e' : '#5c677326'; ctx.lineWidth = .65; ctx.beginPath();
  for (let x = left + CELL; x < right; x += CELL) { ctx.moveTo(x, top); ctx.lineTo(x, bottom); }
  for (let y = top + CELL; y < bottom; y += CELL) { ctx.moveTo(left, y); ctx.lineTo(right, y); }
  ctx.stroke();
  ctx.strokeStyle = '#8b7b69'; ctx.lineWidth = 1.3; ctx.strokeRect(0, 0, w, h);
  if (light) { ctx.fillStyle = '#fffdf34d'; ctx.fillRect(0, 0, w, h); }
  const offsetTile = (tile, position, offset) => ({ ...tile, x: position.x + (offset?.x ?? 0), y: position.y + (offset?.y ?? 0) });
  const authored = tile => offsetTile(tile, tile, !draggingTargets && selected.has(objectKey(tile.group)) ? drag : null);
  const drawObjects = list => drawPaperTiles(ctx, theme, level, list);
  // What is lifted off the page is in front of every layer.
  const lifted = [];
  for (const layer of level.layers) if (!hidden.has(layer.id)) {
    const tiles = layer.objects.map(authored);
    lifted.push(...tiles.filter(o => o.up));
    ctx.save();
    if (light) ctx.globalAlpha = layer.id === activeLayer ? .60 : .27;
    drawObjects(tiles.filter(o => !o.up));
    ctx.restore();
    for (const t of layer.triggers) {
      const chosen = selected.has(triggerItemKey(t));
      const offset = !draggingTargets && chosen ? drag : null;
      for (const c of t.cells) triggerIcon(ctx, c.x + (offset?.x ?? 0), c.y + (offset?.y ?? 0), chosen || trigger?.id === t.id);
    }
  }
  if (lifted.length) drawObjects(lifted);
  ctx.save(); drawPaperHeading(paper, headingOf(ctx, level, w, h)); ctx.restore();
  const selectedTiles = [], selectedTriggerCells = [], visible = new Map();
  for (const [index, layer] of level.layers.entries()) if (!hidden.has(layer.id)) {
    for (const o of layer.objects) {
      visible.set(o.id, o);
      const pos = authored(o), chosen = selected.has(objectKey(o.group));
      if (light && isSpike(o.type)) drawSpike(ctx, { ...o, ...pos }, null, sheetTint(index), CELL, layer.id === activeLayer ? 2.1 : 1.4);
      if (light && layer.id === activeLayer && !chosen && o.type === TYPES.BLOCK) cellOutline(ctx, pos.x, pos.y, `${sheetTint(index)}80`);
      if (chosen) selectedTiles.push(triggerTool && trigger && isMovable(o.type)
        ? offsetTile(o, destination(trigger, o), draggingTargets ? drag : null) : pos);
    }
    for (const t of layer.triggers) {
      if ((triggerTool && t === trigger) || !selected.has(triggerItemKey(t))) continue;
      const offset = draggingTargets ? null : drag;
      for (const c of t.cells) selectedTriggerCells.push({ x: c.x + (offset?.x ?? 0), y: c.y + (offset?.y ?? 0), trigger: t });
    }
  }
  if (trigger && showPath) {
    const targets = new Map(trigger.targets.map(target => [target.id, target]));
    const moves = [];
    for (const tile of visible.values()) {
      const offset = draggingTargets && isMovable(tile.type) && selected.has(objectKey(tile.group)) ? drag : null;
      const target = targets.get(tile.id);
      if (!target && !offset) continue;
      const to = offsetTile(tile, target ?? tile, offset);
      if (tile.x !== to.x || tile.y !== to.y) moves.push({ from: tile, to, lift: !!target?.lift });
    }
    ctx.save(); ctx.globalAlpha = .31;
    drawObjects(moves.map(move => move.to));
    ctx.restore();
    for (const { from, to, lift } of moves) movementArrow(ctx, from, to, lift);
  }
  if (light) registrationMarks(ctx, w, h, level.layers.length - hidden.size);
  drawSelection(ctx, level, selectedTiles, selectedTriggerCells);
  drawSelection(ctx, level, inTheWay.filter(item => !item.trigger), inTheWay.filter(item => item.trigger), IN_THE_WAY);
  drawSelection(ctx, level, suggested.filter(item => !item.trigger), suggested.filter(item => item.trigger), ACTIVE_TRIGGER);
  if (triggerTool && trigger) drawSelection(ctx, level, [], trigger.cells.map(cell => ({ ...cell, trigger })), ACTIVE_TRIGGER);
  if (marquee) {
    const { left, top, right, bottom } = marquee;
    const x = left * CELL, y = top * CELL, width = (right - left + 1) * CELL, height = (bottom - top + 1) * CELL;
    ctx.save();
    ctx.fillStyle = '#386e9d2b'; ctx.fillRect(x, y, width, height);
    ctx.lineWidth = 2; ctx.strokeStyle = BLUE; ctx.setLineDash([5, 3]); ctx.strokeRect(x, y, width, height);
    ctx.restore();
  } else if (brushPreview) {
    const { x, y, type, color } = brushPreview;
    ctx.save(); ctx.globalAlpha = .4;
    if (type === 'trigger') triggerIcon(ctx, x, y, true);
    else drawObjects([{ id: 1, type, x, y, color }]);
    ctx.restore();
  } else if (connectionOutline) {
    const { groups, position } = connectionOutline;
    const outlines = new Map();
    for (const tile of visible.values()) {
      if (!groups.has(tile.group) || !isMovable(tile.type)) continue;
      if (!outlines.has(tile.group)) outlines.set(tile.group, []);
      outlines.get(tile.group).push(position(tile));
    }
    for (const cells of outlines.values()) itemOutline(ctx, cells, `${RED}a0`, -1);
  } else if (hover && !drag && !triggerTool) cellOutline(ctx, hover.x, hover.y, '#315a82a0');
  ctx.restore();
}
