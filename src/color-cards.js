// A picture of the same small level in every set of colors.
import { drawPicture } from './cards.js';
import { starterLevel } from './starters.js';
import { THEMES } from './themes.js';

const make = (tag, properties, ...children) => { const node = Object.assign(document.createElement(tag), properties); node.append(...children); return node; };
// `without` leaves some out.
export async function showColors(place, { extra = () => [], without = [] } = {}) {
  await document.fonts.load('700 40px Caveat').catch(() => {});
  place.append(...Object.entries(THEMES).filter(([theme]) => !without.includes(theme)).map(([theme, colors]) => {
    const canvas = make('canvas', { width: 640, height: 360, ariaHidden: 'true' });
    drawPicture(canvas, { ...starterLevel('mind-the-margin'), theme });
    return make('li', { className: 'card' }, make('div', { className: 'picture' }, make('div', { className: 'sheet' }, canvas)), make('div', { className: 'text' }, make('strong', {}, colors.name), ...extra(colors)));
  }));
}
