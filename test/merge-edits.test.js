import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeEdits, undoEdit } from '../src/merge-edits.js';
import { emptyLevel, paintObject, paintTrigger, addLayer, eraseCell, TYPES } from '../src/level.js';
import { parseLevel, stringifyLevel } from '../src/format.js';

function edit(base, change) {
  const draft = structuredClone(base);
  change(draft, draft.layers[0]);
  return draft;
}
const merge = (...versions) => parseLevel(mergeEdits(...versions.map(stringifyLevel)));

test('moving one tile and erasing another keeps concurrent rotations, labels and trigger connections', () => {
  const base = emptyLevel();
  const a = paintObject(base, 1, TYPES.SPIKE_UP, 2, 3), b = paintObject(base, 1, TYPES.BLOCK, 3, 4);
  const c = paintObject(base, 1, TYPES.BLOCK, 4, 4);
  const trigger = paintTrigger(base, 2, 5, 5);
  trigger.targets.push({ id: a.id, x: 10, y: 10 });
  const local = edit(base, (map, layer) => {
    layer.objects[0].x = 6;
    eraseCell(map, 1, 3, 4);
    map.names = { [`o:${a.group}`]: 'Spike' };
    map.layers[1].triggers[0].repeat = true;
  });
  const remote = edit(base, (map, layer) => {
    layer.objects[0].type = TYPES.SPIKE_RIGHT;
    map.names = { [`o:${c.group}`]: 'Block' };
    map.layers[1].triggers[0].targets.push({ id: b.id, x: 9, y: 5 }, { id: c.id, x: 10, y: 6 });
  });
  const combined = merge(base, local, remote);
  assert.deepEqual(combined.layers[0].objects, [{ ...a, x: 6, type: TYPES.SPIKE_RIGHT }, c]);
  assert.deepEqual(combined.names, { ...local.names, ...remote.names });
  assert.deepEqual(combined.layers[1].triggers[0], { ...trigger, repeat: true, targets: [...trigger.targets, { id: c.id, x: 10, y: 6 }] });
});

test('new rules survive an edit that another player makes meanwhile', () => {
  const base = { ...emptyLevel(), rules: 1 };
  assert.equal(merge(base, edit(base, map => { map.rules = 2; }), edit(base, map => { map.name = 'Renamed'; })).rules, 2);
});

test('two players can change the colors at once', () => {
  const base = emptyLevel(), block = paintObject(base, 1, TYPES.BLOCK, 2, 2);
  const combined = merge(base, edit(base, map => { map.theme = 'night'; }), edit(base, (map, layer) => { layer.objects[0].color = 1; }));
  assert.equal(combined.theme, 'night');
  assert.deepEqual(combined.layers[0].objects, [{ ...block, color: 1 }]);
});

test('the later pending write wins only the contested title and tile', () => {
  const base = emptyLevel();
  const local = edit(base, map => { map.name = 'Later'; paintObject(map, 1, TYPES.COIN, 2, 2); });
  const remote = edit(base, map => {
    map.name = 'Earlier'; map.note = 'Look up';
    paintObject(map, 1, TYPES.BLOCK, 2, 2);
    paintObject(map, 1, TYPES.SPRING, 3, 3);
  });
  const result = merge(base, local, remote);
  assert.equal(result.name, 'Later');
  assert.equal(result.note, 'Look up');
  assert.deepEqual(result.layers[0].objects.map(item => item.type), [TYPES.SPRING, TYPES.COIN]);
});

test('careful merging gives nothing when one side would have to win', () => {
  const base = emptyLevel(), careful = (local, remote) => mergeEdits(...[base, local, remote].map(stringifyLevel), undefined, true);
  const named = name => edit(base, map => { map.name = name; }), tile = (type, x) => edit(base, map => { paintObject(map, 1, type, x, 2); });
  assert.equal(careful(named('Here'), named('There')), undefined);
  assert.equal(careful(tile(TYPES.COIN, 2), tile(TYPES.BLOCK, 2)), undefined);
  assert.ok(careful(named('Same'), named('Same')));
  const both = parseLevel(careful(tile(TYPES.COIN, 2), tile(TYPES.BLOCK, 7)));
  assert.deepEqual(both.layers[0].objects.map(({ type }) => type).sort(), [TYPES.COIN, TYPES.BLOCK].sort());
});

test('separate new layers survive, while deleting a layer someone else edited needs a copy', () => {
  const base = emptyLevel();
  const local = edit(base, map => addLayer(map, 'Walk'));
  const remote = edit(base, map => { addLayer(map, 'Jump'); paintObject(map, 1, TYPES.COIN, 2, 2); });
  assert.deepEqual(merge(base, local, remote).layers.map(layer => layer.name), ['Graphite', 'Triggers', 'Walk', 'Jump']);
  local.layers.shift();
  assert.equal(mergeEdits(...[base, local, remote].map(stringifyLevel)), undefined);
});

test('undo removes only my work, and redo preserves edits made after undo', () => {
  const before = emptyLevel();
  const after = edit(before, map => { map.note = 'My note'; paintObject(map, 1, TYPES.COIN, 1, 2); });
  const peer = edit(after, map => { map.note = 'Their note'; paintObject(map, 1, TYPES.BLOCK, 2, 3); });
  const undone = undoEdit({ before, after }, peer);
  assert.equal(undone.note, 'Their note');
  assert.deepEqual(undone.layers[0].objects, peer.layers[0].objects.slice(1));
  const later = edit(undone, map => { map.name = 'Next'; });
  const redone = undoEdit({ before: peer, after: undone }, later);
  assert.equal(redone.name, 'Next');
  assert.equal(redone.note, 'Their note');
  assert.deepEqual(redone.layers[0].objects, peer.layers[0].objects);
});
