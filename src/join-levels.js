// Sends what was drawn before signing in to the account, from any page. In the editor, `sync.js` sends everything.
import { api } from '../convex/_generated/api.js';
import { lastPlayer } from './cloud.js';
import { keepTrying } from './connection.js';
import { packLevel } from './format.js';
import { say } from './menu.js';
import { findPage, idOf, isBeaten, joinAccount, joinedUnsent, joiningNews, readNotebook, textOf, writeNotebook } from './notebook.js';
import { openAs } from './session.js';

const LOCK = 'book-of-nope:join-levels';
const packed = level => { try { return packLevel(level).buffer; } catch (error) { throw { data: error.message }; } };

async function send(account) {
  const mine = await openAs(api.maps), refusals = new Map();
  if (mine?.user !== account) return;
  for (const id of joinedUnsent(account, readNotebook(account).pages).map(idOf)) {
    // Another tab may have sent or changed it by now.
    const page = joinedUnsent(account, readNotebook(account).pages).find(page => idOf(page) === id);
    if (!page) continue;
    const text = textOf(page), beaten = isBeaten(page);
    try {
      const { revision, conflict } = await mine.change('save', { page: id, data: packed(page.level), base: page.cloud.revision, beaten });
      // The editor can put the two together.
      if (conflict) continue;
      const notebook = readNotebook(account), sent = notebook.pages[findPage(notebook.pages, id)];
      if (sent) { Object.assign(sent.cloud, { revision, text, beaten }); writeNotebook(account, notebook); }
    } catch (error) {
      if (error.data === undefined || error.data.later) throw error;
      refusals.set(id, error.data);
    }
  }
  const news = joiningNews(account, readNotebook(account).pages, refusals);
  if (news) say(news, 7000);
}

let running;
// Gives when everything is in the account or refused. One tab at a time does this.
export function joinLevels() {
  const account = lastPlayer(), act = () => keepTrying(() => lastPlayer() === account ? send(account) : null);
  joinAccount(account);
  return running ??= Promise.resolve(navigator.locks ? navigator.locks.request(LOCK, act) : act()).finally(() => { running = null; });
}
