import { SPEED_PRESETS, MIN_SPEED, MAX_SPEED, DEFAULT_SPEED, isMovable, targetSpeed, triggers, triggerItemKey } from './level.js';
import { connectionIndex, triggerConnections, triggerName } from './selection.js';
import { drawBrushIcon } from './draw.js';
import { $, make, makeButton, scrollListTo } from './elements.js';
import { createPicker } from './picker.js';

// Seconds across the whole ruler. Each splits into four round marks.
const TIME_SCALES = [.2, .4, .8, 2, 4, 8, 20, 40, 80, 200, 400];
const SNAP_PIXELS = 5;
const clampSpeed = speed => Math.min(MAX_SPEED, Math.max(MIN_SPEED, Math.round(speed)));
const tileDistance = ({ target, origin }) => Math.hypot(target.x - origin.x, target.y - origin.y);
const seconds = time => `${time < 1 ? Math.max(.01, time).toFixed(2) : time.toFixed(1)}s`;

// Elements stay in place while their order is unchanged, so an edit never replaces the control in use.
function arrange(parent, nodes) {
  if (nodes.length === parent.children.length && nodes.every((node, index) => parent.children[index] === node)) return;
  const focused = document.activeElement;
  parent.replaceChildren(...nodes);
  if (parent.contains(focused)) focused.focus({ preventScroll: true });
}

function numberField(label, commit, props) {
  const input = make('input', { type: 'number', step: 1, inputMode: 'numeric', ariaLabel: label, ...props });
  let current = null;
  const show = value => { current = value; input.value = value ?? ''; input.placeholder = value === null ? 'Mixed' : ''; };
  input.addEventListener('focus', () => input.select());
  input.addEventListener('change', () => { if (!commit(input.valueAsNumber)) show(current); });
  input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); input.blur(); } });
  return { input, show };
}

// Lists every trigger from left to right with the items it moves. Each bar shows how long a move takes. A `locked` sheet can be read but not changed.
// `isFolded` says whether a trigger shows only its name, and `fold` folds or opens the triggers with these IDs.
export function createCueSheet({ focusTrigger, preview, setRepeat, connect, disconnect, editConnection, highlightItem, isFolded, fold, locked = false }) {
  const list = $('cue-list'), ruler = $('cue-axis'), foldAll = $('fold-cues');
  const cues = new Map();
  let timeScale = 1, shown = '';

  function createRow(triggerId, itemKey) {
    let connection, distance = 0, dragged = null, look;
    const setSpeed = speed => editConnection(connection, 'speed', speed);
    const icon = make('canvas', { width: 60, height: 60, className: 'brush-icon', ariaHidden: 'true' }), name = make('span');
    const select = make('button', { type: 'button', className: 'cue-item', onclick: () => focusTrigger(triggerId, itemKey) }, icon, name);

    const offset = (field, label, [less, more, none]) => {
      const arrow = make('span', { ariaHidden: 'true' });
      const { input, show } = numberField(label, value => editConnection(connection, field, value));
      return { node: make('label', { className: 'offset' }, arrow, input), show(value) { show(value); arrow.textContent = value < 0 ? less : value > 0 ? more : none; } };
    };
    const across = offset('x', 'Horizontal offset', ['←', '→', '↔']), down = offset('y', 'Vertical offset', ['↑', '↓', '↕']);

    const ways = [['Slide', 'Stays flat on the page and hits what is in its way'], ['Lift', 'Comes up off the page and passes over everything until it lands']].map(([name, title], lift) =>
      makeButton(name, () => editConnection(connection, 'lift', !!lift), { title }));

    const presets = SPEED_PRESETS.map(([speed, title]) => {
      const label = `${title}, ${speed} cells per second${speed === DEFAULT_SPEED ? ' (default)' : ''}`;
      return makeButton(String(speed), () => setSpeed(speed), { title: label, ariaLabel: label, className: speed === DEFAULT_SPEED ? 'default' : '' });
    });
    const number = numberField('Speed (cells/s)', setSpeed, { min: MIN_SPEED, max: MAX_SPEED });

    const bar = make('div', { className: 'bar' }, make('span', { className: 'grip' })), time = make('output', { className: 'bar-time' });
    const lane = make('div', { className: 'lane', ariaHidden: 'true' });
    function showSpeed(speed, duration) {
      number.show(speed);
      SPEED_PRESETS.forEach(([value], index) => { presets[index].ariaPressed = speed === value; });
      const end = `${Math.min(100, duration / timeScale * 100)}%`;
      bar.style.width = time.style.left = end;
      time.textContent = seconds(duration);
      time.classList.toggle('inside', duration > timeScale * .86);
    }
    // The end of the bar follows the pointer and catches on the preset speeds.
    function drag(event) {
      const box = lane.getBoundingClientRect(), pixels = box.width / timeScale, x = Math.max(1, event.clientX - box.left);
      const gap = ([speed]) => Math.abs(distance / speed * pixels - x);
      const nearest = SPEED_PRESETS.reduce((best, preset) => gap(preset) < gap(best) ? preset : best);
      dragged = gap(nearest) < SNAP_PIXELS ? nearest[0] : clampSpeed(distance / x * pixels);
      showSpeed(dragged, distance / dragged);
    }
    lane.addEventListener('pointerdown', event => {
      if (locked || event.button || !distance) return;
      event.preventDefault();
      lane.setPointerCapture(event.pointerId);
      drag(event);
    });
    lane.addEventListener('pointermove', event => { if (dragged !== null) drag(event); });
    lane.addEventListener('pointerup', () => {
      if (dragged === null) return;
      const speed = dragged;
      dragged = null;
      setSpeed(speed);
    });
    lane.addEventListener('pointercancel', () => { dragged = null; showSpeed(connection.speed, connection.duration); });

    const remove = makeButton('×', () => disconnect(triggerId, connection), { className: 'remove', title: 'Remove', hidden: locked });
    const node = make('div', { className: 'cue-row' }, select,
      make('div', { className: 'cue-presets cue-way', role: 'group', ariaLabel: 'How it moves' }, ...ways),
      make('div', { className: 'cue-move' }, across.node, down.node),
      make('div', { className: 'cue-speed' }, make('div', { className: 'cue-presets', role: 'group', ariaLabel: 'Common speeds' }, ...presets), number.input),
      lane, remove);

    function update(next, chosen) {
      connection = next;
      const { item } = connection, [tile] = item.tiles;
      distance = Math.max(...connection.tiles.map(tileDistance));
      name.textContent = select.title = item.name;
      select.ariaLabel = `Edit connection to ${item.name}`;
      remove.ariaLabel = `Remove connection to ${item.name}`;
      const looks = [tile.type, tile.color, drawnFor.theme].join();
      if (looks !== look) { look = looks; drawBrushIcon(icon, tile.type, undefined, { level: drawnFor, color: tile.color }); }
      across.show(connection.dx); down.show(connection.dy);
      ways.forEach((way, lift) => { way.ariaPressed = connection.lift === !!lift; });
      showSpeed(connection.speed, connection.duration);
      node.classList.toggle('chosen', chosen);
      select.ariaPressed = chosen;
      if (distance) lane.replaceChildren(...SPEED_PRESETS.filter(([speed]) => distance / speed <= timeScale).map(([speed]) => {
        const tick = make('i', { className: 'tick' });
        tick.style.left = `${distance / speed / timeScale * 100}%`;
        return tick;
      }), bar, time);
      else lane.replaceChildren(make('span', { className: 'lane-empty' }, locked ? 'Stays where it is' : 'Drag it on the page to set where it goes'));
      lane.classList.toggle('empty', !distance);
    }
    function playhead(elapsed) {
      const { duration } = connection, playing = elapsed !== null && distance > 0;
      lane.classList.toggle('playing', playing);
      if (playing) lane.style.setProperty('--head', `${Math.min(elapsed, duration) / timeScale * 100}%`);
    }
    return { node, update, playhead, focus: () => select.focus({ preventScroll: true }) };
  }

  function createCue(id) {
    const rows = new Map();
    let trigger;
    const title = make('span'), select = make('button', { type: 'button', className: 'cue-name', onclick: () => focusTrigger(id) }, make('i', { ariaHidden: 'true' }, 'ϟ'), title);
    const play = makeButton('▶ Preview', () => preview(trigger));
    const repeat = make('input', { type: 'checkbox', onchange: () => setRepeat(trigger, repeat.checked) });
    const arrow = makeButton('', () => fold([id], arrow.ariaExpanded === 'true'), { className: 'fold' }), count = make('span', { className: 'cue-count' });
    const open = makeButton('＋ Add connection…', null, { className: 'add', ariaLabel: 'Add connection', hidden: locked });
    const add = createPicker(`add-connection-${id}`, 'Add connection', {
      open,
      pick(key) {
        connect(trigger, key);
        if (open.disabled) rows.get(key)?.focus();
      },
      point: highlightItem,
    });
    const body = make('div'), node = make('section', { className: 'cue' },
      make('header', {}, arrow, select, count, play, make('label', { className: 'check' }, repeat, 'Repeatable'), open), add.panel, body);

    function update({ trigger: next, name, connections }, items, active, selection, foldable) {
      const folded = foldable && isFolded(id);
      arrow.hidden = !foldable;
      arrow.ariaExpanded = !folded;
      arrow.ariaLabel = `Details of ${name}`;
      arrow.title = folded ? 'Open' : 'Fold';
      count.textContent = connections.length === 1 ? '1 connection' : `${connections.length || 'No'} connections`;
      node.classList.toggle('folded', folded);
      body.hidden = folded;
      trigger = next;
      title.textContent = name;
      node.ariaLabel = name;
      play.ariaLabel = `Preview ${name}`;
      play.disabled = !connections.some(({ duration }) => duration);
      repeat.checked = trigger.repeat;
      node.classList.toggle('active', active);
      select.ariaPressed = active;

      const targeted = new Set(trigger.targets.map(target => target.id));
      add.update(items.filter(item => item.tiles.some(tile => isMovable(tile.type) && !targeted.has(tile.id))).map(({ key, name }) => ({ key, name })));

      const keys = new Set(connections.map(({ item }) => item.key));
      for (const key of rows.keys()) if (!keys.has(key)) rows.delete(key);
      arrange(body, connections.map(connection => {
        const { item } = connection;
        if (!rows.has(item.key)) rows.set(item.key, createRow(id, item.key));
        const row = rows.get(item.key);
        row.update(connection, active && selection.has(item.key));
        return row.node;
      }));
    }
    function focus() { node.scrollIntoView({ block: 'nearest' }); select.focus({ preventScroll: true }); }
    return { node, update, focus, follow: add.follow, playhead: elapsed => { for (const row of rows.values()) row.playhead(elapsed); } };
  }

  let drawnFor;
  const empty = make('p', { className: 'cue-empty' }, locked ? 'This level has no triggers.' : 'No cues yet. Draw a Trigger on the page, then add what it should move.');

  function render(level, items, activeId, selection, crowded) {
    drawnFor = level;
    const byId = connectionIndex(items), leftEdge = trigger => Math.min(...trigger.cells.map(cell => cell.x));
    const next = [...triggers(level)].sort((a, b) => leftEdge(a) - leftEdge(b)).map(trigger => {
      const item = items.find(candidate => candidate.key === triggerItemKey(trigger));
      return {
        trigger, name: triggerName(item, trigger),
        connections: triggerConnections(trigger, byId).map(connection => ({
          ...connection, duration: Math.max(...connection.tiles.map(tile => tileDistance(tile) / targetSpeed(trigger, tile.target))),
        })),
      };
    });
    const longest = Math.max(0, ...next.flatMap(cue => cue.connections.map(({ duration }) => duration)));
    timeScale = TIME_SCALES.find(scale => scale >= longest * 1.05);
    ruler.replaceChildren(...[0, .25, .5, .75, 1].map(part => {
      const mark = make('span', {}, part ? `${+(timeScale * part).toFixed(2)}s` : 'Touch');
      mark.style.left = `${part * 100}%`;
      return mark;
    }));

    const ids = new Set(next.map(({ trigger }) => trigger.id)), foldable = crowded && ids.size > 1, anyOpen = [...ids].some(id => !isFolded(id));
    foldAll.hidden = !foldable;
    foldAll.ariaExpanded = anyOpen;
    foldAll.ariaLabel = foldAll.title = anyOpen ? 'Fold all triggers' : 'Open all triggers';
    foldAll.onclick = () => fold([...ids], anyOpen);
    for (const id of cues.keys()) if (!ids.has(id)) cues.delete(id);
    arrange(list, next.length ? next.map(cue => {
      const { id } = cue.trigger;
      if (!cues.has(id)) cues.set(id, createCue(id));
      cues.get(id).update(cue, items, id === activeId, selection, foldable);
      return cues.get(id).node;
    }) : [empty]);
    if (locked) for (const control of list.querySelectorAll('input, .cue-presets button')) control.disabled = true;
    reveal(`${activeId} ${[...selection]}`);
  }

  function reveal(state) {
    if (state === shown) return;
    shown = state;
    const target = list.querySelector('.cue-row.chosen') ?? list.querySelector('.cue.active');
    if (target) scrollListTo(list, target);
  }

  // An open list stays with its button when the page scrolls or either one changes size.
  const follow = () => { for (const cue of cues.values()) cue.follow(); };
  window.addEventListener('scroll', follow, true);
  visualViewport.addEventListener('resize', follow);
  new ResizeObserver(follow).observe(list);

  return { render, focus: id => cues.get(id)?.focus(), playhead: (id, elapsed) => cues.get(id)?.playhead(elapsed) };
}
