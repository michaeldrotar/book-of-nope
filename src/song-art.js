// A small drawing for each song.
const SONG_ART = {
  tiptoe: '<ellipse cx="17" cy="17" rx="4" ry="2.4" transform="rotate(-18 17 17)"/><path d="M22.6 12.4h.1M24.4 14.6h.1"/><ellipse cx="33" cy="10" rx="4" ry="2.4" transform="rotate(-18 33 10)"/><path d="M38.6 5.4h.1M40.4 7.6h.1"/>',
  'rainy-desk': '<path d="M20 12.5a4 4 0 0 1 .6-7.9 6.5 6.5 0 0 1 12.3 1.4 3.3 3.3 0 0 1 .6 6.5zM22 16.5l-1.3 3.5M27.5 16.5l-1.3 3.5M33 16.5l-1.3 3.5"/>',
  'wind-up-waltz': '<path d="M29.5 12H45M41.5 12v4.5M45 12v4.5"/><circle cx="24.5" cy="7.5" r="4.2"/><circle cx="24.5" cy="16.5" r="4.2"/>',
};
export const songArt = id => `<svg viewBox="0 0 56 24" aria-hidden="true">${SONG_ART[id]}</svg>`;
