// The owner's page at `/admin/reference`: everything the game is made of, in one place. The studio's script in the page opens it for the owner alone.
import { showColors } from './color-cards.js';
import { drawBrushIcon, themeOf } from './draw.js';
import { EFFECTS, samplesOf } from './effects.js';
import { $, make } from './elements.js';
import { RATE } from './foley.js';
import { SONGS, TYPES } from './level.js';
import { DARK, MOMENTS, SLIDE_OR_LIFT, showMoments } from './moments.js';
import { flying, pushing, running, splash } from './moves.js';
import { addPose, showIdles } from './poses.js';
import { showSite } from './site.js';
import { MUSIC } from './soundtrack.js';
import { DEFAULT_THEME, THEMES } from './themes.js';

showSite();

// ---------- the blob ----------
const jump = t => {
  const crouch = Math.min(1, t / .3), air = t - .36, high = 62, up = 1 - 2 * air / .66, since = air - .66, squash = since > 0 ? Math.exp(-since * 6.5) * Math.cos(since * 20) : 0;
  if (air < 0) return { sy: 1 - .16 * crouch, sx: 1 + .12 * crouch, look: [.2, -.2 * crouch] };
  return since < 0 ? { ...flying(up), y: -high * (1 - up * up) } : { sy: 1 - .26 * squash, sx: 1 + .2 * squash, bulge: .2 * Math.max(0, squash), drops: splash(since, .9), look: [.2, .06] };
};
const PLAYS = {
  run: ['Running', 60, t => running(t * 6.75)],
  jump: ['Jumping and landing', 2, jump],
  rise: ['Going up', 1, () => flying(1)],
  fall: ['Falling', 1, () => flying(-1)],
  wall: ['Running into a wall', 2.6, t => t < .5 ? { ...running(t * 6.75), x: -150 + t / .5 * 150 } : pushing(Math.min(1, (t - .5) / .08) * (t < 2 ? .75 + .25 * Math.exp(-(t - .5) * 8) : Math.max(0, 1 - (t - 2) / .2)), t)],
};
showIdles($('idles'));
for (const [name, [title, length, pose]] of Object.entries(PLAYS)) addPose($('plays'), title, length, pose, { x: name === 'wall' ? 120 : 100, wall: name === 'wall', air: ['rise', 'fall'].includes(name) });

// ---------- moments ----------
const M = MOMENTS;
for (const [place, moments] of [
  ['move-shows', [M.climb, M.hole, M.wall, M.spring, M.spikes, M.sawFlies, M.sawStill, M.watches]],
  ['rule-shows', [M.above, M.low, M.bounce, M.step]],
  ['touch-shows', [M.sawSide, M.spikeSide, M.sawCorner, M.roundSaw, M.roundTwo]],
  ['paper-shows', [M.tears, M.under, M.crushes]],
  ['ink-shows', [M.drips, M.spikes, M.onTop, M.hanging, M.stains, M.squeezed, M.flattened, M.falls]],
]) showMoments($(place), moments.map(({ note, ...moment }) => ['move-shows', 'touch-shows'].includes(place) ? moment : { ...moment, note }));
showMoments($('way-shows'), [M.comesAt, M.standsOn], { columns: SLIDE_OR_LIFT });
showMoments($('dark-shows'), [M.dark], { columns: DARK, heading: null });

// ---------- things and colors ----------
const THINGS = [['Block', TYPES.BLOCK, 0], ['Block, the other color', TYPES.BLOCK, 1], ['One-way platform', TYPES.ONE_WAY], ['Spring', TYPES.SPRING], ['Door', TYPES.EXIT], ['Coin', TYPES.COIN], ['Buzzsaw', TYPES.BUZZSAW],
  ['Spike', TYPES.SPIKE_UP], ['Small spike', TYPES.SMALL_SPIKE_UP], ['Spike line', TYPES.SPIKE_LINE_UP], ['Ink blob', TYPES.SPAWN]];
const pick = $('thing-colors');
pick.append(...Object.entries(THEMES).map(([id, { name }]) => new Option(name, id))); pick.value = DEFAULT_THEME;
const icons = THINGS.map(([name, type, color]) => { const canvas = make('canvas', { width: 160, height: 160, ariaHidden: 'true' }); $('thing-list').append(make('li', {}, canvas, make('span', {}, name))); return { canvas, type, color }; });
function drawThings() {
  const level = { theme: pick.value };
  $('thing-list').style.setProperty('--page', themeOf(level)?.page ?? 'var(--paper)');
  for (const { canvas, type, color } of icons) drawBrushIcon(canvas, type, undefined, { level, color });
}
pick.addEventListener('change', drawThings); drawThings();
const PARTS = { page: 'Page', block: 'Blocks', other: 'Other blocks', helper: 'Doors, ledges and springs', coin: 'Coins', danger: 'Danger', text: 'Words' };
showColors($('color-list'), { extra: colors => [make('span', { className: 'swatches' }, ...Object.entries(PARTS).map(([part, name]) => { const swatch = make('i', { title: `${name} ${colors[part]}` }); swatch.style.background = colors[part]; return swatch; }))] });

// ---------- sounds ----------
const NAMES = { tiptoe: 'Tiptoe', 'rainy-desk': 'Rainy desk', 'wind-up-waltz': 'Wind-up waltz' };
let audio, song = null;
function speaker() {
  if (!audio) { const context = new AudioContext(), out = new GainNode(context, { gain: 0 }); out.connect(context.destination); audio = { context, out }; }
  audio.context.resume(); setVolume();
  return audio;
}
const muted = () => $('mute').getAttribute('aria-pressed') === 'true';
function setVolume() { audio?.out.gain.setTargetAtTime(muted() ? 0 : $('volume').valueAsNumber / 100, audio.context.currentTime, .01); }
$('mute').addEventListener('click', () => { $('mute').ariaPressed = !muted(); $('mute').textContent = muted() ? 'Unmute' : 'Mute'; setVolume(); });
$('volume').addEventListener('input', setVolume);
function stopSong() { song?.source?.stop(); if (song) song.button.ariaPressed = false; song = null; }
$('music').append(...SONGS.map(id => {
  const button = make('button', { type: 'button', ariaPressed: 'false' }, NAMES[id] ?? id);
  button.addEventListener('click', async () => {
    const again = song?.button === button; stopSong();
    if (again) return;
    const mine = song = { button }, { context, out } = speaker(); button.ariaPressed = true;
    const buffer = await MUSIC[id].render(RATE);
    if (song !== mine) return;
    mine.source = new AudioBufferSourceNode(context, { buffer, loop: true }); mine.source.connect(new GainNode(context, { gain: .5 })).connect(out); mine.source.start();
  });
  return button;
}));
const EFFECT_NAMES = { slide: 'Slides', stop: 'Stops sliding', tear: 'Torn loose', put: 'Put down', pop: 'Pops out', retry: 'Fresh page', land: 'Lands', wall: 'Hits a wall', jump: 'Jumps', spring: 'Spring', coin: 'Coin', door: 'Door', spike: 'Spikes', saw: 'Saw', crush: 'Crushed', fall: 'Falls off', edge: 'Off the side' };
$('effects').append(...Object.keys(EFFECTS).map(key => {
  const button = make('button', { type: 'button' }, EFFECT_NAMES[key] ?? key);
  button.addEventListener('click', () => {
    const { context, out } = speaker(), samples = samplesOf(key, 0, .2), buffer = new AudioBuffer({ length: samples.length, sampleRate: RATE });
    buffer.copyToChannel(samples, 0); const source = new AudioBufferSourceNode(context, { buffer }); source.connect(out); source.start();
  });
  return button;
}));
