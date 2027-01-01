// The words for where a player's best time is on a leaderboard.
export const seconds = hundredths => `${(hundredths / 100).toFixed(2)}s`;
const ordinal = number => number + (Math.floor(number / 10) % 10 === 1 ? 'th' : ['th', 'st', 'nd', 'rd'][number % 10] ?? 'th');

// `place` is missing when it's past the first 100.
export const placeText = ({ place }) => !place ? 'You’re past the first 100.' : `You’re ${place === 1 ? 'the fastest' : `${ordinal(place)} fastest`}.`;

// Whether a run would change the player's best, or could be watched in place of one that can't.
export const isBetter = ({ hundredths }, best) => !best || hundredths < best.hundredths || hundredths === best.hundredths && !best.watchable;

// What a win did, with the player's best before and after it.
export function winText({ hundredths }, before, after) {
  const time = seconds(hundredths), best = before?.hundredths;
  const news = !before ? `${time}.` : hundredths < best ? `New best time, ${time}!` : hundredths === best ? `${time}, the same as your best.` : `${time}. Your best is ${seconds(best)}.`;
  return `${news} ${placeText(after)}`;
}
