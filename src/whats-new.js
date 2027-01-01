// The page at `/whats-new`, which lists the updates of the game, and the page of each one.
import demoFile from './demo.moe-replay?url';
import { addPlayer } from './demo-player.js';
import { ONE_TAPE, dress, tapeOn } from './craft.js';
import { showColors } from './color-cards.js';
import { RULES } from './level.js';
import * as shown from './moments.js';
import { showIdles } from './poses.js';
import { decodeReplay } from './replay-format.js';
import { lightTable } from './scenes.js';
import { showSite } from './site.js';
import { addSongPicker } from './song-picker.js';
import { DEFAULT_THEME, THEMES } from './themes.js';
import { UPDATES, dateOf, updateAddress, updateAt } from './updates.js';

const { MOMENTS, showMoments } = shown;
showSite();
const make = (tag, properties, ...children) => { const node = Object.assign(document.createElement(tag), properties); node.append(...children); return node; };
const $ = id => document.getElementById(id), place = $('updates'), update = updateAt(location);

// Every scene is cut from paper and taped to the page.
let sheets = 0;
const paperOf = theme => THEMES[theme].page;
function cutOut(picture, color) { const scene = make('div', { className: 'scene' }); picture.replaceWith(scene); scene.append(picture); tapeOn(scene, color, { seed: ++sheets, wander: 2, tilt: 0 }); }
function mount(moments, themes = [DEFAULT_THEME]) {
  for (const [i, moment] of moments.querySelectorAll('.moment').entries()) {
    const pictures = moment.querySelector('.moment-pictures'); pictures.style.rotate = `${(i % 2 ? 1 : -1) * (moments.matches('.pairs') ? .6 : 1.3)}deg`;
    for (const picture of pictures.querySelectorAll('figure>:is(canvas,img)')) cutOut(picture, picture.matches('img') ? '#f6efdd' : paperOf(themes[i % themes.length]));
  }
}
// Every try at the level of the homepage, all at once.
async function showEnding(place) {
  const title = 'Every try at a level comes back at once', canvas = make('canvas', { width: 1280, height: 720, role: 'img', ariaLabel: title }), box = make('div', { className: 'moment-pictures' }, make('figure', {}, canvas)), ctx = canvas.getContext('2d');
  place.append(make('section', { className: 'moment' }, box));
  const scene = lightTable(await decodeReplay(await (await fetch(demoFile)).arrayBuffer()));
  await document.fonts.load('700 40px Caveat').catch(() => {});
  scene.poster(); scene.draw(ctx);
  addPlayer(box, title, passed => { scene.advance(passed); scene.draw(ctx); });
}
// The parts of an update each have a color, on the tab at the top and on the strip above it.
const PARTS = ['#f4c542', '#9ccb7c', '#f3a9bd'];
function tabs(nav, parts) {
  const links = [...nav.children], follow = () => { const at = parts.findLastIndex(part => part.getBoundingClientRect().top < innerHeight * .4); links.forEach((link, i) => { if (i === at) link.ariaCurrent = 'true'; else link.removeAttribute('aria-current'); }); };
  addEventListener('scroll', follow, { passive: true }); follow();
}

if (update) {
  $('back').hidden = false; $('date').hidden = false; $('date').textContent = dateOf(update); $('date').dateTime = update.date;
  $('title').textContent = update.title; $('line').textContent = update.line; document.title = `${update.title} - Book of Nope`;
  const nav = make('nav', { className: 'parts', ariaLabel: 'On this page' }); place.append(nav);
  for (const [i, { id, title, changes }] of update.parts.entries()) {
    const link = make('a', { href: `#${id}` }, make('span', {}, title)), heading = make('h2', { className: 'strip' }, title), part = make('section', { id, className: 'part' }, heading); nav.append(link); place.append(part);
    dress(link, PARTS[i], { seed: i + 11, lift: .8 }); tapeOn(heading, PARTS[i], { seed: i + 21, wander: 3, tilt: .6 });
    for (const { title, text, moments, ends, sets, themes, idles, songs } of changes) {
      const change = make('section', { className: 'change' }, make('h3', {}, title), make('p', {}, text)); part.append(change);
      // One moment needs no title of its own.
      const all = Object.entries(moments ?? {});
      if (all.length) { const rows = make('div', { className: `moments ${sets ? 'pairs' : 'staggered'}` }); change.append(rows); showMoments(rows, all.map(([name, { title, note = '' }]) => ({ ...MOMENTS[name], caption: title, note })), { ...(sets && { columns: shown[sets] }), heading: all.length > 1 ? 'h4' : null }); mount(rows); }
      if (ends) { const ending = make('div', { className: 'moments ending' }); change.append(ending); showEnding(ending).then(() => mount(ending)); }
      if (themes) { const rows = make('div', { className: 'moments staggered' }); change.append(rows); for (const theme of themes) showMoments(rows, [{ ...MOMENTS.dark, title: THEMES[theme].name }], { columns: [{ rules: RULES, theme }], heading: 'h4' }); mount(rows, themes);
        const cards = make('ul', { className: 'cards small' }); change.append(cards); showColors(cards, { without: themes }); }
      if (idles) { const poses = make('div', { className: 'poses' }); change.append(poses); showIdles(poses, idles); for (const [i, pose] of [...poses.querySelectorAll('.player')].entries()) tapeOn(pose, paperOf(DEFAULT_THEME), { seed: i + 1, wander: 1, lift: .7, tapes: ONE_TAPE, tilt: 3.4 }); }
      if (songs) { const box = make('div', { className: 'song-picker' }); change.append(box); tapeOn(addSongPicker(box), paperOf(DEFAULT_THEME), { seed: 5, wander: 2 }); }
    }
  }
  tabs(nav, [...place.querySelectorAll('.part')]);
  // The parts are only here now, so an address that names one has to go there again.
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
} else {
  const list = make('ul', { className: 'updates' }); place.append(list);
  for (const update of UPDATES) {
    const { date, title, line, picture } = update, moment = make('div', {});
    list.append(make('li', {}, moment, make('a', { href: updateAddress(update) }, make('time', { dateTime: date }, dateOf(update)), make('h2', {}, title), make('p', {}, line))));
    showMoments(moment, [{ ...MOMENTS[picture], note: '' }], { heading: null }); mount(moment);
  }
}
