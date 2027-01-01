import { isMovable, isUnique, nextId, objectKey, triggerItemKey } from './level.js';
import { parseLevel, stringifyLevel, validateLevel } from './format.js';

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const byId = item => item.id;
const cell = item => `${item.x},${item.y}`;
const index = (items, key = byId) => new Map(items.map(item => [key(item), item]));

// Apply just the fields changed since the common base. Pending local changes are the next write.
function fields(base, local, remote, keys) {
  const out = { ...remote };
  for (const key of keys) {
    if (same(base[key], local[key])) continue;
    if (local[key] === undefined) delete out[key]; else out[key] = local[key];
  }
  return out;
}

function rows(base, local, remote, key = byId, combine = (_, item) => item) {
  const before = index(base, key), mine = index(local, key), out = index(remote, key);
  for (const id of before.keys()) if (!mine.has(id)) out.delete(id);
  for (const [id, item] of mine) {
    if (same(before.get(id), item)) continue;
    out.set(id, before.has(id) && out.has(id) ? combine(before.get(id), item, out.get(id)) : item);
  }
  return [...out.values()];
}

// Two clients can allocate the same new ID. References, groups, names and local history must move with it.
function ids(level) {
  const used = new Set();
  for (const layer of level.layers) {
    used.add(layer.id);
    for (const item of [...layer.objects, ...layer.triggers]) {
      used.add(item.id);
      if (item.group) used.add(item.group);
    }
  }
  return used;
}

export const renameKey = (key, changes) => key.replace(/\d+$/, id => changes.get(Number(id)) ?? id);

export function renameIds(level, changes) {
  const move = id => changes.get(id) ?? id;
  for (const layer of level.layers) {
    layer.id = move(layer.id);
    for (const item of [...layer.objects, ...layer.triggers]) {
      item.id = move(item.id);
      if (item.group) item.group = move(item.group);
      for (const target of item.targets ?? []) target.id = move(target.id);
    }
  }
  if (level.names) level.names = Object.fromEntries(Object.entries(level.names).map(([key, name]) => [renameKey(key, changes), name]));
}

function entities(level, kind) {
  return level.layers.flatMap(layer => layer[kind].map(item => ({ ...item, layer: layer.id })));
}

function mergeEntity(base, local, remote) {
  // A replacement can reuse the ID of the last tile or trigger that was erased.
  if (!!local.cells !== !!base.cells || !!local.cells !== !!remote.cells) return local;
  const item = fields(base, local, remote, ['group', 'type', 'color', 'speed', 'repeat']);
  if (local.layer !== base.layer) item.layer = local.layer;
  if (local.cells) {
    item.cells = rows(base.cells, local.cells, remote.cells, cell);
    item.targets = rows(base.targets, local.targets, remote.targets);
  } else if (local.x !== base.x || local.y !== base.y) {
    item.x = local.x; item.y = local.y;
  }
  return item;
}

function positions(items) {
  const result = new Map();
  for (const item of items) for (const point of item.cells ?? [item]) result.set(`${item.layer}/${cell(point)}`, item.id);
  return result;
}

function mergeLayers(base, local, remote) {
  // Removing a whole layer while another player works in it needs a separate copy.
  const mine = index(local.layers), theirs = index(remote.layers);
  for (const layer of base.layers) {
    const a = mine.get(layer.id), b = theirs.get(layer.id);
    if ((!a && b && !same(b, layer)) || (!b && a && !same(a, layer))) throw new Error('Edited layer removed');
  }
  const result = rows(base.layers, local.layers, remote.layers, byId, (a, b, c) => fields(a, b, c, ['name']));
  const order = index(result);
  const layers = same(base.layers.map(byId), local.layers.map(byId)) ? result :
    [...local.layers.filter(layer => order.has(layer.id)), ...result.filter(layer => !mine.has(layer.id))];
  return layers.map(({ id }) => ({ id, name: order.get(id).name, objects: [], triggers: [] }));
}

function combine(base, local, remote) {
  const level = fields(base, local, remote, ['rules', 'name', 'note', 'song', 'theme', 'width', 'height']);
  level.layers = mergeLayers(base, local, remote);
  const layers = index(level.layers);
  const collect = data => ['objects', 'triggers'].flatMap(kind => entities(data, kind));
  const previous = collect(base), pending = collect(local), fromServer = collect(remote);
  const before = positions(previous), ours = positions(pending);
  const original = index(previous), mine = index(pending);
  const merged = rows(previous, pending, fromServer, byId, mergeEntity);
  const changed = id => mine.has(id) && !same(original.get(id), mine.get(id));
  const unique = new Map(), occupied = new Map();
  // A moved or painted tile wins at its destination. An eraser also clears a concurrent replacement.
  for (const item of merged) {
    const { id, type } = item;
    if (isUnique(type) && (!unique.has(type) || changed(id))) unique.set(type, id);
    for (const point of item.cells ?? [item]) {
      const key = `${item.layer}/${cell(point)}`;
      if (before.has(key) && !ours.has(key)) continue;
      if (!occupied.has(key) || ours.get(key) === id && changed(id)) occupied.set(key, id);
    }
  }
  const targets = new Set(), names = new Set();
  for (const { layer, ...item } of merged) {
    const keep = point => occupied.get(`${layer}/${cell(point)}`) === item.id;
    if (item.cells) {
      item.cells = item.cells.filter(keep);
      if (!item.cells.length) continue;
      layers.get(layer).triggers.push(item);
      names.add(triggerItemKey(item));
    } else if (keep(item) && (!isUnique(item.type) || unique.get(item.type) === item.id)) {
      layers.get(layer).objects.push(item);
      names.add(objectKey(item.group));
      if (isMovable(item.type)) targets.add(item.id);
    }
  }
  for (const layer of level.layers) for (const trigger of layer.triggers) {
    trigger.targets = trigger.targets.filter(target => targets.has(target.id));
  }
  const labels = fields(base.names ?? {}, local.names ?? {}, remote.names ?? {}, names);
  level.names = Object.fromEntries(Object.entries(labels).filter(([key]) => names.has(key)));
  if (!Object.keys(level.names).length) delete level.names;
  return validateLevel(level);
}

// Gives new numbers to what `level` has beyond `base` wherever `other` uses the same ones. Gives the changes.
function settleIds(level, base, other) {
  const known = ids(base), taken = ids(other), changes = new Map();
  let fresh = Math.max(nextId(other), nextId(level));
  for (const id of ids(level)) if (!known.has(id) && taken.has(id)) changes.set(id, fresh++);
  if (changes.size) renameIds(level, changes);
  return changes;
}

// The same text for the same level, whichever order its things are in.
function inOrder(level) {
  const sorted = (items, key = byId) => items.toSorted((a, b) => key(a) < key(b) ? -1 : 1);
  return stringifyLevel({ ...level, names: Object.fromEntries(Object.entries(level.names ?? {}).sort()), layers: level.layers.map(layer => ({
    ...layer, objects: sorted(layer.objects), triggers: sorted(layer.triggers).map(trigger => ({ ...trigger, cells: sorted(trigger.cells, cell), targets: sorted(trigger.targets) })),
  })) });
}

// Gives nothing when the two can't be combined. With `careful`, that includes edits of the same tile or field, where one would have to win.
export function mergeEdits(baseText, localText, remoteText, onRename, careful = false) {
  if (!baseText) return;
  try {
    const [base, local, remote] = [baseText, localText, remoteText].map(parseLevel);
    const changes = settleIds(local, base, remote), combined = combine(base, local, remote), text = stringifyLevel(combined);
    if (careful && inOrder(combined) !== inOrder(combine(base, remote, local))) return;
    if (changes.size) onRename?.(changes);
    return text;
  } catch { return undefined; }
}

// Replay changes made since a local action onto the state just before it, preserving newer edits.
export function undoEdit({ before, after }, current) {
  if (same(after, current)) return before;
  try {
    const restore = structuredClone(before);
    settleIds(restore, after, current);
    return combine(after, current, restore);
  } catch { return current; }
}
