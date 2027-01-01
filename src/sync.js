// Keeps the editor's pages and the player's account the same. Pages are saved on the device first, so nothing here can lose one.
//
// Each page has a `cloud` record: its `id`, the `revision` where it last matched the account, the `text` it had then, and whether the account
// knows that it was `beaten`. Revision 0 has never been saved. A page whose text differs from `text` has changes to send, and so does a win.
// `sending` is the text that is on its way, in case the account gets it and its answer doesn't get back.

import { randomText } from './addresses.js';

export const SHARED_DELAY = 5000;
const ID = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export const newPageId = () => randomText(10, ID);

export const unsaved = () => ({ id: newPageId(), revision: 0, text: null });
// Stands in while an account has no pages. It is only saved once it is edited, and gives way to a real page.
export const placeholder = text => ({ ...unsaved(), text, placeholder: true });

const wait = time => new Promise(resolve => setTimeout(resolve, time));

// `api` talks to the account and `notebook` to the editor:
//   api.load(id) → { revision, text, beaten } or null, or { unreadable } for a page that can't be opened here,
//   api.save(id, text, base, beaten) → { revision, conflict }, api.remove(id).
//   An error with `data` is a refusal that would only repeat, such as a page that is too large. With `data.later`, it goes away by itself.
//   notebook.pages, notebook.removed (IDs still to delete), notebook.text(page), notebook.beaten(page),
//   notebook.drawing() (the page on screen is halfway through a change), notebook.playing() (it is being played, so it can be sent but not replaced),
//   notebook.add(text, cloud), notebook.replace(page, text), notebook.drop(page), notebook.store(),
//   notebook.merge(page, ours, theirs) (both versions in one text, or nothing when they don't go together),
//   notebook.conflict(page) (the page has just become one of its own, next to the account's version)
// Changes wait up to `delay` before they are sent, so that a busy editor doesn't use up the account's limits.
export function createSync({ api, notebook, onStatus = () => {}, onPace = () => {}, delay = 60_000, retry = 5000, pause = 250 }) {
  let remote = null, timer = null, running = null, again = false, due = true, stopped = false, failures = 0;
  // What a play test held back, and what still has to be sent after it.
  let resuming = null, held = false, owed = false;
  // The first page that couldn't be loaded this time, and the revisions that can't be read.
  let trouble = null;
  const unreadable = new Map();
  // A pending flush can cover the whole notebook (true) or a single active page (its ID).
  let together = null, fastTimer = null, sharedDelay = SHARED_DELAY;
  const changed = page => notebook.text(page) !== page.cloud.text;
  const waiting = page => (changed(page) || !page.cloud.beaten && notebook.beaten(page)) && notebook.text(page) !== page.cloud.refused;
  const unsent = () => notebook.removed.size > 0 || notebook.pages.some(waiting);

  function report() {
    const refused = notebook.pages.find(page => notebook.text(page) === page.cloud.refused);
    // Until the account answers, this device is all there is.
    if (unsent()) onStatus(remote ? 'unsaved' : 'local');
    else if (refused) onStatus('refused', refused.cloud.refusal);
    else onStatus('saved');
  }

  // The page on screen can't change halfway through a stroke, and it isn't ready to send either.
  async function drawn() { while (!stopped && notebook.drawing()) await wait(pause); }
  // A play test only holds back what would change the page, which waits for `resume`.
  async function mayReplace() {
    await drawn();
    if (notebook.playing()) held = true;
    return !stopped && !notebook.playing();
  }
  function resume() {
    if (!held || resuming) return;
    held = false;
    const settled = async () => { while (!stopped && (notebook.playing() || notebook.drawing())) await wait(pause); };
    resuming = settled().then(() => { resuming = null; due ||= owed; owed = false; return start(); });
  }

  // One page that can't be loaded doesn't hold up the others.
  async function load(id, revision) {
    if (unreadable.has(id) && unreadable.get(id) === revision) return { unreadable: true };
    try {
      const theirs = await api.load(id);
      if (theirs?.unreadable) { unreadable.set(id, revision); notebook.unreadable?.(); }
      return theirs;
    } catch (error) { trouble ??= error; return null; }
  }

  // Gives whether the page matches the account again.
  async function takeRemote(page, revision) {
    if (notebook.playing()) { held = true; return false; }
    const theirs = await load(page.cloud.id, revision);
    if (!await mayReplace() || !theirs || !notebook.pages.includes(page)) return false;
    if (theirs.unreadable) {
      if (!changed(page)) return false;
      page.cloud = unsaved();
      notebook.conflict?.(page);
      return true;
    }
    const ours = notebook.text(page), cloud = { id: page.cloud.id, ...theirs, known: true };
    let next = theirs.text;
    if (changed(page) && ours !== theirs.text) next = theirs.text === page.cloud.sending ? ours : notebook.merge?.(page, ours, theirs.text);
    if (next) {
      page.cloud = cloud;
      if (next !== ours) notebook.replace(page, next);
      return true;
    }
    // Two devices changed the page in ways that don't go together, so both versions stay. The player goes on with the one on this device.
    page.cloud = unsaved();
    notebook.add(theirs.text, cloud);
    notebook.conflict?.(page);
    return true;
  }

  async function receive() {
    const listed = remote, ids = new Set(listed.map(({ page }) => page));
    for (const { page: id, revision, beaten, role } of listed) {
      if (stopped) return;
      if (notebook.removed.has(id)) continue;
      const page = notebook.pages.find(({ cloud }) => cloud.id === id);
      if (!page) {
        if (role) continue; // Shared drafts only sync after the player opens them.
        const theirs = await load(id, revision);
        if (!stopped && theirs && !theirs.unreadable && !notebook.removed.has(id)) notebook.add(theirs.text, { id, ...theirs, known: true });
      } else if (page.cloud.revision < revision) await takeRemote(page, revision);
      else {
        page.cloud.known = true;
        if (page.cloud.revision === revision) page.cloud.beaten ||= beaten;
      }
    }
    if (!await mayReplace()) return;
    for (const page of [...notebook.pages]) {
      if (page.cloud.placeholder && !changed(page) && notebook.pages.length > 1) notebook.drop(page);
      // The account no longer lists it, so it was deleted or access changed. Unsent changes are saved again as a new page.
      else if (page.cloud.known && !ids.has(page.cloud.id)) {
        if (changed(page)) { page.cloud = unsaved(); due = true; }
        else notebook.drop(page);
      }
    }
  }

  async function send(only) {
    if (unsent()) onStatus('saving');
    for (const id of only ? [] : [...notebook.removed]) {
      try { await api.remove(id); }
      catch (error) {
        // A refusal would only repeat, and the map comes back with the next list.
        if (error.data === undefined || error.data.later) throw error;
        notebook.removed.delete(id); again = true;
        continue;
      }
      notebook.removed.delete(id);
      remote = remote.filter(({ page }) => page !== id);
    }
    for (const page of [...notebook.pages]) {
      if (stopped) return;
      if (only && page.cloud.id !== only) continue;
      if (!waiting(page) || !notebook.pages.includes(page)) continue;
      const text = notebook.text(page), beaten = notebook.beaten(page), { id, revision, known } = page.cloud;
      page.cloud.sending = text;
      notebook.store();
      try {
        const saved = await api.save(id, text, revision, beaten);
        if (stopped) return;
        if (saved.delay && sharedDelay !== saved.delay) {
          sharedDelay = saved.delay;
          clearTimeout(fastTimer); fastTimer = null;
          onPace(sharedDelay);
        }
        if (saved.conflict) {
          if (await takeRemote(page, saved.revision)) due ||= only ?? true;
          else if (held) owed ||= only ?? true;
        }
        else page.cloud = { id, revision: saved.revision, text, beaten, known };
      } catch (error) {
        if (error.data === undefined || error.data.later) throw error;
        Object.assign(page.cloud, { refused: text, refusal: error.data, sending: undefined });
      }
    }
  }

  async function run() {
    do {
      again = false;
      if (stopped || !remote) return;
      const sending = due;
      due = false; trouble = null;
      try {
        await receive();
        if (sending === true) await send();
        else if (sending && sending === together) await send(sending);
        if (stopped) return;
        resume();
        if (trouble) throw trouble;
        failures = 0;
        notebook.store();
        report();
        if (unsent()) schedule();
        else clearTimers();
      } catch (error) {
        if (stopped) return;
        onStatus('failed', error);
        clearTimers();
        timer = setTimeout(flush, Math.min(retry * 2 ** failures++, 5 * 60 * 1000));
        return;
      }
    } while (again || due);
  }

  function start() {
    if (running) again = true;
    else running = run().finally(() => { running = null; });
    return running.then(() => resuming);
  }
  function clearTimers() {
    clearTimeout(timer); timer = null;
    clearTimeout(fastTimer); fastTimer = null;
  }
  function flush() {
    clearTimers();
    due = true;
    return start();
  }
  function schedule() {
    timer ??= setTimeout(flush, delay);
    if (!together || failures || fastTimer || !notebook.pages.some(page => page.cloud.id === together && waiting(page))) return;
    fastTimer = setTimeout(() => {
      fastTimer = null;
      due ||= together;
      start();
    }, sharedDelay);
  }

  return {
    // The account's list of pages arrived or changed.
    receive(pages) { remote = pages; return start(); },
    edited() {
      if (stopped) return;
      if (!remote) { report(); return; }
      if (!running) report();
      if (unsent()) schedule();
    },
    // Accelerate only the shared draft. Other drafts keep their normal deadline.
    editingTogether(id) {
      if (stopped || together === id) return;
      clearTimeout(fastTimer); fastTimer = null;
      together = id;
      if (id && unsent()) schedule();
    },
    // Sends anything unsent now.
    flush,
    stop() { stopped = true; clearTimers(); },
  };
}
