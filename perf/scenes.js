// The moments of the game that its processor and battery use are measured in. Each scene opens on a loaded `path`, and `enter`
// gets a Playwright page and returns when the moment is ready. Nothing in them is random, so every version plays the same.

// The largest page the editor makes, 64 by 64 cells, with a trap of each kind on all of its 54 ledges. It is in the format
// that the browser saves levels in: [id, kind, 64 * y + x, group].
const BLOCK = 0, SPIKE = 1, DOOR = 5, START = 6, LEDGE = 7, SPRING = 8, SAW = 20, COIN = 21;
export function hugeLevel() {
  const ink = [], traps = [], more = [];
  let id = 3;
  const put = (layer, kind, x, y) => layer.push([++id, kind, 64 * y + x, id]);
  for (let x = 0; x < 64; x++) { put(ink, BLOCK, x, 62); put(ink, BLOCK, x, 63); }
  put(ink, START, 4, 61); put(ink, DOOR, 60, 61);
  for (let y = 6; y < 58; y += 6) for (let x = 2; x < 62; x += 10) {
    for (let i = 0; i < 5; i++) put(ink, BLOCK, x + i, y);
    put(traps, SPIKE, x + 1, y - 1); put(traps, SPRING, x + 3, y - 1);
    put(more, COIN, x + 7, y - 2); put(more, SAW, x + 7, y + 1);
    put(traps, LEDGE, x + 6, y); put(traps, LEDGE, x + 7, y);
  }
  return { v: 1, r: 1, n: 'Big one', s: [64, 64], l: [[1, 'Ink', ink, []], [2, 'Traps', traps, []], [3, 'More', more, []]] };
}

const settle = page => page.waitForTimeout(3000);

export default {
  'Small level at rest': { path: '/play/baby-steps', enter: settle },
  // The heaviest one. All 54 saws and 54 coins turn at once.
  'Very large level': {
    path: '/editor',
    async enter(page) {
      const play = page.getByRole('button', { name: 'Play test', exact: true });
      await play.waitFor(); await page.waitForTimeout(500);
      // Swaps the level that a new player's editor starts with for the large one.
      await page.evaluate(level => {
        for (const [key, saved] of Object.entries(localStorage)) {
          if (!saved.includes('"pages"')) continue;
          const notebook = JSON.parse(saved);
          localStorage.setItem(key, JSON.stringify({ ...notebook, pages: [level], ids: notebook.ids.slice(0, 1), beaten: [false], active: 0 }));
        }
      }, hugeLevel());
      await page.reload();
      await play.click();
      await page.getByText('0/54').waitFor();
      await settle(page);
    },
  },
  'Map': { path: '/play', enter: settle },
  // The recorded game at the top of the page, from its first attempt.
  'Homepage demo': { path: '/', enter: settle },
};
