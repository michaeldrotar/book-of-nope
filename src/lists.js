// Everyone's lists at `/lists`. A player's own lists are on their page at `/me`.
import { listCard, showListing } from './cards.js';
import { cloudReady } from './cloud.js';
import { loadLists } from './list-data.js';
import { showSite } from './site.js';

const $ = id => document.getElementById(id);

showSite();
$('yours').hidden = !cloudReady;
if (cloudReady) showListing({ card: listCard, place: $('lists'), more: $('more'), status: $('status'), load: loadLists, empty: 'Nobody has published a list yet. Yours could be the first.' });
else $('status').textContent = 'Lists aren’t open yet.';
