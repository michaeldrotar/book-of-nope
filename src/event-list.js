// Lists the events that a page would send, for `VITE_SHOW_EVENTS=1 npm run dev`. The list stays while the tab moves between pages.
import { make } from './elements.js';

const STORE = 'margin-of-error:events', MOST = 200;
const read = () => JSON.parse(sessionStorage.getItem(STORE) ?? '[]');

const host = make('div', { id: 'event-list' }), root = host.attachShadow({ mode: 'open' });
root.innerHTML = `<style>
  :host{position:fixed;right:8px;bottom:8px;z-index:9999;font:12px/1.4 ui-monospace,monospace;color:#eee}
  details{background:#1e1923ee;border-radius:8px}
  summary{padding:6px 10px;cursor:pointer}
  div{width:min(380px,90vw);max-height:50vh;overflow:auto;border-top:1px solid #555}
  div details{background:none;border-radius:0}div summary{padding:3px 10px}
  pre{margin:0;padding:2px 10px 8px 24px;white-space:pre-wrap;overflow-wrap:anywhere;color:#bcd}
  button{margin:6px 10px;font:inherit}
</style><details><summary></summary><button>Clear</button><div></div></details>`;
const title = root.querySelector('summary'), list = root.querySelector('div');
root.querySelector('button').addEventListener('click', () => { sessionStorage.removeItem(STORE); render(); });
// Typing or clicking here isn't playing.
for (const type of ['pointerdown', 'keydown']) host.addEventListener(type, event => event.stopPropagation());

function render() {
  const events = read();
  title.textContent = `${events.length} events · nothing is sent`;
  list.replaceChildren(...events.toReversed().map(({ event, properties }) => make('details', {},
    make('summary', {}, `${event} · ${properties.level ?? properties.what ?? properties.page}`), make('pre', {}, JSON.stringify(properties, null, 1)))));
}
document.body.append(host);
render();

export function showEvent(event) {
  sessionStorage.setItem(STORE, JSON.stringify([...read(), event].slice(-MOST)));
  render();
}
