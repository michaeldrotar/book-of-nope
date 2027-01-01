// The music picker of the editor, to try on a page. He dances to the song that plays.
import { dress } from './craft.js';
import { drawInk } from './ink.js';
import { SONGS } from './level.js';
import { breathing, idles } from './moves.js';
import { songArt } from './song-art.js';
import { MUSIC } from './soundtrack.js';
import { DEFAULT_THEME, THEMES } from './themes.js';

const make = (tag, properties, ...children) => { const node = Object.assign(document.createElement(tag), properties); node.append(...children); return node; };
const RATE = 32000, VOLUME = .3, FADE = .12, still = matchMedia('(prefers-reduced-motion: reduce)');
// The part of his dance that repeats, in seconds.
const STEPS = { from: .7, long: 1.6 };
const COLORS = ['#f4c542', '#a5d3e3', '#f3a9bd'];

// Gives the scene he is in and the picker.
export function addSongPicker(place) {
  const { page, block } = THEMES[DEFAULT_THEME], canvas = make('canvas', { width: 640, height: 480, role: 'img', ariaLabel: 'The blob, who dances when a song plays' }), ctx = canvas.getContext('2d');
  const listen = make('button', { type: 'button', className: 'listen' }), choices = make('div', { className: 'songs' });
  let picked = SONGS[0], audio, playing = null, begun = 0, request = 0;
  const buttons = SONGS.map((id, i) => {
    const button = make('button', { type: 'button' }); button.innerHTML = songArt(id); button.append(MUSIC[id].name);
    dress(button, COLORS[i], { seed: i + 3, lift: .6 }); button.style.setProperty('--tilt', `${[-1.4, 1, -.7][i]}deg`);
    button.addEventListener('click', () => { picked = id; if (playing) start(); else update(); });
    return button;
  });
  choices.append(...buttons);
  function update() {
    listen.textContent = playing ? 'Stop' : 'Listen'; listen.toggleAttribute('data-on', !!playing);
    buttons.forEach((button, i) => { button.ariaPressed = String(SONGS[i] === picked); });
  }
  function draw(now) {
    const t = (now - begun) / 1000;
    ctx.setTransform(3.2, 0, 0, 3.2, 0, 0); ctx.fillStyle = page; ctx.fillRect(0, 0, 200, 150); ctx.fillStyle = block; ctx.fillRect(0, 118, 200, 32);
    ctx.translate(100, 118); ctx.scale(.85, .85);
    drawInk(ctx, still.matches ? {} : playing?.source ? idles.dance.pose(STEPS.from + t % STEPS.long) : breathing(now / 1000));
  }
  function frame(now) { draw(now); request = requestAnimationFrame(frame); }
  function stop() {
    if (!playing) return;
    const { source, gain } = playing, { currentTime } = audio; playing = null;
    gain?.gain.setTargetAtTime(0, currentTime, FADE / 4); source?.stop(currentTime + FADE); update();
  }
  async function start() {
    stop();
    audio ??= new AudioContext(); audio.resume();
    const mine = playing = {}; update();
    const buffer = await MUSIC[picked].render(RATE);
    if (playing !== mine) return;
    mine.gain = new GainNode(audio, { gain: VOLUME }); mine.source = new AudioBufferSourceNode(audio, { buffer, loop: true });
    mine.source.connect(mine.gain).connect(audio.destination); mine.source.start(); begun = performance.now();
  }
  listen.addEventListener('click', () => playing ? stop() : start());
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  // He only moves while he can be seen.
  new IntersectionObserver(entries => { cancelAnimationFrame(request); if (entries.at(-1).isIntersecting && !still.matches) request = requestAnimationFrame(frame); }).observe(canvas);
  const scene = make('div', { className: 'scene' }, canvas);
  place.append(scene, make('div', { className: 'picker' }, make('div', { className: 'picker-head' }, 'Music', listen), choices));
  update(); draw(performance.now());
  return scene;
}
