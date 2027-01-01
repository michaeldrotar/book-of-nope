// Decides when the game's sounds and music play, and how loudly.
import { sharedKey } from 'stubworks/keys';
import { openSound as openGate } from 'stubworks/sound';
import { openChoice } from './choice.js';
import { DEATH_CAUSE, STEP } from './engine.js';
import { SONGS } from './level.js';
import { timeOnReplay } from './replay.js';
import { MUSIC, SOUNDS } from './soundtrack.js';

const DEATH_SOUNDS = {
  [DEATH_CAUSE.FALL]: 'fall',
  [DEATH_CAUSE.EDGE]: 'fall',
  [DEATH_CAUSE.CRUSH]: 'crush',
  [DEATH_CAUSE.SPIKE]: 'spike',
  [DEATH_CAUSE.BUZZSAW]: 'buzzsaw',
};
const EVENT_SOUNDS = { jump: () => 'jump', bounce: () => 'bounce', coin: () => 'coin', trigger: () => 'trigger', dead: game => DEATH_SOUNDS[game.deathCause] };

// The sounds of the engine's latest step.
export const stepSounds = game => game.events.map(({ type }) => EVENT_SOUNDS[type]?.(game)).filter(Boolean);

const REPLAY_GAP = .14;

// What to hear while every attempt replays at once: each trigger the first time an attempt trips it, then each death with
// a handwritten note and the coins that leave the page wherever there is room. Deaths and coins that would crowd another
// are left out.
export function replayCues({ runs, timings, notes, intro }) {
  const tripped = new Map(), at = (index, tick) => intro + timeOnReplay(runs[index], timings[index], tick * STEP);
  for (const [index, { triggerHits = [] }] of runs.entries()) {
    for (const [id, tick] of triggerHits) tripped.set(id, Math.min(at(index, tick), tripped.get(id) ?? Infinity));
  }
  const last = runs.length - 1, cues = [];
  const deaths = notes.filter(note => note.cause).map(note => ({ sound: DEATH_SOUNDS[note.cause], time: intro + note.time }));
  const coins = (runs[last].coinPickups ?? []).map(([, tick]) => ({ sound: 'coin', time: at(last, tick) }));
  for (const cue of [...deaths, ...coins]) {
    if (cues.every(({ time }) => Math.abs(time - cue.time) >= REPLAY_GAP)) cues.push(cue);
  }
  return [...cues, ...Array.from(tripped.values(), time => ({ sound: 'trigger', time }))];
}

// Where sounds go in on their way to `out`. `volumes` are the player's two volume settings, and `replays` is for the
// attempts that replay together, at half volume.
function openMixer(context, out) {
  const channel = (gain, to) => { const node = new GainNode(context, { gain }); node.connect(to); return node; };
  const music = channel(1, out), effects = channel(1, out);
  return { volumes: { music, effects }, music: channel(.35, music), effects, replays: channel(.5, effects) };
}
export const slightPitch = () => 1 + (Math.random() - .5) * .08;

const SETTINGS = 'margin-of-error:sound:v1';
export const DEFAULT_VOLUME = 65;
const MUSIC_RATE = 32000, REPEAT_GAP = .04;
// How long it takes, in seconds, for a song to fade in, for one that was muted to come back, for the longest sound to end, and for a
// sample to stop.
const SONG_FADE = 1.5, UNMUTE_FADE = .15, LAST_SOUND = 1, SAMPLE_ENDS = .12;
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
  const settings = savedSettings(), played = new Map(), loops = new Map(), controls = document.createElement('div'), panel = document.createElement('div');
  controls.className = 'sound';
  controls.innerHTML = '<button type="button" class="quiet square" aria-label="Sound" aria-keyshortcuts="M" popovertarget="sound-panel"></button>';
  Object.assign(panel, { id: 'sound-panel', className: 'menu sound-panel', popover: 'auto' });
  controls.append(panel);
  const opener = controls.firstElementChild;
  panel.addEventListener('toggle', event => {
    if (event.newState !== 'open') { opener.blur(); return; }
    const { bottom, right } = opener.getBoundingClientRect();
    panel.style.top = `${bottom + 6}px`; panel.style.left = `${Math.max(8, right - panel.offsetWidth)}px`;
  });
  let playing = false, song = SONGS[0], context, gate, mixer, current, stopping, sample = null;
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
      if (current.source) { current.fade.gain.cancelScheduledValues(now); current.fade.gain.setValueAtTime(1, now); }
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
      mine.fade.gain.linearRampToValueAtTime(1, context.currentTime + mine.rise);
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
      gate.out.connect(context.destination); mixer = openMixer(context, gate.out);
      for (const kind in KINDS) mixer.volumes[kind].gain.value = volumeOf(kind) / 100;
    }
    gate.follow();
    const now = context.currentTime;
    for (const kind in KINDS) {
      const { gain } = mixer.volumes[kind], volume = volumeOf(kind) / 100;
      // Going silent is as quick as it can be without a click.
      gain.cancelScheduledValues(now);
      gain.setTargetAtTime(volume, now, volume ? UNMUTE_FADE / 5 : .003);
      if (!volume) gain.setValueAtTime(0, now + .015);
    }
    if (playing && volumeOf('music')) playSong(unmuted);
  }

  function play(name, { delay = 0, channel = 'effects' } = {}) {
    // Paused audio would save these up and play them all at once.
    if (!gate?.open || !volumeOf('effects') || (context.state !== 'running' && context.currentTime > 0)) return;
    if (context.currentTime - played.get(name) < REPEAT_GAP) return;
    played.set(name, context.currentTime);
    SOUNDS[name](context, mixer[channel], context.currentTime + delay, slightPitch());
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
    const { label, on, off } = KINDS[kind], box = document.createElement('div');
    box.innerHTML = `<button type="button"></button><input type="range" min="0" max="100" step="5" aria-label="${label[0].toUpperCase()}${label.slice(1)} volume">`;
    const [button, slider] = box.children;
    function show() {
      const volume = volumeOf(kind);
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${volume ? on : off}</svg>`;
      button.title = volume ? `Mute ${label}` : `Turn ${label} on`;
      button.setAttribute('aria-label', button.title);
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
    shows.push(show); show(); panel.append(box);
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
      mine.fade = new GainNode(context, { gain: .35 * (settings.music.volume || DEFAULT_VOLUME) / 100 });
      mine.source.connect(mine.fade).connect(gate.out); mine.source.start();
    });
  }

  return {
    controls, play, sample: playSample,
    get sampling() { return sample?.song; },
    during(on, { song: next = SONGS[0] }) {
      if (on === playing && next === song) return;
      playing = on; song = next; follow();
    },
    step: game => stepSounds(game).forEach(name => play(name)),
    replay(cues, from, to) {
      for (const { sound, time } of cues) if (time >= from && time < to) play(sound, { channel: 'replays' });
    },
  };
}
