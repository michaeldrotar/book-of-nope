import './style.css';
import { sharedKey } from 'stubworks/keys';
import { openLoop } from 'stubworks/loop';
import { BUTTON, buttonsOf, openPads } from 'stubworks/pad';
import { $, ask, make, makeButton, scrollListTo } from './elements.js';
import {
  RULES, TYPES, TYPE_NAMES, MAX_DIMENSION, MAX_ITEM_NAME, MAX_LAYERS, MAX_PAGE_NOTE, cloneLevel, nextId, addLayer,
  layerById, triggers, occupied, objectKey, triggerKey, triggerItemKey, cellKey, findObject,
  isMovable, brushType, canRotateTile, rotation, turnTile, paintObject, paintTrigger, repaintBlock, switchColor, extendTrigger, eraseCell, removeSelection, moveSelection, selectedObjects, layerShift, moveSelectionLayers,
  findTrigger, destination, moveDestinations, connectSelection, validDestination, validPlacement, MIN_SPEED, MAX_SPEED, SONGS, playabilityIssues, triggerConflicts,
  targetSpeed, layerSummary, nameItem,
} from './level.js';
import { validateLevel, stringifyLevel, gameplayText, parseLevel, unpackLevel, encodeLevel } from './format.js';
import { layerItems, namedItems, newestFirst, triggerName, box, itemsInBox, groupingAction, regroup, mergePaintedGroups, copyItems, pasteItems } from './selection.js';
import { copyLevel } from './copy.js';
import { holdOf, playOn, startGame, stepGame, STEP } from './engine.js';
import { createCueSheet } from './cues.js';
import { openFolds } from './folds.js';
import { createPicker } from './picker.js';
import { openSound, replayCues } from './sound.js';
import { MUSIC } from './soundtrack.js';
import { beforeStep, openStage, trip, waking, watchStep } from './stage.js';
import { CELL, drawPage, drawBrushIcon, drawLayerThumbnail, endingLayout, sheetTint, themeOf } from './draw.js';
import { mostDistinct } from './distinct.js';
import { drawEnding, planEnding, progress } from './ending.js';
import { MAX_SPLAT, beginAttempt, recordAttempt, finishAttempt, prepareInk } from './replay.js';
import { encodeReplay, REPLAY_EXTENSION, replayLink } from './replay-format.js';
import { inEditor, listAround, mapAt, pageAt, starterAt } from './routes.js';
import { cloudReady, errorText, listLink, loadMap, mapLink, openMap, showLink, showMapPeople, viewLink } from './cloud.js';
import { COMES_BACK, keepTrying, noConnection, offline, tryNow } from './connection.js';
import { leaderboard } from './leaderboard.js';
import { openPlacing } from './placing.js';
import { noteTry } from './plays.js';
import { reportLevel } from './report.js';
import { showAddToList } from './add-to-list.js';
import { listJourney, mapJourney, starterJourney } from './journey.js';
import { loadStep } from './list-data.js';
import { myReplays } from './my-replays.js';
import { openReplayText, replayAddress, uploadReplay } from './online-replays.js';
import { isOldCode } from './old-codes.js';
import { canOpen, openFile, openText } from './open.js';
import { api } from '../convex/_generated/api.js';
import { mergeEdits, renameIds, renameKey, undoEdit } from './merge-edits.js';
import { showEarlierVersions } from './earlier-versions.js';
import { manageAccess } from './map-access.js';
import { canEdit as canEditDraft, canShare, roles } from './roles.js';
import { songArt } from './song-art.js';
import { accountMenuOpen, followUser, isAdmin, lastPlayer, openAs, refreshProfile, sessionOnceConnected, signIn } from './session.js';
import { createSync, placeholder, SHARED_DELAY, unsaved } from './sync.js';
import { blankLevel, findPage, firstLevel, idOf, isBeaten as beatenIn, joinAccount, joiningNews, pageDraft, readNotebook, sinceJoining, writeNotebook } from './notebook.js';
import { attachMenu, moveFocus, say, shareLink } from './menu.js';
import { olderRules, showOlderRules } from './older-rules.js';
import { loadMainLevel } from './main-game.js';
import { addSettings, rate } from './frame-rate.js';
import { showSite } from './site.js';
import { FEWEST, attemptsToShow, learnPace } from './pace.js';
import { openPad } from './pad.js';
import { sampleLevel } from './starters.js';
import { DEFAULT_THEME, THEMES } from './themes.js';
import { drew, endTry, failed, playTested, startLevel, startLevelAgain, step, track, used, usedController, whenLeaving } from './analytics.js';

const canvas = $('page'), ctx = canvas.getContext('2d');
const pageNote = $('page-note');
pageNote.maxLength = MAX_PAGE_NOTE;
// A drawing of each song: footsteps, rain and a key to wind up.
const songButtons = new Map(SONGS.map(id => [id, make('button', { type: 'button', innerHTML: songArt(id) }, MUSIC[id].name)]));
$('songs').append(...songButtons.values());
const themeButtons = new Map(Object.entries(THEMES).map(([id, { name, page, block, other, danger }]) =>
  [id, make('button', { type: 'button' }, make('i', { style: `--paper:${page};--block:${block};--other:${other};--danger:${danger}` }), name)]));
$('themes').append(...themeButtons.values());
const discarded = $('discarded-page'), reducedMotion = matchMedia('(prefers-reduced-motion: reduce)'), canHover = matchMedia('(hover: hover)');
const TEAR_TIME = .28;
// There is time to take in where all his ink went. After `HURRY`, a fresh press of any control goes on sooner.
const LINGER_TIME = 1.4, HURRY = .3;
const SKIP_WRITE_TIME = .09, CIRCLE_TIME = .21;
const skipEnding = $('skip-replay'), watchEnding = $('watch-replay'), retryLevel = $('retry-level');
const params = new URLSearchParams(location.search);
const standalone = !inEditor(location), replayPage = pageAt(location) === 'replay';
if (standalone) document.body.classList.add('playing', 'standalone');
// The map of the main game that this address plays.
const starter = starterAt(location), starterLevel = starter && await loadMainLevel(starter);
// The game may have changed since the link was made.
if (starter && !starterLevel) { location.replace('/play'); await new Promise(() => {}); }
// The level that a player signed in to publish.
const PUBLISHING = 'margin-of-error:publishing';
// The last player to sign in on this device. Their maps show right away, while sign-in is still loading.
let account = standalone ? null : lastPlayer();
const accountAtStart = account;
let sync = null, cloud = null, player = null;
const removed = new Set();
const notebook = standalone ? null : openNotebook();
// Opens one of the maps in the notebook, ready to edit.
function openOwnMap(id) {
  const index = notebook ? findPage(notebook.pages, id) : -1;
  if (index < 0) return false;
  notebook.active = index;
  return true;
}
const address = mapAt(location);
// Older links hold the map's own ID, so they open it without asking the server.
const linkedMap = address && !openOwnMap(address) ? await openSharedMap() : null;
const sharedMap = linkedMap && !openOwnMap(linkedMap.page) ? linkedMap : null;
// What a map that is played as part of something leads on to.
let journey = starter ? starterJourney(starter) : !standalone || !sharedMap ? null : sharedMap.step ? listJourney(sharedMap.page, sharedMap.step) : mapJourney(sharedMap.page);
const onward = journey && $(journey.button), endingButtons = [skipEnding, watchEnding, retryLevel, ...(onward ? [onward] : [])];
// Someone else's map in the editor can be looked at and played, but not changed or saved.
const viewing = !!sharedMap && !standalone;
const keys = new Set(), brushDirections = new Map();
const { pages, active } = standalone || viewing ? { pages: [pageDraft(sharedMap?.level ?? starterLevel ?? sampleLevel(), sharedMap && { id: sharedMap.page })], active: 0 } : notebook;
let pageIndex = active;
let { level, activeLayer, undo, redo } = pages[pageIndex];
let tool = viewing ? 'select' : 'paint', brush = TYPES.BLOCK, blockColor = 0, mode = 'edit', selection = new Set(), layerView = 'stack';
let triggerId = null, gesture = null, drag = null, hover = null, game = null, stage, deaths = 0, dirty = true;
let marquee = null, layerDrag = null, itemDrag = null, layerRangeAnchor = null, treeRevision = 0, renderedTree = -1;
let clickedTrigger = null;
let canvasView = { x: 0, y: 0, width: level.width, height: level.height };
let playingReplayMap = false;
let attempt = null, attempts = [], tear = null, recap = null, replayReturn = null;
let preview = null;
let sidePanel = 'layers';
let message = viewing ? 'Select anything to see how it works, or play test it.' : 'Draw a floor, a door and an ink blob, then play test it.', fileBusy = false;
let inTheWay = [];
const sound = openSound({ onSilence: silenced => setMessage(silenced ? 'Sound muted.' : 'Sound on.') }), loop = openLoop(frame, rate);
$('topline').querySelector('.topline-actions').append(sound.controls);
// Whether this page plays a level, which a page of replays does once the player picks one to play.
const playsLevel = () => standalone && !replayReturn && (!replayPage || playingReplayMap);
const playTesting = () => !standalone && mode === 'play' && !replayReturn;
const settings = addSettings(() => playsLevel() ? { label: 'Leave level', href: $('back').href } : playTesting() && { label: 'Leave play test', act: exitPlay });

async function openSharedMap() {
  const list = standalone && listAround(location);
  async function find() {
    // The account may have a map that this browser doesn't.
    let problem;
    const draft = !standalone && lastPlayer() ? await openAs(api.maps).then(server => server?.ask('draft', { page: address })).catch(error => { problem = error; }) : null;
    if (draft && canEditDraft(draft.role)) {
      const level = unpackLevel(new Uint8Array(draft.data)), { page: id, revision, beaten } = draft;
      notebook.pages.push(pageDraft(level, { id, revision, beaten, text: stringifyLevel(level), known: true }, beaten));
      openOwnMap(id);
      return false;
    }
    if (draft && params.has('draft')) {
      const map = openMap(draft);
      return { ...map, title: map.level.name, draft: true };
    }
    // Without its list, the map still plays by itself.
    const [map, step] = await Promise.all([loadMap(address), list ? loadStep(list, address).catch(() => null) : null]);
    if (!map && problem) throw problem;
    return map && { ...map, step };
  }
  // The address stays as it is until somebody knows what it opens.
  const note = make('p', { className: 'no-connection', role: 'status' });
  try {
    const found = await keepTrying(find, () => { note.textContent = noConnection('The level opens by itself once you’re connected.'); document.querySelector('.workbench').append(note); });
    if (found !== null) return found || null;
  } catch { /* The gallery or the list says that the map didn't open. */ } finally { note.remove(); }
  location.replace(`${list ? listLink(list) : standalone ? '/levels' : '/me'}?missing=1`);
  return new Promise(() => {});
}

function openNotebook() {
  joinAccount(account, sessionStorage.getItem(PUBLISHING));
  const notebook = readNotebook(account);
  removed.clear();
  for (const id of notebook.removed) removed.add(id);
  if (account) for (const page of notebook.pages) page.cloud ??= unsaved();
  if (params.get('new') === '1') startNew(notebook);
  if (!notebook.pages.length) notebook.pages.push(account ? emptyAccountMap() : pageDraft(firstLevel()));
  return notebook;
}

// `/editor?new=1` starts a blank map. An untouched blank one does just as well.
function startNew(notebook) {
  const { pages } = notebook;
  params.delete('new');
  history.replaceState(null, '', location.pathname);
  used('new map');
  const blank = stringifyLevel(blankLevel()), index = pages.findIndex(page => stringifyLevel(page.level) === blank);
  notebook.active = index < 0 ? pages.push(pageDraft(blankLevel(), account && unsaved())) - 1 : index;
}

function emptyAccountMap() {
  const level = blankLevel();
  return pageDraft(level, placeholder(stringifyLevel(level)));
}

function syncPage() {
  Object.assign(pages[pageIndex], { level, activeLayer });
}

function storeDraft(edited = true) {
  storeNotebook();
  if (edited) signalEdit();
  sync?.edited();
}
function storeNotebook() {
  if (viewing) return false;
  syncPage();
  return storePages(pages, pageIndex);
}
function storePages(pages, active) {
  const stored = writeNotebook(account, { pages, active, removed });
  if (!stored) message = 'This browser couldn’t save the level. Choose Share, then Save .moe file to keep it.';
  return stored;
}
function levelOf(page) { return page === activePage() ? level : page.level; }
function textOf(page) { return stringifyLevel(levelOf(page)); }
function isBeaten(page) { return beatenIn(page, levelOf(page)); }
function canEdit() { return mode === 'edit' && !viewing; }
// Nothing is being played, opened or drawn.
function idle() { return mode === 'edit' && !fileBusy && !gesture; }
function setMessage(text) { message = text; $('message').textContent = text; }
function invalidate() { dirty = true; loop.wake(); }
function currentTrigger() { return triggerId === null ? null : findTrigger(level, triggerId); }
function selectedTrigger() {
  if (selection.size !== 1) return null;
  const chosen = triggers(level).filter(trigger => selection.has(triggerItemKey(trigger)));
  return chosen.length === 1 ? chosen[0] : null;
}
function setActiveTrigger(trigger) { triggerId = trigger?.id ?? null; }
function updateActiveTrigger() {
  const chosen = selectedTrigger();
  if (chosen || tool !== 'trigger') setActiveTrigger(chosen);
}
function resetSelection() {
  selection.clear(); setActiveTrigger(null); mode = 'edit';
  if (tool === 'trigger') tool = 'select';
  drag = null; gesture = null; hover = null; marquee = null; layerRangeAnchor = null;
}
// Leaves out what is no longer in the level, or on the one layer that shows.
function keepSelected(items) {
  const keys = new Set(items.map(item => item.key));
  selection = new Set([...selection].filter(key => keys.has(key)));
}
function validLayer() {
  if (!layerById(level, activeLayer)) activeLayer = level.layers[0].id;
}
function hiddenInView() {
  return new Set(layerView === 'solo' ? level.layers.filter(l => l.id !== activeLayer).map(l => l.id) : []);
}
// A canvas that changes size is blank until it is drawn again.
let cleared = false;
function resizeCanvas(page) {
  let x = 0, y = 0, right = page.width, bottom = page.height;
  if (mode === 'edit') {
    const margin = 4;
    x -= margin; y -= margin; right += margin; bottom += margin;
    const include = ({ x: column, y: row }) => {
      x = Math.min(x, column - 1); y = Math.min(y, row - 1);
      right = Math.max(right, column + 2); bottom = Math.max(bottom, row + 2);
    };
    for (const layer of page.layers) {
      for (const object of layer.objects) include(object);
      for (const trigger of layer.triggers) for (const target of trigger.targets) include(target);
    }
  }
  canvasView = { x, y, width: right - x, height: bottom - y };
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const pixelsPerCell = CELL * dpr * Math.min(1, MAX_DIMENSION / Math.max(canvasView.width, canvasView.height));
  const w = canvasView.width * pixelsPerCell, h = canvasView.height * pixelsPerCell;
  if (canvas.width !== Math.round(w) || canvas.height !== Math.round(h)) { canvas.width = Math.round(w); canvas.height = Math.round(h); cleared = true; }
  canvas.style.aspectRatio = `${canvasView.width} / ${canvasView.height}`;
  $('paper-wrap').style.setProperty('--aspect', canvasView.width / canvasView.height);
  invalidate();
}
function recordChange(before, text) {
  if (JSON.stringify(before) === JSON.stringify(level)) return false;
  undo.push({ before, after: cloneLevel(level) }); if (undo.length > 80) undo.shift(); redo.length = 0;
  if (text) message = text;
  treeRevision++;
  storeDraft(); refresh(); return true;
}
function change(action, resultMessage) {
  if (viewing) return false;
  const before = cloneLevel(level); action(); return recordChange(before, resultMessage);
}
function restoreHistory(source, target) {
  if (!source.length || mode === 'play') return;
  const previousTriggerId = triggerId, selected = new Set(selection), previousTool = tool;
  used('undo');
  const current = stringifyLevel(level);
  let next;
  do { next = undoEdit(source.pop(), level); }
  while (source.length && stringifyLevel(next) === current);
  if (stringifyLevel(next) === current) {
    message = 'A newer edit already replaced that change.'; refresh(); return;
  }
  target.push({ before: cloneLevel(level), after: cloneLevel(next) });
  level = next; resetSelection(); validLayer();
  const trigger = findTrigger(level, previousTriggerId);
  if (trigger) {
    tool = previousTool;
    setActiveTrigger(trigger);
    selection = selected; keepSelected(namedItems(level));
  }
  treeRevision++;
  message = source === undo ? 'Undone.' : 'Redone.'; storeDraft(); refresh();
}

function showPage(index, text) {
  syncPage();
  openPage(index, text);
}
function openPage(index, text) {
  pageIndex = index;
  ({ level, activeLayer, undo, redo } = pages[index]);
  resetSelection();
  treeRevision++;
  message = text ?? `Opened ${level.name}.`;
  showAddress();
  storeDraft(false); refresh();
}
// The address names the open map, so that a reload or a bookmark comes back to it.
function showAddress() {
  if (!viewing && !standalone) history.replaceState(null, '', `/editor/${idOf(activePage())}`);
}

function appendPage(next, text) {
  pages.push(pageDraft(next, account && unsaved()));
  showPage(pages.length - 1, text);
}

// A new map of the player's own, made from a level that is theirs or someone else's. `pages` is where it goes.
function copyMap(source, pages, beaten) {
  return pageDraft(copyLevel(source, pages.map(page => levelOf(page).name)), account && unsaved(), beaten);
}

function duplicateMap() {
  if (!idle()) return;
  const { name } = level;
  used('duplicate map');
  syncPage();
  pages.push(copyMap(level, pages, isBeaten(activePage())));
  showPage(pages.length - 1, `Duplicated ${name}. This is the copy.`);
}

// Opens the built-in map next to the others, or the untouched copy that is already there.
function openExample() {
  const example = sampleLevel(), text = stringifyLevel(example), index = pages.findIndex(page => stringifyLevel(page.level) === text);
  if (index < 0) appendPage(example); else showPage(index);
}

const LEAVE_BY = 4000;
async function deleteMap() {
  if (!idle() || !canShare(pageRole(activePage()))) return;
  const [{ cloud }] = pages.splice(pageIndex, 1);
  // The first save may still be on its way, and the account ignores a map that it doesn't have.
  if (cloud) removed.add(cloud.id);
  if (!pages.length) pages.push(account ? emptyAccountMap() : pageDraft(blankLevel()));
  pageIndex = Math.min(pageIndex, pages.length - 1);
  ({ level, activeLayer, undo, redo } = pages[pageIndex]);
  storeNotebook();
  // The deletion is stored, so a slow connection doesn't hold up leaving.
  if (!accountLost) await Promise.race([sync?.flush(), new Promise(resolve => setTimeout(resolve, LEAVE_BY))]);
  location.href = '/me';
}

const palette = [
  [TYPES.BLOCK, 'Block'],
  [TYPES.SPIKE_UP, 'Spike'],
  [TYPES.EXIT, 'Door'],
  [TYPES.SPAWN, 'Ink blob'],
  ['trigger', 'Trigger'],
  [TYPES.ONE_WAY, 'One-way platform'],
  [TYPES.SPRING, 'Spring'],
  [TYPES.SMALL_SPIKE_UP, 'Small Spike'],
  [TYPES.SPIKE_LINE_UP, 'Spike Line'],
  [TYPES.BUZZSAW, 'Buzzsaw'],
  [TYPES.COIN, 'Coin', 'C'],
];
const paletteButtons = new Map(), paletteKeys = new Map();
for (const [value, label, shortcut = String((paletteButtons.size + 1) % 10)] of palette) {
  const icon = make('canvas', { width: 60, height: 60, className: 'brush-icon', ariaHidden: 'true' });
  const button = make('button', { type: 'button', title: `${label} (${shortcut})`, ariaKeyShortcuts: shortcut }, icon, make('span', {}, label), make('kbd', { ariaHidden: 'true' }, shortcut));
  button.addEventListener('pointerenter', () => {
    const start = performance.now(), type = () => brushDirections.get(value) ?? value;
    const animate = now => {
      const over = button.matches(':hover');
      drawBrushIcon(icon, type(), over ? Math.max(0, now - start) / 1000 : undefined, { level, color: blockColor });
      if (over) requestAnimationFrame(animate);
    };
    if (canHover.matches && !reducedMotion.matches) requestAnimationFrame(animate);
  });
  button.addEventListener('click', () => {
    brush = brushDirections.get(value) ?? value;
    tool = 'paint';
    selection.clear();
    message = `Draw ${label.toLowerCase()} on ${layerById(level, activeLayer).name}.`;
    refresh();
  });
  $('palette').append(button);
  paletteButtons.set(value, button);
  paletteKeys.set(shortcut.toLowerCase(), button);
}

const contextMenu = $('context-menu');
let contextMenuSource = null;
function showContextMenu(event, items) {
  event.preventDefault();
  contextMenuSource = event.currentTarget;
  contextMenu.replaceChildren(...items.map(({ label, action, disabled = false, danger = false }) =>
    makeButton(label, () => { contextMenu.hidePopover(); action(); }, { role: 'menuitem', disabled, className: danger ? 'danger' : '' })));
  contextMenu.showPopover();
  const source = contextMenuSource.getBoundingClientRect(), menu = contextMenu.getBoundingClientRect();
  const x = event.clientX || event.clientY ? event.clientX : source.left, y = event.clientX || event.clientY ? event.clientY : source.bottom;
  contextMenu.style.left = `${Math.max(4, Math.min(x, innerWidth - menu.width - 4))}px`;
  contextMenu.style.top = `${Math.max(4, Math.min(y, innerHeight - menu.height - 4))}px`;
  contextMenu.querySelector('button:not(:disabled)')?.focus();
}
// A menu item that mirrors an editor button, including whether it is available.
const buttonMenuItem = (label, id, danger) => ({ label, danger, disabled: $(id).disabled, action: () => $(id).click() });
contextMenu.addEventListener('beforetoggle', event => {
  if (event.newState === 'closed' && contextMenu.contains(document.activeElement)) contextMenuSource?.focus({ preventScroll: true });
});
contextMenu.addEventListener('keydown', event => {
  event.stopPropagation();
  if (event.key === 'Tab') { event.preventDefault(); contextMenu.hidePopover(); return; }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault(); moveFocus(contextMenu, event.key === 'ArrowDown');
});

function renameInline(button, value, label, save, allowEmpty = false) {
  if (viewing) return;
  const input = make('input', { className: 'inline-name', value, maxLength: MAX_ITEM_NAME, autocomplete: 'off', ariaLabel: label });
  const header = button.closest('.layer-row, .layer-child');
  if (header) header.draggable = false;
  button.replaceWith(input);
  input.focus();
  input.select();
  let finished = false;
  const finish = apply => {
    if (finished || !input.isConnected) return;
    finished = true;
    const name = input.value.trim(), focused = document.activeElement === input;
    input.replaceWith(button);
    if (header) header.draggable = mode === 'edit';
    if (focused) button.focus({ preventScroll: true });
    if (apply && name !== value && (name || allowEmpty)) save(name);
  };
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    finish(event.key === 'Enter');
  });
}

function renameOnDoubleClick(button, rename, doubleClick = rename) {
  button.addEventListener('dblclick', event => {
    event.preventDefault();
    if (mode === 'edit') doubleClick();
  });
  button.addEventListener('keydown', event => {
    if (event.key !== 'F2' || mode !== 'edit') return;
    event.preventDefault();
    rename();
  });
}

const addsToSelection = event => event.shiftKey || event.metaKey || event.ctrlKey;
function selectItems(items, action = 'replace') {
  layerRangeAnchor = null; folds.selectAgain();
  if (action === 'replace') selection.clear();
  const remove = action === 'toggle' && items.every(key => selection.has(key));
  for (const key of items) {
    if (remove) selection.delete(key);
    else selection.add(key);
  }
  if (tool !== 'trigger') tool = 'select';
  updateActiveTrigger();
}

function reorderLayer(id, targetId, above) {
  if (id === targetId) return;
  used('reorder layers');
  change(() => {
    const layer = layerById(level, id);
    level.layers.splice(level.layers.indexOf(layer), 1);
    const index = level.layers.findIndex(candidate => candidate.id === targetId);
    level.layers.splice(index + Number(above), 0, layer);
  }, 'Layer order updated.');
}

const layerList = $('layer-list');
let layerDragY = null, layerScrollFrame = 0;
function attachLayerReorder(row, id) {
  row.addEventListener('dragstart', event => {
    if (mode !== 'edit' || typing(event.target)) return;
    layerDrag = id;
    event.dataTransfer.setData('text/plain', String(id));
    event.dataTransfer.effectAllowed = 'move';
    foldLayerList();
  });
  row.addEventListener('dragend', endLayerDrag);
}
// Fold the item lists during a drag so only the layer rows remain.
const foldLayerList = () => requestAnimationFrame(() => {
  layerList.classList.toggle('reordering', dragging());
  layerList.classList.toggle('dragging-layer', layerDrag !== null);
});
// Dragging an item row carries the selection, or just that item when it is not selected.
function attachItemDrag(child, item, layerId) {
  child.addEventListener('dragstart', event => {
    if (mode !== 'edit' || typing(event.target)) return;
    if (!selection.has(item.key)) selectItems([item.key]);
    activeLayer = itemDrag = layerId;
    event.dataTransfer.setData('text/plain', item.name);
    event.dataTransfer.effectAllowed = 'move';
    refresh();
    foldLayerList();
  });
  child.addEventListener('dragend', endLayerDrag);
}
function endLayerDrag() {
  layerDrag = itemDrag = null;
  layerDragY = null;
  layerList.classList.remove('reordering', 'dragging-layer');
  markLayerDrop(null);
}
// The dragged layer lands in the gap between sheets nearest the pointer.
function layerDropTarget(y) {
  const from = treeRows.findIndex(({ id }) => id === layerDrag);
  let gap = treeRows.findIndex(({ row }) => {
    const rect = row.getBoundingClientRect();
    return y < rect.top + rect.height / 2;
  });
  if (gap < 0) gap = treeRows.length;
  if (from < 0 || gap === from || gap === from + 1) return null;
  const above = gap < treeRows.length;
  return { ...treeRows[above ? gap : gap - 1], above, drop: above ? 'above' : 'below' };
}
// Dropped items land on the sheet under the pointer, and the rest of the selection keeps its spacing.
function itemDropTarget(event) {
  const target = treeRows.find(({ sheet }) => sheet.contains(event.target));
  const index = id => level.layers.findIndex(layer => layer.id === id);
  return target && target.id !== itemDrag ? { ...target, drop: 'onto', shift: index(target.id) - index(itemDrag) } : null;
}
function markLayerDrop(target) {
  for (const { sheet } of treeRows) {
    if (sheet === target?.sheet) sheet.dataset.drop = target.drop;
    else delete sheet.dataset.drop;
  }
}
const dragging = () => layerDrag !== null || itemDrag !== null;
const dropTarget = event => itemDrag === null ? layerDropTarget(event.clientY) : itemDropTarget(event);
function scrollLayerDrag() {
  layerScrollFrame = 0;
  if (layerDrag === null || layerDragY === null) return;
  const { top, bottom } = layerList.getBoundingClientRect();
  const edge = 24;
  const step = Math.max(0, layerDragY - (bottom - edge)) - Math.max(0, top + edge - layerDragY);
  const before = layerList.scrollTop;
  layerList.scrollTop += step / 2;
  if (layerList.scrollTop === before) return;
  layerScrollFrame = requestAnimationFrame(scrollLayerDrag);
}
function trackLayerDrag(event) {
  if (!dragging() || mode !== 'edit') return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  markLayerDrop(dropTarget(event));
  if (layerDrag !== null) {
    layerDragY = event.clientY;
    if (!layerScrollFrame) layerScrollFrame = requestAnimationFrame(scrollLayerDrag);
  }
}
layerList.addEventListener('dragenter', trackLayerDrag);
layerList.addEventListener('dragover', trackLayerDrag);
layerList.addEventListener('scroll', () => {
  if (layerDrag !== null && layerDragY !== null) markLayerDrop(layerDropTarget(layerDragY));
});
layerList.addEventListener('dragleave', event => {
  if (!layerList.contains(event.relatedTarget)) {
    layerDragY = null;
    markLayerDrop(null);
  }
});
layerList.addEventListener('drop', event => {
  if (!dragging() || mode !== 'edit') return;
  event.preventDefault();
  const id = layerDrag, target = dropTarget(event);
  endLayerDrag();
  if (!target) return;
  if (id === null) moveSelectionLayer(target.shift);
  else reorderLayer(id, target.id, target.above);
});

let treeRows = [], treeItems = [];

// A level with more things than this has arrows to fold its lists and a button to find things. A smaller one is easy to look through.
const FEW_THINGS = 8;
const isCrowded = () => editorItems().length > FEW_THINGS;
const folds = openFolds(), layerFold = id => `layer:${id}`, triggerFold = id => `trigger:${id}`;
function fold(keys, away) { used('fold'); folds.fold(keys, away); refresh(); }
// What is picked in a list stays where it is, because nothing above it folds.
let pickingInList = false;
for (const list of [layerList, $('cue-list')]) for (const type of ['click', 'dragstart', 'contextmenu']) {
  list.addEventListener(type, () => { pickingInList = true; }, true);
  list.addEventListener(type, () => { pickingInList = false; });
}
// Shows the selection in the lists, even where it's folded away. Gives the rows of a new one that was picked elsewhere.
function showSelected() {
  const rows = treeRows.flatMap(({ id, childRows }) => childRows.filter(({ item }) => selection.has(item.key)).map(({ child }) => ({ id, child })));
  const holders = [...new Set(rows.map(({ id }) => layerFold(id)))];
  if (triggerId !== null) holders.push(triggerFold(triggerId));
  folds.follow(idOf(activePage()), activePage());
  return folds.show([...selection], holders, pickingInList) && !pickingInList ? rows : [];
}

function selectLayerItems(items, action) {
  selectItems(items.map(item => item.key), action);
}

function buildLayerTree() {
  const scroll = layerList.scrollTop, focus = layerList.contains(document.activeElement) ? document.activeElement.dataset.layerFocus : null;
  layerList.replaceChildren();
  treeItems = namedItems(level);
  treeRows = [];
  const newest = newestFirst(treeItems);
  for (const [index, layer] of [...level.layers.entries()].reverse()) {
    const localItems = layerItems(layer), preview = make('canvas', { width: 120, height: 68, className: 'layer-thumbnail', ariaHidden: 'true' });
    preview.style.borderColor = sheetTint(index);
    drawLayerThumbnail(preview, level, layer);
    const select = make('button', { type: 'button', className: 'layer-select', 'data-layer-focus': `layer-${layer.id}`, title: viewing ? '' : 'Double-click to rename. Drag to reorder. Right-click for more.' },
      preview, make('span', { className: 'layer-copy' }, make('span', { className: 'name' }, layer.name), make('span', { className: 'layer-contents' }, layerSummary(layer))));
    select.addEventListener('click', event => {
      activeLayer = layer.id;
      if (tool === 'select' || addsToSelection(event)) {
        selectLayerItems(localItems, addsToSelection(event) ? 'toggle' : 'replace');
      } else layerRangeAnchor = null;
      refresh();
    });
    const renameLayer = () => renameInline(select, layerById(level, layer.id).name, 'Layer name', value => {
      change(() => { layerById(level, layer.id).name = value; }, 'Layer renamed.');
    });
    renameOnDoubleClick(select, renameLayer);
    select.addEventListener('contextmenu', event => {
      if (!canEdit()) return;
      activeLayer = layer.id;
      refresh();
      showContextMenu(event, [
        { label: 'Rename layer', action: renameLayer },
        buttonMenuItem('Add layer', 'add-layer'),
        buttonMenuItem('Move layer up', 'layer-up'),
        buttonMenuItem('Move layer down', 'layer-down'),
        buttonMenuItem('Delete layer', 'remove-layer', true),
      ]);
    });
    const arrow = makeButton('', () => fold([layerFold(layer.id)], arrow.ariaExpanded === 'true'), { className: 'fold', ariaLabel: `Items on ${layer.name}`, 'data-layer-focus': `fold-${layer.id}` });
    const row = make('div', { className: 'layer-row' }, arrow, select), sheet = make('section', { className: 'layer-sheet' }, row);
    attachLayerReorder(row, layer.id);
    const layerChildren = newest.filter(item => item.owner === layer.id), childRows = layerChildren.map((item, itemIndex) => {
      const { name, key } = item, suffix = `${item.cells.length} ${item.cells.length === 1 ? 'cell' : 'cells'}`, singleTrigger = item.triggers.length === 1 ? item.triggers[0] : null;
      const button = make('button', {
        type: 'button', className: 'layer-item', ariaLabel: `Select ${name}, ${suffix}`, 'data-layer-focus': `item-${key}`,
        title: viewing ? `${name} · ${suffix}` : `${name} · ${suffix}. ${singleTrigger ? 'Double-click for the Trigger tool. F2 to rename.' : 'Double-click to rename.'} Right-click for more.`,
      }, make('span', { className: 'layer-item-name' }, name), make('span', { className: 'layer-item-count', ariaHidden: 'true' }, item.layers.size > 1 ? `${suffix} · ${item.layers.size} layers` : suffix));
      const child = make('div', { className: 'layer-child' }, button);
      button.addEventListener('click', event => {
        activeLayer = layer.id;
        const anchor = layerRangeAnchor;
        const start = event.shiftKey && selection.has(anchor) ? layerChildren.findIndex(candidate => candidate.key === anchor) : -1;
        if (start >= 0) {
          const range = layerChildren.slice(Math.min(start, itemIndex), Math.max(start, itemIndex) + 1);
          selectLayerItems(range, 'extend');
          layerRangeAnchor = anchor;
        } else {
          selectItems([key], addsToSelection(event) ? 'toggle' : 'replace');
          if (selection.has(key)) layerRangeAnchor = key;
        }
        refresh();
      });
      const rename = () => renameInline(button, level.names?.[key] ?? '', 'Group name', value => {
        change(() => nameItem(level, key, value), 'Group name updated.');
      }, true);
      renameOnDoubleClick(button, rename, singleTrigger ? () => focusTrigger(singleTrigger.id) : undefined);
      button.addEventListener('contextmenu', event => {
        if (!canEdit()) return;
        activeLayer = layer.id;
        showSelectionMenu(event, key);
      });
      attachItemDrag(child, item, layer.id);
      return { item, button, child, rename };
    });
    const children = make('div', { className: 'layer-children' }, ...childRows.map(({ child }) => child));
    if (childRows.length) sheet.append(children);
    layerList.append(sheet);
    treeRows.push({ id: layer.id, sheet, row, arrow, select, localItems, children, childRows });
  }
  renderedTree = treeRevision;
  layerList.scrollTop = scroll;
  if (focus) layerList.querySelector(`[data-layer-focus="${focus}"]`)?.focus({ preventScroll: true });
}

function refreshLayers(trigger) {
  if (renderedTree !== treeRevision) buildLayerTree();
  const selected = showSelected(), foldable = isCrowded() && treeRows.length > 1;
  for (const { id, row, arrow, select, localItems, children, childRows } of treeRows) {
    const folded = foldable && folds.isFolded(layerFold(id));
    arrow.hidden = !foldable || !childRows.length;
    arrow.ariaExpanded = !folded;
    arrow.title = folded ? 'Open' : 'Fold';
    children.hidden = folded;
    row.classList.toggle('active', id === activeLayer);
    row.draggable = canEdit() && !row.querySelector('input');
    select.ariaPressed = localItems.length > 0 && localItems.every(item => selection.has(item.key));
    for (const { item, button, child } of childRows) {
      child.draggable = canEdit() && !child.querySelector('input');
      button.ariaPressed = selection.has(item.key);
      button.ariaCurrent = tool === 'trigger' && trigger && item.triggers.includes(trigger) ? 'true' : null;
    }
  }
  const index = level.layers.findIndex(layer => layer.id === activeLayer);
  $('layer-up').disabled = index === level.layers.length - 1;
  $('layer-down').disabled = index === 0;
  $('remove-layer').disabled = level.layers.length <= 1;
  $('add-layer').disabled = level.layers.length >= MAX_LAYERS;
  return selected;
}
function scrollToSelected(rows) {
  const view = layerList.getBoundingClientRect();
  const isInView = ({ child }) => { const { top, bottom } = child.getBoundingClientRect(); return top >= view.top && bottom <= view.bottom; };
  if (rows.length && !rows.some(isInView)) scrollListTo(layerList, rows[0].child);
}

const editorItems = () => renderedTree === treeRevision ? treeItems : namedItems(level);
const selectedItems = () => editorItems().filter(item => selection.has(item.key));

function groupSelection() {
  if (mode !== 'edit') return;
  const chosen = selectedItems(), action = groupingAction(chosen);
  if (!action) return;
  used('group');
  change(() => { selection = regroup(level, chosen); updateActiveTrigger(); }, action === 'Group' ? 'Selection grouped.' : 'Selection ungrouped.');
}

const turnsBrush = () => tool === 'paint' && canRotateTile(brush);
const tilesToTurn = () => selectedObjects(level, selection).filter(tile => canRotateTile(tile.type));
function rotateTiles() {
  if (mode !== 'edit') return;
  used('rotate');
  if (turnsBrush()) {
    const type = brushType(brush), button = paletteButtons.get(type);
    brush = turnTile(brush);
    brushDirections.set(type, brush);
    drawBrushIcon(button.querySelector('canvas'), brush, undefined, { level });
    const direction = ['up', 'right', 'down', 'left'][rotation(brush)];
    button.title = `${TYPE_NAMES[type]} pointing ${direction} (R to rotate)`;
    message = `${TYPE_NAMES[type]} points ${direction}.`;
    refresh();
    return;
  }
  const tiles = tilesToTurn();
  if (tiles.length) change(() => {
    for (const tile of tiles) tile.type = turnTile(tile.type);
  }, 'Selected tiles rotated.');
}
const colorsBrush = () => tool === 'paint' && brush === TYPES.BLOCK;
const blockSelected = () => selectedObjects(level, selection).some(tile => tile.type === TYPES.BLOCK);
// Turns the brush, or the selected blocks, to the other of the level's two block colors.
function changeColor() {
  if (mode !== 'edit') return;
  if (colorsBrush()) {
    used('color'); blockColor = 1 - blockColor; message = 'Blocks you draw now are the other color.'; refresh();
  } else if (blockSelected()) { used('color'); change(() => switchColor(level, selection), 'Selected blocks changed color.'); }
}
// The palette and the buttons take their colors from the level.
let dressed;
function dressEditor() {
  const theme = themeOf(level), looks = [theme.name, blockColor].join();
  if (looks === dressed) return;
  dressed = looks;
  for (const [type, button] of paletteButtons) drawBrushIcon(button.querySelector('canvas'), brushDirections.get(type) ?? type, undefined, { level, color: blockColor });
  const [on, off] = blockColor ? [theme.other, theme.block] : [theme.block, theme.other], swatch = $('switch-color').querySelector('.two-colors').style;
  swatch.setProperty('--on', on); swatch.setProperty('--off', off);
}
$('switch-color').addEventListener('click', changeColor);
$('rotate-tiles').addEventListener('click', rotateTiles);
$('group-items').addEventListener('click', groupSelection);

function editConnection(connection, field, value) {
  if (field === 'lift') {
    if (connection.lift === value) return false;
    used('lift');
    return change(() => { for (const { target } of connection.tiles) if (value) target.lift = true; else delete target.lift; }, value ? 'It lifts off the page and can’t touch anything until it lands.' : 'It slides along the page.');
  }
  if (!Number.isInteger(value) || (field === 'speed' && (value < MIN_SPEED || value > MAX_SPEED))) {
    setMessage(field === 'speed' ? `Enter a speed from ${MIN_SPEED} to ${MAX_SPEED} cells/s.` : 'Enter a whole number of cells.');
    return false;
  }
  const edited = new Map(connection.tiles.map(({ target, origin }) => [target.id, {
    ...target, [field]: field === 'speed' ? value : origin[field] + value,
  }]));
  if ([...edited.values()].some(target => !validDestination(level, target.x, target.y))) {
    setMessage('That destination is too far outside the level.');
    return false;
  }
  used(field === 'speed' ? 'speed' : 'offset');
  return change(() => {
    for (const { target } of connection.tiles) Object.assign(target, edited.get(target.id));
  }, 'Connection updated.');
}

function selectConnectionItem(item) {
  selection = new Set([item.key]);
  layerRangeAnchor = null; tool = 'trigger';
  if (layerView === 'solo' && !item.layers.has(activeLayer)) activeLayer = item.owner;
}

// What stands out on the page while it's highlighted in an open list.
let suggested = () => [];
function suggest(tiles) { suggested = tiles; invalidate(); }
const cueSheet = createCueSheet({
  locked: viewing,
  focusTrigger, editConnection, preview: startPreview,
  highlightItem: key => suggest(() => selectedObjects(level, new Set([key])).filter(tile => isMovable(tile.type))),
  isFolded: id => folds.isFolded(triggerFold(id)), fold: (ids, away) => fold(ids.map(triggerFold), away),
  setRepeat(trigger, repeat) {
    used('repeatable');
    change(() => { trigger.repeat = repeat; }, repeat ? 'Trigger repeats each time a cell is entered.' : 'Trigger fires once per attempt.');
  },
  connect(trigger, key) {
    used('connect');
    setActiveTrigger(trigger);
    selectConnectionItem(editorItems().find(item => item.key === key));
    change(() => connectSelection(level, trigger, selection), 'Connection added. Drag it on the page to set where it goes.');
  },
  disconnect(id, { tiles }) {
    const trigger = findTrigger(level, id), ids = new Set(tiles.map(({ target }) => target.id));
    change(() => { trigger.targets = trigger.targets.filter(target => !ids.has(target.id)); }, 'Connection removed.');
  },
});

// Everything on the page by name, and each trigger of a group that has more than one.
const findable = () => newestFirst(editorItems()).flatMap(item => [item, ...item.triggers.length > 1 ? item.triggers.map(trigger =>
  ({ key: triggerKey(trigger.id), name: triggerName(item, trigger), tiles: [], triggers: [trigger] })) : []]);
// Its list stays off the page, which shows what is highlighted: over Layers, or under the page where Layers isn't beside it.
const isBesideLayers = () => $('layers-panel').getBoundingClientRect().left >= $('paper-wrap').getBoundingClientRect().right;
$('find').addEventListener('click', () => { if (!isBesideLayers()) $('paper-wrap').scrollIntoView(); });
const finder = createPicker('find-list', 'Find', {
  open: $('find'), once: true,
  spot() {
    if (isBesideLayers()) return $('layers-panel').getBoundingClientRect();
    const { left, bottom, width } = $('paper-wrap').getBoundingClientRect();
    return { left, top: bottom + 4, width };
  },
  point(key) {
    suggest(() => findable().filter(thing => thing.key === key).flatMap(({ tiles, triggers }) =>
      [...tiles, ...triggers.flatMap(trigger => trigger.cells.map(cell => ({ ...cell, trigger })))]));
    uncoverSuggested();
  },
  pick(key) {
    const { tiles, triggers, owner } = findable().find(thing => thing.key === key);
    if (!idle()) return;
    used('find');
    sidePanel = 'layers';
    if (triggers.length === 1 && !tiles.length) {
      focusTrigger(triggers[0].id);
      cueSheet.focus(triggers[0].id);
      return;
    }
    activeLayer = owner;
    selectItems([key]);
    refresh();
    layerList.querySelector(`[data-layer-focus="item-${key}"]`).focus({ preventScroll: true });
  },
});
// Where the list has no room under the page, it overlaps the page's lower end. What is highlighted scrolls out from under it.
function uncoverSuggested() {
  const list = finder.panel.getBoundingClientRect(), rows = suggested().map(({ y }) => y - canvasView.y);
  if (!list.height || !rows.length || isBesideLayers()) return;
  const { top, height } = canvas.getBoundingClientRect(), edge = row => top + row / canvasView.height * height;
  const header = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  const covered = edge(Math.max(...rows) + 1) - list.top + 4, above = edge(Math.min(...rows)) - visualViewport.offsetTop - header - 4;
  if (covered > 0) window.scrollBy(0, covered);
  else if (above < 0) window.scrollBy(0, above);
}
document.body.append(finder.panel);
finder.panel.addEventListener('toggle', uncoverSuggested);
window.addEventListener('scroll', finder.follow, true);
visualViewport.addEventListener('resize', () => { finder.follow(); uncoverSuggested(); });
function find() { if (idle() && isCrowded()) $('find').click(); }

const PREVIEW_LEAD = .3, PREVIEW_HOLD = .5;
// Plays everything a trigger moves on the authored page. Any click, key press or edit returns to editing.
function startPreview(trigger) {
  used('preview');
  const moves = new Map(trigger.targets.map(target => {
    const { x, y } = findObject(level, target.id);
    const speed = targetSpeed(trigger, target);
    return [target.id, { x, y, target, speed, duration: Math.hypot(target.x - x, target.y - y) / speed }];
  }));
  preview = { trigger, moves, start: null, duration: Math.max(...Array.from(moves.values(), move => move.duration)) };
  invalidate();
}
function stopPreview() {
  if (!preview) return;
  cueSheet.playhead(preview.trigger.id, null);
  preview = null;
  invalidate();
}
function previewLevel(now) {
  preview.start ??= now;
  const elapsed = (now - preview.start) / 1000 - PREVIEW_LEAD;
  if (elapsed > preview.duration + PREVIEW_HOLD) { stopPreview(); return level; }
  cueSheet.playhead(preview.trigger.id, Math.max(0, elapsed));
  const place = object => {
    const move = preview.moves.get(object.id);
    if (!move?.duration) return object;
    const time = Math.min(move.duration, Math.max(0, elapsed)), hold = holdOf(move.duration * move.speed, move.speed), still = reducedMotion.matches;
    // Without motion, a lifted thing doesn't rock, like in the game.
    const { up, turn, along: progress } = !move.target.lift ? { up: 0, along: time / move.duration } : still ? { up: Number(time > hold && time < move.duration), turn: 0, along: time / move.duration } : trip(time, move.duration, hold), wake = still ? 0 : waking(Math.max(0, elapsed));
    return { ...object, home: object, wake, up, turn, x: move.x + (move.target.x - move.x) * progress, y: move.y + (move.target.y - move.y) * progress };
  };
  return { ...level, layers: level.layers.map(layer => ({ ...layer, objects: layer.objects.map(place) })) };
}

function refreshInspector() {
  if (!selection.size) { $('inspector').replaceChildren(make('p', {}, 'Click a group, drag a selection box, or choose an item from Layers.')); return; }
  const chosen = selectedItems(), layerCount = new Set(chosen.flatMap(item => [...item.layers])).size;
  const lines = chosen.slice(0, 6).map(item => `${item.name} · ${item.cells.length} cells · ${Array.from(item.layers, id => layerById(level, id).name).join(', ')}`);
  if (chosen.length > 6) lines.push(`+${chosen.length - 6} groups`);
  $('inspector').replaceChildren(
    make('p', {}, `${chosen.length} group${chosen.length === 1 ? '' : 's'} selected across ${layerCount} layer${layerCount === 1 ? '' : 's'}.`),
    make('ul', { className: 'selection-summary' }, ...lines.map(line => make('li', {}, line))));
}
function refresh() {
  stopPreview();
  const playing = mode === 'play', page = recap?.level ?? level;
  validLayer(); resizeCanvas(page);
  const layer = layerById(level, activeLayer);
  if (layerView === 'solo') keepSelected(layerItems(layer));
  const trigger = currentTrigger();
  document.body.classList.toggle('playing', playing);
  followSound();
  canvas.ariaLabel = playing ? 'Level playfield' : 'Level canvas. Draw or select grid cells.';
  $('title').value = level.name;
  $('title').hidden = standalone || viewing;
  pageNote.value = level.note ?? '';
  for (const [id, button] of songButtons) button.ariaPressed = id === (level.song ?? SONGS[0]);
  // The song that plays is always the one that is picked.
  if (sound.sampling) { if (mode === 'play' || sidePanel !== 'map') listen(false); else if (sound.sampling !== (level.song ?? SONGS[0])) listen(true); }
  dressEditor();
  for (const [id, button] of themeButtons) button.ariaPressed = id === (level.theme ?? DEFAULT_THEME);
  const heading = $('page-heading');
  heading.hidden = !playing;
  if (heading.hidden) canvas.removeAttribute('aria-describedby');
  else {
    heading.textContent = page.note ? `${page.name}\n${page.note}` : page.name;
    canvas.setAttribute('aria-describedby', heading.id);
  }
  $('edit-mode').ariaPressed = !playing; $('play-mode').ariaPressed = playing;
  $('modes').hidden = standalone || !!replayReturn;
  $('open').disabled = fileBusy;
  for (const id of ['duplicate-map', 'earlier-versions', 'delete-map']) $(id).disabled = mode !== 'edit' || fileBusy;
  $('share').hidden = standalone || viewing || playing;
  showTopline();
  if (replayPage) document.body.classList.toggle('library', !location.hash && location.pathname === '/replays' && !recap && !playingReplayMap);
  library.showCurrent(recap);
  $('share-replay').hidden = !recap || !!recap.run;
  $('close-replay').hidden = !replayReturn || !!recap.run || replayPage && !recap.fromLibrary;
  $('play-replay-map').hidden = !replayReturn || !standalone;
  const issues = playabilityIssues(level), conflicts = triggerConflicts(level);
  $('play-mode').disabled = issues.length > 0;
  $('warnings').textContent = mode === 'play' ? '' : [...issues, ...(conflicts.length ? [`${conflicts.length} conflicting target assignment${conflicts.length === 1 ? '' : 's'}. Top layer wins.`] : []), ...(triggers(level).some(t => !t.targets.length) ? ['Some triggers have no targets.'] : [])].join(' ');
  $('play-stats').hidden = !playing; $('touch').hidden = !playing || !!recap; $('deaths').textContent = deaths;
  refreshCoinProgress();
  $('action-bar').hidden = playing;
  $('paper-wrap').dataset.view = playing ? (recap ? 'light' : 'stack') : layerView;
  for (const button of document.querySelectorAll('[data-layer-view]')) button.ariaPressed = button.dataset.layerView === layerView;
  $('layer-section').hidden = sidePanel !== 'layers';
  $('map-section').hidden = sidePanel !== 'map'; $('selection-panel').hidden = sidePanel !== 'layers';
  $('active-layer-label').hidden = playing; $('active-layer-label').textContent = `Draw on ${layer.name}`;
  for (const button of document.querySelectorAll('[data-side-panel]')) {
    const active = button.dataset.sidePanel === sidePanel;
    button.ariaSelected = active;
    button.tabIndex = active ? 0 : -1;
  }
  $('coords').textContent = `${level.width} × ${level.height}`;
  $('message').textContent = message;
  $('undo').disabled = !undo.length || mode === 'play'; $('redo').disabled = !redo.length || mode === 'play';
  $('copy-items').disabled = !selection.size || mode !== 'edit';
  $('paste-items').disabled = mode !== 'edit';
  const hints = viewing ? {
    select: 'Click an item or drag a box to select. Alt/Option-click to cycle through overlaps.',
    trigger: trigger ? 'Arrows show where this trigger moves things. Click another trigger to switch, or click empty space to return to Select.' : 'Click a trigger to see what it moves.',
  } : {
    paint: 'Overlap matching tiles to join groups. Paint over other tiles to replace them.',
    select: 'Drag an item to move it, or start in empty space to box-select. Alt/Option-click to cycle through overlaps.',
    trigger: trigger ? 'Drag tiles to set their destinations. Click another trigger to switch, or click empty space to return to Select.' : 'Click a trigger to edit its destinations.',
    erase: 'Erase the top visible item in each cell. Use Solo to erase on one layer.',
  };
  $('tool-hint').textContent = hints[tool];
  for (const button of document.querySelectorAll('[data-tool]')) {
    const active = button.dataset.tool === tool;
    button.classList.toggle('active', active);
    button.ariaPressed = active;
  }
  const selectedBrush = brushType(brush);
  for (const [type, button] of paletteButtons) {
    button.classList.toggle('active', mode === 'edit' && tool === 'paint' && selectedBrush === type);
  }
  if (!playing) {
    const newlySelected = refreshLayers(trigger);
    const crowded = isCrowded();
    cueSheet.render(level, editorItems(), triggerId, selection, crowded);
    $('find').style.visibility = crowded ? '' : 'hidden';
    finder.update(crowded ? findable().map(({ key, name }) => ({ key, name })) : []);
    refreshInspector(); scrollToSelected(newlySelected);
    const action = groupingAction(selectedItems());
    $('group-action').textContent = action || 'Group';
    $('group-items').disabled = mode !== 'edit' || !action;
    $('switch-color').disabled = mode !== 'edit' || !colorsBrush() && !blockSelected();
    $('rotate-tiles').disabled = mode !== 'edit' || !turnsBrush() && !tilesToTurn().length;
  }
  refreshRecap();
  invalidate();
  refreshSharing();
}

// The level on the page, which in a replay is the replay's own.
const shownLevel = () => replayReturn && recap?.level || level;
$('older-rules').addEventListener('click', () => {
  keys.clear();
  showOlderRules(shownLevel(), !standalone && !viewing && !replayReturn && mode === 'edit' && (() => {
    used('update rules');
    change(() => { level.rules = RULES; }, 'This level has the newer rules now. Play test it to see if it still works.');
  }));
});
// The line under the header: the way back, whose map this is, and what can be done with it.
function showTopline() {
  const replaying = !!replayReturn, played = standalone && !replaying && !playingReplayMap, published = sharedMap && !sharedMap.draft;
  const [name, link] = replaying && !replayPage ? ['Back', null]
    : replayPage ? ['Replays', '/replays']
    : journey ? [journey.name, journey.out]
    : viewing && published ? ['Play this level', mapLink(sharedMap.address)] : ['Your levels', '/me'];
  $('back-name').textContent = name;
  if (link) $('back').href = link;
  $('back').hidden = !link;
  settings.opener.ariaKeyShortcuts = opensSettings() ? 'Escape' : null;
  $('shown-title').hidden = !(replaying || viewing);
  $('shown-title').textContent = !replaying ? level.name : recap?.winner ? `${recap.winner}’s win on ${recap.level.name}` : `Replay of ${recap?.level.name ?? level.name}`;
  $('map-maker').hidden = !(played || viewing) || !$('map-maker').childElementCount;
  $('beaten').hidden = standalone || viewing || replaying;
  const older = olderRules(shownLevel());
  $('older-rules').hidden = !older; $('older-rules').textContent = older?.badge ?? '';
  $('leaderboard').hidden = !(played || recap?.run) || !boardPage();
  $('share-map').hidden = !(played || recap?.run) || !starter && !sharedMap;
  $('map-more').hidden = !played || !sharedMap;
  $('copy-map').hidden = !viewing || mode === 'play';
}

function focusTrigger(id, itemKey) {
  if (!idle()) return;
  const trigger = findTrigger(level, id); if (!trigger) return;
  const item = itemKey && editorItems().find(candidate => candidate.key === itemKey);
  folds.selectAgain();
  setActiveTrigger(trigger);
  if (item) selectConnectionItem(item);
  else {
    activeLayer = level.layers.find(layer => layer.triggers.includes(trigger)).id;
    selection = new Set([triggerItemKey(trigger)]);
    tool = 'trigger'; layerRangeAnchor = null;
  }
  refresh();
}
function deleteSelection() {
  if (!selection.size || mode !== 'edit') return;
  change(() => { removeSelection(level, selection); selection.clear(); setActiveTrigger(null); }, 'Selection removed.');
}
// Right-clicking an item selects it unless it is already selected; empty space clears the selection.
function showSelectionMenu(event, key) {
  if (!key) clearSelection();
  else if (!selection.has(key)) selectItems([key]);
  else if (tool !== 'trigger') tool = 'select';
  refresh();
  const chosen = selectedItems();
  const renameItem = () => {
    sidePanel = 'layers'; folds.selectAgain();
    refresh();
    treeRows.flatMap(row => row.childRows).find(row => row.item.key === chosen[0].key)?.rename();
  };
  showContextMenu(event, [
    { label: 'Rename', disabled: chosen.length !== 1, action: renameItem },
    buttonMenuItem(groupingAction(chosen) || 'Group', 'group-items'),
    buttonMenuItem('Rotate', 'rotate-tiles'),
    buttonMenuItem('Change color', 'switch-color'),
    ...layerMoves.map(([direction, label]) => {
      const shift = layerShift(level, selection, direction);
      return { label, disabled: !shift, action: () => moveSelectionLayer(shift) };
    }),
    buttonMenuItem('Copy', 'copy-items'),
    buttonMenuItem('Paste', 'paste-items'),
    { label: 'Delete', disabled: !selection.size, action: deleteSelection, danger: true },
  ]);
}
const layerMoves = [['front', 'Bring to front'], ['forward', 'Bring forward'], ['backward', 'Send backward'], ['back', 'Send to back']];
// Moves the selection by whole layers with its spacing intact. The active layer follows it.
function moveSelectionLayer(shift) {
  if (!selection.size || !canEdit() || gesture) return;
  const before = cloneLevel(level), result = moveSelectionLayers(level, selection, shift);
  if (result?.moved) {
    used('move between layers');
    const destinations = [...result.moved.values()];
    activeLayer = result.moved.get(activeLayer) ?? destinations.at(-1);
    recordChange(before, `Selection moved to ${new Intl.ListFormat('en').format(destinations.map(id => layerById(level, id).name))}.`);
  } else if (result) {
    const blockers = result.blocked.flatMap(blocked => blocked.inTheWay), one = blockers.length === 1;
    const layers = new Intl.ListFormat('en').format(result.blocked.map(blocked => blocked.layer.name));
    showMoveError(`Can't move there. ${one ? 'The highlighted cell' : `${blockers.length} highlighted cells`} on ${layers} ${one ? 'is' : 'are'} already taken.`, blockers);
  } else showMoveError(`The selection can't move past the ${shift > 0 ? 'top' : 'bottom'} layer.`);
}
// A failed layer move shows as an error, with whatever is in the way highlighted, until the next click or key press.
function showMoveError(text, blockers = []) {
  inTheWay = blockers;
  setMessage(text);
  $('message').classList.add('error');
  invalidate();
}
function clearMoveError() {
  if (!$('message').classList.contains('error')) return;
  inTheWay = [];
  $('message').classList.remove('error');
  invalidate();
}
for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => { clearMoveError(); stopPreview(); }, true);
function setTool(next) {
  if (mode !== 'edit' || gesture || viewing && next === 'erase') return;
  tool = next;
  if (next === 'erase') { selection.clear(); setActiveTrigger(null); }
  refresh();
}
function clearSelection() {
  selection.clear(); setActiveTrigger(null);
  if (tool === 'trigger') tool = 'select';
}
for (const b of document.querySelectorAll('[data-tool]')) b.addEventListener('click', () => setTool(b.dataset.tool));
for (const button of document.querySelectorAll('[data-side-panel]')) {
  button.addEventListener('click', () => { sidePanel = button.dataset.sidePanel; refresh(); });
  button.addEventListener('keydown', event => {
    const tabs = [...button.parentElement.querySelectorAll('button:not([hidden])')], index = tabs.indexOf(button);
    const target = { ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    tabs[target].click();
    tabs[target].focus();
  });
}
for (const b of document.querySelectorAll('[data-layer-view]')) b.addEventListener('click', () => { layerView = b.dataset.layerView; used(`${layerView} view`); refresh(); });

function cellFromPointer(event) {
  const r = canvas.getBoundingClientRect();
  return {
    x: canvasView.x + Math.floor((event.clientX - r.left) / r.width * canvasView.width),
    y: canvasView.y + Math.floor((event.clientY - r.top) / r.height * canvasView.height),
  };
}
function cellsAlong(from, to, visit) {
  let x = from.x, y = from.y; const dx = Math.abs(to.x - x), dy = -Math.abs(to.y - y), sx = x < to.x ? 1 : -1, sy = y < to.y ? 1 : -1;
  let error = dx + dy;
  // Cap the work if pointer capture takes the cursor far outside the page.
  for (let n = 0; n < 256; n++) {
    visit(x, y); if (x === to.x && y === to.y) break;
    const e = 2 * error; if (e >= dy) { error += dy; x += sx; } if (e <= dx) { error += dx; y += sy; }
  }
}
const matchesBrush = (item, brush, color) => item && brushType(item.type ?? 'trigger') === brushType(brush) && (brush !== TYPES.BLOCK || (item.color ?? 0) === color);

function paintCell(x, y) {
  if (gesture.kind === 'erase') {
    if (!validDestination(level, x, y)) return;
    const key = cellKey(x, y);
    if (gesture.erasedCells.has(key)) return;
    gesture.erasedCells.add(key);
    const [hit] = editHitsAt(visibleLayersTopDown(), x, y);
    if (hit) eraseCell(level, hit.layer, x, y);
  } else {
    const { layerId, brush, color, group, overlaps } = gesture;
    if (!validPlacement(level, x, y, brush)) return;
    const layer = layerById(level, layerId);
    if (!layer) return;
    const existing = occupied(layer, x, y);
    if (matchesBrush(existing, brush, color)) {
      const key = brush === 'trigger' ? triggerItemKey(existing) : objectKey(existing.group);
      if (key !== strokeKey(gesture)) { overlaps.add(key); gesture.joined ??= existing.id; }
    } else if (existing && matchesBrush(existing, brush, 1 - color)) repaintBlock(level, existing, group, color);
    else {
      if (existing) eraseCell(level, layerId, x, y);
      if (brush === 'trigger') selectPaintedTrigger(paintTrigger(level, layerId, x, y, group));
      else paintObject(level, layerId, brush, x, y, group, color);
    }
  }
  invalidate();
}
const strokeKey = ({ brush, group }) => brush === 'trigger' ? triggerKey(group) : objectKey(group);
function selectPaintedTrigger(trigger) {
  if (!trigger) return;
  selection = new Set([triggerItemKey(trigger)]);
  setActiveTrigger(trigger);
}
function visibleLayersTopDown() {
  const excluded = hiddenInView();
  return [...level.layers].reverse().filter(layer => !excluded.has(layer.id));
}
function* editHitsAt(layers, x, y) {
  for (const layer of layers) {
    const item = occupied(layer, x, y);
    if (!item) continue;
    yield item.type === undefined
      ? { key: triggerItemKey(item), layer: layer.id, trigger: item }
      : { key: objectKey(item.group), layer: layer.id, tile: item };
  }
}
function hitsAt(x, y) {
  const layers = visibleLayersTopDown();
  const hits = new Map();
  const add = hit => { if (!hits.has(hit.key)) hits.set(hit.key, hit); };
  const authored = [...editHitsAt(layers, x, y)];
  const trigger = tool === 'trigger' ? currentTrigger() : null;
  if (trigger) {
    if (layerView === 'solo' && trigger.cells.some(cell => cell.x === x && cell.y === y)) {
      const layer = level.layers.find(layer => layer.triggers.includes(trigger));
      if (layer.id !== activeLayer) authored.unshift({ key: triggerItemKey(trigger), layer: layer.id, trigger });
    }
    const targets = new Map(trigger.targets.map(target => [target.id, target]));
    if (authored[0]?.trigger) add(authored[0]);
    for (const layer of layers) for (const object of [...layer.objects].reverse()) {
      const end = targets.get(object.id);
      if (end?.x === x && end.y === y) add({ key: objectKey(object.group), layer: layer.id, tile: object, offset: { x: 0, y: 0 } });
    }
    for (const hit of authored) {
      const end = targets.get(hit.tile?.id);
      add(end ? { ...hit, offset: { x: x - end.x, y: y - end.y } } : hit);
    }
  } else for (const hit of authored) add(hit);
  return [...hits.values()];
}
function pick(x, y, cycle = false) {
  const hits = hitsAt(x, y);
  if (!hits.length) return null;
  if (!cycle && tool === 'trigger' && hits[0].trigger) return hits[0];
  const index = hits.findIndex(hit => selection.has(hit.key));
  return cycle ? hits[(index + 1) % hits.length] : hits[index] ?? hits[0];
}
canvas.addEventListener('pointerdown', event => {
  if (mode === 'play' || event.button !== 0 || gesture) return;
  event.preventDefault();
  clickedTrigger = null;
  layerRangeAnchor = null; folds.selectAgain();
  if (typing(document.activeElement)) document.activeElement.blur();
  const c = cellFromPointer(event);
  canvas.setPointerCapture(event.pointerId);
  if (tool === 'paint' || tool === 'erase') {
    selection.clear();
    gesture = { kind: tool, pointer: event.pointerId, before: cloneLevel(level), start: c, last: c };
    if (tool === 'erase') gesture.erasedCells = new Set();
    else Object.assign(gesture, { layerId: activeLayer, brush, color: blockColor, group: nextId(level), overlaps: new Set() });
    paintCell(c.x, c.y); return;
  }
  const cycle = event.altKey, hit = pick(c.x, c.y, cycle), multi = !cycle && addsToSelection(event);
  const connect = tool === 'trigger';
  if (connect && hit?.trigger) { focusTrigger(hit.trigger.id); return; }
  if (connect && hit && (!currentTrigger() || !hit.tile || !isMovable(hit.tile.type))) return;
  if (!hit || multi) {
    gesture = { kind: 'box', pointer: event.pointerId, start: c, multi, hit };
    invalidate();
    return;
  }
  activeLayer = hit.layer;
  if (cycle || !selection.has(hit.key)) selection.clear();
  selection.add(hit.key);
  if (hit.trigger && selection.size === 1) setActiveTrigger(hit.trigger);
  else updateActiveTrigger();
  gesture = { kind: 'move', pointer: event.pointerId, before: cloneLevel(level), start: c, offset: hit.offset, connect, trigger: hit.trigger };
  drag = null; refresh();
});
canvas.addEventListener('dblclick', event => {
  if (clickedTrigger === null || addsToSelection(event)) return;
  const { x, y } = cellFromPointer(event);
  if (findTrigger(level, clickedTrigger)?.cells.some(cell => cell.x === x && cell.y === y)) focusTrigger(clickedTrigger);
});
canvas.addEventListener('contextmenu', event => {
  if (!canEdit() || gesture) return;
  const { x, y } = cellFromPointer(event), hit = pick(x, y);
  if (hit) activeLayer = hit.layer;
  showSelectionMenu(event, hit?.key);
});
// The pointer's last cell, and what it was doing there. Nothing changes until it reaches another.
let pointed = null;
canvas.addEventListener('pointermove', event => {
  if (mode === 'play') return;
  const c = cellFromPointer(event), over = validDestination(level, c.x, c.y) ? c : null;
  if (pointed?.x === c.x && pointed.y === c.y && pointed.gesture === gesture && !hover === !over) return;
  pointed = { ...c, gesture }; hover = over;
  if (gesture?.pointer === event.pointerId) {
    if (gesture.kind === 'move') {
      const { start, offset } = gesture, dx = c.x - start.x, dy = c.y - start.y;
      gesture.travelled ||= !!(dx || dy);
      drag = !viewing && (dx || dy) ? { x: dx + (offset?.x ?? 0), y: dy + (offset?.y ?? 0) } : null;
    }
    else if (gesture.kind === 'box') marquee = box(gesture.start, c);
    else {
      gesture.travelled ||= c.x !== gesture.start.x || c.y !== gesture.start.y;
      cellsAlong(gesture.last, c, paintCell); gesture.last = c;
    }
  }
  $('coords').textContent = hover ? `${hover.x + 1}, ${hover.y + 1} · ${level.width} × ${level.height}` : `${level.width} × ${level.height}`;
  invalidate();
});
function endGesture(event, cancelled = false) {
  if (!gesture || gesture.pointer !== event.pointerId) return;
  const current = gesture; gesture = null;
  if (current.kind === 'box') {
    const area = box(current.start, cellFromPointer(event));
    marquee = null;
    if (cancelled) { invalidate(); return; }
    if (area.left === area.right && area.top === area.bottom) {
      if (current.hit) {
        activeLayer = current.hit.layer;
        selectItems([current.hit.key], 'toggle');
      } else if (!current.multi || tool === 'trigger') clearSelection();
      refresh();
      return;
    }
    const trigger = tool === 'trigger' ? currentTrigger() : null;
    const hidden = hiddenInView();
    const chosen = itemsInBox(level, area, hidden, undefined, tool === 'trigger');
    if (trigger) for (const key of itemsInBox(level, area, hidden, tile => destination(trigger, tile), true)) chosen.add(key);
    selection = current.multi ? new Set([...selection, ...chosen]) : chosen;
    updateActiveTrigger();
    refresh();
    return;
  }
  if (cancelled) {
    drag = null;
    if (current.kind !== 'move') { level = current.before; treeRevision++; clearSelection(); }
    refresh(); return;
  }
  if (current.kind === 'paint' && current.overlaps.size) {
    const trigger = current.brush === 'trigger' && extendTrigger(level, current.layerId, current.group, current.joined);
    mergePaintedGroups(level, new Set([...current.overlaps, strokeKey(current)]));
    selectPaintedTrigger(trigger);
    if (trigger && !current.travelled) { clickedTrigger = trigger.id; tool = 'select'; }
  }
  if (current.kind === 'move') {
    const { x, y } = drag ?? {}; drag = null;
    if (x || y) {
      moveSelected(x, y, current.before, current.connect); return;
    }
    if (!current.travelled && current.trigger) clickedTrigger = current.trigger.id;
  }
  const result = {
    erase: 'Cells erased.',
    paint: current.overlaps?.size ? 'Stroke joined the existing group.' : 'Group drawn.',
    move: 'Selection moved.',
  };
  if (!recordChange(current.before, result[current.kind])) refresh();
  else if (current.kind === 'paint') drew((TYPE_NAMES[current.brush] ?? 'Trigger').toLowerCase());
  else used(current.kind);
}
function moveSelected(x, y, before = cloneLevel(level), connect = tool === 'trigger') {
  if (viewing) return;
  const trigger = connect && currentTrigger();
  if (connect && (!trigger || !selectedObjects(level, selection).some(tile => isMovable(tile.type)))) return;
  const changed = trigger ? moveDestinations(level, trigger, selection, x, y) : moveSelection(level, selection, x, y);
  if (changed) { used(trigger ? 'connect' : 'move'); recordChange(before, trigger ? 'Connection destinations updated.' : 'Selection moved.'); }
  else { message = trigger ? 'That destination is too far outside the level.' : 'That space is occupied or outside the allowed area.'; refresh(); }
}
canvas.addEventListener('pointerup', event => endGesture(event)); canvas.addEventListener('pointercancel', event => endGesture(event, true));
canvas.addEventListener('lostpointercapture', event => { if (gesture) endGesture(event, true); });
canvas.addEventListener('pointerleave', () => { if (!gesture) { hover = null; invalidate(); } });

$('delete-map').addEventListener('click', async () => {
  if (!idle() || !canShare(pageRole(activePage()))) return;
  if (mapDetails(activePage().cloud?.id)?.inGame) { setMessage('This level is in the main game. Take it out in Admin first.'); return; }
  $('delete-heading').textContent = `Delete “${level.name}”?`;
  $('delete-help').textContent = activePage().cloud?.revision
    ? `${published(activePage()) ? 'Nobody will be able to play it any more. ' : ''}Its owners can restore it from Trash, in “Your levels”, for 30 days.`
    : 'It will be erased from this browser. You can’t undo this.';
  if (await ask($('delete-dialog')) === 'delete') deleteMap();
});
$('duplicate-map').addEventListener('click', duplicateMap);
// Another map takes this one's place on the page, once this one is stored.
$('new-map').addEventListener('click', () => { storeNotebook(); sync?.flush(); });
$('title').addEventListener('change', () => { const name = $('title').value.trim(); if (name) change(() => { level.name = name; }, 'Level renamed.'); else refresh(); });
$('title').addEventListener('keydown', event => { if (event.key === 'Enter') $('title').blur(); });
pageNote.addEventListener('change', () => {
  const note = pageNote.value.trim();
  used('note');
  pageNote.value = note;
  change(() => {
    if (note) level.note = note;
    else delete level.note;
  }, 'Note updated.');
});
for (const [id, button] of songButtons) button.addEventListener('click', () => change(() => {
  if (id === SONGS[0]) delete level.song;
  else level.song = id;
}, 'Music updated.'));
// Plays the picked song in the editor, even while the game is muted. Picking another one goes on to that.
function listen(on) {
  sound.sample(on ? level.song ?? SONGS[0] : null);
  $('listen').textContent = on ? 'Stop' : 'Listen'; $('listen').toggleAttribute('data-on', on);
}
$('listen').addEventListener('click', () => listen(!sound.sampling));
listen(false);
for (const [id, button] of themeButtons) button.addEventListener('click', () => change(() => {
  used('theme');
  if (id === DEFAULT_THEME) delete level.theme;
  else level.theme = id;
}, 'Theme updated.'));
$('add-layer').addEventListener('click', () => {
  used('add layer');
  if (change(() => {
    const layer = addLayer(level, `Layer ${level.layers.length + 1}`);
    if (layer) activeLayer = layer.id;
  }, 'Layer added.')) layerList.scrollTop = 0;
});
function nudgeLayer(delta) {
  const index = level.layers.findIndex(layer => layer.id === activeLayer);
  const target = level.layers[index + delta];
  if (target) reorderLayer(activeLayer, target.id, delta > 0);
}
$('layer-up').addEventListener('click', () => nudgeLayer(1)); $('layer-down').addEventListener('click', () => nudgeLayer(-1));
$('remove-layer').addEventListener('click', () => {
  const layer = layerById(level, activeLayer); if (!layer || level.layers.length <= 1 || mode !== 'edit') return;
  if ((layer.objects.length || layer.triggers.length) && !confirm(`Remove “${layer.name}” and its contents? You can undo this.`)) return;
  change(() => {
    removeSelection(level, new Set(layerItems(layer).map(item => item.key)), layer.id);
    level.layers = level.layers.filter(sheet => sheet !== layer);
    activeLayer = level.layers[0].id;
    selection.clear();
  }, 'Layer removed.');
});
$('undo').addEventListener('click', () => restoreHistory(undo, redo)); $('redo').addEventListener('click', () => restoreHistory(redo, undo));

function openLevel(loaded) {
  // A map that is being played has no notebook beside it, and neither does someone else's in the editor.
  if (standalone || viewing) { openMyMap(pages => pages.push(pageDraft(loaded, account && unsaved())) - 1); return; }
  playingToPublish = false;
  while (mode === 'play') exitPlay();
  appendPage(loaded, `Opened ${loaded.name}.`);
}

function downloadFile(bytes, title, extension) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  const name = title.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'level';
  make('a', { href: url, download: name + extension }).click(); setTimeout(() => URL.revokeObjectURL(url), 3000);
}

const openDialog = $('open-dialog'), openLink = $('open-link'), oldCode = $('old-code-text'), openStatus = $('open-status'), fileInput = $('file');
let openRevision = 0;

function showOpen(text = '') {
  if (document.querySelector('dialog:modal') || fileBusy || gesture) return;
  const code = isOldCode(text);
  openLink.value = code ? '' : text;
  oldCode.value = code ? text : '';
  $('old-code').open = code;
  openStatus.textContent = '';
  keys.clear();
  openDialog.showModal();
  if (code) oldCode.focus();
}

// `what` names the kind of thing, in case it can't be opened.
async function receive(what, read) {
  if (fileBusy) return;
  const revision = openRevision;
  let opened, problem;
  fileBusy = true; refresh();
  openStatus.textContent = 'Opening…';
  try {
    opened = await keepTrying(async () => {
      if (revision !== openRevision) return;
      try { return await read(); } catch (error) { throw error.connection ? error : { data: error.message }; }
    }, () => { if (revision === openRevision) openStatus.textContent = noConnection('It opens by itself once you’re connected.'); });
  } catch ({ data }) { problem = data; }
  // Closing the dialog cancels what it was opening.
  if (revision !== openRevision) return;
  fileBusy = false;
  if (problem) { failed(what); openStatus.textContent = problem; refresh(); return; }
  openDialog.close();
  if (opened.address) location.href = `/${inEditor(location) ? 'editor' : 'levels'}/${opened.address}`;
  else if (opened.runs) {
    const fromLibrary = library.isOpen();
    if (fromLibrary) library.close();
    openSharedReplay({ ...opened, fromLibrary });
  }
  else openLevel(opened.level);
}

for (const id of ['open', 'open-replay']) $(id).addEventListener('click', () => showOpen());
openDialog.addEventListener('close', () => { openRevision++; fileBusy = false; refresh(); });
for (const [form, field, what] of [['open-link-form', openLink, 'open link'], ['old-code-form', oldCode, 'open old code']]) {
  $(form).addEventListener('submit', event => { event.preventDefault(); receive(what, () => openText(field.value)); });
}
$('choose-file').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const [file] = fileInput.files; fileInput.value = '';
  if (file) receive('open file', () => openFile(file));
});

async function copyField(field) {
  field.focus();
  field.select();
  try {
    await navigator.clipboard.writeText(field.value);
    return true;
  } catch { return false; }
}

const replayDialog = $('replay-dialog'), replayInput = $('replay-link'), replayShareStatus = $('replay-share-status');
const replayExport = $('export-replay'), replayCopyLink = $('copy-replay-link');
const replayShareButtons = [replayExport, replayCopyLink];
const LONG_LINK = 2000;
let replayDialogRevision = 0, replayBytes = null, sharing = null;
const library = myReplays({
  watch: source => openSharedReplay({ ...source, fromLibrary: true }), shareLink: shareReplay,
  pause: () => keys.clear(),
});

const currentReplayDialog = revision => replayDialog.open && revision === replayDialogRevision;

async function shareReplay(source) {
  if (!source || replayDialog.open || fileBusy || gesture) return;
  sharing = source;
  const revision = ++replayDialogRevision;
  replayBytes = null;
  $('replay-dialog-help').textContent = canKeepOnline() ? '“Copy link” keeps this replay online and gives it a short link.' : `Send a link or the replay file.${cloudReady && !source.link && source.own ? ' Sign in for a shorter link.' : ''}`;
  replayInput.value = '';
  for (const button of replayShareButtons) button.disabled = true;
  $('replay-code-size').hidden = true;
  replayShareStatus.textContent = 'Preparing replay…';
  keys.clear();
  replayDialog.showModal();
  try {
    const bytes = await encodeReplay(source.level, source.runs);
    if (!currentReplayDialog(revision)) return;
    replayBytes = bytes;
    replayInput.value = source.link ?? replayLink(bytes, location.href);
    if (!canKeepOnline()) showReplaySize();
    for (const button of replayShareButtons) button.disabled = false;
    replayShareStatus.textContent = '';
  } catch (error) { if (currentReplayDialog(revision)) replayShareStatus.textContent = error.message; }
}

function showReplaySize() {
  const size = $('replay-code-size'), { length } = replayInput.value;
  size.textContent = `${length.toLocaleString()} character link · ${replayBytes.length.toLocaleString()} bytes as a file` +
    (length > LONG_LINK ? '. Some chat apps cut off links this long, so the file is safer to send.' : '');
  size.hidden = false;
}
// Only the player's own runs are uploaded. Anyone else's keeps the link it came with.
function canKeepOnline() { return !sharing.link && sharing.own && !!lastPlayer(); }

$('share-replay').addEventListener('click', () => library.share(recap));
replayDialog.addEventListener('close', () => { sharing = replayBytes = null; });
// The level whose leaderboard this page's wins go on, if any. A draft that is shared with the player has none.
const boardPage = () => !cloudReady || playingReplayMap ? null : starter ? `starter:${starter}` : standalone && sharedMap && !sharedMap.draft ? sharedMap.page : null;
function showBoard() {
  keys.clear();
  leaderboard({ page: boardPage(), title: level.name, link: location.href, watch: watchRun, named: postAgain });
}
const placing = openPlacing(showBoard);
const postAgain = () => { if (recap?.own && !replayReturn && boardPage()) placing.again(); };
// Plays someone's run from the leaderboard over this level, which waits where it was. `?watch=` names the run, so that Back leaves it.
const watched = () => standalone && !replayPage ? new URL(location.href).searchParams.get('watch') : null;
function addressWatching(run) {
  const url = new URL(location.href);
  if (run) url.searchParams.set('watch', run); else url.searchParams.delete('watch');
  return url;
}
function watchRun(run) {
  if (watched()) history.replaceState(history.state, '', addressWatching(run)); else history.pushState({ watching: true }, '', addressWatching(run));
  openWatched();
}
async function openWatched() {
  const run = watched();
  if (!run) { if (recap?.run) closeSharedReplay(); return; }
  keys.clear();
  try {
    const replay = await openReplayText(replayAddress(run));
    if (watched() === run) openSharedReplay({ ...replay, run });
  } catch (error) { if (watched() === run) { history.replaceState(null, '', addressWatching()); say(error.message); } }
}
function stopWatching() {
  if (history.state?.watching) { history.back(); return; }
  history.replaceState(null, '', addressWatching());
  openWatched();
}
window.addEventListener('popstate', openWatched);
$('leaderboard').addEventListener('click', showBoard);
$('close-replay').addEventListener('click', closeSharedReplay);
$('play-replay-map').addEventListener('click', playReplayMap);
replayCopyLink.addEventListener('click', async () => {
  const revision = replayDialogRevision, source = sharing;
  let problem = '';
  if (canKeepOnline()) {
    replayCopyLink.disabled = true; replayShareStatus.textContent = 'Checking and saving the replay…';
    try { source.link = await uploadReplay(replayBytes, source.page); }
    catch (error) { failed('save replay'); problem = `${errorText(error)} This longer link holds the whole replay. `; }
    if (!currentReplayDialog(revision)) return;
    replayCopyLink.disabled = false;
    if (source.link) replayInput.value = source.link; else showReplaySize();
  }
  track('shared', { what: source.link ? 'replay link' : 'long replay link' });
  const copied = await copyField(replayInput);
  if (currentReplayDialog(revision)) replayShareStatus.textContent = problem + (copied ? 'Link copied.' : 'Link selected. Copy it to share.');
});
replayExport.addEventListener('click', () => {
  if (!replayBytes || !sharing) return;
  track('shared', { what: 'replay file' });
  downloadFile(replayBytes, sharing.level.name, REPLAY_EXTENSION);
});

function openLinkedReplay() {
  if (!replayPage) return;
  const text = location.hash || location.pathname !== '/replays' ? location.href : '';
  if (!text) {
    document.title = 'Replays - Book of Nope';
    library.open(params.get('view'), params.get('player') ?? '');
    return;
  }
  showOpen(text);
  receive('open link', () => openText(text));
}
window.addEventListener('hashchange', openLinkedReplay);

// Accounts. A signed-in player's pages live in their own notebook, which stays the same as their account.
let editing, together = false;
function mapDetails(id) { return player?.shared.find(map => map.page === id) ?? player?.maps.find(map => map.page === id); }
function sharedDraft() {
  if (!sync || mode !== 'edit' || document.hidden || viewing) return;
  const map = mapDetails(activePage().cloud?.id);
  if (map?.sharedEditing && canEditDraft(map.role ?? 'owner')) return map.page;
}

let liveDelay = SHARED_DELAY;
function showActivity(peers) {
  together = !!peers?.length;
  const status = $('live-status');
  status.hidden = !together;
  status.textContent = together ? `Editing with ${peers[0]}${peers.length > 1 ? ` +${peers.length - 1}` : ''}` : '';
  status.title = together ? peers.join(', ') : '';
  sync?.editingTogether(together ? editing.page : null);
  updatePace(liveDelay);
}

function saveHint() {
  if (!together) return 'Saves every minute, and when you leave this window.';
  return liveDelay === SHARED_DELAY ? 'Saving shared changes every five seconds.' :
    `Saving every ${liveDelay / 1000} seconds to conserve your daily allowance. You can still save now.`;
}

function updatePace(delay) {
  liveDelay = delay;
  if (['saved', 'unsaved'].includes($('save').dataset.status)) $('save').title = saveHint();
  $('live-status').dataset.slow = String(delay > SHARED_DELAY);
}

function stopEditing() {
  editing?.stop();
  editing = null;
  showActivity([]);
}
function signalEdit() {
  const page = sharedDraft();
  if (!page) return;
  if (editing?.page !== page) {
    stopEditing();
    const session = cloud.editing(page, active => { if (session === editing) showActivity(active); });
    editing = session;
  }
  editing.edited();
}

const sharedWithMe = id => player?.shared.find(map => map.page === id);
const pageRole = page => sharedWithMe(page.cloud?.id)?.role ?? 'owner';
const published = page => {
  const map = mapDetails(page.cloud?.id);
  return map?.live ? map : null;
};
function activePage() { return pages[pageIndex]; }

// Mark the cells that changed on a peer's save. No pointer traffic leaves the browser.
let highlights, clearHighlights;
function markChanges(previous, next) {
  const tiles = level => {
    const grid = new Map();
    for (const layer of level.layers) {
      for (const item of [...layer.objects, ...layer.triggers]) for (const point of item.cells ?? [item]) {
        const { x, y } = point;
        grid.set(`${layer.id}/${x}/${y}`, { x, y, layer: layer.id, type: item.type ?? 'trigger' });
      }
    }
    return grid;
  };
  const before = tiles(previous), after = tiles(next);
  const cells = [];
  for (const [key, cell] of after) if (before.get(key)?.type !== cell.type) cells.push(cell);
  for (const [key, cell] of before) if (!after.has(key)) cells.push(cell);
  if (!cells.length) return;
  highlights = { page: activePage(), cells };
  clearTimeout(clearHighlights);
  clearHighlights = setTimeout(() => { highlights = null; invalidate(); }, 1200);
}

const accountNotebook = {
  pages, removed,
  text: textOf, beaten: isBeaten,
  playing: () => mode === 'play',
  drawing: () => !!gesture || dragging() || fileBusy || !!document.querySelector('.inline-name')
    || document.activeElement === $('title') && $('title').value !== level.name
    || document.activeElement === pageNote && pageNote.value !== (level.note ?? ''),
  add(text, cloud) { pages.push(pageDraft(parseLevel(text), cloud)); refresh(); },
  replace(page, text) {
    const next = parseLevel(text);
    if (page !== activePage()) { page.level = next; return; }
    if (!$('access-dialog').open && !publishing) publishDialog.close();
    if (mapDetails(page.cloud.id)?.sharedEditing) markChanges(level, next);
    level = next; keepSelected(namedItems(level));
    if (!currentTrigger()) setActiveTrigger(null);
    validLayer(); treeRevision++;
    refresh();
  },
  drop(page) {
    const index = pages.indexOf(page), shown = page === activePage();
    syncPage();
    pages.splice(index, 1);
    if (!pages.length) pages.push(emptyAccountMap());
    if (shown) { $('access-dialog').close(); $('versions-dialog').close(); publishDialog.close(); $('delete-dialog').close(); }
    if (shown) openPage(Math.min(index, pages.length - 1), page.cloud.placeholder ? 'Ready.' : `${page.level.name} is no longer in your account.`);
    else { if (index < pageIndex) pageIndex--; refresh(); }
  },
  merge(page, ours, theirs) {
    const newer = sinceJoining(page, ours, theirs);
    if (newer) return newer;
    // Players who draw together see what the others do, and the last one wins. Nobody sees what two devices did apart from each other.
    const careful = !mapDetails(page.cloud.id)?.sharedEditing;
    return mergeEdits(page.cloud.text, ours, theirs, changes => {
      for (const entry of [...page.undo, ...page.redo]) {
        renameIds(entry.before, changes);
        renameIds(entry.after, changes);
      }
      page.activeLayer = changes.get(page.activeLayer) ?? page.activeLayer;
      if (page !== activePage()) return;
      activeLayer = changes.get(activeLayer) ?? activeLayer;
      triggerId = changes.get(triggerId) ?? triggerId;
      selection = new Set([...selection].map(key => renameKey(key, changes)));
      folds.rename(changes);
    }, careful);
  },
  conflict(page) {
    const { name } = levelOf(page);
    // Two levels with the same title would be hard to tell apart.
    const copy = copyLevel(levelOf(page), pages.filter(other => other !== page).map(other => levelOf(other).name));
    if (page === activePage()) level.name = copy.name; else page.level = copy;
    setMessage(`“${name}” was also changed somewhere else. Both versions are in “Your levels” now${copy.name === name ? '' : `, and this device’s is “${copy.name}”`}.`);
    refresh();
  },
  unreadable: () => setMessage('One of your levels couldn’t be opened here. Reload the page to try it again. The others are saved as usual.'),
  // A level that became one of its own has a new address.
  store() { storeNotebook(); showAddress(); },
};

const SAVE_LABELS = { local: 'Only on this device', unsaved: 'Save', saving: 'Saving…', saved: 'Saved', failed: 'Not saved', refused: 'Not saved' }, SAVING_TIME = 700;
let savingUntil = 0, saveTimer, saveState = ['saved'], saveNote;
// Whether the account can't be reached. At first, it's only a moment away.
let accountLost = false, losing;
function showLost(lost) {
  clearTimeout(losing);
  if (lost === accountLost) return;
  accountLost = lost;
  showSaving(...saveState);
  // What was drawn meanwhile has waited long enough.
  if (!lost) sync?.flush();
}
// The connection also drops for a moment when a pass runs out.
function followConnection(connected) {
  clearTimeout(losing);
  if (connected) showLost(false); else losing = setTimeout(showLost, 3000, true);
}
const lostHint = () => `${offline() ? 'You’re offline.' : 'Your account can’t be reached right now.'} `;
function showSaving(status, problem) {
  saveState = [status, problem];
  // Whatever the account doesn't have is only here while it can't be reached.
  if (accountLost && ['unsaved', 'saving', 'failed'].includes(status)) status = 'local';
  else if (!accountLost && status === 'local') status = 'unsaved';
  clearTimeout(saveTimer);
  if (status === 'saving') savingUntil = performance.now() + SAVING_TIME;
  // A save is often too quick to see, so the label stays for a moment.
  const left = savingUntil - performance.now();
  if (!['saving', 'local'].includes(status) && left > 0) { saveTimer = setTimeout(() => showSaving(...saveState), left); return; }
  const button = $('save'), text = status === 'failed' ? `${problem.data?.later ? `${problem.data.later} ` : ''}Saved on this device. Trying your account again…` : status === 'refused' ? problem
    : status === 'local' ? `${lostHint()}Your latest changes are saved on this device, and go to your account by themselves once you’re connected.` : null;
  if (text && button.dataset.status !== status) { failed('save'); setMessage(text); }
  else if (!text && saveNote && message === saveNote) setMessage('You’re connected again.');
  saveNote = text;
  button.dataset.status = status;
  button.textContent = SAVE_LABELS[status];
  button.title = text ?? saveHint();
  button.disabled = status === 'saving' || status === 'saved';
  refreshSharing();
}

function openAccountNotebook(user) {
  stopEditing();
  sync?.stop(); sync = null; player = null;
  if (user !== account) {
    if (mode === 'play') exitPlay();
    storeNotebook();
    account = user;
    const notebook = openNotebook();
    pages.splice(0, pages.length, ...notebook.pages);
    openPage(notebook.active, user ? 'Signed in.' : 'Signed out. Your account’s levels come back when you sign in.');
  }
  $('save').hidden = !user;
  refreshSharing();
  if (!user) return;
  liveDelay = SHARED_DELAY;
  const onStatus = (status, problem) => {
    showSaving(status, problem);
    if (['saved', 'refused'].includes(status)) tellJoined();
  };
  sync = createSync({ api: cloud, notebook: accountNotebook, onStatus, onPace: updatePace });
  sync.edited();
}

// Leaves for a map of the player's own. `choose` gets their maps, and returns the place of the one to open.
function openMyMap(choose) {
  account = lastPlayer();
  const { pages } = openNotebook(), active = choose(pages);
  if (!storePages(pages, active)) { setMessage(message); return; }
  $('copy-map').disabled = true;
  location.href = `/editor/${idOf(pages[active])}`;
}
$('copy-map').addEventListener('click', () => { track('map_copied'); openMyMap(pages => pages.push(copyMap(sharedMap.level, pages)) - 1); });

async function startAccount() {
  // The levels of whoever was here last show before sign-in has loaded, and this says so if any of them hasn't been sent.
  if (account) { $('save').hidden = false; sync = createSync({ api: null, notebook: accountNotebook, onStatus: showSaving }); sync.edited(); }
  const onTrouble = () => showLost(true);
  const { openAccount } = await keepTrying(() => import('./account.js'), onTrouble);
  cloud = await openAccount({ onTrouble, onConnection: followConnection });
  showLost(false);
  cloud.follow({
    onUser: openAccountNotebook,
    onPages: async details => {
      const first = !player, syncing = sync;
      player = details;
      refreshSharing();
      await syncing?.receive([...details.maps, ...details.shared.filter(map => canEditDraft(map.role))]);
      if (first && syncing === sync) goOnPublishing();
    },
  });
}
addEventListener('offline', () => showLost(true));
addEventListener('online', () => { if (cloud?.isConnected()) showLost(false); });
$('save').addEventListener('click', () => { tryNow(); sync?.flush(); });
// Leaving saves right away. The strip is where a player signs in and out.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { stopEditing(); sync?.flush(); }
});
window.addEventListener('pagehide', stopEditing);
window.addEventListener('blur', () => sync?.flush());
document.querySelector('stay-put-header').addEventListener('click', () => { sync?.flush(); sessionStorage.removeItem(PUBLISHING); }, true);

// What was drawn before signing in goes to the account with everything else.
function tellJoined() {
  const refusals = new Map(pages.flatMap(page => page.cloud.refused === textOf(page) ? [[idOf(page), page.cloud.refusal]] : []));
  const news = joiningNews(account, pages.map(page => ({ ...page, level: levelOf(page) })), refusals);
  if (news) setMessage(news);
}

// A player who signed in to publish a map goes on with that map.
async function goOnPublishing() {
  // An account that is reached late may find the player in the middle of something.
  while (!idle()) await new Promise(resolve => setTimeout(resolve, 500));
  const text = sessionStorage.getItem(PUBLISHING), index = text ? pages.findIndex(page => textOf(page) === text) : -1;
  sessionStorage.removeItem(PUBLISHING);
  if (index < 0) return;
  if (index !== pageIndex) openPage(index, message);
  showPublish();
}

const publishDialog = $('publish-dialog'), publishStatus = $('publish-status'), makerInput = $('maker-name');
// What a page needs before it can be published, in order. Only the next step has a button.
function publishSteps() {
  const page = activePage(), saving = $('save').dataset.status, missing = playabilityIssues(level);
  const saved = !!account && page.cloud.revision > 0 && page.cloud.text === textOf(page);
  return [
    { done: !!account, name: account ? 'Signed in' : 'Sign in', button: 'Sign in', ready: !!cloud && !accountLost, action: signInToPublish },
    { done: saved, name: saved ? 'Saved to your account' : 'Save it to your account',
      button: saving === 'saving' ? 'Saving…' : 'Save', ready: saving !== 'saving' && !!player && !accountLost,
      help: page.cloud?.refused === textOf(page) ? page.cloud.refusal : ['failed', 'local'].includes(saving) && $('save').title, action: () => sync.flush() },
    { done: isBeaten(page), name: isBeaten(page) ? 'Beaten' : 'Beat it, to prove it can be done', button: 'Play test', ready: !missing.length, help: missing.join(' '), action: playToPublish },
  ];
}
function refreshSteps(steps) {
  const next = steps.find(({ done }) => !done), list = $('publish-steps'), focused = list.contains(document.activeElement);
  list.replaceChildren(...steps.map(step => {
    const row = make('li', { className: step.done ? 'done' : '' }, make('span', {}, step.name));
    if (step === next) {
      row.append(makeButton(step.button, step.action, { className: 'primary', disabled: !step.ready }));
      if (step.help) row.append(make('small', {}, step.help));
    }
    return row;
  }));
  if (focused) list.querySelector('button:enabled')?.focus();
}
function signInToPublish() {
  // The page is found again after signing in, which can leave this site and come back.
  sessionStorage.setItem(PUBLISHING, textOf(activePage()));
  publishDialog.close();
  signIn('publish');
}
let playingToPublish = false;
function playToPublish() {
  publishDialog.close();
  playingToPublish = true;
  enterPlay();
}

function refreshSharing() {
  if (editing && editing.page !== sharedDraft()) stopEditing();
  if (standalone || viewing) return;
  $('publish-heading').textContent = `Share “${level.name}”`;
  if (!cloudReady) return;
  const page = activePage(), beaten = isBeaten(page), sharing = published(page), current = !!sharing && !sharing.changed && page.cloud.text === textOf(page);
  $('beaten').textContent = current ? 'Published' : !beaten ? 'Not beaten' : sharing ? 'Unpublished changes' : 'Beaten';
  $('beaten').title = current ? 'Everyone can play this version.' : beaten ? 'You beat this version of the level.' : 'Beat this level in Play test to publish it. Changing the title or note doesn’t undo a win.';
  $('beaten').classList.toggle('done', current || beaten && !sharing);

  const role = pageRole(page), shared = sharedWithMe(page.cloud?.id), owner = canShare(role);
  $('delete-map').hidden = !owner;
  $('earlier-versions').hidden = !player || !owner || !page.cloud.revision;
  $('private-share').hidden = !player;
  $('role-summary').textContent = shared ? `${roles[role]} · Shared draft` : 'Invite people or add credits without publishing the draft.';
  $('share-players').hidden = !owner;
  const steps = publishSteps(), ready = steps.every(({ done }) => done);
  $('publish-help').textContent = !sharing ? 'Publish it to get a link. Everyone can find it on the Levels page, play it and see that you made it. We may feature it.'
    : current ? 'Everyone can find it on the Levels page. Changes you make stay private until you publish them.'
    : 'People are playing the version you published before your changes.';
  if (!owner) $('publish-help').textContent = 'Only owners can share or publish this level.';
  if (accountLost) $('publish-help').textContent = `${lostHint()}Sharing and publishing need a connection. You can still save the level as a file.`;
  $('share-players').disabled = $('earlier-versions').disabled = accountLost;
  $('published-link').hidden = !sharing;
  $('unpublish').hidden = !sharing || !owner;
  if (sharing) $('map-link').value = mapLink(sharing.address);
  $('publish-steps').hidden = current || !owner;
  if (publishDialog.open && !current) refreshSteps(steps);
  $('publish-page').textContent = sharing ? 'Publish changes' : 'Publish';
  $('maker').hidden = current || !ready || !owner || !!player?.name;
  $('publish-page').hidden = current || !owner;
  $('publish-page').disabled = !ready || publishing || accountLost || !player || !player.name && !makerInput.value.trim();
  $('unpublish').disabled = publishing || accountLost;
  const saved = shared ?? player?.maps.find(map => map.page === page.cloud?.id);
  $('restore-option').hidden = !owner || !(saved?.canRestore || sharing && !current || saved?.lastPublished && textOf(page) !== page.cloud.text);
  $('restore-published').disabled = publishing || accountLost;
}
function showPublish() {
  if (!idle()) return;
  step('publish_opened');
  makerInput.value = player?.name ?? '';
  publishStatus.textContent = '';
  publishDialog.showModal();
  refreshSharing();
}
let publishing = false;
async function changeSharing(action, done) {
  publishing = true; refreshSharing();
  publishStatus.textContent = 'One moment…';
  try { await action(); publishStatus.textContent = done; }
  catch (error) { failed('publish'); publishStatus.textContent = errorText(error); }
  finally { publishing = false; refresh(); }
}
makerInput.addEventListener('input', refreshSharing);
$('share-players').addEventListener('click', async () => {
  const page = activePage();
  $('share-players').disabled = true;
  await sync.flush();
  $('share-players').disabled = false;
  if (!publishDialog.open || activePage() !== page) return;
  if (!page.cloud.revision || page.cloud.text !== textOf(page)) {
    publishStatus.textContent = page.cloud.refusal ?? 'Save your changes to your account before sharing.';
    return;
  }
  manageAccess(cloud, page.cloud.id, level.name);
});
$('share').addEventListener('click', showPublish);
$('save-file').addEventListener('click', async () => {
  try {
    downloadFile(await encodeLevel(level), level.name, '.moe');
    track('shared', { what: 'map file' });
    publishStatus.textContent = 'File saved.';
  } catch (error) { publishStatus.textContent = `Could not save the file: ${error.message}`; }
});
$('publish-page').addEventListener('click', () => changeSharing(async () => {
  const page = activePage();
  await sync.flush();
  if (textOf(page) !== page.cloud.text) throw { data: page.cloud.refusal };
  await cloud.publish({ page: page.cloud.id, revision: page.cloud.revision, ...(!player.name && { maker: makerInput.value }) });
  track('page_published');
  refreshProfile().catch(() => {});
}, 'Published. It’s on the Levels page now.'));
$('restore-published').addEventListener('click', () => {
  const page = activePage(), { id, revision, text } = page.cloud, expected = textOf(page);
  if (!confirm('Replace everyone’s draft with the last published version? Duplicate the level first to keep a private copy of these edits.')) return;
  changeSharing(async () => {
    await sync.flush();
    if (page !== activePage() || textOf(page) !== expected || page.cloud.text !== expected || page.cloud.revision !== revision + Number(text !== expected)) throw { data: 'The draft changed. Review it before restoring.' };
    await cloud.restorePublished(id, page.cloud.revision);
  }, 'Restored the last published version.');
});
$('earlier-versions').addEventListener('click', () => {
  if (!idle()) return;
  const page = activePage();
  showEarlierVersions(cloud, page.cloud.id, async () => {
    await sync.flush();
    if (textOf(page) !== page.cloud.text) throw { data: page.cloud.refusal ?? 'Your latest changes aren’t in your account yet. Try again once they’re saved.' };
    return page.cloud.revision;
  });
});
$('unpublish').addEventListener('click', () => changeSharing(() => cloud.unpublish(activePage().cloud.id), 'Unpublished. It’s off the Levels page, and its link no longer works.'));
$('copy-map-link').addEventListener('click', async () => {
  track('shared', { what: 'map link' });
  publishStatus.textContent = await copyField($('map-link')) ? 'Link copied.' : 'Link selected. Copy it to share.';
});

const SELECTION_PREFIX = 'MOE-SELECTION:';
let copiedItems = '';
const typing = target => target instanceof Element && !!target.closest('input, textarea, select, [contenteditable]');

function selectionText() {
  return SELECTION_PREFIX + stringifyLevel(copyItems(level, selection));
}

function pasteText(text) {
  if (!canEdit() || fileBusy) return;
  try {
    const next = pasteItems(level, parseLevel(text.slice(SELECTION_PREFIX.length)), activeLayer);
    validateLevel(next.level);
    const before = level;
    level = next.level;
    selection = next.selection;
    tool = 'select'; updateActiveTrigger();
    if (next.layers.length > 1 && layerView === 'solo') layerView = 'stack';
    recordChange(before, 'Selection pasted.');
    used('paste');
  } catch (error) { setMessage(error.message); }
}

window.addEventListener('copy', event => {
  if (mode !== 'edit' || openDialog.open || typing(event.target) || !selection.size ||
      !event.clipboardData || !window.getSelection()?.isCollapsed) return;
  try {
    copiedItems = selectionText();
    event.clipboardData.setData('text/plain', copiedItems);
    event.preventDefault();
    setMessage('Selection copied.');
  } catch (error) { setMessage(error.message); }
});

window.addEventListener('paste', event => {
  if (dialogOpen() || typing(event.target)) return;
  const text = event.clipboardData?.getData('text/plain') ?? '';
  if (text.startsWith(SELECTION_PREFIX)) {
    if (mode === 'edit') { event.preventDefault(); pasteText(text); }
  } else if (canOpen(text)) { event.preventDefault(); showOpen(text); }
});

$('copy-items').addEventListener('click', async () => {
  try { copiedItems = selectionText(); }
  catch (error) { setMessage(error.message); return; }
  try {
    await navigator.clipboard.writeText(copiedItems);
    setMessage('Selection copied.');
  } catch { setMessage('Selection copied in this editor. Use the copy shortcut to send it to another window.'); }
});

$('paste-items').addEventListener('click', async () => {
  let text;
  try { text = await navigator.clipboard.readText(); }
  catch { text = copiedItems; }
  if (text?.startsWith(SELECTION_PREFIX)) pasteText(text);
  else if (text && canOpen(text)) showOpen(text);
  else setMessage('Use the paste shortcut to paste a copied selection.');
});

function clearAttempts() { attempts = []; recap = null; tear = null; discarded.hidden = true; }
function enterPlay() {
  if (mode === 'play') return;
  try { validateLevel(level); freshPage(); }
  catch (error) { setMessage(error.message); return; }
  sync?.flush();
  mode = 'play'; setActiveTrigger(null); gesture = null; drag = null; hover = null; deaths = 0; keys.clear();
  if (tool === 'trigger') tool = 'select';
  clearAttempts();
  if (!standalone) playTested();
  const goal = game.coinCount ? 'Collect every coin to unlock the door.' : 'Reach the door.';
  message = document.body.classList.contains('touch-input') ? goal : `${goal} ← → / A D · Space / ↑ / W jump · R retry · M mute · Esc settings.`; refresh(); $('play-mode').blur();
}
function exitPlay() {
  if (recap?.run) { stopWatching(); return; }
  if (replayReturn) { if (!replayPage || recap.fromLibrary) closeSharedReplay(); return; }
  if (journey) location.href = journey.out;
  if (standalone) return;
  if (mode !== 'play') return;
  mode = 'edit'; game = null; attempt = null; clearAttempts();
  keys.clear(); selection.clear(); message = viewing ? 'Back to looking around.' : 'Back to editing.'; refresh(); $('edit-mode').blur(); sync?.edited();
  if (playingToPublish && isBeaten(activePage())) showPublish();
  playingToPublish = false;
}
// Whether Esc and Start hold a level behind the settings. They leave an ending or a replay instead.
const opensSettings = () => (playsLevel() || playTesting()) && !recap;
function endAttempt(outcome) {
  const run = finishAttempt(attempt, game, outcome, attempts.length, Math.floor(Math.random() * (MAX_SPLAT + 1)));
  endTry(run);
  if (!starter && boardPage()) noteTry(boardPage(), outcome === 'won');
  attempts.push(run); attempt = null; return run;
}
whenLeaving(() => { if (attempt?.ticks) endTry({ outcome: 'aborted', duration: attempt.ticks * STEP }); });
function refreshCoinProgress() {
  const progress = $('coin-progress');
  progress.hidden = mode !== 'play' || !!recap || !game?.coinCount;
  if (!progress.hidden) {
    const text = `Coins ${game.coinCount - game.coinsRemaining.size}/${game.coinCount}`;
    if (progress.textContent !== text) progress.textContent = text;
  }
}
function freshPage() {
  game = startGame(level); attempt = beginAttempt(game); stage = reducedMotion.matches ? undefined : openStage(game); accumulator = 0;
  refreshCoinProgress();
}
function retry() {
  if (mode !== 'play' || replayReturn) return;
  if (recap && !reducedMotion.matches) discardPage();
  else { tear = null; discarded.hidden = true; }
  if (recap) { recap = null; attempts = []; deaths = 0; startLevelAgain(); }
  else if (attempt?.ticks) endAttempt('aborted');
  freshPage();
  message = 'Try again.'; refresh();
}
function refreshRecap() {
  $('ending-actions').hidden = !recap;
  $('page-footer').hidden = !!recap;
  $('placing').hidden = !recap || !!replayReturn || !boardPage();
  const paper = $('paper-wrap');
  if (!recap) { delete paper.dataset.ending; return; }
  const { time, intro, replayEnd, contact, total } = recap;
  const finished = time >= total;
  const playbackTime = time - intro;
  paper.dataset.view = playbackTime < 0 ? 'stack' : 'light';
  const runs = recap.runs.length, shown = recap.shown.length, some = shown < runs ? `${shown} of ${runs}` : runs, deaths = recap.shown.filter(run => run.stain).length;
  paper.dataset.ending = runs > 1 && time >= contact ? 'bound' : 'loose';
  const splats = `${deaths} ink splat${deaths === 1 ? '' : 's'}`;
  const result = recap.winner !== undefined ? 'Winning try replayed' : runs === 1 ? 'First try! 1 run replayed' : `${some} runs layered together`;
  const playing = runs === 1 ? 'Replaying your run.' : `Playing ${some} runs together on transparent sheets.`;
  const ending = time < replayEnd ? ' Finishing the handwriting…' : finished ? '' : ' Finishing the page…';
  $('replay-status').textContent = playbackTime < 0 ? `Page complete in ${runs === 1 ? 'one try' : `${runs} tries`}.`
    : playbackTime < recap.playDuration ? playing : `${result}${recap.winner === undefined ? ` · ${splats} revealed` : ''}.${ending}`;
  if (time >= replayEnd && skipEnding.matches(':focus-visible')) recap.focusReplay = true;
  watchEnding.hidden = !finished;
  retryLevel.hidden = !finished || !!replayReturn;
  if (onward) onward.hidden = !finished || !!replayReturn || !journey;
  skipEnding.hidden = playbackTime < 0 || time >= replayEnd;
  if (finished && recap.focusReplay) {
    recap.focusReplay = false;
    watchEnding.focus({ preventScroll: true });
  }
  updateEndingFocus();
}
function placeEndingButtons() {
  if (!recap) return;
  recap.layout = endingLayout(recap.level, canvas.clientWidth, { onward: replayReturn ? null : journey?.button });
  const { width, height, actions } = recap.layout;
  for (const button of endingButtons.filter(button => actions[button.id])) {
    const { x, y, w, h } = actions[button.id];
    Object.assign(button.style, {
      left: `${x / width * 100}%`, top: `${y / height * 100}%`,
      width: `${w / width * 100}%`, height: `${h / height * 100}%`,
    });
  }
  invalidate();
}
function updateEndingFocus() {
  if (!recap) return;
  const visible = endingButtons.filter(button => !button.hidden);
  const target = visible.find(button => button.matches(':focus-visible'))
    ?? (canHover.matches ? visible.find(button => button.matches(':hover')) : undefined)
    ?? (onward?.hidden ? undefined : onward);
  const focused = target?.id;
  if (focused === recap.focused) return;
  recap.focused = focused;
  recap.circle = reducedMotion.matches ? 1 : 0;
  invalidate();
}
function startRecap() {
  endAttempt('won');
  journey?.finish();
  message = 'Page complete! All runs are on the light table.';
  if (!standalone) { step('page_beaten'); activePage().beaten.add(gameplayText(level)); storeNotebook(); }
  showRecap(level, attempts, { own: true, page: activePage().cloud?.id });
  library.remember(recap);
  if (boardPage()) placing.add(boardPage(), level, attempts.at(-1));
  sound.play('stamp', { delay: recap.stampLands });
}
// A replay with more attempts than this device keeps up with shows the ones that differ the most.
function planRecap(runs) {
  const quiet = reducedMotion.matches, plan = planEnding(runs, { quiet, stamped: !quiet && !replayReturn, shown: runs.length > FEWEST ? mostDistinct(runs, attemptsToShow()) : runs });
  return { ...plan, cues: replayCues(plan), frames: [] };
}
function showRecap(page, runs, source) {
  const quiet = reducedMotion.matches, plan = planRecap(runs);
  recap = { ...plan, ...source, level: page, time: quiet && !replayReturn ? plan.total : 0, circle: 0, holdStartFrame: !!replayReturn };
  refresh(); placeEndingButtons();
}
function openSharedReplay({ level: page, runs, page: id, link, entry, fromLibrary, winner, run }) {
  replayReturn = { mode, recap, discardedHidden: discarded.hidden, ...replayReturn, page: id };
  mode = 'play'; discarded.hidden = true; keys.clear();
  if (replayPage) document.title = `${page.name} replay - Book of Nope`;
  showRecap(page, runs, { entry, link, page: id, own: !!entry, fromLibrary, winner, run });
}
// Goes on with the level under a run from its leaderboard, or opens the one that a replay was played on. A level that isn't published any more, or never
// was, takes the place of this page's own. The editor keeps the player's pages, so it doesn't offer this.
async function playReplayMap() {
  if (recap.run) { stopWatching(); return; }
  const source = recap, published = replayReturn.page && await loadMap(replayReturn.page).catch(() => null);
  if (recap !== source) return;
  if (published) { location.href = mapLink(published.address); return; }
  playingReplayMap = true;
  pages[0] = pageDraft(recap.level, replayReturn.page && { id: replayReturn.page });
  ({ level, activeLayer, undo, redo } = pages[0]);
  replayReturn = null; journey = null; mode = 'edit';
  enterPlay(); startLevel();
}
function closeSharedReplay() {
  if (!replayReturn) return;
  const { fromLibrary } = recap;
  ({ mode, recap } = replayReturn);
  discarded.hidden = replayReturn.discardedHidden;
  replayReturn = null; keys.clear();
  refresh(); placeEndingButtons();
  if (fromLibrary) {
    if (document.body.classList.contains('library')) document.title = 'Replays - Book of Nope';
    library.open();
  }
}
function drawRecap() {
  const { level: page, time, intro, replayEnd, bound, total, layout, focused, circle } = recap;
  const actions = [];
  if (time >= bound) {
    const writing = total - bound;
    actions.push([watchEnding.id, progress(time, bound, bound + .68 * writing)]);
    if (!replayReturn) actions.push([retryLevel.id, progress(time, bound + .32 * writing, total)]);
    if (layout.actions[onward?.id]) actions.push([onward.id, progress(time, bound + .32 * writing, total)]);
  } else if (time >= intro && time < replayEnd) {
    actions.push([skipEnding.id, progress(time, intro, Math.min(replayEnd, intro + SKIP_WRITE_TIME))]);
  }
  drawEnding(ctx, page, recap, time, { layout, game, stage, still: reducedMotion.matches, actions, focused, circle, draw: drawPlayed });
}
watchEnding.addEventListener('click', () => {
  if (!recap) return;
  const transferFocus = watchEnding.matches(':focus-visible');
  if (recap.runs.length > FEWEST) learnPace(recap.frames, recap.shown.length); Object.assign(recap, planRecap(recap.runs));
  recap.holdStartFrame = true;
  recap.time = recap.intro; refreshRecap(); invalidate();
  if (transferFocus) skipEnding.focus({ preventScroll: true });
});
function showFinalSheet() {
  if (!recap || skipEnding.hidden) return;
  recap.time = recap.replayEnd; refreshRecap(); invalidate();
}
// Skips to the end of the ending, then on to what comes after the level.
function goOn() {
  if (!onward || onward.hidden) showFinalSheet(); else location.href = journey.onward;
}
skipEnding.addEventListener('click', showFinalSheet);
retryLevel.addEventListener('click', retry);
onward?.addEventListener('click', goOn);
for (const button of endingButtons) {
  for (const event of ['pointerenter', 'pointerleave', 'focus', 'blur']) {
    button.addEventListener(event, () => queueMicrotask(updateEndingFocus));
  }
}
window.addEventListener('resize', placeEndingButtons);
$('play-mode').addEventListener('click', enterPlay); $('edit-mode').addEventListener('click', exitPlay); $('retry').addEventListener('click', () => { retry(); $('retry').blur(); });
const bindings = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'jump', KeyW: 'jump', Space: 'jump' };
const toolShortcuts = { KeyV: 'select', KeyT: 'trigger', KeyE: 'erase' };
const editShortcuts = { KeyG: groupSelection, KeyR: rotateTiles, KeyX: changeColor, KeyF: find };
const nudges = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const layerSteps = { BracketRight: 1, BracketLeft: -1 };
window.addEventListener('keydown', event => {
  if (event.defaultPrevented || held()) return;
  if (typing(event.target)) {
    if (event.code !== 'Escape' || !$('cue-sheet').contains(event.target) && tool !== 'trigger') return;
    event.target.blur();
  }
  const command = event.metaKey || event.ctrlKey, browserModifier = command || event.altKey;
  if (mode === 'play') {
    if (browserModifier) return;
    if (!recap && bindings[event.code]) { event.preventDefault(); keys.add(event.code); }
    if (recap && event.target === document.body && (event.code === 'Space' || event.code === 'Enter')) {
      event.preventDefault();
      if (!event.repeat) goOn();
    }
    if (event.code === 'KeyR' && !event.repeat && !replayReturn) { event.preventDefault(); retry(); }
    if (sharedKey(event) === 'menu') {
      if (!opensSettings()) exitPlay();
      else { event.preventDefault(); settings.menu.showPopover(); }
    }
    return;
  }
  if (event.code === 'Escape') {
    if (tool === 'trigger' && gesture) {
      const pointer = gesture.pointer;
      gesture = null; drag = null; marquee = null;
      if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
    }
    clearSelection(); refresh(); return;
  }
  if (command && (event.code === 'KeyZ' || event.code === 'KeyY')) {
    event.preventDefault();
    if (event.code === 'KeyY' || event.shiftKey) restoreHistory(redo, undo); else restoreHistory(undo, redo);
    return;
  }
  if (command && event.code === 'KeyA' && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    if (!gesture && !fileBusy) {
      selectLayerItems(layerItems(layerById(level, activeLayer)));
      refresh();
    }
    return;
  }
  if (command && !event.altKey && layerSteps[event.code]) {
    // Without this, the browser would go back or forward in its history.
    event.preventDefault();
    if (mode !== 'edit' || !selection.size) return;
    const step = layerSteps[event.code];
    // At the top or bottom, the single step reports why nothing moved.
    moveSelectionLayer((event.shiftKey && layerShift(level, selection, step > 0 ? 'front' : 'back')) || step);
    return;
  }
  if (browserModifier) return;
  if (nudges[event.code] && selection.size && !gesture) {
    event.preventDefault(); moveSelected(...nudges[event.code]); return;
  }
  if (event.code === 'Delete' || event.code === 'Backspace') { if (mode === 'edit' && selection.size) { event.preventDefault(); deleteSelection(); } }
  if (toolShortcuts[event.code]) { event.preventDefault(); setTool(toolShortcuts[event.code]); }
  if (editShortcuts[event.code] && !event.repeat) { event.preventDefault(); editShortcuts[event.code](); }
  const brushButton = paletteKeys.get(event.key.toLowerCase());
  if (canEdit() && brushButton) {
    event.preventDefault();
    brushButton.click();
  }
});
window.addEventListener('keyup', event => keys.delete(event.code)); window.addEventListener('blur', () => keys.clear());
// The touch controls follow the input in use: a touch shows them, and a game key or controller hides them.
const touchInput = on => document.body.classList.toggle('touch-input', on);
touchInput(matchMedia('(pointer:coarse)').matches);
window.addEventListener('pointerdown', event => { if (event.pointerType === 'touch') touchInput(true); }, true);
window.addEventListener('keydown', event => { if (bindings[event.code] && !typing(event.target)) touchInput(false); });
// A thumb held on the play screen is playing, so the browser's long-press menu stays shut.
document.querySelector('.page-area').addEventListener('contextmenu', event => { if (document.body.matches('.playing.touch-input')) event.preventDefault(); });
openPad($('steer'), side => { for (const way of ['left', 'right']) keys[way === side ? 'add' : 'delete'](way); });
for (const button of document.querySelectorAll('[data-input]')) {
  const input = button.dataset.input;
  const press = down => { button.classList.toggle('pressed', down); keys[down ? 'add' : 'delete'](input); };
  button.addEventListener('pointerdown', event => { event.preventDefault(); button.setPointerCapture(event.pointerId); press(true); });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(name, () => press(false));
}
function input() {
  const { x = 0, down = [] } = pad ?? {}, result = { left: x < -.3 || !!down[14], right: x > .3 || !!down[15], jump: !!down[BUTTON.bottom] && !spent };
  if (result.left || result.right || result.jump) { touchInput(false); usedController(); }
  for (const key of keys) result[bindings[key] || key] = true;
  return result;
}
// The game and its sound wait behind whatever covers them.
// This is asked in every frame, and the browser keeps these lists up to date itself. A search would go through every button in the editor.
const dialogs = document.getElementsByTagName('dialog'), accountDialogs = document.getElementsByClassName('cl-modalBackdrop'), menus = document.getElementsByClassName('menu');
const isShown = popover => popover.matches(':popover-open'), isSound = menu => menu.classList.contains('sound-panel');
const dialogOpen = () => accountDialogs.length > 0 || Array.from(dialogs).some(dialog => dialog.open) || isShown($('site-nav')) || Array.from(menus).some(menu => isShown(menu) && !isSound(menu));
// The sound's own panel holds the game but not the sound, so that a change can be heard.
const held = () => dialogOpen() || accountMenuOpen() || Array.from(document.getElementsByClassName('sound-panel')).some(isShown);
const followSound = () => sound.during(mode === 'play' && !dialogOpen(), recap?.level ?? level);
const pads = openPads();
let pad = null;
// A press that chose something in the settings, or closed them, isn't a jump, however long it lasts.
let spent = false;
function playWithPad() {
  spent &&= !!pad?.down[BUTTON.bottom];
  if (!pad || mode !== 'play') return;
  const { pressed } = pad;
  if (settings.menu.matches(':popover-open')) { spent ||= pressed[BUTTON.bottom]; settings.steer(pad); return; }
  if (!pad.acts || held()) return;
  if (recap && pressed[buttonsOf(pad.gamepad.id).confirm]) goOn();
  if (pressed[BUTTON.top]) retry();
  if (pressed[BUTTON.menu]) { if (opensSettings()) settings.menu.showPopover(); else exitPlay(); }
}
let last = performance.now(), accumulator = 0, waiting = false, rested = false, draws = true;
function discardPage() {
  discarded.width = canvas.width; discarded.height = canvas.height;
  discarded.getContext('2d').drawImage(canvas, 0, 0); discarded.hidden = false;
  tear = { phase: 'paper', time: 0 };
  sound.play('tear');
}
// Admins can see more of a level that is played.
let drawPlayed = drawPage;
isAdmin().then(async admin => {
  if (!admin) return;
  const { openLevelTools } = await import('./level-tools.js');
  drawPlayed = openLevelTools(document.querySelector('.topline-actions'), $('paper-wrap'), invalidate); invalidate();
}).catch(() => { /* Without them the game is as it always is. */ });
function drawPlaytest() {
  if (!draws) return;
  const still = reducedMotion.matches;
  drawPlayed(ctx, level, { mode, game, stage, animationTime: still ? 0 : last / 1000 });
}
function animateTear(elapsed) {
  tear.time += elapsed;
  if (tear.phase === 'splash') {
    // The page plays on while his ink settles.
    for (accumulator += elapsed; accumulator >= STEP; accumulator -= STEP) { const before = beforeStep(game); playOn(game); if (stage) watchStep(stage, game, before); }
    drawPlaytest();
    const pressed = input(), fresh = Object.keys(pressed).some(key => pressed[key] && !tear.pressed?.[key]); tear.pressed = pressed;
    if (tear.time < (fresh && tear.time > HURRY ? 0 : LINGER_TIME)) return;
    if (reducedMotion.matches) { tear = null; freshPage(); setMessage('Fresh page. Try again.'); }
    else { discardPage(); freshPage(); }
  } else if (tear.time >= TEAR_TIME) { discarded.hidden = true; discarded.width = discarded.height = 0; tear = null; setMessage('Fresh page. Try again.'); }
  drawPlaytest();
}
// How long the page can stay as it is, in milliseconds, unless something wakes it. A menu or dialog tells when it closes, except
// for the account's, so those are looked for in every frame.
const GLANCE = 100, FRAME = 1 / 60;
function pause() {
  if (mode !== 'play') return preview || dirty ? 0 : Infinity;
  if (pads.connected) return 0;
  if (waiting && !recap) return accountMenuOpen() || accountDialogs.length ? 0 : GLANCE;
  return recap && recap.time >= recap.total && !dirty && !(recap.focused && recap.circle < 1) ? GLANCE : 0;
}
function frame(now, due) {
  // The time a page spent resting doesn't count.
  const since = now - last, elapsed = Math.min(rested ? FRAME : .08, Math.max(0, since / 1000)); last = now;
  pad = pads.read(now);
  playWithPad();
  waiting = mode === 'play' && held();
  followSound();
  draws = due || cleared; cleared = false;
  if (mode === 'play') {
    if (recap) {
      const circling = recap.focused && recap.circle < 1;
      if (recap.time < recap.total || circling || dirty) {
        const previous = recap.time;
        const next = recap.holdStartFrame ? previous : Math.min(recap.total, previous + elapsed);
        recap.holdStartFrame = false;
        recap.time = previous < recap.intro && next >= recap.intro ? recap.intro : next;
        // Behind another window the page may draw less on purpose.
        if (previous > recap.intro && previous < recap.intro + recap.playDuration && document.hasFocus()) recap.frames.push(since);
        sound.replay(recap.cues, previous, recap.time);
        if (recap.beats.some(boundary => previous < boundary && recap.time >= boundary)) refreshRecap();
        if (circling) recap.circle = Math.min(1, recap.circle + elapsed / CIRCLE_TIME);
        if (draws) drawRecap();
        dirty = !draws;
      }
    } else if (tear && !waiting) animateTear(elapsed);
    else if (!tear && game?.status === 'playing' && !waiting) {
      accumulator += elapsed; const current = input();
      const remainingBefore = game.coinsRemaining.size;
      while (accumulator >= STEP && game.status === 'playing') {
        const before = beforeStep(game);
        stepGame(game, current);
        sound.step(game);
        if (stage) watchStep(stage, game, before, current);
        recordAttempt(attempt, game, current);
        accumulator -= STEP;
      }
      if (game.coinsRemaining.size !== remainingBefore) {
        refreshCoinProgress();
        if (!game.coinsRemaining.size && game.status === 'playing') setMessage('Door unlocked.');
      }
      if (game.status === 'dead') {
        deaths++; tear = { phase: 'splash', time: 0, pressed: current }; endAttempt('dead');
        $('deaths').textContent = deaths; setMessage(game.reason);
      } else if (game.status === 'won') startRecap();
      if (recap) { if (draws) drawRecap(); } else drawPlaytest();
      dirty = !draws;
    }
    if (!recap) prepareInk(attempts, level);
  } else {
    accumulator = 0;
    const shown = preview ? previewLevel(now) : level;
    if (!draws) dirty = true;
    else if (preview) {
      drawPage(ctx, shown, { mode, hidden: hiddenInView(), activeLayer, layerView, view: canvasView, trigger: preview.trigger, triggerTool: true });
    } else if (dirty) {
      const trigger = currentTrigger(), triggerTool = tool === 'trigger';
      const draggingTargets = !!(drag && gesture?.connect);
      const drawingLayer = layerById(level, activeLayer);
      const brushPreview = mode === 'edit' && tool === 'paint' && hover &&
        validPlacement(level, hover.x, hover.y, brush) && !matchesBrush(occupied(drawingLayer, hover.x, hover.y), brush, blockColor)
        ? { ...hover, type: brush, ...(brush === TYPES.BLOCK && blockColor && { color: 1 }) } : null;
      const hoveredTile = triggerTool && trigger && hover && !gesture ? pick(hover.x, hover.y)?.tile : null;
      let connectionOutline;
      if (hoveredTile && isMovable(hoveredTile.type)) {
        const connected = new Set(trigger.targets.map(target => target.id));
        const key = objectKey(hoveredTile.group);
        const moving = selection.has(key) ? selection : new Set([key]);
        const groups = new Set(selectedObjects(level, moving)
          .filter(tile => isMovable(tile.type) && !connected.has(tile.id)).map(tile => tile.group));
        if (groups.size) {
          const atStart = hoveredTile.x === hover.x && hoveredTile.y === hover.y;
          const position = tile => atStart ? tile : destination(trigger, tile);
          connectionOutline = { groups, position };
        }
      }
      drawPage(ctx, level, {
        mode, hidden: hiddenInView(), activeLayer, layerView, selected: selection, view: canvasView,
        trigger, triggerTool, drag, draggingTargets, hover, connectionOutline, marquee, brushPreview, inTheWay,
        suggested: suggested(),
        showPath: !drag || draggingTargets,
      });
      if (highlights?.page === activePage()) {
        const hidden = hiddenInView();
        ctx.save();
        ctx.fillStyle = 'rgba(25, 137, 121, .13)';
        ctx.strokeStyle = '#197968'; ctx.lineWidth = 2;
        for (const { layer, x, y } of highlights.cells) if (!hidden.has(layer)) {
          ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
          ctx.strokeRect(x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2);
        }
        ctx.restore();
      }
      dirty = false;
    }
  }
  const wait = pause(); rested = wait > 0;
  return wait;
}
// What a player does shows in the next frame.
for (const type of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'toggle', 'close', 'gamepadconnected']) window.addEventListener(type, loop.wake, true);
if (sharedMap) {
  document.title = `${sharedMap.title} - Book of Nope`;
  showMapPeople($('map-maker'), sharedMap);
  if (!sharedMap.draft) showLink((viewing ? viewLink : mapLink)(sharedMap.address));
}
const playLink = starter ? new URL(`/play/${starter}`, location.href).href : sharedMap && mapLink(sharedMap.address);
$('share-map').addEventListener('click', () => { const run = recap?.run; track('shared', { what: run ? 'replay link' : 'map link' }); shareLink(run ? location.href : playLink, run ? $('shown-title').textContent : level.name); });
attachMenu($('map-menu'), () => [
  { label: 'Add to list', act: () => { keys.clear(); showAddToList(sharedMap); } },
  { label: 'Look inside', href: viewLink(sharedMap.address) },
  ...sharedMap.draft ? [] : [{ label: 'Report', act: () => { keys.clear(); reportLevel(sharedMap); } }],
]);
if (viewing) {
  document.body.classList.add('viewing');
  $('edit-mode').textContent = 'Look';
  pageNote.readOnly = $('songs').disabled = $('themes').disabled = true;
}
if (standalone) {
  if (starter) document.title = `${level.name} - Book of Nope`;
  enterPlay();
  // A replay's page shows someone else's run until the player chooses to play its map.
  if (!replayPage) { startLevel(starter); openWatched(); }
} else {
  if (params.get('example') === '1') openExample(); else refresh();
  if (!viewing) { showAddress(); storeNotebook(); }
}
if (library.resume) library.open();
else openLinkedReplay();
showSite(() => { library.signedIn(); postAgain(); }, { editor: !!notebook && !viewing });
if (!standalone && cloudReady) {
  if (!viewing) startAccount();
  // Someone who turns out to be signed in may have this map in their account.
  else if (!accountAtStart) sessionOnceConnected().then(clerk => followUser(clerk, user => { if (user) location.reload(); }));
}
document.fonts?.ready.then(invalidate); loop.wake();
