// What changed in the game, newest first. Each update has its own page at `/whats-new/<date>-<id>`, such as
// `/whats-new/20270101-construction-paper`. Add one at the top, with everything that is published that day in it, and leave the ones
// that are already published alone. `date` is the day it's published, in UTC.
// `picture` is the moment that stands for it in the list. A page has parts, and each part has changes. A change says what it is and may show
// `moments` from `moments.js`, each with a title of its own here and maybe a `note`, one at a time or side by side in one of the `sets` there.
// It may also show a level in some `themes` with a picture of every other one below, all of his `idles`, the picker for `songs`, or how a replay `ends`.
// The text says what the pictures don't.
export const UPDATES = [
  { id: 'no-internet', date: '2027-01-02', title: 'Lost the internet?', line: 'If your connection drops while you’re in here, keep going. It all works out.', picture: 'leans', parts: [
    { id: 'connection', title: 'When your connection goes missing', changes: [
      { title: 'It opens without internet', text: 'Planes, tunnels, grandma’s basement. Play here once, and the main game, the editor and your own levels open on that device even when nothing else does.' },
      { title: 'Keep playing, keep drawing', text: 'What you draw stays on your device and goes to your account by itself once you’re back. You don’t have to reload anything.' },
      { title: 'Two devices, one level', text: 'Draw on your phone and your laptop while both are cut off, and your changes end up in one level. If you changed the very same thing on both, you get both levels. Nobody’s work gets crumpled up.' },
      { title: 'It waits for you', text: 'Other people’s levels, lists and replays need a connection. Now they say so, and show up once you have one.' },
      { title: 'Older levels find you', text: 'If you played at our old address, your levels and progress come over while you play. If you have some here too, they all end up together.' },
    ] },
    { id: 'account', title: 'When you sign in', changes: [
      { title: 'Your levels come along', text: 'Whatever you drew before signing in goes into your account now. You don’t have to add anything yourself.' },
      { title: 'You’ll know if something’s stuck', text: 'If your progress can’t get to your account, the map tells you. It’s safe where it is, and gets there by itself.' },
    ] },
    { id: 'replays', title: 'When you watch a replay', changes: [
      { title: 'Big messes run smoother', text: 'A replay with lots of tries in it stutters a lot less when they all burst at once. Go ahead, fail more.' },
      { title: 'Only the best of the worst', text: 'If you took more tries than your device can keep up with, the replay picks the ones that went wrong in the most different ways. The stamp still counts every single one.' },
    ] },
  ] },
  { id: 'construction-paper', date: '2027-01-01', title: 'Construction paper', line: 'The whole game is cut out of paper now. The blob has already made a mess of it.', picture: 'tour', parts: [
    { id: 'look', title: 'The new look', changes: [
      { title: 'We found the scissors', text: 'Every level got cut out again, even the ones you already made.', moments: { tour: {} }, sets: 'LOOKS' },
      { title: 'He’s made of ink, and it gets everywhere', text: 'Don’t let him near anything nice.', moments: { wall: { title: 'Bonk' }, drips: { title: 'Drip' } } },
      { title: 'You can tell what got him', text: 'Beat the level and every mess you made comes back at once.', moments: { onTop: { title: 'Popped' }, stains: { title: 'Flung' }, squeezed: { title: 'Squeezed' }, flattened: { title: 'Flattened' }, falls: { title: 'Gone, mostly' } }, ends: true },
      { title: 'Levels have themes now', text: 'There are twelve, each with two colors of block. Whoever makes the level picks, so if that’s you, look in the Level tab. Don’t trust the pink one.', themes: ['candy', 'night', 'desert', 'volcano'] },
      { title: 'Staring contest', text: 'He keeps an eye on every trap he can see. It’s the other ones you should worry about.', moments: { watches: {} } },
      { title: 'He gets bored', text: 'Leave him alone for a few seconds. He’ll find something to do.', idles: { ears: 'What was that?', drop: 'Makes a friend', peek: 'Has a look', doze: 'Nods off', hops: 'Hop, hop', cool: 'Plays it cool', toss: 'Heads up', dance: 'Little dance' } },
    ] },
    { id: 'play', title: 'How it plays', changes: [
      { title: 'He used to have corners', text: 'You couldn’t see them, but saws, spikes and triggers could. Now he’s as round as he looks. Saws and big spikes are a bit smaller too, and he jumps a bit higher.', moments: { reaches: { title: 'It has to touch him now', note: 'It used to get him from over there. Rude.' }, clears: { title: 'Two big spikes', note: 'This used to be impossible. Now it’s only mean.' } }, sets: 'BOTH_RULES' },
      { title: 'He can lean out', text: 'The sides and the top of the page used to get him if he so much as touched them. Now all of him has to go. The bottom is still the bottom.', moments: { leans: {} }, sets: 'BOTH_RULES' },
      { title: 'New paper, old rules', text: 'Levels that players made before this update still play the way they did. Look for the badge that says Older rules. If the level is yours, press the badge in the editor to update it.' },
    ] },
    { id: 'editor', title: 'New in the editor', changes: [
      { title: 'Slide it or lift it', text: 'Your triggers can rip things right off the page now. While something is up there it can’t touch him, not even a saw.', moments: { comesAt: { title: 'Coming at him' }, standsOn: { title: 'Under his feet' } }, sets: 'SLIDE_OR_LIFT' },
      { title: 'Two new ways to be mean', text: 'Whatever you lift has to land somewhere.', moments: { tears: { title: 'The floor leaves', note: 'Floors could always drop out from under him. Now one can tear loose and go be a floor somewhere else.' }, crushes: { title: 'A block arrives', note: 'Blocks could always shove him around. Now one can skip all that and land on his head.' } } },
      { title: 'Hear a song before you pick it', text: 'There’s a Listen button next to Music in the Level tab. Try this one.', songs: true },
    ] },
  ] },
];
export const updateAddress = ({ id, date }) => `/whats-new/${date.replaceAll('-', '')}-${id}`;
export const updateAt = ({ pathname }) => UPDATES.find(update => updateAddress(update) === pathname);
export const dateOf = ({ date }) => new Date(`${date}T12:00`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
