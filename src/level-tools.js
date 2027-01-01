// A small toolbar for admins, over any level that is played or replayed. It lights up triggers, outlines what touches what and shows the level in
// another theme. Nothing about the level changes. `main.js` loads it for admins alone.
import { drawPage } from './draw.js';
import { drawShapes, drawTriggers } from './shapes.js';
import { THEMES } from './themes.js';
import './level-tools.css';

const KEY = 'margin-of-error:level-tools';
const SHOWS = { triggers: 'Triggers', shapes: 'Hit shapes' };
const make = (tag, properties, ...children) => { const node = Object.assign(document.createElement(tag), properties); node.append(...children); return node; };
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };

// `redraw` is called after every choice. Gives what draws the page in place of `drawPage`.
export function openLevelTools(actions, map, redraw) {
  const choices = { open: false, theme: '', show: [], ...read() }, address = new URL(location), asked = address.searchParams.get('show');
  // An address can turn them on, as in `?show=triggers,shapes`.
  if (asked !== null) {
    Object.assign(choices, { open: true, show: asked.split(',').filter(name => name in SHOWS) });
    localStorage.setItem(KEY, JSON.stringify(choices)); address.searchParams.delete('show'); history.replaceState(history.state, '', address);
  }
  const open = make('button', { type: 'button', id: 'level-tools-open', className: 'quiet square', ariaLabel: 'Level tools', title: 'Level tools, for admins only' });
  open.innerHTML = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/></svg>';
  const bar = make('div', { id: 'level-tools', role: 'group', ariaLabel: 'Level tools' }), colors = make('select', { ariaLabel: 'Theme' }, new Option('Its own theme', ''), ...Object.entries(THEMES).map(([id, { name }]) => new Option(name, id)));
  const toggles = Object.entries(SHOWS).map(([name, label]) => { const button = make('button', { type: 'button' }, label); button.addEventListener('click', () => set({ show: choices.show.includes(name) ? choices.show.filter(each => each !== name) : [...choices.show, name] }, button)); return [name, button]; });
  bar.append(...toggles.map(([, button]) => button), colors);
  function set(next, from) {
    Object.assign(choices, next); localStorage.setItem(KEY, JSON.stringify(choices));
    // The next press of Space is a jump.
    from?.blur(); update(); redraw();
  }
  function update() {
    bar.hidden = !choices.open; open.ariaExpanded = String(choices.open); colors.value = choices.theme;
    for (const [name, button] of toggles) button.ariaPressed = String(choices.show.includes(name));
  }
  open.addEventListener('click', () => set({ open: !choices.open }, open));
  colors.addEventListener('change', () => set({ theme: colors.value }, colors));
  // Every open tab shows the same.
  addEventListener('storage', event => { if (event.key === KEY) { Object.assign(choices, read()); update(); redraw(); } });
  actions.append(open); map.before(bar); update();

  const dressed = new WeakMap();
  // The same level always gives the same copy, so its pictures can be kept.
  function inColors(level) {
    if (!choices.theme) return level;
    const known = dressed.get(level);
    if (known?.theme === choices.theme && known.version === level.layers) return known.copy;
    const copy = { ...level, theme: choices.theme }; dressed.set(level, { theme: choices.theme, version: level.layers, copy });
    return copy;
  }
  return function draw(ctx, level, options) {
    if (!choices.open) { drawPage(ctx, level, options); return; }
    const shown = inColors(level), { game, recap } = options, view = { x: 0, y: 0, width: level.width, height: level.height };
    drawPage(ctx, shown, options);
    ctx.save();
    if (choices.show.includes('triggers')) {
      // One that goes off once stays lit, and one that repeats is lit while he is in it.
      const now = game && !recap ? [...game.playerContacts].flatMap(key => game.byCell.get(key) ?? []).map(({ id }) => id) : [];
      drawTriggers(ctx, { shown, lit: new Set([...(recap ? [] : game?.fired ?? []), ...now]), kinds: true }, view);
    }
    if (choices.show.includes('shapes')) {
      // A replay has every try on one page. Things are where the last of them has them.
      const at = object => [...recap.terrain.get(object.id)?.values() ?? []].at(-1);
      if (recap) drawShapes(ctx, { level, players: recap.ghosts, objects: level.layers.flatMap(layer => layer.objects).map(object => ({ ...object, ...at(object) })) }, view);
      else if (game) drawShapes(ctx, { level, players: [game.player], objects: game.objects.values() }, view);
    }
    ctx.restore();
  };
}
