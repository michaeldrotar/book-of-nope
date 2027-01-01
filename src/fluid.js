// A little ink as a liquid. It is made of beads that keep a distance from each other and hold together, which is enough for it to splash, run
// down a slope, be squeezed out of a gap and settle in a puddle.
const SPACING = .084, NEAR = .165, FULL = 1.5, STIFF = 260, FIRM = 230, THICK = 12;

// Fills the shape of the blob, standing at `x` on `foot`, with beads that all move the same way.
export function pour({ x, foot, w, h, vx, vy }) {
  const beads = [], row = SPACING * .87;
  for (let j = 0, y = row / 2; y < h; j++, y += row) {
    // A plain round top on a flat foot.
    const half = w / 2 * Math.sqrt(Math.max(0, 1 - Math.max(0, (y - h * .42) / (h * .6)) ** 2));
    for (let i = -6; i <= 6; i++) { const at = (i + (j % 2) / 2) * SPACING; if (Math.abs(at) < half - .02) beads.push({ x: x + at, y: foot - y, vx, vy }); }
  }
  return beads;
}
// Moves the beads on by `time` seconds, pulled down by `pull`. What they run into is up to the caller.
export function flow(beads, time, pull) {
  const count = beads.length, pairs = [];
  for (const bead of beads) { bead.px = bead.x; bead.py = bead.y; bead.full = bead.close = 0; bead.vy += pull * time; }
  for (let i = 0; i < count; i++) for (let j = i + 1, a = beads[i]; j < count; j++) {
    const b = beads[j], dx = b.x - a.x;
    if (dx >= NEAR || dx <= -NEAR) continue;
    const dy = b.y - a.y, far = dx * dx + dy * dy;
    if (far >= NEAR * NEAR) continue;
    const d = Math.sqrt(far) || 1e-4, q = 1 - d / NEAR, nx = dx / d, ny = dy / d;
    // Beads that are close to each other come to move alike.
    const slows = Math.min(.5, THICK * time * q), sx = (b.vx - a.vx) * slows, sy = (b.vy - a.vy) * slows;
    a.vx += sx; a.vy += sy; b.vx -= sx; b.vy -= sy;
    a.full += q * q; b.full += q * q; a.close += q * q * q; b.close += q * q * q; pairs.push(a, b, q, nx, ny);
  }
  for (const bead of beads) { bead.x += bead.vx * time; bead.y += bead.vy * time; }
  // Where it is packed too tightly they push apart, and where it is loose they pull together.
  for (let i = 0; i < pairs.length; i += 5) {
    const a = pairs[i], b = pairs[i + 1], q = pairs[i + 2], much = time * time / 2 * (STIFF * (a.full + b.full - 2 * FULL) * q + FIRM * (a.close + b.close) * q * q), dx = pairs[i + 3] * much, dy = pairs[i + 4] * much;
    a.x -= dx; a.y -= dy; b.x += dx; b.y += dy;
  }
  for (const bead of beads) { bead.vx = (bead.x - bead.px) / time; bead.vy = (bead.y - bead.py) / time; }
}
