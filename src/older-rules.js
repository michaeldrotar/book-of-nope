// What a level with older rules plays like, for its badge. A level keeps the rules it was made with until its maker updates it.
import { RULES } from './level.js';
import { BOTH_RULES, MOMENTS, showMoments } from './moments.js';
import { UPDATES, updateAddress } from './updates.js';

const OLDER = {
  1: { changedIn: 'construction-paper', badge: 'Older rules', heading: 'Made with older rules',
    text: 'This level still plays the way its maker beat it. Here, saws, spikes and triggers can get him by corners you can’t see. In newer levels he’s a circle to them, saws and big spikes are a bit smaller, he jumps a bit higher, and the sides and top of the page only get him once all of him is gone.',
    moments: [MOMENTS.reaches, MOMENTS.clears], columns: [{ name: 'This level', rules: 1 }, { name: 'Newer levels', rules: RULES }] },
};
export const olderRules = level => OLDER[level.rules];

// `update` is there for someone who can change the level.
export function showOlderRules(level, update) {
  const { changedIn, heading, text, moments, columns = BOTH_RULES } = olderRules(level), dialog = document.createElement('dialog');
  dialog.className = 'older-rules';
  dialog.setAttribute('aria-labelledby', 'older-heading');
  dialog.innerHTML = `
    <h2 id="older-heading">${heading}</h2>
    <p>${text}</p>
    <div class="moments"></div>
    ${update ? '<p>Updating it changes how it plays, so you’ll have to beat it again to publish it. Until then, the published level stays as it is. You can undo it.</p>' : ''}
    <form method="dialog" class="actions"><a href="${updateAddress(UPDATES.find(({ id }) => id === changedIn))}#play">What changed</a><button autofocus>Close</button>${update ? '<button class="primary" value="update">Update this level</button>' : ''}</form>`;
  document.body.append(dialog);
  dialog.showModal();
  const shown = showMoments(dialog.querySelector('.moments'), moments, { columns });
  dialog.onclose = () => { shown.stop(); dialog.remove(); if (dialog.returnValue === 'update') update(); };
}
