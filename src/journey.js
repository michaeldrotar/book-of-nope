// Where a level leads. `button` is the way on from its ending and `onward` is where that goes, `out` is where leaving it early goes,
// `name` says where that is, and `finish` remembers the win.
import { keyIn } from './addresses.js';
import { listLink, mapLink } from './cloud.js';
import { finishLevel, finishListMap, finishMap } from './progress.js';
import { syncProgress } from './sync-progress.js';

const finish = remember => () => { remember(); syncProgress(); };

export const starterJourney = id => ({ button: 'open-map', onward: '/play', out: '/play', name: 'Level map', finish: finish(() => finishLevel(id)) });

// A map that is played by itself, from the gallery or a link.
export const mapJourney = page => ({ button: 'open-maps', onward: '/levels', out: '/levels', name: 'All levels', finish: finish(() => finishMap(page)) });

// `next` is the address of the map that comes after `page` in the list, if there is one.
export const listJourney = (page, { address, next, name }) => ({
  button: next ? 'next-map' : 'open-list', onward: next ? mapLink(next, address) : listLink(address), out: listLink(address), name,
  finish: finish(() => finishListMap(keyIn(address), page, next)),
});
