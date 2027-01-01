import test from 'node:test';
import assert from 'node:assert/strict';
import { isBetter, placeText, winText } from '../src/standing.js';

const best = (hundredths, place, watchable = true) => ({ hundredths, place, watchable });

test('a win says what it did and where the player is now', () => {
  const said = (hundredths, before, after) => winText({ hundredths }, before, after);
  assert.equal(said(432, null, best(432, 2)), '4.32s. You’re 2nd fastest.');
  assert.equal(said(400, best(432, 2), best(400, 1)), 'New best time, 4.00s! You’re the fastest.');
  assert.equal(said(450, best(432, 22), best(432, 22)), '4.50s. Your best is 4.32s. You’re 22nd fastest.');
  assert.equal(said(432, best(432, 11), best(432, 11)), '4.32s, the same as your best. You’re 11th fastest.');
  assert.equal(placeText(best(432, null)), 'You’re past the first 100.');
});

test('only a run that changes something is sent', () => {
  for (const [hundredths, before, expected] of [
    [500, null, true], [431, best(432, 1), true], [432, best(432, 1), false], [500, best(432, 1), false],
    // A time from before runs could be watched.
    [432, best(432, 1, false), true], [500, best(432, 1, false), false],
  ]) assert.equal(isBetter({ hundredths }, before), expected, `${hundredths}`);
});
