// Runs a page's animation frames only while it has something to show, so a page where nothing changes costs nothing.
// `frame` gets the time and returns how many milliseconds the next one can wait: 0 for the next frame the screen shows, or
// Infinity for not until `wake`.
export function openLoop(frame) {
  let asked = 0, timer = 0;
  const ask = () => { timer = 0; asked ||= requestAnimationFrame(now => { asked = 0; run(now); }); };
  function run(now) {
    const wait = frame(now);
    if (asked || timer) return;
    if (!wait) ask(); else if (wait < Infinity) timer = setTimeout(ask, wait);
  }
  return {
    // Asks for the next frame now.
    wake() { clearTimeout(timer); ask(); },
  };
}
