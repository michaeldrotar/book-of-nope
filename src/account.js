// The signed-in player's pages. The editor loads this only when accounts are set up.
import { ConvexClient, ConvexHttpClient } from 'convex/browser';
import { api } from '../convex/_generated/api.js';
import { databaseUrl } from './cloud.js';
import { keepTrying } from './connection.js';
import { packLevel, parseLevel, stringifyLevel, unpackLevel } from './format.js';
import { followUser, sessionOnceConnected } from './session.js';

const pack = text => packLevel(parseLevel(text)).buffer;
const unpack = data => stringifyLevel(unpackLevel(new Uint8Array(data)));

// Browsers let a small `keepalive` request finish after the page closes, unlike the live connection.
const MAX_KEEPALIVE = 60_000;
const lastingFetch = (url, options) => fetch(url, { ...options, keepalive: options.body.length < MAX_KEEPALIVE });

// `onTrouble` hears of each time that sign-in didn't load, which is then tried again. `onConnection` hears whether the account can be reached.
export async function openAccount({ onTrouble, onConnection }) {
  const clerk = await sessionOnceConnected(onTrouble);
  const client = new ConvexClient(databaseUrl, { unsavedChangesWarning: false });
  client.subscribeToConnectionState(({ isWebSocketConnected }) => onConnection(isWebSocketConnected));
  const leaving = new ConvexHttpClient(databaseUrl, { fetch: lastingFetch });
  const { maps } = api;
  // Without a pass the database would go on as if nobody was signed in, so this waits until there is a connection to get one.
  const openPass = skipCache => keepTrying(async () => {
    const token = await clerk.session?.getToken({ skipCache }) ?? null;
    if (!token && clerk.session) throw new Error('There is no pass yet.');
    return token;
  });
  return {
    isConnected: () => client.connectionState().isWebSocketConnected,
    // `onUser` gets the ID of whoever is signed in, or null. `onPages` gets their player name and list of pages, now and on every change.
    follow({ onUser, onPages }) {
      let unsubscribe, current;
      followUser(clerk, user => {
        current = user;
        unsubscribe?.(); unsubscribe = null;
        onUser(user);
        client.setAuth(
          async ({ forceRefreshToken }) => {
            const token = await openPass(forceRefreshToken);
            if (token) leaving.setAuth(token); else leaving.clearAuth();
            return token;
          },
          ready => {
            if (ready && user && user === current) unsubscribe ??= client.onUpdate(maps.mine, {}, account => { if (account) onPages(account); });
          },
        );
      });
    },
    async load(page) {
      const draft = await client.query(maps.draft, { page });
      try { return draft && { revision: draft.revision, beaten: draft.beaten, text: unpack(draft.data) }; }
      catch { return { unreadable: true }; }
    },
    async save(page, text, base, beaten) {
      let data;
      // The account would refuse a level that can't be packed.
      try { data = pack(text); } catch (error) { throw Object.assign(error, { data: error.message }); }
      return (document.hidden ? leaving : client).mutation(maps.save, { page, data, base, beaten });
    },
    people: (page, update, error) => client.onUpdate(maps.people, { page }, update, error),
    share: details => client.mutation(maps.share, details),
    credit: details => client.mutation(maps.credit, details),
    editing(page, onChange) {
      const tab = crypto.randomUUID();
      let stopped = false, next = 0, current, unsubscribe;
      function leave(id) {
        const connection = document.hidden ? leaving : client;
        connection.mutation(maps.stopEditing, { id, tab }).catch(() => {}); // Otherwise it expires.
      }
      return {
        page,
        async edited() {
          if (stopped || Date.now() < next) return;
          next = Date.now() + 45_000;
          try {
            const id = await client.mutation(maps.startEditing, { page, tab });
            if (!id || id === current) return;
            if (stopped) { leave(id); return; }
            unsubscribe?.();
            current = id;
            unsubscribe = client.onUpdate(maps.together, { id, tab }, onChange, () => onChange([]));
          } catch { onChange([]); }
        },
        stop() {
          stopped = true;
          unsubscribe?.();
          if (current) leave(current);
        },
      };
    },
    // The drafts that later edits replaced, newest first. One that can't be read doesn't hide the others.
    async earlier(page) {
      const versions = await client.query(api.versions.list, { page });
      return versions.flatMap(({ data, ...version }) => { try { return [{ ...version, level: unpackLevel(new Uint8Array(data)) }]; } catch { return []; } });
    },
    restoreEarlier: (page, id, revision) => client.mutation(api.versions.restore, { page, id, revision }),
    restorePublished: (page, revision) => client.mutation(maps.restorePublished, { page, revision }),
    remove: page => client.mutation(maps.remove, { page }),
    publish: details => client.mutation(maps.publish, details),
    unpublish: page => client.mutation(maps.unpublish, { page }),
  };
}
