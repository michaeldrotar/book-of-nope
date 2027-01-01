// Lets the game's drawing code run on the server. Import this before any of it.
import { DOMMatrix, Path2D, createCanvas } from '@napi-rs/canvas';

Object.assign(globalThis, { DOMMatrix, Path2D, document: { createElement: () => createCanvas(300, 150) } });
export { createCanvas };
