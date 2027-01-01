// The ink blob that stands for a player. The key in their address picks its tint, so it stays the same when they change their name.
import { keyIn } from './addresses.js';
import { make } from './elements.js';

function hueOf(text) {
  let hash = 7;
  for (const character of text) hash = (hash * 31 + character.codePointAt(0)) >>> 0;
  return hash % 360;
}

// `address` is the last part of the player's address, or only the key in it. Without one the blob is plain ink.
export function avatar(address, size = '') {
  const blob = make('span', { className: `avatar ${size}`.trim(), ariaHidden: 'true' });
  if (address) blob.style.setProperty('--hue', hueOf(keyIn(address) ?? address));
  return blob;
}
