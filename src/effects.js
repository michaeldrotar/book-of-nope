// Everything that the game can sound like besides its music. `level` is how loud a sound is, in decibels. The music is at about -26, so what
// happens all the time blends in with it, and what the player should notice stands out. `seed` picks the grain of the paper.
import { render } from './foley.js';

// The fingers pull six times a second, as the picture rocks.
const PULLS = 6;
const swish = seconds => Math.max(.13, Math.min(seconds, .24));

// `write` gets the tools, and how long a thing slides or is held before it comes loose, in seconds.
export const EFFECTS = {
  // ---------- what paper does ----------
  slide: { level: -32, seed: 2679, length: swish, write({ air, crinkle }, seconds) {
    const time = swish(seconds);
    air({ time, level: .5, from: 1100, to: 3000, shape: 'swell' }); air({ time: time * .8, level: .25, from: 420, to: 700, shape: 'swell', part: 'low' }); crinkle({ time: .05, rate: 90, level: .12 });
  } },
  // The edge of a sheet, as when a stack of paper is squared up.
  stop: { level: -31, seed: 2242, length: () => .07, write({ thump, crinkle, air }) {
    thump({ from: 430, to: 270, time: .045, level: .28 }); air({ time: .035, level: .6, from: 2100, to: 1200 }); crinkle({ time: .016, rate: 260, level: .2 });
  } },
  // A tug for each time it rocks, and a rip as it comes loose.
  tear: { level: -32, seed: 2497, length: seconds => seconds + .34, write({ rip, crinkle, air }, seconds) {
    const pulls = Math.max(1, Math.round(seconds * PULLS));
    for (let i = 0; i < pulls; i++) { const at = seconds * i / pulls, hard = .55 + .35 * i / pulls; rip({ at, time: Math.min(.085, seconds / pulls * .75), rate: 90, until: 170, level: hard, from: 1100, to: 1900 }); crinkle({ at, time: .06, rate: 110, level: hard * .5 }); }
    rip({ at: seconds, time: .18, rate: 120, until: 330, level: .7, from: 1500, to: 3100 }); air({ at: seconds + .13, time: .19, level: .45, from: 650, to: 300, part: 'low', shape: 'swell' });
  } },
  // A flat hand puts it down.
  put: { level: -31, seed: 2298, length: () => .15, write({ thump, air, crinkle }) {
    air({ time: .11, level: .8, from: 1700, to: 520, part: 'low' }); thump({ from: 270, to: 175, time: .08, level: .36 }); crinkle({ time: .02, rate: 200, level: .16 });
  } },
  // What was hidden flicks up past the edge.
  pop: { level: -29, seed: 2128, length: () => .12, write({ air, bubble, crack }) {
    air({ time: .06, level: .5, from: 1000, to: 4200, shape: 'swell' }); bubble({ at: .03, from: 470, rise: 1.1, time: .06, level: .42 }); crack(.03, .3, 2300);
  } },
  // The used page is whisked off.
  retry: { level: -34, seed: 2679, length: () => .24, write({ air }) {
    air({ time: .22, level: .5, from: 700, to: 2100, shape: 'swell', q: .5 }); air({ time: .2, level: .3, from: 300, to: 600, shape: 'swell', part: 'low' });
  } },

  // ---------- what he does ----------
  land: { level: -32, seed: 2429, length: () => .09, write({ bubble, thump, air }) {
    thump({ from: 230, to: 150, time: .045, level: .4 }); bubble({ at: .006, from: 430, rise: .8, time: .05, level: .34 }); air({ time: .03, level: .28, from: 1500, to: 700, lumpy: .5 });
  } },
  // His face meets a wall, and a few drops fall.
  wall: { level: -31, seed: 2480, length: () => .3, write({ splash, thump, drips }) {
    thump({ from: 290, to: 170, time: .055, level: .5 }); splash({ time: .09, level: .5, from: 2300, to: 700, bubbles: 2 }); drips({ at: .12, time: .15, count: 2, level: .24 });
  } },
  jump: { level: -30, seed: 2480, length: () => .11, write({ bubble, air }) {
    bubble({ from: 250, rise: 1.1, time: .09, level: .6 }); air({ time: .05, level: .5, from: 900, to: 1900, lumpy: .5 });
  } },
  // A strip that is folded like an accordion boings and rustles.
  spring: { level: -28, seed: 2521, length: () => .36, write({ twang, crinkle, air }) {
    twang({ from: 210, to: 440, time: .32, level: .45, shake: 14, depth: .15, rattle: .15 }); crinkle({ time: .2, rate: 85, until: 30, level: .4 }); air({ time: .07, level: .25, from: 800, to: 2200, shape: 'swell' });
  } },
  // An A and a D, which fit all three songs.
  coin: { level: -26, seed: 2208, length: () => .5, write({ pluck, crack, air }) {
    crack(.001, .16, 2600); air({ time: .025, level: .12, from: 2600 }); pluck({ from: 880, time: .2, level: .32 }); pluck({ at: .07, from: 1174.66, time: .42, level: .4 });
  } },
  // Three notes up, and the door claps shut behind him as the stamp lands on the page.
  door: { level: -24, seed: 2293, length: () => .62, write({ pluck, air, thump }) {
    pluck({ from: 293.66, time: .3, level: .34 }); pluck({ at: .07, from: 440, time: .32, level: .34 }); pluck({ at: .14, from: 587.33, time: .46, level: .44 });
    air({ time: .1, level: .2, from: 700, to: 1900, shape: 'swell' }); air({ at: .168, time: .09, level: .55, from: 1500, to: 500, part: 'low' }); thump({ at: .168, from: 250, to: 160, time: .08, level: .3 });
  } },

  // ---------- how he dies ----------
  // He bursts like a water balloon.
  spike: { level: -24, seed: 2322, length: () => .62, write({ air, splash, drips, bubble }) {
    air({ time: .016, level: .6, from: 2400 }); bubble({ from: 520, rise: 1.6, time: .035, level: .4 }); splash({ at: .012, time: .3, level: .8, from: 2600, to: 480, bubbles: 6 }); drips({ at: .2, time: .38, count: 4, level: .34 });
  } },
  // A short burr, and his drops patter down all over.
  saw: { level: -24, seed: 2128, length: () => .72, write({ rip, splash, drips }) {
    rip({ time: .13, rate: 145, level: .6, from: 1000, to: 1500 }); splash({ at: .035, time: .24, level: .65, from: 2200, to: 620, bubbles: 4 }); drips({ at: .15, time: .54, count: 8, level: .36, low: 600, high: 1700 });
  } },
  // Paper claps together, and he squirts out at the sides.
  crush: { level: -24, seed: 2611, length: () => .42, write({ air, thump, splash, drips }) {
    air({ time: .07, level: .6, from: 1500, to: 600 }); thump({ from: 260, to: 160, time: .07, level: .36 }); air({ at: .03, time: .19, level: .6, from: 800, to: 2500, q: 1.9, lumpy: .6, shape: 'swell' }); splash({ at: .03, time: .14, level: .4, from: 1500, bubbles: 4 }); drips({ at: .24, time: .15, count: 2, level: .32 });
  } },
  // Air rushes past, and there is a small splash far below.
  fall: { level: -25, seed: 2174, length: () => .56, write({ air, splash, bubble }) {
    air({ time: .3, level: .5, from: 1700, to: 380, shape: 'swell', q: .9 }); splash({ at: .3, time: .16, level: .36, from: 1300, to: 380, bubbles: 3 }); bubble({ at: .31, from: 250, rise: 1.3, time: .1, level: .34 });
  } },
  // He goes off the side, and his ink comes back over the edge.
  edge: { level: -25, seed: 2191, length: () => .52, write({ air, splash, drips }) {
    air({ time: .13, level: .35, from: 700, to: 1900, shape: 'swell' }); splash({ at: .09, time: .2, level: .7, from: 2300, to: 520, bubbles: 5 }); drips({ at: .29, time: .2, count: 3, level: .34 });
  } },
};

// The samples of one of the versions of a sound.
export const samplesOf = (key, version = 0, seconds = 0) => {
  const { level, seed, length, write } = EFFECTS[key];
  return render(length(seconds), seed + version * 7919, level, tools => write(tools, seconds));
};
