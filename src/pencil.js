// A graphite pencil for canvas. Every mark is a ribbon of varying pressure filled with paper tooth,
// so light strokes skip over the grain and heavy ones fill it in.
import { hash } from './hash.js';

const TOOTH = 256, TONES = 12;

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const noise = (seed, x) => {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return lerp(hash(seed + i * 7919), hash(seed + (i + 1) * 7919), u) * 2 - 1;
};

// Paper height ranked to an even spread, so a tone of .4 covers 40% of the page.
const tooth = (() => {
  const raw = new Float32Array(TOOTH * TOOTH), at = (x, y) => hash(((y + TOOTH) % TOOTH) * TOOTH + (x + TOOTH) % TOOTH + 11);
  for (let y = 0; y < TOOTH; y++) for (let x = 0; x < TOOTH; x++) {
    raw[y * TOOTH + x] = at(x, y) + .8 * (at(x + 1, y) + at(x, y + 1)) + .5 * (at(x + 1, y + 1) + at(x - 1, y) + at(x, y - 1));
  }
  const order = Array.from(raw.keys()).sort((a, b) => raw[a] - raw[b]), out = new Float32Array(raw.length);
  order.forEach((index, rank) => { out[index] = rank / raw.length; });
  return out;
})();

const patterns = new Map(), probe = document.createElement('canvas').getContext('2d');
function lead(color, tone) {
  const level = Math.round(clamp(tone) * TONES), key = color + level;
  if (patterns.has(key)) return patterns.get(key);
  const tile = document.createElement('canvas'); tile.width = tile.height = TOOTH;
  const ctx = tile.getContext('2d'), image = ctx.createImageData(TOOTH, TOOTH), { data } = image, t = level / TONES;
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  for (let i = 0; i < tooth.length; i++) {
    const cover = clamp((t * 1.3 - tooth[i]) / .6 + .3);
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = 255 * cover * (.42 + .56 * t);
  }
  ctx.putImageData(image, 0, 0);
  const pattern = probe.createPattern(tile, 'repeat'); patterns.set(key, pattern); return pattern;
}

export class Pencil {
  // `boil` is how far lines wander between redraws, in cells. `frame` picks the redraw.
  constructor(ctx, { cell, x = 0, y = 0, frame = 0, boil = .012, color, bold = 1 }) {
    Object.assign(this, { ctx, cell, frame, boil, color, bold, x, y, seed: 1, k: 0 });
  }
  start(seed) { this.seed = Math.round(seed * 1013) + 17; this.k = 0; return this; }
  at([x, y]) { return [this.cell * x + this.x, this.cell * y + this.y]; }
  path(pts) {
    this.ctx.beginPath(); pts.forEach((p, i) => { const [x, y] = this.at(p); i ? this.ctx.lineTo(x, y) : this.ctx.moveTo(x, y); }); this.ctx.closePath();
  }
  shade(pts, tone) { this.path(pts); this.ctx.fillStyle = lead(this.color, tone); this.ctx.fill(); }

  // One pencil stroke through the points.
  line(pts, { w = .05, tone = .75, wob = .014, taper = .6, smooth = true } = {}) {
    const seed = this.seed + ++this.k * 131, live = seed + this.frame * 7001 + 3, shake = this.boil, p = pts;
    const mid = [], step = .06;
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
      const n = Math.max(1, Math.min(60, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / step)));
      for (let j = 0; j < n; j++) {
        const t = j / n;
        mid.push(smooth && p.length > 2 ? [0, 1].map(k => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)) : [lerp(b[0], c[0], t), lerp(b[1], c[1], t)]);
      }
    }
    mid.push(p.at(-1));
    let run = 0;
    const dev = mid.map(([x, y], i) => {
      if (i) run += Math.hypot(x - mid[i - 1][0], y - mid[i - 1][1]);
      const q = run * 3.1;
      return this.at([x + noise(seed, q) * wob + noise(live, q) * shake, y + noise(seed + 53, q) * wob + noise(live + 53, q) * shake]);
    });
    const total = run || 1, left = [], right = []; run = 0;
    dev.forEach(([x, y], i) => {
      const a = dev[Math.max(0, i - 1)], b = dev[Math.min(dev.length - 1, i + 1)];
      if (i) run += Math.hypot(mid[i][0] - mid[i - 1][0], mid[i][1] - mid[i - 1][1]);
      const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, end = Math.min(run, total - run) / Math.min(.3, total / 2);
      const press = (1 - taper * (1 - clamp(end))) * (.86 + .3 * noise(seed + 97, run * 4)), half = Math.max(.35, w * this.bold * this.cell * press / 2);
      left.push([x - dy / d * half, y + dx / d * half]); right.push([x + dy / d * half, y - dx / d * half]);
    });
    const { ctx } = this; ctx.fillStyle = lead(this.color, tone);
    ctx.beginPath(); ctx.moveTo(...left[0]);
    for (const point of left.slice(1)) ctx.lineTo(...point);
    for (const point of right.reverse()) ctx.lineTo(...point);
    ctx.fill();
  }
}
