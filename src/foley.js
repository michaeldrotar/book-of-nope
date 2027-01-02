// Makes the sounds of paper and ink in code, one sample at a time. They only have to be worked out once, so they cost a phone no more than
// recordings would.
export const RATE = 32000;
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const fromDecibels = v => 10 ** (v / 20);

function random(seed) {
  let a = seed * 2654435761 >>> 0;
  return () => { a = a + 0x6d2b79f5 >>> 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// A filter whose pitch can move while it runs. Gives back the low, middle and high part.
function filter(q) {
  let a = 0, b = 0, a1 = 0, a2 = 0, a3 = 0;
  const k = 1 / q, out = { low: 0, band: 0, high: 0 };
  return {
    tune(hertz) { const g = Math.tan(Math.PI * Math.min(hertz, RATE * .45) / RATE); a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; },
    run(v) { const c = v - b, d = a1 * a + a2 * c, e = b + a2 * a + a3 * c; a = 2 * d - a; b = 2 * e - b; out.low = e; out.band = k * d; out.high = v - k * d - e; return out; },
  };
}
// How loud something is from 0 to 1 over its time. `fade` hits and dies away, and `swell` grows and goes.
const SHAPES = {
  fade: (t, time, attack) => (t < attack ? t / attack : Math.exp(-5 * (t - attack) / (time - attack))) * Math.min(1, (time - t) / (.15 * time)),
  swell: (t, time) => Math.sin(Math.PI * Math.min(1, t / time) ** .8) ** 1.5,
};

// Times are in seconds and pitches in hertz. `at` is when something starts and `level` how loud it is.
function tools(data, r) {
  const each = (at, time, step) => { const first = Math.round(at * RATE), count = Math.min(data.length - first, Math.round(time * RATE)); for (let i = Math.max(0, -first); i < count; i++) data[first + i] += step(i / RATE, i); };
  const between = (from, to, t) => from * (to / from) ** clamp(t, 0, 1), some = (from, to) => between(from, to, r());

  // Air, or paper rubbing on paper. `lumpy` breaks it up as liquid does.
  function air({ at = 0, time, attack = .004, level, from, to = from, q = .7, part = 'band', shape = 'fade', lumpy = 0 }) {
    const form = filter(q), gain = level * (part === 'band' ? 2.2 : 2.6); let lump = 1, goal = 1;
    // Without this one, every seed would give another grain.
    r();
    each(at, time, (t, i) => {
      if (i % 16 === 0) form.tune(between(from, to, t / time));
      let loud = gain * SHAPES[shape](t, time, attack);
      if (lumpy) { if (i % 190 === 0) goal = 2.1 * r() ** 2; lump += (goal - lump) * .012; loud *= 1 - lumpy + lumpy * lump; }
      return loud * form.run(r() * 2 - 1)[part];
    });
  }
  // One crisp little crack, as of a fiber or a crease.
  function crack(at, level, pitch, ring = .0011) {
    const turn = r() * TAU;
    each(at, ring * 6, (t, i) => level * Math.min(1, (i + 1) / 4) * Math.exp(-t / ring) * (.5 * Math.sin(TAU * pitch * t + turn) + .5 * (r() * 2 - 1)));
  }
  // Creasing and crumpling: many small cracks and a few big ones. `rate` is how many there are in a second, from start to end.
  function crinkle({ at = 0, time, rate, until = rate, level, low = 1300, high = 5200 }) {
    for (let t = 0; t < time;) {
      const loud = level * SHAPES.fade(t, time, .004) * Math.min(1, .16 / (.06 + r()) ** .9);
      crack(at + t, loud, some(low, high), some(.0005, .0018));
      t += -Math.log(1 - r() * .98) / between(rate, until, t / time);
    }
  }
  // Tearing: fibers let go one after another, `rate` a second, faster towards the end.
  function rip({ at = 0, time, rate = 110, until = rate, level, from = 1800, to = from }) {
    const form = filter(.8), deep = filter(.9); let wait = 0, snap = 0, size = 1; deep.tune(620);
    each(at, time, (t, i) => {
      if (i % 16 === 0) form.tune(between(from, to, t / time));
      if (--wait <= 0) { wait = RATE / between(rate, until, t / time) * (.5 + r()); size = .35 + .65 * r(); snap = 1; }
      snap *= .9905;
      const loud = level * Math.min(1, t / .008, (time - t) / .018) * (.6 + .4 * t / time), grain = (r() * 2 - 1) * (.1 + size * snap);
      return loud * (2.2 * form.run(grain).band + 1.1 * deep.run(grain).band);
    });
  }
  // Something flat or soft that is hit: a low note that drops.
  function thump({ at = 0, from, to = from * .6, time, level, attack = .0015 }) {
    let phase = 0;
    each(at, time, t => { phase += TAU * between(from, to, t / time * 1.8) / RATE; return level * SHAPES.fade(t, time, attack) * (Math.sin(phase) + .22 * Math.sin(2 * phase)); });
  }
  // A drop of liquid closes over some air, and the note goes up as the bubble shrinks.
  function bubble({ at = 0, from, rise = 1, time, level, attack = .003 }) {
    let phase = 0;
    each(at, time, t => { const part = t / time; phase += TAU * from * (1 + rise * part ** 1.4) / RATE; return level * SHAPES.fade(t, time, attack) ** .75 * Math.sin(phase) * Math.min(1, (1 - part) * 6); });
  }
  // Drops that come down here and there on the page, each smaller than a tap.
  function drips({ at = 0, time, count, level, low = 520, high = 1500 }) {
    for (let i = 0; i < count; i++) {
      const spot = at + time * ((i + r()) / count) ** 1.25, loud = level * some(.35, 1) * (1 - .5 * i / count), pitch = some(low, high);
      bubble({ at: spot, from: pitch, rise: some(.3, 1), time: some(.022, .05), level: loud, attack: .0012 });
      crack(spot, loud * .5, pitch * 2.3, .0012);
    }
  }
  // Liquid that hits something and comes apart.
  function splash({ at = 0, time, level, from = 2400, to = 600, bubbles = 4 }) {
    air({ at, time, attack: .003, level, from, to, q: .6, lumpy: .8 });
    air({ at, time: time * .7, attack: .002, level: level * .6, from: from * .3, to: to * .5, part: 'low', lumpy: .5 });
    for (let i = 0; i < bubbles; i++) bubble({ at: at + time * .55 * r(), from: some(280, 900), rise: some(.4, 1.3), time: some(.025, .06), level: level * some(.25, .5) });
  }
  // A plucked strip of card. Its notes are D and A, which fit all three songs.
  function pluck({ at = 0, from, time, level, parts = [[1, 1, 1], [2.01, .2, .45], [5.4, .07, .12]] }) {
    for (const [multiple, share, long] of parts) { const turn = TAU * from * multiple; each(at, time * long, t => level * share * SHAPES.fade(t, time * long, .002) * Math.sin(turn * t)); }
  }
  // A folded strip that shakes until it is still.
  function twang({ at = 0, from, to = from, time, level, shake = 15, depth = .12, rattle = .3 }) {
    let phase = 0; const soft = filter(.7); soft.tune(1500);
    each(at, time, t => {
      phase += TAU * between(from, to, t / time * 1.6) * (1 + depth * Math.sin(TAU * shake * t) * (1 - t / time)) / RATE;
      const wave = Math.sin(phase) + .35 * Math.sin(2 * phase) + .2 * Math.sin(3 * phase);
      return level * SHAPES.fade(t, time, .004) ** .8 * (wave + rattle * soft.run((r() * 2 - 1) * Math.max(0, Math.sin(phase)) ** 3).low * 4);
    });
  }
  return { air, crack, crinkle, rip, thump, bubble, drips, splash, pluck, twang };
}

// How loud a sound seems at its loudest moment, in decibels. Ears hear high notes better than low ones, so those count for more.
export function loudness(data) {
  const low = 1 - Math.exp(-TAU * 140 / RATE), mid = 1 - Math.exp(-TAU * 1500 / RATE), span = Math.round(RATE * .1), power = new Float32Array(data.length);
  let a = 0, b = 0, c = 0, sum = 0, most = 0;
  for (let i = 0; i < data.length; i++) {
    a += low * (data[i] - a); const d = data[i] - a; b += low * (d - b); const e = d - b; c += mid * (e - c);
    const v = e + .58 * (e - c); power[i] = v * v;
    sum += power[i] - (i >= span ? power[i - span] : 0); most = Math.max(most, sum);
  }
  return 10 * Math.log10(Math.max(1e-12, most / span));
}
export const peak = data => data.reduce((most, v) => Math.max(most, Math.abs(v)), 0);

// A few quick echoes off the desk. Without them it would sound as if it were inside the ears.
const ECHOES = [[.0071, .2], [.0127, .14], [.0193, .1], [.0307, .055]], MOST = .7;
// `compose` gets the tools and plays them. The result is as loud as `level`, in decibels.
export function render(seconds, seed, level, compose) {
  const dry = new Float32Array(Math.ceil((seconds + .04) * RATE));
  compose(tools(dry, random(seed)));
  const wet = dry.slice();
  for (const [late, share] of ECHOES) { const shift = Math.round(late * RATE); let dull = 0; for (let i = shift; i < wet.length; i++) { dull += .45 * (dry[i - shift] - dull); wet[i] += share * dull; } }
  // No rumble, which only makes small speakers struggle.
  const keep = Math.exp(-TAU * 70 / RATE); let last = 0, out = 0;
  for (let i = 0; i < wet.length; i++) { const v = wet[i]; out = keep * (out + v - last); last = v; wet[i] = out; }
  const gain = Math.min(fromDecibels(level - loudness(wet)), MOST / (peak(wet) || 1)), end = Math.round(.006 * RATE);
  for (let i = 0; i < wet.length; i++) wet[i] *= gain * Math.min(1, (wet.length - 1 - i) / end);
  return wet;
}
