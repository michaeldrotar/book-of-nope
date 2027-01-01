import './demo-player.css';

// The torn edge of the sheet that covers a paused demo: how far each point sticks out, in pixels, from top to bottom.
const EDGE = [3, 9, 6, 13, 8, 11, 4, 8, 2, 7, 5, 12, 9, 14, 7, 10, 3], FIBER = [5, 7, 4, 6, 8, 5, 7, 4, 6, 5, 8, 6, 4, 7, 5, 6, 5], LEAN = 26;
const point = (from, i, more = 0) => `calc(${from} + ${EDGE[i] + LEAN * (1 - i / (EDGE.length - 1)) + more}px) ${(100 * i / (EDGE.length - 1)).toFixed(1)}%`;
const line = (from, fiber) => EDGE.map((_, i) => point(from, i, fiber ? FIBER[i] : 0)), OFF = '-60px', ON = '100%';
const SHAPES = Object.entries({ off: OFF, on: ON }).flatMap(([name, from]) => [[`--sheet-${name}`, `-60px 0%, ${line(from)}, -60px 100%`], [`--torn-${name}`, [...line(from), ...line(from, true).reverse()].join()]]);

// Makes `box` one big button that plays and pauses the demo in it. `frame` gets the seconds since the last one, for as long as the demo plays and
// is on the screen. It starts paused for a player who asked for less motion.
export function addPlayer(box, name, frame) {
  const button = document.createElement('button'), cover = document.createElement('div');
  button.type = 'button'; button.className = 'player-button'; cover.className = 'player-cover'; cover.innerHTML = '<div class="tracing"><i></i></div><div class="torn"></div>';
  for (const [property, shape] of SHAPES) cover.style.setProperty(property, shape);
  box.classList.add('player'); box.append(button, cover);
  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches, seen = false, request = 0, last;
  function step(now) {
    frame(Math.min(.1, (now - (last ?? now)) / 1000)); last = now;
    request = requestAnimationFrame(step);
  }
  function update() {
    button.ariaLabel = `${playing ? 'Pause' : 'Play'}: ${name}`; box.classList.toggle('paused', !playing);
    cancelAnimationFrame(request); last = undefined;
    if (playing && seen) request = requestAnimationFrame(step);
  }
  const watcher = new IntersectionObserver(entries => { seen = entries.at(-1).isIntersecting; update(); }, { threshold: .25 });
  const set = value => { playing = value; update(); };
  button.addEventListener('click', () => set(!playing));
  watcher.observe(box); update();
  return { pause: () => set(false), remove() { watcher.disconnect(); set(false); } };
}
