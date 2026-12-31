// Starred replays, which a signed-in player's account keeps too. The browser has them first and sends them in the background.
import { api } from '../convex/_generated/api.js';
import { lastPlayer } from './cloud.js';
import { openReplayText, replayAddress, uploadReplay } from './online-replays.js';
import { MAX_ONLINE, encodeReplay, workOf } from './replay-format.js';
import { findEntry, listReplays, noteReplay, readReplay, starReplay } from './replay-history.js';
import { openAs } from './session.js';

const RETRY = 61_000, PATIENCE = 6000;

async function openStars() {
  const mine = await openAs(api.replays);
  return mine?.user && mine.user === lastPlayer() ? mine : null;
}
const starredHere = async () => (await listReplays(lastPlayer())).filter(({ starred }) => starred);

// The server counts every replay it checks towards the account's limit, so this leaves out what it is sure to refuse.
async function pack({ level, runs }) {
  if (!runs.every(({ inputs }) => inputs)) return { refusal: 'It’s from an older version of the game.' };
  const bytes = await encodeReplay(level, runs);
  return bytes.length > MAX_ONLINE.bytes || workOf(level, runs) > MAX_ONLINE.work ? { refusal: 'It’s too large for an account.' } : { bytes };
}

async function send(mine, { id, page, date }) {
  const { bytes, refusal } = await pack(await readReplay(id));
  if (refusal) { await noteReplay(id, { refusal, final: true }); return; }
  const online = await uploadReplay(bytes, page, true);
  if (!online || lastPlayer() !== mine.user) return;
  await mine.change('star', { replay: online, date });
  // The player may have unstarred it in the meantime.
  if (!await noteReplay(id, { online, refusal: undefined })) await mine.change('unstar', { replay: online });
}

async function sendAll(onSent, retry) {
  const waiting = (await starredHere()).filter(({ online, refusal, final }) => !online && !final && (retry || !refusal));
  const mine = waiting.length ? await openStars() : null;
  if (!mine) return;
  // What a guest starred goes to the first player who signs in, and to nobody else.
  for (const { id } of waiting) await noteReplay(id, { owner: mine.user });
  for (const [index, entry] of waiting.entries()) {
    try { await send(mine, entry); }
    catch ({ data }) {
      if (typeof data !== 'string') throw data;
      // Such as a full account, which would refuse the others too.
      for (const { id } of waiting.slice(index)) await noteReplay(id, { refusal: data });
      onSent();
      return;
    }
    onSent();
  }
}

let sending = Promise.resolve(), timer;
// Sends the stars that the account doesn't have yet. `retry` includes the ones that it had no room for. Without an answer, it tries again after a
// while and on the next page.
export function sendStars(onSent = () => {}, retry = false) {
  if (!lastPlayer()) return;
  clearTimeout(timer);
  sending = sending.then(() => sendAll(onSent, retry)).catch(() => { timer = setTimeout(sendStars, RETRY, onSent); });
}

// Every starred replay, newest first: the ones here, and the ones that only the account has. `partial` says that the account didn't answer.
export async function listStarred() {
  // A star that is sent while the account answers isn't in the answer.
  const known = new Set((await starredHere()).map(({ online }) => online).filter(Boolean));
  let online;
  const ask = async () => (await openStars())?.ask('starred');
  if (lastPlayer()) try { online = await Promise.race([ask(), new Promise(resolve => setTimeout(resolve, PATIENCE))]); } catch { /* The ones here still show. */ }
  const here = await starredHere();
  if (!online) return { entries: here, partial: !!lastPlayer() };
  const theirs = new Map(online.map(entry => [entry.replay, entry])), entries = [];
  for (const entry of here) {
    // It was unstarred on another device.
    if (known.has(entry.online) && !theirs.has(entry.online)) await starReplay(entry.id, false, true);
    else { entries.push(entry); theirs.delete(entry.online); }
  }
  for (const { replay, title, tries, date } of theirs.values()) entries.push({ online: replay, name: title, tries, date, starred: true });
  return { entries: entries.sort((a, b) => b.date - a.date) };
}

// Opens one that this browser doesn't have. Its address only works for its owner, so it isn't a link to share.
export async function openStarred(entry) {
  const { link, ...replay } = await openReplayText(replayAddress(entry.online));
  return { ...replay, entry, own: true };
}

// Unstars a replay in the account and here. `mayDelete` asks the player first when nothing else keeps it. Gives the entry as it is afterwards, or
// null if it's gone.
export async function unstar(shown, mayDelete) {
  // The list may be older than what another tab did, or than the account's answer.
  const entry = shown.id ? await findEntry(shown.id) : shown;
  if (!entry) return null;
  let allowed = false;
  if (!entry.recent && !(allowed = mayDelete(entry))) return entry;
  if (entry.online) {
    const mine = await openStars();
    if (!mine) throw new Error('Nobody is signed in.');
    await mine.change('unstar', { replay: entry.online });
    if (!entry.id) return null;
    await noteReplay(entry.id, { online: undefined });
  }
  const updated = await starReplay(entry.id, false, allowed);
  return updated === false ? { ...entry, online: undefined } : updated;
}
