// Watches a playtest and remembers what the drawing needs to act it out: what is awake, what just bounced and how
// the blob is wobbling. It never changes the game.
import { STEP } from './engine.js';
import { openGaze, watchTraps } from './gaze.js';
import { jelly, sway } from './jelly.js';
import { TYPES } from './level.js';
import { openInk, stepInk } from './splatter.js';

const POP_TIME = .6, HARD_LANDING = 3;
// While he waits, he does something of his own after this many seconds.
export const FIRST_WAIT = 2.5;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = t => 1 - (1 - clamp(t)) ** 3;

// Eyes open as something sets off and shut a moment after it stops.
export const waking = (started, stopped = null) => clamp(started / .09) * (stopped === null ? 1 : 1 - clamp((stopped - .55) / .15));
// A spring's plate shoots out, then rings down to rest.
export const recoil = since => since < 0 || since > .9 ? 0 : Math.exp(-since * 5.5) * Math.cos(since * 21) * .5 * clamp(since / .03);
export const sprung = since => since < 0 || since > .95 ? {}
  : { ext: recoil(since), wake: clamp((.95 - since) / .12), wag: Math.exp(-since * 4) * Math.sin(since * 27) * .13 };
export const flexed = since => since < 0 || since > .9 ? 0 : Math.exp(-since * 6) * Math.cos(since * 23) * clamp(since / .04);
// A lifted thing is torn loose, comes up off the page right where it is, goes across, and is put down on its spot, `t` seconds into a trip
// that takes `all`. It is still on the page while it `holds`. Returns how far `up` it is and how far `along`, both from 0 to 1, and how it
// turns: it rocks harder and harder as it is pulled loose, sways on its way and rocks again as it is pressed down. `from` is how far up it
// was as the trip began.
const RISES = .42, SNAPS = .2, LOOSE = .3, FALLS = .34, ROCKS = 2.6, ROCKING = 6, SWAYS = .7, SWAYING = 1.9, TAU = 2 * Math.PI, smooth = t => { const u = clamp(t); return u * u * (3 - 2 * u); };
// From 0 to 1 at an even speed, apart from a start and a stop that take this much of the time.
const RAMP = .25, glide = t => { const u = clamp(t), part = Math.min(u, 1 - u), slow = part < RAMP ? part * part / (2 * RAMP * (1 - RAMP)) : (part - RAMP / 2) / (1 - RAMP); return u < .5 ? slow : 1 - slow; };
export function trip(t, all, holds = 0, from = 0) {
  const air = all - holds, rise = Math.min(holds ? SNAPS : RISES, .4 * air), fall = Math.min(FALLS, .35 * air), left = all - t, off = t - holds;
  const base = Math.max(from, holds ? LOOSE * smooth(t / holds) : 0), up = (1 - (1 - base) * (1 - clamp(off / rise)) ** 3) * smooth(left / fall);
  const pull = holds ? smooth(.35 + .65 * t / holds) * (1 - smooth(off / (1.7 * rise))) : (1 - from) * (1 - smooth(t / (1.7 * rise)));
  const rock = ROCKS * (pull * Math.sin(t * ROCKING * TAU) - .5 * Math.sin(left * ROCKING * TAU) * (1 - smooth(left / (1.4 * fall)))) + SWAYS * Math.sin(t * SWAYING * TAU);
  return { up, turn: up + Math.min(1, 3 * up) * rock, along: glide((off - .1 * rise) / (air - .1 * rise - .5 * fall)) };
}
// Follows a thing after every engine step. Returns where it shows while it is lifted, or null. It touches nothing up there, so it doesn't
// have to be right where the engine has it.
export function follow(flight, { motion }) {
  if (!motion?.lift) return null;
  const { x, y, ticks, holds, all } = motion, start = flight ?? motion.from, from = flight?.motion === motion ? flight.from : { x: start.x, y: start.y, up: start.up ?? 0 };
  const { up, turn, along } = trip(ticks * STEP, all * STEP, holds * STEP, from.up);
  return { x: from.x + (x - from.x) * along, y: from.y + (y - from.y) * along, up, turn, motion, from };
}
// The padlock pops, the door swings past its stop, and it gulps once it has swallowed the blob.
export function doorway(unlocked, leaving = -1) {
  const swing = clamp((unlocked - .55) / .5), shut = ease((leaving - .3) / .1), gulp = leaving - .38;
  return {
    locked: unlocked < .6, unlock: clamp(unlocked / .6), wake: 1, open: swing && (1 + 1.6 * (swing - 1) ** 3 + .6 * (swing - 1) ** 2) * (1 - shut),
    sway: { x: unlocked > 0 && unlocked < .35 ? Math.sin(unlocked * 75) * .06 : 0, y: gulp > 0 ? -Math.exp(-gulp * 5) * Math.sin(gulp * 19) * .3 : 0 },
  };
}

export function openStage(game) {
  return { time: 0, run: 0, body: { ...jelly(), sit: 1 }, pops: [], ink: openInk(game, true), gaze: openGaze(), rest: 0, rests: 0, woke: null, push: 0, movers: new Map(), bounces: new Map(), landings: new Map(),
    perch: null, unlocked: game.coinCount ? null : -Infinity };
}

// Call after every engine step. `before` is the player as it was, from `beforeStep`, and `input` the keys it was given.
export const beforeStep = ({ player: { x, vx, vy, grounded } }) => ({ x, vx, vy, grounded });
export function watchStep(stage, game, before, input) {
  const { player, objects } = game, feet = { x: player.x + player.w / 2, y: player.y + player.h };
  stage.time += STEP;
  if (player.grounded) stage.run += Math.abs(player.x - before.x);
  const pressing = !!input && !!input.left !== !!input.right, still = !player.vx && player.grounded;
  stage.push = still && pressing ? stage.push + STEP : 0;
  // How long the blob has had nothing to do, and what it was up to when that ended.
  if (still && !pressing) { if (!stage.rest) stage.rests++; stage.rest += STEP; }
  else if (stage.rest) { stage.woke = { rest: stage.rest, at: stage.time }; stage.rest = 0; }
  // The blob starts a page hanging a hair above its floor, so the first moments count as standing.
  sway(stage.body, player.vx, player.vy, STEP, { grounded: player.grounded || stage.time < .1 });
  stage.perch = null;
  for (const o of objects.values()) {
    if (player.grounded && o.type === TYPES.ONE_WAY && Math.abs(o.y - feet.y) < .015 && o.x < player.x + player.w && o.x + 1 > player.x) {
      stage.perch ??= o.id;
      if (!before.grounded && before.vy > HARD_LANDING) stage.landings.set(o.id, stage.time);
    }
    let seen = stage.movers.get(o.id);
    if (!seen && !o.motion) continue;
    if (!seen) stage.movers.set(o.id, seen = { x: o.x, y: o.y, lag: jelly(), flight: null, from: stage.time, to: null });
    const flight = follow(seen.flight, o), { x, y } = flight ?? o, vx = (x - seen.x) / STEP, vy = (y - seen.y) / STEP;
    if (!vx && !vy && !o.motion) seen.to ??= stage.time;
    else if (seen.to !== null) { seen.from = stage.time; seen.to = null; }
    sway(seen.lag, vx, vy, STEP, { give: .7 });
    Object.assign(seen, { x, y, vx, vy, flight });
  }
  watchTraps(stage.gaze, game, stage.movers, stage.rest > FIRST_WAIT - .3);
  for (const event of game.events) {
    if (event.type === 'bounce') stage.bounces.set(event.id, stage.time);
    if (event.type === 'coin') { const { id, x, y } = objects.get(event.id); stage.pops.push({ id, x, y, at: stage.time }); }
  }
  stepInk(stage.ink, before, game);
  if (!game.coinsRemaining.size) stage.unlocked ??= stage.time;
  stage.pops = stage.pops.filter(pop => stage.time - pop.at < POP_TIME);
}

export const popAge = (stage, pop) => (stage.time - pop.at) / POP_TIME;
export const sinceBounce = (stage, id) => stage.time - (stage.bounces.get(id) ?? Infinity);
export const sinceLanding = (stage, ids) => stage.time - Math.max(...ids.map(id => stage.landings.get(id) ?? -Infinity));

// How a tile is behaving: how wide awake it is, whether it is `home` again after it moved, its `flight` while it is lifted, how it leans, how fast it moves and which way the blob is.
export function mood(stage, game, o) {
  const seen = stage.movers.get(o.id), { player } = game;
  const look = { x: player.x + player.w / 2 - o.x - .5, y: player.y + player.h / 2 - o.y - .5 };
  if (!seen) return { wake: 0, look };
  const { lag, vx, vy, flight, from, to } = seen;
  return { wake: waking(stage.time - from + STEP, to === null ? null : stage.time - to), home: to !== null, flight, sway: lag, move: { x: vx, y: vy }, look };
}
