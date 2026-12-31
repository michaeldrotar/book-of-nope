// Where the game has been. Browsers keep what a player makes per address, so each address hands it to the next one. Links go one address at a
// time, because the older an address is, the older the copy that it keeps.
export const FIRST = ['https://www.playmarginoferror.com', 'https://playmarginoferror.vercel.app'], MIDDLE = 'https://marginoferror.stayputgames.com', NOW = 'https://bookofnope.stayputgames.com';
// Says that a browser has taken in what it had at a first address. It stays at the address that took it.
export const TAKEN = 'margin-of-error:moved';

// The first time a browser opens the game at its new address, it goes to the one before and comes straight back with whatever is there, because the
// player may never open an old link. `moved-page.js` does the rest. The build puts this function in the head of every page, so it can't use
// anything from outside. The homepage and crawlers stay where they are.
export function visitOldAddress(now, middle) {
  const { origin, pathname, search, hash } = location;
  if (origin !== now || !/^\/(play|editor|levels|lists|players|replays|me)(\/|$)/.test(pathname) || /bot|crawl|spider/i.test(navigator.userAgent)) return;
  try {
    if (localStorage.getItem('book-of-nope:looked')) return;
    const id = crypto.randomUUID();
    sessionStorage.setItem('book-of-nope:trip', JSON.stringify({ id, to: pathname + search + hash, from: document.referrer }));
    // Written before leaving, so that this can never go round in circles.
    localStorage.setItem('book-of-nope:looked', '1');
    location.replace(`${middle}/moved#send=${id}`);
  } catch { return; /* Without storage there is nothing to bring, and nowhere to put it. */ }
  // The browser is leaving, so the rest of this page becomes text that nobody sees, and none of it runs, saves or counts.
  document.write('<plaintext hidden>');
}
