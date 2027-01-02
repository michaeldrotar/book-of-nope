import { DEATHS, openEar } from './ear.js';
import { DEATH_CAUSE, PLAYER, STEP, overlaps, playOn, startGame, stepGame } from './engine.js';
import { layoutHandwriting } from './handwriting.js';
import { jelly, sway } from './jelly.js';
import { triggers } from './level.js';
import { drainInk, openInk, spill, stepInk } from './splatter.js';
import { follow, waking } from './stage.js';

const EVERY = 4; // 30 Hz poses from the 120 Hz simulation.
export const PLAYER_FIELDS = 6;
export const OBJECT_FIELDS = 3;
const AIR_FIELDS = 5;
export const MAX_SPLAT = 0xffff;
const TRAP_REACH = 1.25;
const HARD_LANDING_SPEED = 20;
const NOTE_OVERLAP = .2;
const START_GAP = .01;
const MAX_STAGGER = .66;
const MAX_PLAYBACK = 12;
const FINISH_GAP = .04;
const DEATH_NOTES = {
  [DEATH_CAUSE.FALL]: ['Splat!', 'Whoops!', 'Bye floor!'],
  [DEATH_CAUSE.EDGE]: ['Off page!', 'Too far!', 'Bye!'],
  [DEATH_CAUSE.CRUSH]: ['Squish!', 'Pancake!', 'Flattened!'],
  [DEATH_CAUSE.SPIKE]: ['Ouch!', 'Poked!', 'Pointy!'],
  [DEATH_CAUSE.BUZZSAW]: ['Buzz!', 'Snip!'],
};
const OTHER_DEATH_NOTES = ['Oops!', 'Oh no!'];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const pose = (tick, p) => [tick, p.x, p.y, p.facing, p.vy, p.vx];
const playerCenter = player => ({ x: player.x + player.w / 2, y: player.y + player.h / 2 });

// The ink of every attempt. It isn't kept with a saved replay, because the pressed keys give it again.
const spilled = new WeakMap();
// What could be heard in every attempt, which the keys give again as well.
const heard = new WeakMap();
const PLAYS_ON = 4;
export function beginAttempt(game) {
  const { player, level, objects } = game;
  const ids = new Set();
  for (const trigger of triggers(level)) for (const target of trigger.targets) ids.add(target.id);
  const tracks = Array.from(ids, id => {
    const object = objects.get(id);
    return { object, x: object.x, y: object.y, frames: [], flight: null, air: [] };
  });
  return { ticks: 0, frames: pose(0, player), tracks, coinPickups: [], triggerHits: [], ink: openInk(game), reaction: null, player: { ...player }, inputs: [], ear: openEar(level), heard: [] };
}

// Each entry holds the pressed keys, coded 0–5, and how many ticks they were held.
function recordInput(inputs, { left, right, jump }) {
  const pressed = 1 + Number(!!right) - Number(!!left) + (jump ? 3 : 0);
  if (inputs.at(-1)?.[0] === pressed) inputs.at(-1)[1]++;
  else inputs.push([pressed, 1]);
}

// Gives what can be heard of this step.
export function recordAttempt(attempt, game, input) {
  const { player, status, events = [] } = game, previous = attempt.player;
  const landedHard = player.grounded && previous.vy >= HARD_LANDING_SPEED;
  const pickups = events.filter(event => event.type === 'coin'), sounds = attempt.ear.hear(game, previous);
  attempt.player = { ...player };
  const changed = player.x !== previous.x || player.y !== previous.y || landedHard || pickups.length || status === 'won' || status === 'dead' ||
    attempt.tracks.some(track => track.x !== track.object.x || track.y !== track.object.y || track.object.motion?.lift);
  // A tick that leaves the game exactly as it was can be left out without affecting the rest of the run.
  if (input && (changed || attempt.tracks.some(track => track.object.motion) ||
      Object.keys(player).some(key => player[key] !== previous[key]))) recordInput(attempt.inputs, input);
  for (const { type, id } of events) {
    if (type === 'trigger' && !attempt.triggerHits.some(([hit]) => hit === id)) attempt.triggerHits.push([id, attempt.ticks]);
  }
  if (changed) attempt.ticks++;
  for (const sound of sounds) attempt.heard.push({ ...sound, tick: attempt.ticks });
  if (!changed) return sounds;
  if (attempt.ticks % EVERY === 0) attempt.frames.push(...pose(attempt.ticks, player));
  for (const { id } of pickups) attempt.coinPickups.push([id, attempt.ticks]);
  const nearby = {
    x: player.x - TRAP_REACH,
    y: player.y - TRAP_REACH,
    w: player.w + 2 * TRAP_REACH,
    h: player.h + 2 * TRAP_REACH,
  };
  const nearTrap = trackMovers(attempt, attempt.ticks, ({ x, y }) => overlaps(nearby, { x, y, w: 1, h: 1 }));
  stepInk(attempt.ink, previous, game);
  if (!attempt.reaction && (landedHard || nearTrap)) {
    attempt.reaction = { text: landedHard ? 'Oof!' : 'Yikes!', time: attempt.ticks * STEP, ...playerCenter(player) };
  }
  return sounds;
}
// Keeps where everything that moves is at a tick. Returns whether something that moved is `near`.
function trackMovers({ tracks }, tick, near = () => false) {
  let found = false;
  for (const track of tracks) {
    const { x, y } = track.object, flight = follow(track.flight, track.object);
    if (flight || track.flight) {
      if (!track.flight) track.air.push(tick - 1, 0, track.x, track.y, 0);
      track.air.push(tick, flight?.up ?? 0, flight?.x ?? x, flight?.y ?? y, flight?.turn ?? 0); track.flight = flight;
    }
    if (x === track.x && y === track.y) continue;
    // Keep the last stationary tick so interpolation cannot start a trap early.
    if (track.frames.at(-OBJECT_FIELDS) !== tick - 1) {
      track.frames.push(tick - 1, track.x, track.y);
    }
    track.frames.push(tick, x, y);
    track.x = x;
    track.y = y;
    found ||= near(track);
  }
  return found;
}
const framesOf = ({ tracks }) => tracks.filter(track => track.frames.length).map(({ object, frames, air }) => ({
  id: object.id,
  frames: Float32Array.from(frames),
  ...(air.length ? { air: Float32Array.from(air) } : {}),
}));
// Gets the rest of the ink down once he is gone, and what was still on its way to where it was going. That takes a moment, so it waits until
// someone looks. It has its own copy of what moves, because the page of the game is still shown.
function playOut(attempt, game) {
  const objects = new Map(game.objects), { ink } = attempt;
  for (const track of attempt.tracks) { const { id, motion } = track.object; objects.set(id, track.object = { ...track.object, ...(motion && { motion: { ...motion } }) }); }
  for (const thing of ink.moving) thing.object = objects.get(thing.object.id);
  return () => {
    let tick = attempt.ticks;
    drainInk(ink, { ...game, objects }, () => trackMovers(attempt, ++tick));
    return { drops: ink.drops, stains: ink.stains, fixed: ink.fixed, body: ink.body, tracks: framesOf(attempt) };
  };
}

// What can still be heard after a death, of what was on its way. It waits until someone listens, and has its own copy of what moves.
function hearRest({ ear, heard, ticks }, game) {
  if (game.status !== 'dead' || ![...game.objects.values()].some(({ motion }) => motion)) return () => heard;
  const { hear } = ear.copy(), rest = { ...game, objects: new Map(Array.from(game.objects, ([id, object]) => [id, object.motion ? { ...object, motion: { ...object.motion } } : object])) };
  return () => {
    const after = [];
    for (let tick = ticks + 1; tick < ticks + PLAYS_ON / STEP && [...rest.objects.values()].some(({ motion }) => motion); tick++) {
      playOn(rest); for (const sound of hear(rest)) after.push({ ...sound, tick });
    }
    return [...heard, ...after];
  };
}

// `splat` picks the shape of the spill a death leaves.
export function finishAttempt(attempt, game, outcome, index, splat = index + 20) {
  const { player, level, deathCause } = game;
  if (attempt.ticks % EVERY) attempt.frames.push(...pose(attempt.ticks, player));
  const duration = attempt.ticks * STEP;
  const center = playerCenter(player);
  const x = clamp(center.x, .22, level.width - .22);
  const y = clamp(center.y, .22, level.height - .22);
  const stain = outcome === 'dead' ? { x, y, seed: splat } : null;
  const tracks = framesOf(attempt);
  const ending = stain || outcome === 'won' ? { time: duration, x, y, cause: deathCause } : null;
  const run = { frames: Float32Array.from(attempt.frames), tracks, reaction: attempt.reaction, duration, outcome, stain, ending,
    ...(attempt.coinPickups.length ? { coinPickups: attempt.coinPickups } : {}),
    ...(attempt.triggerHits.length ? { triggerHits: attempt.triggerHits } : {}),
    ...(attempt.inputs.length ? { inputs: attempt.inputs } : {}) };
  spilled.set(run, playOut(attempt, game)); heard.set(run, hearRest(attempt, game));
  return run;
}

// Hands back the recorded keys one tick at a time.
export function* pressedKeys(inputs) {
  for (const [pressed, ticks] of inputs) {
    const input = { left: pressed % 3 === 0, right: pressed % 3 === 2, jump: pressed >= 3 };
    for (let tick = 0; tick < ticks; tick++) yield input;
  }
}

export function rerunAttempt(level, inputs, index, splat) {
  const game = startGame(level), attempt = beginAttempt(game);
  for (const input of pressedKeys(inputs)) {
    if (game.status !== 'playing') break;
    stepGame(game, input);
    recordAttempt(attempt, game, input);
  }
  return finishAttempt(attempt, game, game.status === 'playing' ? 'aborted' : game.status, index, splat);
}
// Plays an attempt again for what isn't kept with a saved replay.
function recall(run, level) {
  const again = rerunAttempt(level, run.inputs, 0);
  for (const kept of [spilled, heard]) if (!kept.has(run)) kept.set(run, kept.get(again));
}
// What could be heard in an attempt, with the `tick` of each, or null when it isn't worked out yet and there `may` be no time for that. One without
// its keys only has its coins and its end.
export function heardIn(run, level, may = true) {
  if (!heard.has(run)) {
    const { ending, outcome, coinPickups = [], inputs } = run, key = outcome === 'won' ? 'door' : DEATHS[ending?.cause];
    if (!inputs) heard.set(run, () => [...coinPickups.map(([id, tick]) => ({ key: 'coin', id, tick })), ...(key ? [{ key, tick: run.duration / STEP, x: ending.x, y: ending.y }] : [])]);
    else if (may) recall(run, level);
    else return null;
  }
  const sounds = heard.get(run);
  if (typeof sounds !== 'function') return sounds;
  if (!may) return null;
  heard.set(run, sounds());
  return heard.get(run);
}
// The ink of an attempt, or null when it isn't worked out yet. That takes a moment, so `may` tells whether there is time.
const DRY = { drops: [], stains: [] };
export function inkOf(run, level, may = true) {
  if (!spilled.has(run)) {
    if (!run.inputs) spilled.set(run, run.stain ? spill(startGame(level), run.stain, run.duration, run.ending?.cause) : DRY);
    else if (may) recall(run, level);
  }
  const ink = spilled.get(run);
  if (typeof ink !== 'function') return ink ?? null;
  if (may) spilled.set(run, ink());
  return may ? spilled.get(run) : null;
}

function sample(frames, fields, tick) {
  let low = 0, high = frames.length / fields - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (frames[middle * fields] <= tick) low = middle;
    else high = middle - 1;
  }
  const a = low * fields, b = Math.min(frames.length - fields, a + fields);
  const mix = b === a ? 0 : clamp((tick - frames[a]) / (frames[b] - frames[a]), 0, 1);
  return { a, b, mix };
}

function interpolate(frames, { a, b, mix }, offset) {
  return frames[a + offset] + (frames[b + offset] - frames[a + offset]) * mix;
}

// How far the blob has run and how it wobbles at each recorded pose, worked out once per attempt.
const BODY_FIELDS = 4, bodies = new WeakMap();
function bodyFrames({ frames }) {
  if (bodies.has(frames)) return bodies.get(frames);
  const body = { ...jelly(), sit: 1 }, out = new Float32Array(frames.length / PLAYER_FIELDS * BODY_FIELDS);
  let run = 0;
  for (let i = 0; i * PLAYER_FIELDS < frames.length; i++) {
    const [tick, x, , , vy, vx] = frames.subarray(i * PLAYER_FIELDS), grounded = vy === 0;
    if (i) {
      if (grounded) run += Math.abs(x - frames[(i - 1) * PLAYER_FIELDS + 1]);
      for (let step = frames[(i - 1) * PLAYER_FIELDS]; step < tick; step++) sway(body, vx, vy, STEP, { grounded });
    }
    out.set([run, body.x, body.y, body.sit], i * BODY_FIELDS);
  }
  bodies.set(frames, out);
  return out;
}

// A trap opens its eyes while it moves and shuts them after it stops.
function trapWake(frames, { a, b, mix }, tick) {
  const moving = mix > 0 && (frames[a + 1] !== frames[b + 1] || frames[a + 2] !== frames[b + 2]);
  const since = (tick - frames[a]) * STEP;
  return moving ? waking(a ? 1 : since) : a ? waking(1, since) : 0;
}

function scheduleAttempts(runs) {
  const winner = runs.findLastIndex(run => run.outcome === 'won');
  const order = [...runs.keys()].filter(index => index !== winner);
  if (winner >= 0) order.unshift(winner);
  const longest = runs.reduce((max, run) => Math.max(max, run.duration), 0);
  const intervals = Math.max(0, runs.length - 1);
  const maxGap = Math.min(START_GAP, MAX_STAGGER / Math.max(1, intervals));
  const speed = Math.max(1, longest / (MAX_PLAYBACK - maxGap * intervals));
  const finish = winner >= 0 ? runs[winner].duration / speed : Infinity;
  // Leave time for the other attempts to finish even on a very short winning run.
  const gap = Math.min(maxGap, finish / (2 * Math.max(1, intervals)));
  const timings = [];
  for (const [slot, index] of order.entries()) {
    const start = slot * gap;
    const end = start + runs[index].duration / speed;
    const lead = Math.min(FINISH_GAP, (finish - start) / 2);
    const { stain } = runs[index];
    timings[index] = { start, end: index === winner ? end : Math.min(end, finish - lead), stain: stain && { ...stain, index } };
  }
  return timings;
}

const finalTime = timings => timings.reduce((max, timing) => Math.max(max, timing.end), 0);
export const timeOnReplay = (run, timing, time) => run.duration ? timing.start + (timing.end - timing.start) * time / run.duration : timing.start;
export const replayDuration = runs => finalTime(scheduleAttempts(runs));

function chooseNotes(runs, timings) {
  const deaths = [], reactions = [], moments = [];
  let finish;
  for (const [index, run] of runs.entries()) {
    const stamp = moment => ({ ...moment, index, time: timeOnReplay(run, timings[index], moment.time) });
    if (run.stain) deaths.push(stamp(run.ending));
    if (run.reaction) reactions.push(stamp(run.reaction));
    if (run.outcome === 'won') finish = stamp(run.ending);
  }
  const byTime = (a, b) => a.time - b.time;
  const nearby = spot => moments.some(note => Math.abs(note.x - spot.x) < 5 && Math.abs(note.y - spot.y) < 2.5);
  const wordIndex = new Map();
  for (const death of deaths.sort(byTime)) {
    if (nearby(death)) continue;
    const options = DEATH_NOTES[death.cause] ?? OTHER_DEATH_NOTES;
    const next = wordIndex.get(options) ?? 0;
    moments.push({ ...death, text: options[next % options.length] });
    wordIndex.set(options, next + 1);
  }
  if (finish && !nearby(finish)) moments.push({ ...finish, text: deaths.length > 1 ? 'Finally!' : 'Made it!' });
  for (const reaction of reactions.sort(byTime)) {
    if (!nearby(reaction) && !moments.some(note => note.text === reaction.text)) moments.push(reaction);
  }
  return moments.sort(byTime);
}

export function planReplay(runs) {
  const timings = scheduleAttempts(runs), playDuration = finalTime(timings);
  let nextNoteStart = 0;
  const notes = chooseNotes(runs, timings).map(moment => {
    const writing = layoutHandwriting(moment.text);
    const start = Math.max(moment.time + .12, nextNoteStart);
    const end = start + writing.duration;
    nextNoteStart = end - writing.duration * NOTE_OVERLAP;
    return { ...moment, start, end, writing };
  });
  const duration = notes.reduce((latest, note) => Math.max(latest, note.end), playDuration);
  return { timings, playDuration, duration, notes };
}

export function replayFrame(runs, elapsed, { timings = scheduleAttempts(runs), notes = [] } = {}) {
  const ghosts = [], stains = [], tries = [], terrain = new Map(), collectedCoins = new Set();
  for (const [index, run] of runs.entries()) {
    const { start, end } = timings[index];
    const ended = elapsed >= end;
    const time = ended ? run.duration : elapsed <= start ? 0 : (elapsed - start) / (end - start) * run.duration;
    const tick = time / STEP, after = time + Math.max(0, elapsed - end);
    if (elapsed > start) tries.push({ index, run, time: after });
    if (index === runs.length - 1) for (const [id, pickedUpAt] of run.coinPickups ?? []) {
      if (tick >= pickedUpAt - 1e-6) collectedCoins.add(id);
    }
    if (ended && run.stain) stains.push(timings[index].stain);
    else if (!ended || run.outcome === 'won') {
      const frame = sample(run.frames, PLAYER_FIELDS, tick), bodies = bodyFrames(run);
      const lerp = offset => interpolate(run.frames, frame, offset);
      const bodyFrame = { a: frame.a / PLAYER_FIELDS * BODY_FIELDS, b: frame.b / PLAYER_FIELDS * BODY_FIELDS, mix: frame.mix };
      const body = field => interpolate(bodies, bodyFrame, field);
      ghosts.push({ x: lerp(1), y: lerp(2), facing: run.frames[frame.a + 3], vy: lerp(4), vx: lerp(5), w: PLAYER.w, h: PLAYER.h, index, won: run.outcome === 'won',
        grounded: run.frames[frame.a + 4] === 0, run: body(0), sway: { x: body(1), y: body(2), sit: body(3) }, t: time });
    }
    // What was on its way when he was gone still gets there.
    for (const { id, frames, air } of spilled.get(run)?.tracks ?? run.tracks) {
      const now = after / STEP, frame = sample(frames, OBJECT_FIELDS, now), high = air && sample(air, AIR_FIELDS, now), up = high ? interpolate(air, high, 1) : 0;
      if (!terrain.has(id)) terrain.set(id, new Map());
      terrain.get(id).set(index, { ...(up ? { x: interpolate(air, high, 2), y: interpolate(air, high, 3) } : { x: interpolate(frames, frame, 1), y: interpolate(frames, frame, 2) }), wake: trapWake(frames, frame, now), up, turn: up ? interpolate(air, high, 4) : 0 });
    }
  }
  const reactions = notes.filter(note => elapsed >= note.start).map(note => ({
    ...note, inkTime: elapsed >= note.end ? note.writing.duration : elapsed - note.start,
  }));
  return { ghosts, stains, tries, terrain, reactions, collectedCoins, sheetCount: runs.length };
}
