// The picture of a level that chat apps show with a link, drawn by the game itself.
import { createCanvas } from './_canvas.js';
import { drawPage } from '../src/draw.js';
import { startGame } from '../src/engine.js';
import { find, pictureAddress } from './_find.js';

const WIDTH = 1200, HEIGHT = 630, MARGIN = 26;

// The whole page as a player first sees it, with nothing set off. The name is left out because chat apps show it next to the picture.
export function drawPicture(level) {
  const cell = Math.min((WIDTH - 2 * MARGIN) / level.width, (HEIGHT - 2 * MARGIN) / level.height);
  const page = createCanvas(Math.round(cell * level.width), Math.round(cell * level.height)), picture = createCanvas(WIDTH, HEIGHT), ctx = picture.getContext('2d');
  drawPage(page.getContext('2d'), { ...level, name: '', note: undefined }, { mode: 'play', game: startGame(level) });
  ctx.fillStyle = '#f3ebdc'; ctx.fillRect(0, 0, WIDTH, HEIGHT);
  Object.assign(ctx, { shadowColor: '#3b2f2360', shadowBlur: 14, shadowOffsetY: 4 });
  ctx.drawImage(page, Math.round((WIDTH - page.width) / 2), Math.round((HEIGHT - page.height) / 2));
  return picture.toBuffer('image/jpeg', 85);
}

const redirect = (request, to) => new Response(null, { status: 302, headers: { location: new URL(to, request.url).href, 'cache-control': 'no-store' } });

export default {
  async fetch(request) {
    const { search, searchParams } = new URL(request.url), kind = searchParams.get('kind');
    try {
      const found = await find(kind, searchParams.get('id')), address = found && pictureAddress(kind, found);
      if (!found) return redirect(request, '/og-image.png');
      // Each version is drawn at one address only, so nobody can keep the server busy by making addresses up.
      if (!address.endsWith(search)) return redirect(request, address);
      return new Response(drawPicture(found.level), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=3600, s-maxage=3600' } });
    } catch (error) {
      console.error(error);
      return redirect(request, '/og-image.png');
    }
  },
};
