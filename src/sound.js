// Decides when the game's sounds and music play, and how loudly.
import { sharedKey } from 'stubworks/keys';
import { openSound as openGate } from 'stubworks/sound';
import { openChoice } from './choice.js';
import { make } from './elements.js';
import { DEATHS, MOVES } from './ear.js';
import { EFFECTS, samplesOf } from './effects.js';
import { RATE, fromDecibels } from './foley.js';
import { SONGS } from './level.js';
import { MUSIC } from './soundtrack.js';

const SETTINGS = 'margin-of-error:sound:v1';
export const DEFAULT_VOLUME = 65;
const MUSIC_RATE = 32000, MUSIC_LEVEL = .35, REPEAT_GAP = .04;
// Every effect has a few versions, so that it never sounds the same twice in a row. Slides of up to these times, in seconds, differ,
// and most things are held this long before they are torn loose.
const VERSIONS = 4, SLIDES = [.12, .16, .2, .24], HELD = .08;
// The most effects at once, and the time between making two of them ahead, in milliseconds.
const MOST = 200, PREPARE_EVERY = 40;
const ENDS = new Set(Object.values(DEATHS));
// Each death in a row is this much quieter, in decibels, down to the least, until he lives for a while, in seconds.
const SOFTER = 1, LEAST = 6, FORGETS = 20;
// How long it takes, in seconds, for a song to fade in, for one that was muted to come back, for the longest sound to end, and for a
// sample to stop.
const SONG_FADE = 1.5, UNMUTE_FADE = .15, LAST_SOUND = 1.6, SAMPLE_ENDS = .12;
const SPEAKER = '<path d="M3 9.4 7.2 9l5-4.6.5 15.2L7 15.2l-3.8-.4z"/>';
const NOTE = '<path d="M9.2 17.6V6.1L19 4v11.4"/><ellipse cx="6.7" cy="17.7" rx="2.6" ry="2.1"/><ellipse cx="16.5" cy="15.6" rx="2.6" ry="2.1"/>';
const KINDS = {
  music: { label: 'music', on: NOTE, off: `${NOTE}<path d="m3.6 4.2 17 16"/>` },
  effects: { label: 'sound effects', on: `${SPEAKER}<path d="M15.8 9c1.5 1.8 1.6 4.3.1 6.2M18.4 6.4c3 3.1 3 8 .1 11.3"/>`, off: `${SPEAKER}<path d="m16 9.4 5.2 5.3M21 9.2l-4.9 5.6"/>` },
};

function savedSettings() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(SETTINGS)); } catch { /* Storage may be blocked. */ }
  return { silenced: !!saved?.silenced, ...Object.fromEntries(Object.keys(KINDS).map(kind => {
    const { volume, muted } = saved?.[kind] ?? {};
    return [kind, volume >= 0 && volume <= 100 ? { volume, muted: !!muted } : { volume: DEFAULT_VOLUME, muted: false }];
  })) };
}

// The game's sound: `controls` is a button that opens a mute button and a volume slider for the music and for the effects, and the
// browser remembers them. M silences both, or brings back what it silenced, and `onSilence` hears which. Using another window
// or tab silences the page as well, unless the player asked to hear it there.
export function openSound({ onSilence = () => {} } = {}) {
  const settings = savedSettings(), played = new Map(), loops = new Map(), buffers = new Map();
  const panel = make('div', { id: 'sound-panel', className: 'menu sound-panel', popover: 'auto' });
  const opener = make('button', { type: 'button', className: 'quiet square', ariaLabel: 'Sound', ariaKeyShortcuts: 'M', popoverTargetElement: panel }), controls = make('div', { className: 'sound' }, opener, panel);
  panel.addEventListener('toggle', event => {
    if (event.newState !== 'open') { opener.blur(); return; }
    const { bottom, right } = opener.getBoundingClientRect();
    panel.style.top = `${bottom + 6}px`; panel.style.left = `${Math.max(8, right - panel.offsetWidth)}px`;
  });
  let playing = false, song = SONGS[0], context, gate, mixer, current, stopping, sample = null, preparing, sounding = 0, deaths = { row: 0, last: -Infinity };
  const volumeOf = kind => settings.silenced || settings[kind].muted ? 0 : settings[kind].volume;
  const audible = () => Object.keys(KINDS).some(volumeOf);
  const inBackground = openChoice('sound-in-background', 'Play sound in background', 'Keeps the sound on while you use another window.');

  function loopOf(id) {
    if (!loops.has(id)) loops.set(id, MUSIC[id].render(MUSIC_RATE));
    return loops.get(id);
  }
  // Keeps a song going from one attempt to the next, and fades to another when the page has its own. Music that was muted
  // comes back with its volume, so its song doesn't take the time to fade.
  function playSong(unmuted) {
    const now = context.currentTime;
    if (current?.song === song) {
      if (!unmuted) return;
      current.rise = UNMUTE_FADE;
      if (current.source) { current.fade.gain.cancelScheduledValues(now); current.fade.gain.setValueAtTime(MUSIC_LEVEL, now); }
      return;
    }
    const mine = { song, fade: new GainNode(context, { gain: 0 }), rise: unmuted ? UNMUTE_FADE : SONG_FADE }, last = current;
    current = mine;
    last?.fade.gain.cancelScheduledValues(now);
    if (unmuted) last?.fade.disconnect(); else last?.fade.gain.setTargetAtTime(0, now, .1);
    last?.source?.stop(now + 1);
    loopOf(song).then(buffer => {
      if (current !== mine) return;
      mine.source = new AudioBufferSourceNode(context, { buffer, loop: true });
      mine.fade.gain.setValueAtTime(0, context.currentTime);
      mine.fade.gain.linearRampToValueAtTime(MUSIC_LEVEL, context.currentTime + mine.rise);
      mine.source.connect(mine.fade).connect(mixer.music); mine.source.start();
    });
  }
  const heard = () => !!sample || playing && audible();
  // Sound runs while someone can hear a game or a sample, and otherwise pauses where it is.
  function follow(unmuted = false) {
    // Has the song ready for when M brings it back.
    if (playing && settings.silenced && !settings.music.muted) loopOf(song);
    if (!context) {
      if (!heard() || !window.AudioContext) return;
      context = new AudioContext();
      // Muted sounds end first, or the rest of them would be heard when the sound comes back.
      gate = openGate(context, { audible: heard, background: () => inBackground.on, linger: () => playing ? LAST_SOUND : .1 });
      gate.out.connect(context.destination);
      mixer = Object.fromEntries(Object.keys(KINDS).map(kind => { const volume = new GainNode(context, { gain: volumeOf(kind) / 100 }); volume.connect(gate.out); return [kind, volume]; }));
    }
    gate.follow();
    const now = context.currentTime;
    for (const kind in KINDS) {
      const { gain } = mixer[kind], volume = volumeOf(kind) / 100;
      // Going silent is as quick as it can be without a click.
      gain.cancelScheduledValues(now);
      gain.setTargetAtTime(volume, now, volume ? UNMUTE_FADE / 5 : .003);
      if (!volume) gain.setValueAtTime(0, now + .015);
    }
    if (playing && volumeOf('music')) playSong(unmuted);
    if (playing && volumeOf('effects')) preparing ??= setTimeout(prepare, PREPARE_EVERY, upcoming());
  }

  // The samples of a version of an effect. Trips that take about as long share theirs.
  function bufferOf(key, version, seconds) {
    const about = key === 'slide' ? SLIDES.find(most => seconds <= most) ?? SLIDES.at(-1) : key === 'tear' ? Math.round(seconds * 25) / 25 : 0, name = `${key} ${version} ${about}`;
    if (!buffers.has(name)) {
      const samples = samplesOf(key, version, about), buffer = new AudioBuffer({ length: samples.length, sampleRate: RATE });
      buffer.copyToChannel(samples, 0); buffers.set(name, buffer);
    }
    return buffers.get(name);
  }
  // Makes the effects one by one before they are needed, which is too short to notice.
  function* upcoming() { for (let version = 0; version < VERSIONS; version++) for (const key in EFFECTS) for (const seconds of key === 'slide' ? SLIDES : [HELD]) yield [key, version, seconds]; }
  function prepare(effects) {
    const { value, done } = effects.next();
    if (done) return;
    bufferOf(...value); setTimeout(prepare, PREPARE_EVERY, effects);
  }
  // Plays what an ear heard. What happens in a replay doesn't count as dying again.
  function play({ key, size = 1, strength = 1, seconds = 0, late = 0, more = 0 }, replay = false) {
    // Paused audio would save these up and play them all at once. The press that lets a page be heard is a sound already, and audio takes a moment
    // to say that it runs.
    if (!gate?.open || !volumeOf('effects') || (context.state !== 'running' && context.currentTime > .1)) return;
    const now = context.currentTime, last = played.get(key), moves = MOVES.has(key);
    if (moves ? sounding >= MOST : !replay && now - last?.at < REPEAT_GAP) return;
    let version = Math.floor(Math.random() * VERSIONS);
    if (version === last?.version) version = (version + 1) % VERSIONS;
    played.set(key, { at: now, version });
    let level = Math.random() * 2 - 1 + more + 9 * (strength - 1) + Math.min(3, .9 * Math.log2(size));
    if (ENDS.has(key) && !replay) {
      deaths = { row: now - deaths.last > FORGETS ? 0 : deaths.row + 1, last: now };
      level -= Math.min(LEAST, SOFTER * deaths.row);
    }
    // What is bigger is a little lower.
    const source = new AudioBufferSourceNode(context, { buffer: bufferOf(key, version, seconds), playbackRate: (1 + (Math.random() - .5) * .07) * size ** -.05 });
    source.connect(new GainNode(context, { gain: fromDecibels(level) })).connect(mixer.effects);
    sounding++; source.onended = () => { sounding--; }; source.start(now + late);
  }

  const shows = [];
  function change(alter) {
    const musicWasOff = !volumeOf('music');
    alter();
    try { localStorage.setItem(SETTINGS, JSON.stringify(settings)); } catch { /* The choice lasts until the page closes. */ }
    for (const show of shows) show();
    follow(musicWasOff && volumeOf('music') > 0);
  }
  function silence() {
    change(() => {
      settings.silenced = audible();
      if (settings.silenced || audible()) return;
      for (const kind in KINDS) settings[kind] = { muted: false, volume: settings[kind].volume || DEFAULT_VOLUME };
    });
    onSilence(settings.silenced);
  }
  window.addEventListener('keydown', event => { if (sharedKey(event) === 'mute') silence(); }, true);

  function addControl(kind) {
    const { label, on, off } = KINDS[kind], button = make('button', { type: 'button' });
    const slider = make('input', { type: 'range', min: 0, max: 100, step: 5, ariaLabel: `${label[0].toUpperCase()}${label.slice(1)} volume` });
    function show() {
      const volume = volumeOf(kind);
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${volume ? on : off}</svg>`;
      button.title = volume ? `Mute ${label}` : `Turn ${label} on`;
      button.ariaLabel = button.title;
      slider.value = volume;
      opener.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${KINDS.effects[audible() ? 'on' : 'off']}</svg>`;
    }
    // Turning one on after M silenced both leaves the other muted.
    const set = next => change(() => {
      if (settings.silenced) for (const each in KINDS) settings[each].muted = true;
      settings.silenced = false;
      Object.assign(settings[kind], next);
    });
    button.addEventListener('click', event => {
      set(volumeOf(kind) ? { muted: true } : { muted: false, volume: settings[kind].volume || DEFAULT_VOLUME });
      // Gives the keys back to the game after a click or a tap.
      if (event.detail) button.blur();
    });
    slider.addEventListener('input', () => set({ volume: slider.valueAsNumber, muted: false }));
    slider.addEventListener('pointerup', () => slider.blur());
    shows.push(show); show(); panel.append(make('div', {}, button, slider));
  }
  Object.keys(KINDS).forEach(addControl);
  panel.append(inBackground.row(() => follow()));

  // Plays a song by itself in the editor, muted or not, until it gets another one or none.
  function playSample(id) {
    const last = sample, mine = sample = id && { song: id };
    if (last?.source) { last.fade.gain.setTargetAtTime(0, context.currentTime, .02); last.source.stop(context.currentTime + SAMPLE_ENDS); }
    if (!mine) { stopping = setTimeout(follow, SAMPLE_ENDS * 1000); return; }
    clearTimeout(stopping);
    // The game's own song would go on where it was.
    current?.source?.stop(); current = undefined;
    follow();
    loopOf(id).then(buffer => {
      if (sample !== mine || !context) return;
      mine.source = new AudioBufferSourceNode(context, { buffer, loop: true });
      mine.fade = new GainNode(context, { gain: MUSIC_LEVEL * (settings.music.volume || DEFAULT_VOLUME) / 100 });
      mine.source.connect(mine.fade).connect(gate.out); mine.source.start();
    });
  }

  return {
    controls, sample: playSample,
    get sampling() { return sample?.song; },
    during(on, { song: next = SONGS[0] }) {
      if (on === playing && next === song) return;
      playing = on; song = next; follow();
    },
    // Plays what can be heard at a moment, and `replay` what `soundsOf` gives for a part of the ending.
    hear(sounds) { for (const sound of sounds) play(sound); },
    replay(soundsOf, from, to) { if (volumeOf('effects')) for (const sound of soundsOf(from, to)) play(sound, true); },
  };
}
