import { api } from '../convex/_generated/api.js';
import { errorText, read } from './cloud.js';

// Both the gallery and the sharing dialog look up current public names.
export function findPlayers(input, results, row) {
  let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    results.replaceChildren();
    const text = input.value.trim();
    if (!text) return;
    timer = setTimeout(async () => {
      try {
        const matches = await read.query(api.maps.searchPlayers, { text });
        if (text !== input.value.trim()) return;
        results.replaceChildren(...matches.map(row));
        if (!matches.length) results.textContent = 'No player name starts with that.';
      } catch (error) { if (text === input.value.trim()) results.textContent = errorText(error); }
    }, 200);
  });
}
