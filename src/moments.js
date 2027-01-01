// Short moments that the game plays by itself, side by side under different rules or one at a time. They show how the game works in the
// version log, on the badge of a level with older rules and in the owner's reference.
import { addPlayer } from './demo-player.js';
import { drawPage } from './draw.js';
import { STEP, playOn, startGame, stepGame } from './engine.js';
import { TYPES, emptyLevel, paintObject, paintTrigger } from './level.js';
import { drawShapes, drawTriggers } from './shapes.js';
import { beforeStep, openStage, watchStep } from './stage.js';

const HOLD = .9, SHARP = 2, STOP = Math.round(.9 / STEP);
// A page with a floor three rows deep along row 7. The door every level needs is out of sight, unless `exit` puts it somewhere.
function page(add, { x = 4, y = 6, width = 16, holes = [], exit = [width - 1, 0] } = {}) {
  const level = emptyLevel(width, 10, 'Moment', ['Under the paper', 'Paper', 'Triggers']), [under, paper, wires] = level.layers;
  const put = (type, x, y, color = 0) => paintObject(level, paper.id, type, x, y, undefined, color), bury = (type, x, y) => paintObject(level, under.id, type, x, y);
  const wire = (cells, more) => { let trigger; for (const [x, y] of cells) trigger = paintTrigger(level, wires.id, x, y, trigger?.id); return Object.assign(trigger, more); };
  const move = (things, dx, dy, cells, speed, lift) => wire(cells, { repeat: true, speed, targets: things.map(o => ({ id: o.id, x: o.x + dx, y: o.y + dy, ...(lift && { speed, lift }) })) });
  for (let column = 0; column < width; column++) for (let row = 7; row < 10; row++) if (!holes.includes(column)) put(TYPES.BLOCK, column, row);
  put(TYPES.SPAWN, x, y); put(TYPES.EXIT, ...exit);
  add?.({ put, bury, wire, move, at: (x, y) => paper.objects.find(o => o.x === x && o.y === y) });
  return level;
}
const pressed = (tick, at) => tick >= at && tick < at + 18;
// Runs until he can just stop with his front at `edge`.
const upTo = ({ player: { x, w, vx } }, edge) => x + w + vx * vx / 210 < edge;
const VIEW = { x: 1, y: 2.6, width: 11, height: 5.6 };

// `level` gets the column it is for, `keys` gives what is held at a tick, `triggers` shows the triggers, which light up once they go off, `shapes` outlines what can touch, `stops` holds still for a moment right as he is hit, and `still` is the moment, in seconds,
// that shows without motion. `from` skips what happens before that many seconds. `caption` shows in place of the title, which
// says what happens to anyone who can't see it.
export const MOMENTS = {
  tour: { title: 'The same level, before and now', seconds: 2.4, still: 1.45, view: { x: 0, y: .6, width: 16, height: 8 },
    level: () => page(({ put }) => {
      put(TYPES.SPIKE_UP, 4, 6); put(TYPES.COIN, 4, 5); put(TYPES.SPRING, 8, 6); put(TYPES.BUZZSAW, 11, 6); put(TYPES.COIN, 11, 3);
      for (const x of [10, 11, 12]) put(TYPES.ONE_WAY, x, 4);
      for (const [x, y] of [[0, 5], [0, 6], [1, 2], [2, 2], [3, 2]]) put(TYPES.BLOCK, x, y, 1);
      put(TYPES.SMALL_SPIKE_DOWN, 2, 3);
    }, { x: 1, exit: [14, 6] }), keys: tick => ({ right: tick > 12, jump: pressed(tick, 47) || pressed(tick, 106) }) },
  drips: { title: 'It soaks through a ledge and drips', from: 9, seconds: 4, still: 3.6, view: { x: 1, y: 1.6, width: 9, height: 6 },
    level: () => page(({ put }) => { for (const x of [4, 5, 6]) put(TYPES.ONE_WAY, x, 4); put(TYPES.SPIKE_UP, 4, 6); put(TYPES.COIN, 6, 6); }, { x: 5, y: 3 }), keys: tick => ({ jump: tick > 20 && tick % 60 < 12 }) },
  stains: { title: 'Into a saw', seconds: 2.2, still: 1.3, view: { x: 2, y: 2.4, width: 10, height: 5.8 },
    level: () => page(({ put }) => { put(TYPES.BUZZSAW, 8, 6); put(TYPES.COIN, 6, 5); put(TYPES.SPRING, 9, 6); for (const x of [7, 8]) put(TYPES.BLOCK, x, 4, 1); }, { x: 3 }), keys: tick => ({ right: tick > 12 }) },
  dark: { title: 'On a dark page', seconds: 2.6, still: 2.1, view: { x: 1, y: 2, width: 11, height: 6.4 },
    level: () => page(({ put }) => { for (const y of [4, 5, 6]) put(TYPES.BLOCK, 2, y, 1); for (const x of [6, 7]) put(TYPES.ONE_WAY, x, 4); put(TYPES.SPIKE_UP, 9, 6); put(TYPES.COIN, 7, 3); }, { x: 4 }),
    keys: tick => ({ left: tick > 12 && tick < 50, right: tick >= 80, jump: pressed(tick, 60) }) },
  watches: { title: 'He and a saw watch each other as he jumps over it', seconds: 1.9, still: 1, view: { x: 3.4, y: 3.5, width: 7.8, height: 4.4 },
    level: () => page(({ put }) => put(TYPES.BUZZSAW, 7, 6), { x: 1 }), keys: (tick, game) => ({ right: tick > 12 && upTo(game, 10.4), jump: pressed(tick, 97) }) },
  reaches: { title: 'A saw comes down right beside him', seconds: 3, still: 1.8, stops: true, view: { x: 5.5, y: 5.05, width: 3, height: 2.2 },
    level: () => page(({ put, move }) => move([put(TYPES.BUZZSAW, 7, 3)], 0, 3, [[6, 6]], 3), { x: 4 }), keys: (tick, game) => ({ right: tick > 12 && upTo(game, 7.23) }) },
  clears: { title: 'He jumps over two big spikes', seconds: 2.6, still: 1.5, stops: true, view: { x: 4.2, y: 4.1, width: 6.6, height: 3.9 },
    level: () => page(({ put }) => { for (const x of [7, 8]) put(TYPES.SPIKE_UP, x, 6); }, { x: 1 }), keys: (tick, game) => ({ right: tick > 12 && upTo(game, 10.6), jump: pressed(tick, 105) }) },
  leans: { title: 'He goes too far and comes back', seconds: 2.4, still: 1.1, view: { x: 10, y: 4.6, width: 6, height: 3.4 },
    level: () => page(null, { x: 11, exit: [0, 0] }), keys: (tick, game) => ({ right: tick > 12 && tick < 130 && upTo(game, 16.3), left: tick >= 130 && tick < 175 }) },
  roundSaw: { title: 'He jumps over a saw', note: 'He jumps at the same moment both times. It counts as a touch when the yellow lines meet.', seconds: 1.7, still: 1, shapes: true, view: { x: 3, y: 3.6, width: 8, height: 4 },
    level: () => page(({ put }) => put(TYPES.BUZZSAW, 7, 6), { x: 1 }), keys: (tick, game) => ({ right: tick > 12 && upTo(game, 11), jump: pressed(tick, 97) }) },
  roundTwo: { title: 'He jumps over two big spikes', note: 'This used to be impossible.', seconds: 1.8, still: 1.05, shapes: true, view: { x: 3, y: 3.6, width: 8, height: 4 },
    level: () => page(({ put }) => { for (const x of [7, 8]) put(TYPES.SPIKE_UP, x, 6); }, { x: 1 }), keys: (tick, game) => ({ right: tick > 12 && upTo(game, 11.4), jump: pressed(tick, 105) }) },
  comesAt: { title: 'It comes at him', note: 'A slide pushes him along. A lift goes right over him.', seconds: 2.2, still: .9, view: { x: 0, y: 2.6, width: 12, height: 5.6 },
    level: ({ lift }) => page(({ put, move }) => move([put(TYPES.BLOCK, 9, 6, 1), put(TYPES.BLOCK, 9, 5, 1)], -7, 0, [[6, 6]], 6, lift), { x: 5 }), keys: (tick, game) => ({ right: tick > 30 && tick < 80 && upTo(game, 6.9) }) },
  standsOn: { title: 'He stands on it', note: 'A slide carries him. A lift comes off the page and leaves him behind.', seconds: 2, still: .9, view: { x: 0, y: 1.8, width: 12, height: 6.4 },
    level: ({ lift }) => page(({ put, move }) => move([1, 2, 3].map(x => put(TYPES.BLOCK, x, 5, 1)), 7, 0, [[2, 4]], 5, lift), { x: 1, y: 4 }), keys: (tick, game) => ({ right: tick > 30 && tick < 80 && upTo(game, 2.9) }) },
  sawFlies: { title: 'A saw flies at him', note: 'He jumps at the same moment both times.', seconds: 1.5, still: .75, view: VIEW,
    level: () => page(({ put, move }) => move([put(TYPES.BUZZSAW, 14, 6)], -14, 0, [[4, 6]], 12)), keys: tick => ({ jump: pressed(tick, 65) }) },
  sawStill: { title: 'He runs at a saw', note: 'A saw that stays put is the hardest to clear.', seconds: 1.7, still: .98, view: { ...VIEW, x: 2 },
    level: () => page(({ put }) => put(TYPES.BUZZSAW, 7, 6), { x: 1 }), keys: (tick, game) => ({ right: tick > 12 && upTo(game, 11), jump: pressed(tick, 95) }) },
  hole: { title: 'A hole four squares wide', seconds: 1.5, still: .95, view: { x: 0, y: 3, width: 11, height: 5.6 },
    level: () => page(null, { x: 0, holes: [3, 4, 5, 6] }), keys: (tick, game) => ({ right: tick > 12 && upTo(game, 10), jump: pressed(tick, 78) }) },
  step: { title: 'A step two squares high', note: 'Still too high.', seconds: 1.6, still: .85, view: { x: 2, y: 2.6, width: 11, height: 5.6 },
    level: () => page(({ put }) => { for (let x = 7; x < 16; x++) for (const y of [5, 6]) put(TYPES.BLOCK, x, y, 1); }, { x: 2 }), keys: tick => ({ right: tick > 12, jump: pressed(tick, 62) }) },
  above: { title: 'A trigger right above him', note: 'He walks under it, and hits it by jumping.', seconds: 2, still: 1.25, triggers: true, view: { x: 1, y: 3, width: 8, height: 5 },
    level: () => page(({ wire }) => wire([[5, 5]]), { x: 2 }), keys: (tick, game) => ({ right: tick > 12 && upTo(game, 5.85), jump: pressed(tick, 130) }) },
  low: { title: 'He jumps over a trigger', note: 'It always catches him. He can’t jump high enough from flat ground.', seconds: 1.6, still: .72, triggers: true, view: { x: 1, y: 3, width: 8, height: 5 },
    level: () => page(({ wire }) => wire([[5, 6]]), { x: 1 }), keys: (tick, game) => ({ right: tick > 12 && upTo(game, 8.6), jump: pressed(tick, 60) }) },
  bounce: { title: 'A spring throws him over a trigger', note: 'A trigger that has to catch him here is painted taller.', seconds: 2.1, still: 1.3, triggers: true, view: { x: 1, y: 0, width: 13, height: 8 },
    level: () => page(({ put, wire }) => { put(TYPES.SPRING, 6, 6); wire([[9, 6]]); }, { x: 2 }), keys: (tick, game) => ({ right: tick > 12 && upTo(game, 12.5), jump: pressed(tick, 30) }) },

  sawSide: { title: 'A saw is a circle', seconds: 1.4, still: 1.4, shapes: true, view: { x: 3, y: 4.6, width: 6, height: 3 }, level: () => page(({ put }) => put(TYPES.BUZZSAW, 7, 6), { x: 2 }), keys: tick => ({ right: tick > 12 }) },
  sawCorner: { title: 'He comes down on a saw', seconds: 1.4, still: 1.4, shapes: true, view: { x: 3, y: 4.6, width: 6, height: 3 }, level: () => page(({ put }) => put(TYPES.BUZZSAW, 7, 6), { x: 1 }), keys: tick => ({ right: tick > 12, jump: pressed(tick, 58) }) },
  spikeSide: { title: 'A spike is a triangle', seconds: 1.4, still: 1.4, shapes: true, view: { x: 3, y: 4.6, width: 6, height: 3 }, level: () => page(({ put }) => put(TYPES.SPIKE_UP, 7, 6), { x: 2 }), keys: tick => ({ right: tick > 12 }) },

  climb: { title: 'Up a step', seconds: 1.7, still: .8, view: { ...VIEW, x: 2 }, level: () => page(({ put }) => { for (let x = 7; x < 16; x++) put(TYPES.BLOCK, x, 6, 1); }, { x: 2 }), keys: (tick, game) => ({ right: tick > 12 && upTo(game, 11), jump: pressed(tick, 62) }) },
  wall: { title: 'Into a wall', seconds: 1.9, still: 1.2, view: { ...VIEW, x: 2 }, level: () => page(({ put }) => { for (let x = 9; x < 16; x++) for (const y of [3, 4, 5, 6]) put(TYPES.BLOCK, x, y, 1); }, { x: 3 }), keys: tick => ({ right: tick > 12 && tick < 190 }) },
  spring: { title: 'Off a spring', seconds: 2.4, still: 1.1, view: { x: 1, y: 0, width: 14, height: 8 }, level: () => page(({ put }) => put(TYPES.SPRING, 6, 6), { x: 2 }), keys: (tick, game) => ({ right: tick > 12 && upTo(game, 12), jump: pressed(tick, 30) }) },
  falls: { title: 'Off the page', seconds: 2, still: 1.9, view: { x: .6, y: 3.7, width: 12.375, height: 6.3 }, level: () => page(null, { x: 3, holes: [6, 7] }), keys: tick => ({ right: tick > 12 }) },
  squeezed: { title: 'A block squeezes him against a wall', seconds: 1.9, still: .75, view: { ...VIEW, x: 2 }, level: () => page(({ put, move }) => { for (const y of [4, 5, 6]) put(TYPES.BLOCK, 9, y, 1); move([put(TYPES.BLOCK, 5, 6, 1)], 4, 0, [[7, 6]], 5); }, { x: 7 }) },
  flattened: { title: 'A block comes down on him', seconds: 1.6, still: .36, view: { ...VIEW, x: 2 }, level: () => page(({ put, move }) => move([6, 7, 8].flatMap(x => [2, 3].map(y => put(TYPES.BLOCK, x, y, 1))), 0, 5, [[7, 6]], 12), { x: 7 }) },
  onTop: { title: 'Onto a spike', seconds: 1.9, still: 1.05, view: { ...VIEW, x: 2 }, level: () => page(({ put }) => put(TYPES.SPIKE_UP, 7, 6), { x: 4 }), keys: tick => ({ right: tick > 12, jump: pressed(tick, 28) }) },
  hanging: { title: 'Up into spikes', seconds: 2.3, still: 1.9, view: { ...VIEW, x: 2, y: 2.2, height: 6 }, level: () => page(({ put }) => { put(TYPES.SPRING, 7, 6); for (const x of [6, 7, 8]) { put(TYPES.BLOCK, x, 2, 1); put(TYPES.SPIKE_DOWN, x, 3); } }, { x: 7, y: 5 }) },
  spikes: { title: 'Into spikes', seconds: 1.5, still: 1, view: { ...VIEW, x: 2 }, level: () => page(({ put }) => { for (const x of [8, 9]) put(TYPES.SPIKE_UP, x, 6); }, { x: 3 }), keys: tick => ({ right: tick > 12 }) },

  tears: { title: 'The floor tears out from under him', note: 'It holds him for a moment first, longer the slower it is.', seconds: 1.8, still: .8, view: { ...VIEW, x: 1, y: 1.6, height: 7 },
    level: () => page(({ at, move }) => move([4, 5, 6].flatMap(x => [7, 8, 9].map(y => at(x, y))), 5, -3, [[4, 6]], 6, true), { x: 1 }), keys: (tick, game) => ({ right: upTo(game, 5.4) }) },
  under: { title: 'A block slides out from under another', seconds: 2.4, still: .9, view: { x: 1, y: 2.4, width: 9, height: 5.6 },
    level: () => page(({ put, bury, move }) => { put(TYPES.BLOCK, 5, 4); move([bury(TYPES.BLOCK, 5, 4)], 2, 0, [[2, 6]], 2); }, { x: 2 }) },
  crushes: { title: 'A block lands on him', seconds: 1.8, still: .6, view: { ...VIEW, y: 1.6, height: 6.6 }, level: () => page(({ put, move }) => move([put(TYPES.BLOCK, 9, 6, 1)], -3, 0, [[6, 6]], 4, true), { x: 6 }) },
};

// The older rules next to the ones that new levels have.
export const SLIDE_OR_LIFT = [{ name: 'Slide', rules: 2 }, { name: 'Lift', rules: 2, lift: true }], LOOKS = [{ name: 'Before', picture: '/pencil-look.webp' }, { name: 'Now', rules: 2 }], DARK = [{ name: 'Night', rules: 2, theme: 'night' }, { name: 'Volcano', rules: 2, theme: 'volcano' }];
export const BOTH_RULES = [{ name: 'Before', rules: 1 }, { name: 'Now', rules: 2 }], NEW_RULES = [{ rules: 2 }];

const make = (tag, properties, ...children) => { const node = Object.assign(document.createElement(tag), properties); node.append(...children); return node; };
function begin(moment, column) {
  const level = moment.level(column); level.rules = column.rules;
  if (column.theme) level.theme = column.theme;
  const game = startGame(level);
  // Its title is beside the picture.
  return { game, shown: { ...level, name: '' }, stage: openStage(game), lit: new Set(), tick: 0 };
}
// Shows `moments` in `place`, each with a picture for every one of `columns`. Each plays over and over until it is paused.
export function showMoments(place, moments, { columns = NEW_RULES, heading = 'h3' } = {}) {
  const rows = moments.map(moment => {
    const pictures = make('div', { className: 'moment-pictures' }), row = { moment, time: 0, shown: -1, views: [] };
    row.views = columns.flatMap(column => {
      if (column.picture) { pictures.append(make('figure', {}, make('img', { src: column.picture, alt: `${moment.title}, ${column.name}` }), make('figcaption', {}, column.name))); return []; }
      const { view } = moment, canvas = make('canvas', { width: 480 * SHARP, height: Math.round(480 * SHARP * view.height / view.width), role: 'img', ariaLabel: [moment.title, column.name].filter(Boolean).join(', ') });
      const caption = make('figcaption', {}, column.name ?? '');
      pictures.append(make('figure', {}, canvas, ...(column.name ? [caption] : [])));
      return { column, canvas, caption, run: null };
    });
    row.box = make('section', { className: 'moment' }, ...(heading ? [make(heading, {}, moment.caption ?? moment.title)] : []), ...(moment.note ? [make('p', {}, moment.note)] : []), pictures);
    place.append(row.box); show(row, Math.round(moment.still / STEP));
    row.player = addPlayer(pictures, moment.title, passed => {
      row.time += passed;
      if (row.time > moment.seconds + HOLD) row.time = 0;
      const tick = Math.floor(Math.min(row.time, moment.seconds) / STEP);
      if (tick !== row.shown) show(row, tick);
    });
    return row;
  });
  function show(row, tick) {
    const { moment } = row, end = tick + Math.round((moment.from ?? 0) / STEP);
    for (const each of row.views) {
      each.column.prepare?.();
      if (!each.run || each.run.tick > end) each.run = begin(moment, each.column);
      const { run, canvas } = each, { game, stage, lit } = run;
      for (; run.tick < (run.hit === undefined ? end : end - STOP) && !(moment.shapes && run.touched); run.tick++) {
        if (run.tick === run.hit) { game.status = 'dead'; watchStep(stage, game, ...run.held); continue; }
        const before = beforeStep(game), keys = moment.keys?.(run.tick, game) ?? {};
        if (game.status === 'dead') playOn(game); else stepGame(game, keys);
        if (moment.stops && run.hit === undefined && game.status === 'dead') { game.status = 'playing'; run.hit = run.tick; run.held = [before, keys]; break; }
        // It stops right as he is hit, before his ink covers the shapes.
        if (moment.shapes && game.status === 'dead') { game.status = 'playing'; run.touched = true; break; }
        watchStep(stage, game, before, keys);
        for (const { type, id } of game.events) if (type === 'trigger') lit.add(id);
      }
      const ctx = canvas.getContext('2d');
      drawPage(ctx, run.shown, { mode: 'play', game, stage, view: moment.view, animationTime: end * STEP });
      if (moment.triggers) drawTriggers(ctx, run, moment.view);
      if (moment.shapes) drawShapes(ctx, { level: game.level, players: [game.player], objects: game.objects.values() }, moment.view);
    }
    row.shown = tick;
  }
  return { show(index, seconds) { rows[index].player.pause(); show(rows[index], Math.round(seconds / STEP)); }, stop() { for (const { player } of rows) player.remove(); } };
}
