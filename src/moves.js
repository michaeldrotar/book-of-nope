// How the blob moves. Every move is a function of its own time in seconds that returns a pose for `drawInk`, so it can be shown at
// any moment and stopped at any moment. Ears only show in `idles`. Otherwise his eyes and shape do all the acting.
const TAU = Math.PI * 2;
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t, part = (t, from, to) => clamp((t - from) / (to - from));
const ease = u => u < .5 ? 2 * u * u : 1 - (2 - 2 * u) ** 2 / 2;
// Follows a line of [time, value] marks, easing from each to the next.
function along(t, marks) {
  if (t <= marks[0][0]) return marks[0][1];
  for (let i = 1; i < marks.length; i++) if (t <= marks[i][0]) return lerp(marks[i - 1][1], marks[i][1], ease(part(t, marks[i - 1][0], marks[i][0])));
  return marks.at(-1)[1];
}
// A wobble that dies away, from the moment `t` passes 0.
const wobble = (t, fade, speed) => t < 0 ? 0 : Math.exp(-t * fade) * Math.cos(t * speed);
const blinks = (t, times) => Math.max(0, ...times.map(at => 1 - Math.abs(t - at) / .08));
// Where a thrown drop is on its way from one spot to another, `high` above the straight line at its top.
const thrown = (t, from, to, a, b, high) => { const u = part(t, from, to); return [lerp(a[0], b[0], u), lerp(a[1], b[1], u) - high * 4 * u * (1 - u)]; };

// The drops that a landing throws out to both sides, `since` it.
export function splash(since, power = 1) {
  if (since <= 0 || since >= .55) return [];
  return Array.from({ length: 8 }, (_, i) => {
    const a = (-162 + i * 20.6) * Math.PI / 180, speed = (120 + 34 * (i * 5 % 3)) * power;
    return [Math.cos(a) * (44 + speed * since * 1.2), Math.sin(a) * speed * since * 2 - 4 + 520 * since * since, 4.8 - i % 3 * .8, i];
  }).filter(([, y, , i]) => y < -2 && Math.abs(i - 3.5) > 1).map(([x, y, r]) => [x, y, r]);
}
// One hop: he crouches for `wait` seconds, is in the air for `air`, then splats and wobbles.
function hop(t, wait, air, high, big = 1) {
  const g = t - wait, flying = g > 0 && g < air, since = g - air, v = flying ? 1 - 2 * g / air : 0, stretch = Math.abs(v) ** 1.4;
  const crouch = t < wait ? ease(part(t, 0, wait * .8)) * (1 - .6 * part(t, wait * .85, wait)) : 0, squash = since > 0 ? wobble(since, 6.5, 20) : 0, down = Math.max(0, squash), up = Math.min(0, squash);
  return {
    y: flying ? -high * (1 - v * v) : 0, since,
    sy: (1 - .34 * crouch * big + .34 * stretch * big) * (1 - .5 * down * big - .22 * up), sx: (1 + .27 * crouch * big - .2 * stretch * big) * (1 + .38 * down * big + .16 * up),
    bulge: crouch * .3 + (v > 0 ? -.42 : .12) * stretch + .4 * down,
  };
}

// ---------- while he waits ----------
const LONG = 5;
export const idles = {
  // Two stubby ears push up out of the ink to listen, then sink back in.
  ears: { time: LONG, pose(t) {
    const left = along(t, [[.5, 0], [.66, 1.2], [.8, 1], [3.3, 1], [3.7, 0]]), right = along(t, [[1.5, 0], [1.66, 1.25], [1.8, 1], [3.45, 1], [3.85, 0]]);
    const x = along(t, [[0, .1], [.45, .1], [.6, -.44], [1.4, -.44], [1.6, .44], [2.7, .44], [2.95, .04], [4.7, .04], [5, .14]]), y = along(t, [[0, .06], [1.4, .02], [1.6, -.26], [2.7, -.26], [2.95, .04], [5, .06]]);
    const twitch = t > 2.1 && t < 2.5 ? Math.sin((t - 2.1) * 31) * 14 * (1 - (t - 2.1) / .4) : 0;
    return { ears: [left, right], sweep: [-10 + twitch * .3, 8 + twitch], look: [x, y], lean: x * 17, sy: 1 + .055 * right + .015 * Math.sin(t * TAU * 2 / 5), sx: 1 - .03 * right, big: 1 + .05 * right, blink: blinks(t, [3.15, 3.95, 4.15]) };
  } },
  // He pops off a drop, watches it bounce and takes it back.
  drop: { time: LONG, pose(t) {
    const off = .75, lands = 1.2, home = 2.3, hops = 2.62, leaves = 3.3, back = 3.62, r = 9.5, side = [44, -34], far = [88, -9], near = [70, -9];
    let drop = null;
    if (t > off - .25 && t < off) drop = [lerp(28, 44, part(t, off - .25, off)), -34];
    else if (t >= off && t < lands) drop = thrown(t, off, lands, side, far, 34);
    else if (t >= lands && t < home) drop = [88, -9 + 2 * Math.max(0, wobble(t - lands, 7, 22))];
    else if (t >= home && t < hops) drop = thrown(t, home, hops, far, near, 16);
    else if (t >= hops && t < leaves) drop = near;
    else if (t >= leaves && t < back) drop = thrown(t, leaves, back, near, [30, -34], 34);
    const since = t - back, gulp = wobble(since, 5, 18), kick = t > off && t < off + .3 ? wobble(t - off, 8, 20) : 0, watching = t < off - .2 || since > .15 ? 0 : 1;
    return {
      look: [lerp(.14, drop ? clamp((drop[0] - 18) / 90, -.1, .45) : .1, watching), lerp(.06, drop ? clamp((drop[1] + 46) / 80, -.3, .42) : .1, watching)],
      lean: along(t, [[off, 0], [lands, 10], [leaves, 16], [back, 2], [4, 0]]), sx: 1 + .1 * gulp + .07 * kick, sy: 1 - .1 * gulp - .06 * kick, big: 1 + .04 * watching,
      blink: Math.max(blinks(t, [1.75, 2.9, 4.5]), since > 0 && since < .16 ? 1 : 0), drops: drop ? [[...drop, r, 1]] : [],
    };
  } },
  // He stretches up tall to look around.
  peek: { time: LONG, pose(t) {
    const up = along(t, [[.4, 0], [.6, -.3], [.95, 1.1], [1.1, 1], [3.3, 1], [3.48, -.2], [3.6, 0]]), tall = Math.max(0, up), down = Math.min(0, up), drop = wobble(t - 3.48, 5, 17);
    const x = along(t, [[0, .14], [1, .1], [1.2, .45], [1.95, .45], [2.15, -.45], [2.95, -.45], [3.15, .05], [5, .14]]);
    return { sy: 1 + .46 * tall + .6 * down - .22 * drop, sx: 1 - .21 * tall - .5 * down + .17 * drop, bulge: -.16 * tall + .2 * Math.max(0, drop), lean: x * 30 * tall + 1.6 * Math.sin(t * 9) * tall,
      look: [x, tall > .5 ? -.04 : .06], big: 1 + .07 * tall, blink: blinks(t, [2.05, 3.56, 4.4]) };
  } },
  // He nods off and wakes with a start.
  doze: { time: LONG, pose(t) {
    const wake = t - 3.55, tired = part(t, .3, 3.2), sleep = wake < 0 ? ease(tired) : 0, nod = t < 3.2 ? .5 * Math.max(0, Math.sin(t * 4.2)) * tired : 0, jolt = wobble(wake, 5, 17);
    return { sy: 1 - .17 * sleep - .05 * nod + .02 * Math.sin(t * 3.6) * sleep + .3 * wobble(wake, 6, 17), sx: 1 + .13 * sleep - .12 * jolt, bulge: .32 * sleep, lean: 9 * sleep + 7 * nod - 3 * jolt,
      look: wake > .1 ? [along(wake, [[.1, .1], [.25, -.42], [.55, -.42], [.7, .42], [1, .42], [1.15, .14]]), 0] : [.14, .06 + .25 * sleep],
      lid: wake > 0 ? 0 : .06 + .5 * sleep + .12 * nod, blink: t > 2.5 && wake < 0 ? 1 : blinks(t, [1.1, 1.9, 4.85]), big: wake > 0 ? 1 + .14 * Math.exp(-wake * 2.5) : 1 };
  } },
  // Two small hops for the fun of it, and a look up at whoever is watching.
  hops: { time: 3.2, pose(t) {
    const u = t - .3, first = u < .75, a = first ? hop(u, .18, .4, 22, .6) : u < 1.5 ? hop(u - .75, .14, .4, 29, .6) : { y: 0, sx: 1, sy: 1, bulge: 0, since: 0 };
    return { ...a, look: [along(t, [[0, .14], [1.8, .12], [1.95, .02], [2.7, .02], [3, .14]]), along(t, [[0, .06], [.3, 0], [2.7, .02], [3, .06]])], low: along(t, [[0, 0], [.3, .22], [2.7, .22], [3, 0]]), lean: along(t, [[1.75, 0], [1.95, -7], [2.6, -7], [2.8, 0]]), drops: splash(a.since, first ? .55 : .7), blink: blinks(t, [2.15]) };
  } },
  // He acts as if nothing is going on, but it builds up inside until it gets out.
  cool: { time: 4.2, pose(t) {
    const out = t - 2.3, shake = out < 0 ? part(t, 1.15, 2.3) ** 1.5 : 0, a = out >= 0 ? hop(out, .1, .44, 42, .75) : { y: 0, sx: 1, sy: 1, bulge: 0, since: 0 }, coy = part(t, 3.15, 3.35) * (1 - part(t, 3.9, 4.15));
    return { ...a, x: Math.sin(t * 58) * 1.9 * shake, sx: a.sx * (1 + .08 * shake), sy: a.sy * (1 - .11 * shake), bulge: a.bulge + .16 * shake, drops: splash(a.since, .8),
      look: [along(t, [[0, .14], [.35, .14], [.5, -.4], [1.05, -.4], [1.2, .02], [2.3, .02], [3.15, .04], [3.3, -.42], [3.85, -.42], [4.1, .14]]), along(t, [[.35, .06], [.5, -.24], [1.05, -.24], [1.2, .04], [2.3, .04], [3.15, .04], [3.3, -.18], [3.85, -.18], [4.1, .06]])],
      lean: along(t, [[.35, 0], [.55, -8], [1.05, -8], [1.2, 0]]) - 7 * coy, low: .2 * shake, big: 1 + .07 * shake + (out > 0 ? .05 * Math.exp(-out * 2) : 0), blink: blinks(t, [.42, 1.12, 3.2]) };
  } },
  // He tosses a drop of himself out of sight, shuffles about under it and takes it on the head.
  toss: { time: 4, pose(t) {
    const off = .62, lands = 2.5, gulp = wobble(t - lands, 4.5, 17), load = along(t, [[.15, 0], [.45, 1], [.6, 0]]), kick = wobble(t - off, 7, 20), waiting = t > off && t < lands;
    const x = along(t, [[.9, 0], [1.15, -13], [1.45, -13], [1.8, 11], [2.05, 11], [2.3, 0]]), steps = waiting ? Math.abs(Math.sin(t * 19)) * part(Math.abs(along(t + .04, [[.9, 0], [1.15, -13], [1.45, -13], [1.8, 11], [2.05, 11], [2.3, 0]]) - x), 0, 1) : 0;
    const drop = t > off - .16 && t < off ? [2, lerp(-70, -92, part(t, off - .16, off))] : waiting ? [2, thrown(t, off, lands, [0, -92], [0, -78], 205)[1]] : null;
    return { x, y: -3 * steps, sy: 1 - .2 * load + .12 * Math.max(0, kick) * (waiting ? 1 : 0) - .2 * gulp, sx: 1 + .15 * load - .07 * Math.max(0, kick) * (waiting ? 1 : 0) + .15 * gulp, bulge: .15 * load + .2 * Math.max(0, gulp),
      drops: drop ? [[drop[0] - x, drop[1], 9.5, 1]] : [], look: [along(t, [[0, .14], [.5, .02], [.95, .1], [1.2, .3], [1.5, .3], [1.85, -.3], [2.1, -.3], [2.35, 0], [2.9, 0], [3.3, .14]]), along(t, [[.1, .06], [.5, -.3], [.7, -.42], [2.45, -.42], [2.56, .1], [3, .06]])],
      lean: x * -.25, blink: t > lands && t < lands + .22 ? 1 : blinks(t, [3.3]), low: t > lands + .2 ? .18 * (1 - part(t, 3.5, 3.8)) : 0, big: waiting ? 1.06 : 1 };
  } },
  // A small dance to a tune that only he can hear.
  dance: { time: 3.85, pose(t) {
    const beat = (t - .25) / .4, on = part(t, .2, .4) * (1 - part(t, 3.35, 3.6)), side = Math.sin(beat * Math.PI / 2 + .3), dip = Math.abs(Math.cos(beat * Math.PI)) ** 1.5;
    return { x: 9 * side * on, lean: 19 * side * on, sy: 1 - .13 * dip * on + .04 * on, sx: 1 + .09 * dip * on, bulge: .16 * dip * on, blink: t > .55 && t < 3.05 ? 1 : blinks(t, [3.5]), look: [.14 * (1 - on), .06], y: 0 };
  } },
};

// ---------- while he's played ----------
const STRIDE = 2.7;
// He bounces a little as he runs, `far` being how many cells he has run. `pace` is 1 at full speed.
export function running(far, pace = 1) {
  const step = far / STRIDE % 1, down = step < .46, k = down ? Math.sin(step / .46 * Math.PI) : -Math.sin((step - .46) / .54 * Math.PI);
  return { y: down ? 0 : -7.8 * Math.sin((step - .46) / .54 * Math.PI) * pace, sy: 1 - (k > 0 ? .12 : .05) * k * pace, sx: 1 + (k > 0 ? .1 : .01) * k * pace, bulge: .08 * Math.max(0, k) * pace, lean: (9 + 3.6 * Math.cos(step * TAU - 2.6)) * pace, look: [lerp(.14, .36, pace), .05], lid: .1 * pace };
}
// `rise` is how fast he goes up, from 1 to -1 on the way down.
export function flying(rise) {
  const stretch = Math.min(1, Math.abs(rise)) ** 1.4;
  return { sy: 1 + .17 * stretch, sx: 1 - .11 * stretch, bulge: (rise > 0 ? -.2 : .06) * stretch, lean: 5 * clamp(rise, -1, 1), look: [.2, .1 - .34 * clamp(rise, -1, 1)], big: 1 + .09 * (1 - stretch) };
}
// `press` is how hard he pushes against something that won't give.
export function pushing(press, t) {
  const strain = Math.sin(t * 30) * .015 * press;
  return { sx: 1 - .15 * press + strain, sy: 1 + .11 * press - strain, lean: 4 * press, look: [lerp(.14, .42, press), .05], lid: .2 * press };
}
export const breathing = t => ({ sy: 1 + .012 * Math.sin(t * 2.7), sx: 1 - .008 * Math.sin(t * 2.7), blink: blinks(t % 3.1, [2.96]) });

// Goes from one pose to another without a jump. Eyelids and drops change at once.
export function blend(a, b, k) {
  if (k >= 1) return b;
  const base = { x: 0, y: 0, sx: 1, sy: 1, lean: 0, bulge: 0, lid: 0, low: 0, big: 1, turn: 0 }, from = { ...base, ...a }, to = { ...base, ...b }, mixed = { ...b };
  for (const key in base) mixed[key] = lerp(from[key], to[key], k);
  mixed.turn = 0;
  for (const key of ['look', 'ears', 'sweep']) { const [from, to] = [a[key], b[key]].map(value => value ?? (key === 'look' ? [.14, .06] : [0, 0])); mixed[key] = from.map((v, i) => lerp(v, to[i], k)); }
  return mixed;
}
