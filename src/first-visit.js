// Where the game has been. Browsers keep what a player makes per address, so each address hands it to the next one. Links go one address at a
// time, because the older an address is, the older the copy that it keeps.
export const FIRST = ['https://www.playmarginoferror.com', 'https://playmarginoferror.vercel.app'], MIDDLE = 'https://marginoferror.stayputgames.com', NOW = 'https://bookofnope.stayputgames.com';
// Says that a browser has taken in what it had at a first address. It stays at the address that took it.
export const TAKEN = 'margin-of-error:moved';
// Says at the new address that whatever the middle one had is here, or everything but the replays.
export const BROUGHT = 'book-of-nope:brought', ALL = '1', NO_REPLAYS = 'no replays';
// Where a player came from before they were sent on.
export const TRIP = 'book-of-nope:trip';
// How the new address asks the middle one for it, in a frame.
export const GIVE = '#give';
