import { errorText, playerLink } from './cloud.js';
import { $, make, makeButton } from './elements.js';
import { findPlayers } from './player-search.js';
import { roles } from './roles.js';

const dialog = $('access-dialog'), status = $('access-status');
const descriptions = {
  player: 'Play the draft and make a private copy.',
  editor: 'Also edit the original draft.',
  owner: 'Also publish, trash, restore, credit people and change anyone’s access, including yours.',
};
const choices = selected => Object.keys(roles).map(value => new Option(roles[value], value, false, value === selected));
let current;

async function change(person, changes) {
  const { cloud, page } = current;
  const { role, credited } = changes, credit = credited !== undefined;
  if (role === 'owner' && !confirm(`Make ${person.name} an owner now? They’ll have all your permissions and can remove you. Duplicate the level first if you want a private backup.`)) return;
  if (person.you && !credit && !confirm('Give up ownership? Only another owner can make you an owner again.')) return;
  if (!person.you && role === null && !confirm(`Remove ${person.name || 'this player'}’s access?`)) return;
  $('access-options').disabled = true;
  status.textContent = 'Saving…';
  try {
    await cloud[credit ? 'credit' : 'share']({ page, address: person.address, ...changes });
    const field = credit ? 'credit' : 'invite';
    $(`${field}-name`).value = '';
    $(`${field}-results`).replaceChildren();
    if (person.you && !credit) dialog.close();
    status.textContent = credit ? credited ? 'Credit added.' : 'Credit removed.' : role === 'owner' ? 'Ownership granted.' : 'Access updated.';
  } catch (error) { status.textContent = errorText(error); }
  finally { $('access-options').disabled = false; }
}

function member(person, credit = false) {
  const { role, you, name, address } = person;
  const label = name ? make('a', { href: playerLink(address), target: '_blank', rel: 'noopener' }, name) : make('span', {}, 'Unnamed player');
  if (you) label.append(' (you)');
  if (credit) return make('li', {}, label, makeButton('Remove', () => change(person, { credited: false }), { ariaLabel: `Remove credit for ${name}` }));
  const options = make('select', { ariaLabel: `Role for ${name || 'unnamed player'}` }, ...choices(role), new Option(you ? 'Leave level…' : 'Remove access…', 'remove'));
  options.disabled = you && current.people.filter(entry => entry.role === 'owner').length === 1;
  options.onchange = () => {
    const next = options.value;
    options.value = role;
    change(person, { role: next === 'remove' ? null : next });
  };
  return make('li', {}, label, options);
}

for (const field of ['invite', 'credit']) {
  findPlayers($(`${field}-name`), $(`${field}-results`), person => {
    const credit = field === 'credit';
    const exists = (credit ? current.credits : current.people).some(({ address }) => address === person.address);
    const action = credit ? 'Credit' : 'Share with';
    return makeButton(exists ? `${person.name} · Already added` : `${action} ${person.name}`, () => change(person, credit ? { credited: true } : { role: $('invite-role').value }), { disabled: exists });
  });
}

$('invite-role').onchange = () => { $('role-help').textContent = descriptions[$('invite-role').value]; };

export function manageAccess(cloud, page, title) {
  $('access-heading').textContent = `Share “${title}” with players`;
  for (const field of ['invite', 'credit']) {
    $(`${field}-name`).value = '';
    $(`${field}-results`).replaceChildren();
  }
  $('invite-role').replaceChildren(...choices('player'));
  $('invite-role').onchange();
  $('access-options').hidden = true;
  status.textContent = 'Loading…';
  dialog.showModal();
  const stop = cloud.people(page, ({ people, credits }) => {
    current = { cloud, page, people, credits };
    $('members').replaceChildren(...people.map(person => member(person)));
    $('credits').replaceChildren(...credits.map(person => member(person, true)));
    if ($('access-options').hidden) {
      status.textContent = '';
      $('access-options').hidden = false;
      $('invite-name').focus();
    }
  }, error => { $('access-options').hidden = true; status.textContent = errorText(error); });
  dialog.onclose = stop;
}
