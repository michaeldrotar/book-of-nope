import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

const publication = v.object({ title: v.string(), body: v.id('bodies'), print: v.string(), size: v.optional(v.number()) });
const recent = v.object({ at: v.number(), changes: v.number(), replays: v.number(), bytes: v.number() });

export default defineSchema({
  // `key` is the name in lower case, so two players can't share one. `replays` counts the ones the player has sent to be checked.
  // `addressKey` is the permanent key in the player's address, and `linkedName` is the `key` that links to them held before they had one.
  // `blockedAt` is when the site's owner blocked them.
  players: defineTable({
    token: v.string(), name: v.optional(v.string()), key: v.optional(v.string()), replays: v.optional(v.number()),
    addressKey: v.optional(v.string()), linkedName: v.optional(v.string()), blockedAt: v.optional(v.number()), deletedAt: v.optional(v.number()),
  }).index('by_token', ['token']).index('by_key', ['key']).index('by_addressKey', ['addressKey']).index('by_linkedName', ['linkedName'])
    .index('by_blockedAt', ['blockedAt']),
  // `page` is the ID that the editor gave the page, and `addressKey` is the permanent key in its address, from when it is first published. The draft is what its editors change, and `live` is what other people play.
  // Each `print` is the fingerprint of a level, and each `size` is its length in bytes. `beaten` says whether an editor has beaten the draft.
  maps: defineTable({
    // One owner is charged for storage. Other owners have equal rights. No owner means the map is abandoned.
    sharedEditing: v.optional(v.boolean()), owner: v.optional(v.id('players')), trashedAt: v.optional(v.number()), page: v.string(), title: v.optional(v.string()), draft: v.id('bodies'), print: v.string(), revision: v.number(), beaten: v.boolean(),
    live: v.optional(publication), lastPublished: v.optional(publication), publishedAt: v.optional(v.number()),
    addressKey: v.optional(v.string()), size: v.optional(v.number()),
    // Only the maps of the main game have these. `level` is the ID in the map's address there, which saved progress and times use, and `place` is its place in the order.
    level: v.optional(v.string()), place: v.optional(v.number()),
  }).index('by_page', ['page']).index('by_addressKey', ['addressKey']).index('by_owner', ['owner']).index('by_publishedAt', ['publishedAt'])
    .index('by_owner_and_publishedAt', ['owner', 'publishedAt']).index('by_level', ['level']).index('by_place', ['place'])
    .searchIndex('search_title', { searchField: 'live.title' }),
  // Credits never grant access. The two dates index public profile listings.
  mapAccess: defineTable({
    map: v.id('maps'), player: v.id('players'),
    role: v.optional(v.union(v.literal('player'), v.literal('editor'), v.literal('owner'))),
    credited: v.optional(v.boolean()),
    ownedAt: v.optional(v.number()), creditedAt: v.optional(v.number()),
  }).index('by_map_player', ['map', 'player']).index('by_player', ['player'])
    .index('by_owned', ['player', 'ownedAt']).index('by_credited', ['player', 'creditedAt']),
  // One short-lived editing signal per account and map, separate from notebook and gallery reads.
  editing: defineTable({
    map: v.id('maps'), player: v.id('players'), tab: v.string(), until: v.number(),
  }).index('by_map_player', ['map', 'player']),
  // One verified personal best per player and playable version, in hundredths of a second. `run` is what others can watch. Times that were posted
  // while the site promised to keep their replays private have none.
  times: defineTable({
    board: v.string(), gameplay: v.string(), player: v.id('players'), hundredths: v.number(), run: v.optional(v.id('runs')),
  }).index('by_time', ['board', 'gameplay', 'hundredths']).index('by_player', ['player', 'board', 'gameplay']),
  // The winning tries that got a player on a leaderboard or further up, which anyone can watch. `replay` is the ID in the address, and `page` is the map to play after it.
  runs: defineTable({
    owner: v.id('players'), board: v.string(), replay: v.string(), page: v.optional(v.string()), body: v.id('bodies'), size: v.number(),
  }).index('by_replay', ['replay']).index('by_owner', ['owner']).index('by_board', ['board']),
  // How much a version of a map has been played, apart from by its makers. Each has a row for all time, where `week` is 0, and one for the last week that
  // someone played it. They're kept apart from the map so that open editors don't reload.
  tallies: defineTable({
    map: v.id('maps'), gameplay: v.string(), week: v.number(), tries: v.number(), players: v.number(), wins: v.number(), ease: v.number(),
  }).index('by_map', ['map', 'gameplay']).index('by_tries', ['week', 'tries']).index('by_players', ['week', 'players']).index('by_wins', ['week', 'wins']).index('by_ease', ['week', 'ease']),
  // Who has played a version of a map and when they last did, so that each player counts once. `notes` are the IDs of what last came from their browser.
  plays: defineTable({
    map: v.id('maps'), gameplay: v.string(), player: v.id('players'), week: v.number(), notes: v.array(v.string()),
  }).index('by_map', ['map', 'gameplay', 'player']).index('by_player', ['player']),
  // What players say is wrong with a published map, one for each player and map. Only the site's owner sees them.
  reports: defineTable({
    map: v.id('maps'), player: v.id('players'), reason: v.string(),
  }).index('by_map_player', ['map', 'player']).index('by_player', ['player']),
  // Runs that the server has confirmed by replaying them. `replay` is the ID in the replay's address, and `print` is the fingerprint of its data.
  // `map` is the published map it was played on, with the fingerprint of what affects play in that version. Renaming a map doesn't change it.
  replays: defineTable({
    owner: v.id('players'), replay: v.string(), print: v.string(), body: v.id('bodies'),
    map: v.optional(v.object({ page: v.string(), gameplay: v.string() })), size: v.optional(v.number()),
    // A replay shared in the game is accessible only through its shares. Older link uploads are unlisted.
    summary: v.optional(v.object({ title: v.string(), tries: v.number() })),
    // When the run was finished, for one that its owner starred.
    starred: v.optional(v.number()),
  }).index('by_owner', ['owner']).index('by_replay', ['replay']).index('by_print', ['print']),
  // An absent recipient puts a replay in the public gallery.
  replayShares: defineTable({
    owner: v.id('players'), recipient: v.optional(v.id('players')), replay: v.string(), title: v.string(), tries: v.number(),
  }).index('by_replay_recipient', ['replay', 'recipient']).index('by_recipient', ['recipient']).index('by_owner', ['owner'])
    .searchIndex('search_title', { searchField: 'title', filterFields: ['recipient', 'owner'] }),
  // How far each player has got. `list` is `game` for the main game, `maps` for every published level, or the `addressKey` of a list.
  // `done` holds the IDs of finished levels, `at` is where the player is, and `movedAt` is when they went there.
  progress: defineTable({
    player: v.id('players'), list: v.string(), done: v.array(v.string()), at: v.optional(v.string()), movedAt: v.optional(v.number()),
  }).index('by_player_list', ['player', 'list']),
  // Maps that a player has put in order, their own and other people's. `addressKey` is the key in the list's address.
  // `maps` keeps the places of maps that are unpublished, so that they come back to them. Only its maker sees a list without `publishedAt`.
  lists: defineTable({
    owner: v.id('players'), addressKey: v.string(), name: v.string(), note: v.string(), maps: v.array(v.id('maps')), publishedAt: v.optional(v.number()),
  }).index('by_addressKey', ['addressKey']).index('by_owner', ['owner']).index('by_publishedAt', ['publishedAt'])
    .index('by_owner_and_publishedAt', ['owner', 'publishedAt']),
  // Drafts that a later edit replaced, which their owners can bring back. `owner` is the map's own, whose account they take room in.
  versions: defineTable({
    map: v.id('maps'), owner: v.id('players'), body: v.id('bodies'), print: v.string(), size: v.number(), beaten: v.boolean(),
  }).index('by_map', ['map']).index('by_owner', ['owner']),
  // Levels and replays are kept apart from their details, so that listing pages doesn't read every level.
  bodies: defineTable({ data: v.bytes() }),
  // What each player holds, how close that is to a limit, and what they did in the last minute and day. `usage.js` keeps it.
  usage: defineTable({
    owner: v.id('players'), maps: v.number(), published: v.number(), lists: v.number(), publishedLists: v.number(), replays: v.number(), bytes: v.number(),
    // The bytes of earlier versions, which `bytes` leaves out because they make room for everything else.
    earlier: v.optional(v.number()),
    fullness: v.number(), recent: v.optional(v.object({ minute: recent, day: recent })),
  }).index('by_owner', ['owner']).index('by_fullness', ['fullness']),
  // One row, for what the site's owner can switch.
  settings: defineTable({ paused: v.boolean() }),
});
