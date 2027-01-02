// The end of a page: a stamp, every attempt replayed at once, then a staple.
import { drawPage } from './draw.js';
import { planReplay, replayFrame } from './replay.js';

const STAMP_TIME = .4, STAPLE_TIME = .38, WRITE_TIME = .18;

export const progress = (time, start, end) => time >= end ? 1 : time <= start ? 0 : (time - start) / (end - start);

// `quiet` skips the flourishes. Without `stamped`, the attempts start replaying straight away. `shown` are the ones of the `runs` that replay.
export function planEnding(runs, { quiet = false, stamped = !quiet, shown = runs } = {}) {
  const plan = planReplay(shown);
  const intro = stamped ? STAMP_TIME : 0, bind = runs.length > 1 && !quiet ? STAPLE_TIME : 0;
  const replayEnd = intro + plan.duration, contact = replayEnd + bind * .51;
  const bound = replayEnd + bind, total = bound + (quiet ? 0 : WRITE_TIME);
  return { ...plan, runs, shown, intro, stampLands: intro * .42, replayEnd, contact, bound, total, beats: [intro, intro + plan.playDuration, replayEnd, contact, total] };
}

export function drawEnding(ctx, level, plan, time, { layout, game, stage, still = false, view, actions = [], focused, circle = 0, draw = drawPage }) {
  const { runs, shown, intro, replayEnd, bound, winner } = plan, replaying = time >= intro;
  draw(ctx, level, {
    mode: 'play', game, view, recap: replaying ? replayFrame(shown, time - intro, plan) : null,
    ...(!replaying && { stage, leaving: time }),
    animationTime: still ? 0 : Math.max(0, time - intro),
    ending: { layout, stamp: progress(time, 0, intro), staple: runs.length > 1 ? progress(time, replayEnd, bound) : 0,
      actions, focused, circle,
      // A leaderboard has only the winning try, and doesn't say how many came before it.
      tries: winner === undefined ? runs.length : null },
  });
}
