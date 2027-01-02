// Listens to a game and tells what can be heard in it. Everything comes from something that already happened, so a hidden trap stays quiet until
// it is set off. Each thing heard has a `key` of `EFFECTS`.
import { DEATH_CAUSE, STEP } from './engine.js';
import { TYPES } from './level.js';

export const DEATHS = { [DEATH_CAUSE.FALL]: 'fall', [DEATH_CAUSE.EDGE]: 'edge', [DEATH_CAUSE.CRUSH]: 'crush', [DEATH_CAUSE.SPIKE]: 'spike', [DEATH_CAUSE.BUZZSAW]: 'saw' };
const EVENTS = { jump: 'jump', bounce: 'spring', coin: 'coin', won: 'door' };
// The sounds of moving paper.
export const MOVES = new Set(['slide', 'tear', 'pop', 'stop', 'put']);
// Slower than this, in cells a second, he only touches down or leans on a wall. A quick trip out from under a block counts as popping out.
const SOFT = 3, LEANS = 4, HARDEST = 20, FULL_RUN = 6.75, QUICK = .3, FULL_SPEED = 12;
// The random moment that things wait, in seconds, when several do the same at once. What goes on after he is gone is quieter, in decibels.
const SPREAD = .25, BEHIND = -5;
const same = (a, b) => Math.abs(a.x - b.x) < .02 && Math.abs(a.y - b.y) < .02;
const outside = ({ width, height }, { x, y }) => x <= -1 || y <= -1 || x >= width || y >= height;

// What touches and goes the same way just as fast moves as one thing.
function bodiesOf(things) {
  const left = new Set(things), bodies = [];
  const along = (a, b) => a.speed === b.speed && Math.abs(a.dx - b.dx) + Math.abs(a.dy - b.dy) < .02 && Math.abs(a.object.x - b.object.x) + Math.abs(a.object.y - b.object.y) < 1.02;
  for (const first of left) {
    const body = [first]; left.delete(first);
    for (const one of body) for (const other of left) if (along(one, other)) { body.push(other); left.delete(other); }
    bodies.push(body);
  }
  return bodies;
}
// Gives several things that do the same at once a tiny delay each, so that they can be told apart. The first is always on time.
function spread(key, things, more) {
  const waits = things.map(() => Math.random() * SPREAD), first = Math.min(...waits);
  return things.map((thing, i) => ({ key, ...thing, late: waits[i] - first, more: more - 5 * Math.log10(things.length) }));
}

// `hear` is called after every step with the player as he was before it, and gives what can be heard: where it is, and if it matters, how many
// blocks it is made of (`size`), how hard it is (`strength`, up to 1), how long it takes (`seconds`), how `late` it comes and how much louder it is
// (`more`, in decibels). `copy` gives another ear that has heard the same.
export function openEar(level, moving = new Map(), parts = new Map(), arrived = new Set()) {
  // `moving` has the trip of everything on its way, and `parts` the body it belongs to if its arrival can be heard.
  const rank = new Map(level.layers.map(({ id }, i) => [id, i]));
  function hear(game, before) {
    const { player, events = [], deathCause } = game, died = events.some(({ type }) => type === 'dead'), more = !died && game.status === 'dead' ? BEHIND : 0, heard = [];
    for (const { type, id } of events) {
      const key = type === 'dead' ? DEATHS[deathCause] : EVENTS[type];
      if (key) heard.push({ key, x: player.x, y: player.y, ...(type === 'coin' && { id }) });
    }
    const started = { slide: [], tear: [] }, ended = { stop: [], put: [] };
    for (const object of game.objects.values()) {
      const { motion } = object;
      if (!motion && !moving.size) continue;
      const was = moving.get(object.id);
      if (motion && motion !== was) {
        moving.set(object.id, motion);
        // Touching the same trigger again changes nothing that can be heard.
        if (was && same(was, motion) && !was.lift === !motion.lift) continue;
        parts.delete(object.id);
        started[motion.lift ? 'tear' : 'slide'].push({ object, motion, dx: motion.x - object.x, dy: motion.y - object.y, speed: motion.speed });
      } else if (!motion && was) {
        const body = parts.get(object.id); moving.delete(object.id); parts.delete(object.id);
        // A body arrives once, even when rounding gets some of it there a step later.
        if (body && !arrived.has(body) && same(object, was)) { arrived.add(body); ended[was.lift ? 'put' : 'stop'].push({ ...body, x: object.x, y: object.y }); }
      }
    }
    for (const [key, things] of Object.entries(started)) if (things.length) heard.push(...setsOff(game, key, things, more));
    // What lands on him is heard as his end.
    if (!died) for (const [key, things] of Object.entries(ended)) heard.push(...spread(key, things, more));
    if (!died && game.status === 'playing') {
      if (player.grounded && !before.grounded && before.vy > SOFT) heard.push({ key: 'land', x: player.x, y: player.y, strength: Math.min(1, before.vy / HARDEST) });
      // Brushing the side of a step on the way up is less than running into a wall.
      if (!player.vx && Math.abs(before.vx) > LEANS) heard.push({ key: 'wall', x: player.x, y: player.y, strength: Math.min(1, Math.abs(before.vx) / FULL_RUN) * (player.grounded ? 1 : .35) });
    }
    return heard;
  }
  function setsOff({ objects }, key, things, more) {
    const ids = new Set(things.map(({ object }) => object.id)), moves = [], pops = [];
    const covered = (object, spot) => [...objects.values()].some(other => other.type === TYPES.BLOCK && !ids.has(other.id) && rank.get(other.layer) > rank.get(object.layer) && Math.abs(other.x - spot.x) < .5 && Math.abs(other.y - spot.y) < .5);
    for (const body of bodiesOf(things)) {
      const [{ object, motion, dx, dy, speed }] = body, { lift, holds } = motion, seconds = lift ? holds * STEP : Math.hypot(dx, dy) / speed;
      const thing = { id: Math.min(...body.map(({ object }) => object.id)), size: body.length, x: object.x, y: object.y, ...(!lift && { strength: Math.min(1, .5 + .5 * speed / FULL_SPEED) }) }, shown = body.filter(({ motion }) => !outside(level, motion));
      // Popping out is over so soon that it has no end of its own, and what goes off the page is never heard to arrive.
      if (!lift && seconds <= QUICK && shown.some(({ object, motion }) => covered(object, object) && !covered(object, motion))) { pops.push(thing); continue; }
      if (!lift || seconds) moves.push({ ...thing, seconds });
      for (const { object } of shown) parts.set(object.id, thing);
    }
    return [...spread(key, moves, more), ...spread('pop', pops, more)];
  }
  return { hear, copy: () => openEar(level, new Map(moving), new Map(parts), new Set(arrived)) };
}
