// The colors a level can be made of. Each one always does the same job, and danger is never used for anything else. A block is in
// either of two colors, `block` or `other`. `dark` marks a page so dark that black ink gets lost on it without a pale line around it.
export const THEMES = {
  meadow: { name: 'Meadow', page: '#a9d6e5', block: '#74b85f', other: '#3f7fb5', helper: '#8a5fb0', coin: '#f7c33c', danger: '#c9252b', text: '#24506b' },
  candy: { name: 'Candy', page: '#f8cdd8', block: '#c65b8e', other: '#4a9dc4', helper: '#38a89d', coin: '#ffc93c', danger: '#4c2280', text: '#8a2f60' },
  sunset: { name: 'Sunset', page: '#ffc98f', block: '#a868aa', other: '#6a80c9', helper: '#2f8f8a', coin: '#fff0a0', danger: '#a80f20', text: '#6b3468' },
  desert: { name: 'Desert', page: '#fae3b0', block: '#dd9650', other: '#8a74bd', helper: '#3f86b8', coin: '#fff6d8', danger: '#175239', text: '#8a4f2a' },
  snow: { name: 'Snow', page: '#e8f1f7', block: '#86b3d6', other: '#5b7fb3', helper: '#f0a044', coin: '#ffc933', danger: '#b91c3a', text: '#3f618c' },
  autumn: { name: 'Autumn', page: '#f7e2b4', block: '#cf7433', other: '#8a9442', helper: '#3f7f88', coin: '#ffd23f', danger: '#6d1838', text: '#7a3f1c' },
  lavender: { name: 'Lavender', page: '#dfd0f2', block: '#8567bd', other: '#5a9bd6', helper: '#ee9a35', coin: '#ffd24a', danger: '#c9202c', text: '#54398a' },
  lemonade: { name: 'Lemonade', page: '#ffef9f', block: '#4fb0a2', other: '#ef8f5a', helper: '#5468bd', coin: '#ffffff', danger: '#98124c', text: '#1f6f66' },
  cardboard: { name: 'Cardboard', page: '#e2c69b', block: '#4a8db5', other: '#f4ead6', helper: '#5a8f4f', coin: '#ffdc5e', danger: '#bd2418', text: '#6b4a2a' },
  night: { name: 'Night', page: '#2b3a67', block: '#6c7fc4', other: '#8f63b5', helper: '#62c6a8', coin: '#ffd65c', danger: '#ff7a4f', text: '#fff8ea', dark: true, sky: 'stars' },
  'deep-sea': { name: 'Deep sea', page: '#17506a', block: '#26827c', other: '#7d86cf', helper: '#f2e3bf', coin: '#ffd65c', danger: '#ffa585', text: '#fff8ea', dark: true },
  volcano: { name: 'Volcano', page: '#3b2836', block: '#8a5566', other: '#5d5a8a', helper: '#7fc9c4', coin: '#ffe98a', danger: '#ff9a2e', text: '#fff8ea', dark: true },
};
// A level that doesn't name a theme has this one.
export const DEFAULT_THEME = 'meadow';

// ---------- the inks of a replay ----------
const DEEP = ['#a3174a', '#1f3f9b', '#0c6a4b', '#6a2aa8', '#7d3d0e', '#075f78', '#a8208a', '#59590c', '#3a2f78'];
const rgb = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
const apart = (a, b) => { const [p, q] = [rgb(a), rgb(b)], red = (p[0] + q[0]) / 512; return Math.sqrt((2 + red) * (p[0] - q[0]) ** 2 + 4 * (p[1] - q[1]) ** 2 + (3 - red) * (p[2] - q[2]) ** 2); };
// Six inks that stand out from the paper, from each other and from danger, so every attempt can be told apart. `him` is the ink of the winner.
export function attemptInks({ page, block, other, danger }, him) {
  const left = [...DEEP], inks = [];
  while (inks.length < 6) {
    const room = ink => Math.min(apart(ink, page), 1.2 * apart(ink, block), 1.2 * apart(ink, other), 1.2 * apart(ink, danger), 1.4 * apart(ink, him), ...inks.map(taken => 1.4 * apart(ink, taken)));
    inks.push(left.splice(left.indexOf(left.reduce((best, ink) => room(ink) > room(best) ? ink : best)), 1)[0]);
  }
  return inks;
}
