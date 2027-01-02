# Book of Nope

A trick platformer and level editor made of construction paper.

## Run locally

```sh
npm install
npm run dev -- --port 4173
```

| Address | Opens |
| --- | --- |
| [`/`](http://127.0.0.1:4173/) | The homepage, which shows the game off and links to the game and the editor. |
| [`/play`](http://127.0.0.1:4173/play) | The map of the main game, where you travel from one level to the next. |
| [`/play/baby-steps`](http://127.0.0.1:4173/play/baby-steps) | One level of the main game. Each has its own address. |
| [`/editor`](http://127.0.0.1:4173/editor) | The editor, with the level of yours that was open last. `/editor/<id>` opens one of your own, and `/editor?new=1` starts a blank one. |
| [`/levels`](http://127.0.0.1:4173/levels) | The gallery of published levels, newest first. `?sort=players`, `tries`, `wins` or `hardest` puts them in another order, and `&period=week` counts only what happened since Monday (UTC). `/levels/<key>-<title>` plays one. |
| [`/lists`](http://127.0.0.1:4173/lists) | Everyone’s published lists of levels. `/lists/<key>-<name>` opens one, and `/levels/<key>-<title>?list=<key>-<name>` plays a level as part of it. |
| [`/me`](http://127.0.0.1:4173/me) | Your own page: your player name, levels, lists, drafts that others share with you, and Trash. `/me?view=lists` shows your lists. |
| `/players/<key>-<name>` | A player’s name, published levels and published lists. |
| `/editor/<key>-<title>` | A published level in the editor. Read-only unless you own it or have editing access. |
| [`/replays`](http://127.0.0.1:4173/replays) | Everyone’s public replays, and your own, starred and shared ones. `/replays/<id>` plays one that is kept online, and `/replays#<data>` plays the one that the link carries. |
| [`/privacy`](http://127.0.0.1:4173/privacy) | What gets counted, who keeps it and how to turn it off. |
| [`/whats-new`](http://127.0.0.1:4173/whats-new) | The updates of the game. Each has a page of its own at `/whats-new/<date>-<name>`. |
| [`/admin`](http://127.0.0.1:4173/admin) | [The main game, players, limits and blocking](#run-the-site), for the site’s owner only. |
| [`/admin/reference`](http://127.0.0.1:4173/admin/reference) | Everything the game is made of: how he moves, what every thing looks like in every theme, and the sounds. For the site’s owner only. |
| [`/editor?example=1`](http://127.0.0.1:4173/editor?example=1) | The editor with **Mind the margin**, a level that uses every kind of tile, alongside your own levels. |

[src/routes.js](src/routes.js) lists what each address opens and the links at the top of every page. The build puts the same header and footer in every page. The links move behind a **Menu** button when the window is narrower than 760 pixels or shorter than 500. [home.html](home.html) is the homepage, [play.html](play.html) is the main game’s map, [levels.html](levels.html) is the gallery, [lists.html](lists.html) shows everyone’s lists, [list.html](list.html) is one list, [player.html](player.html) is a player’s page, [me.html](me.html) is your own, [privacy.html](privacy.html) is the privacy page, [admin.html](admin.html) is for the site’s owner, and [index.html](index.html) is the game and the editor. The build writes an HTML file and a sitemap entry for each one, and [vercel.json](vercel.json) serves those files without the `.html`. `/?play=1`, `/?example=1` and `#replay=…` links open the matching address.

### Addresses with a key

The address of a level, list or player is a key and a readable name, such as `/levels/7WHD2XQ-mind-the-margin`. The server picks the key, which never changes, and only the key is used to look things up. The name follows the current title, list name or player name. If it is missing, out of date or wrong, the page still opens and the address bar changes to the current address. Keys are 7 characters long, leave out lookalikes and vowels, and work in capitals or lower case. Names keep only letters and digits from A to Z and 0 to 9, without accents, up to 40 characters. A name with none of those, such as `🐙`, leaves only the key.

A level has a key from when it is first published. `/levels/<id>` and `/editor/<id>`, with the level’s own 10-character ID, open the same level. `/players/<name>` opens whoever has that name. A player who was linked to by name before they had a key keeps that name in links after a rename, and nobody else can take it.

To add another kind of address, give its table an `addressKey` field and a `by_addressKey` index. [convex/addresses.js](convex/addresses.js) hands out and finds keys, and [src/addresses.js](src/addresses.js) makes and reads the addresses.

The pictures on the homepage are the game itself, playing a recorded replay. To change what they show, finish a level, choose **Share replay**, then **Export replay**, and save the file as [src/demo.moe-replay](src/demo.moe-replay). The close-ups in [src/home.js](src/home.js) name the attempt and the moment each one shows. With reduced motion turned on, the pictures hold still until you choose **Play the demo**.

## Accounts and publishing

You can play and draw without an account. A guest’s levels stay in their browser, and join the first account that signs in there. Every page of the site has the same links and a way to sign in to a [Stay Put Games account](https://github.com/michaeldrotar/stay-put-games#keep-saves-in-an-account). It’s in the strip at the top. Nobody is asked about it, and a short message says which levels came along. Examples and blank levels that nobody touched don’t count. If the account is full or refuses a level, the message says why, and the level stays in the browser with the rest of that account’s and is tried again on the next page. Every change is kept on the device right away. It goes to the account within a minute, or sooner when you choose **Save**, start a play test, leave the window or close it, and then shows up on every device that is signed in. While the account can’t be reached, the editor shows **Only on this device**. Changes go to the account by themselves once there is a connection, or sooner when you choose that.

Changes that two devices made to the same level are combined. If both changed the same tile or field, both versions stay: the device that reaches the account last goes on with its own as a new level in **Your levels**. A level that was deleted on one device and changed on another comes back, or goes to Trash with the change in it if that arrived first. Finished levels from every device add up.

Levels start private. Choose a public player name to publish a level in the [gallery](http://127.0.0.1:4173/levels) and get a short link. **Share** shows what a level still needs before you can **Publish** it, with a button for the next step: sign in, save it to your account, then beat it in **Play test**. Next to **Share**, the editor shows whether the level is beaten, published, or has changes that aren’t published yet. A change that could affect that means beating it again, and undoing back to a version you beat makes it beaten again. Titles, notes, names, layers and groups don't count.

Changing a published level leaves the published version up until the draft is beaten and published again. **Unpublish** takes the level out of the gallery and stops its link. Owners can choose **Share → Restore last published version** to replace the draft without changing what is public. The last publication stays available even after unpublishing. Publishing again replaces that snapshot.

Owners can undo a bad edit with **Level → Earlier versions…** in the editor. The account keeps the draft that an edit replaces when it’s been ten minutes since the last one it kept, or when the edit takes out a quarter of the level or more. Restoring a version also keeps the draft it replaces. Each level has its ten newest earlier versions and the last one from each of three days before those. [convex/versions.js](convex/versions.js) decides what to keep. Earlier versions use only the room left in the account’s 20 MB, and the oldest make way when anything else needs it.

### Public names and leaderboards

Choose or change your player name on [your page](http://127.0.0.1:4173/me), which opens from **Your levels** in the account menu. Names are unique regardless of case and can be up to 24 characters. You can also choose one when you first publish. **Public profile** shows what everyone else sees of you. On [Levels](http://127.0.0.1:4173/levels), start typing a name under **Find a player** to see matching profiles. A profile shows the current name and published levels and lists, newest first. It also links to public replays.

Every published level has a leaderboard of the fastest wins. The trophy on its card opens it, and so does **Leaderboard** while you play it. If you’re signed in and have a player name, your wins go there by themselves, and a line under the page says where you placed. **Watch** plays someone’s winning try over the level, at `/levels/<key>-<title>?watch=<id>`, and **Play this level** or Back goes on where you were. Anyone can use it. A win that can’t get there, without a connection or a player name, waits in the browser for the account it belongs to. Wins and tries from while nobody was signed in join the next account that signs in there. The server reruns the winning try and keeps your fastest one for that version of the level. Ties share a rank. Times posted while replays stayed private can’t be watched.

[Levels](http://127.0.0.1:4173/levels) can be sorted by the most players, tries or wins, and by **Hardest**, the smallest share of tries that win, which counts the maker’s own win too. Each can go by all time or this week, and a new version of a level starts over. Guests count once they sign in, and makers don’t count on their own levels. [src/plays.js](src/plays.js) keeps tries and wins in the browser, [src/send-plays.js](src/send-plays.js) sends them in one short note when someone leaves a level, and [convex/tallies.js](convex/tallies.js) adds them up.

Choose **Report** in the **⋯** menu of a published level to tell the site’s owner what’s wrong with it. That needs an account.

### Sharing a draft

In the [editor](http://127.0.0.1:4173/editor), choose **Share**, then **Share with players**. Find someone by player name, choose a role and select their name to share the draft. They can open it under **Shared with you** on [their page](http://127.0.0.1:4173/me) or choose **Leave**. Sharing works before the level is beaten or published.

| Role | What they can do |
| --- | --- |
| Player | Play the draft and make a private copy. |
| Editor | Also edit the original. |
| Owner | Also manage access and credits, publish, unpublish, restore an earlier version, move the level to Trash and restore it. |

Choosing **Owner** gives the player full control immediately and lists published levels on their profile. Any owner can remove another owner. To transfer ownership, make the other player an owner, then change your own role or choose **Leave level**. The last owner can’t leave. One owner’s account holds the level and its storage costs. If they leave, another owner takes over.

Under **Share with players → Credits**, look up anyone by public name. Credits are independent of access. The level appears under **Credited on** in each credited player’s profile while it’s published. Owners are listed separately.

When two or more players edit a shared draft, **Editing with** below the canvas shows who else is active. Changes to tiles are outlined in green for a moment. The editor waits for you to finish a stroke, a text change or a play test before applying incoming edits. Undo and Redo act on your changes.

The editor combines changes to different cells, layers, connections and settings. When two players who edit together change the same tile or field, the last save accepted by the server wins there. If the editor can’t combine the drafts safely, for example when someone removes a layer while you edit it, it keeps your work as a private copy in **Your levels**.

While editing together, the editor batches completed changes for five seconds. Each save sends the packed draft. At 90% of the account’s daily change or upload allowance, the interval increases to one minute. Solo editing keeps the usual one-minute interval. **Save** sends changes immediately.

Editing a shared level sends a small activity signal on the first change and at most once every 45 seconds while drawing. Opening another level, starting a play test or hiding the tab ends that session. Signals expire after 90 seconds. Idle tabs send no periodic saves or activity signals.

Use **Duplicate** for a private backup. **Delete level** takes a saved level offline for everyone. **Trash** on [your page](http://127.0.0.1:4173/me) lets any owner restore the draft, sharing and credits for 30 days. Trash still counts toward storage and level limits. Republishing restores the same public link.

### Lists of levels

Choose **Add to list** in the **⋯** menu of any published level, in the gallery, on a player’s page or while playing it, to put it in one of your lists or start a new one. **Lists** on [your page](http://127.0.0.1:4173/me?view=lists) shows them and starts a blank one. Each level keeps its owners and credits. Making a list needs an account.

A list is private until you choose **Publish** on its page. That needs at least one level and a player name. Then everyone can see and play it at `/lists` and on your profile, and later changes show right away. **Unpublish** makes it private again.

**Play** on a list’s page starts with its first level, and you can also pick any level in it. After a win, choose **Next level** or press **Enter**. After the last one, **To the list** goes back. To leave a level for the list at any time, press **Esc**, or **Start** on a controller, and choose **Leave level**. The game remembers which levels you finished in each list, marks them **Beaten**, and **Carry on** opens the one after your last win.

**Edit** on your own list renames it, changes its note, chooses its levels and deletes it. Type part of a title under **Add levels** to find published levels. To change the order, drag a level by its **⠿** handle, or by its picture with a mouse, or use **Earlier** and **Later**. Changes to the levels save right away, and the name and note save when you choose **Done**.

A level that is unpublished leaves the list and comes back to its place once it is published again. The list’s maker sees how many are missing. A level in Trash can return to the list when restored and republished.

An account can have up to 50 lists of up to 100 levels each. [convex/lists.js](convex/lists.js) decides who can see and change what.

### Progress

Which levels you beat, and where you are in the main game and in each list, are kept in the browser right away. If you’re signed in, they also go to your account after each win, when a page opens, and when you come back to it or online. Another device that’s signed in then carries on from there. Progress is only ever added together, so nothing you beat is lost, whichever device is behind. What you beat before signing in goes to the first account that signs in. Someone else who signs in on the same device has their own progress. While a signed-in player’s progress isn’t getting through, whatever the reason, the map and the homepage say so, and that it’s safe on the device.

[src/progress.js](src/progress.js) keeps it in the browser, [src/sync-progress.js](src/sync-progress.js) sends it and [convex/progress.js](convex/progress.js) stores it. It doesn’t count towards an account’s 20 MB. Sound, frame rate and other settings stay on each device.

### Look inside a published level

Choose **Look inside** in the **⋯** menu of a published level to see how it was made. You can select things, look through its layers and triggers and play test it, but not change it. **Make a copy to edit** makes your own private copy and opens it in the editor, in your account if you're signed in and in the browser otherwise. Beat the copy yourself before you publish it. Until you make one, nothing is saved, and beating it in **Play test** doesn't count for any of your levels. Levels you own or can edit open as editable drafts.

### Run the site

[stay-put-games](https://github.com/michaeldrotar/stay-put-games#publishing) publishes `main` to [bookofnope.stayputgames.com](https://bookofnope.stayputgames.com) every night.

[Admin](http://127.0.0.1:4173/admin) is for the site’s owner, who also finds it in their account menu. To anyone else, and to the owner while signed out, the live page looks like an address with nothing there. It puts the levels of [the main game](#change-the-main-game) in order. It shows how much everyone has saved, whether or not they have a name or anything published, and who is near a limit. **Reported levels** shows what players reported and who did, until you choose **It’s fine** or **Unpublish**. Find a player there to block them, unpublish their levels and lists, or delete a replay. It gives the number and size of someone’s private levels, never their titles or drawings.

- A blocked player can’t save, publish or upload. They can still play, and open, unpublish or delete what they have.
- **Pause all saving** stops saves for everyone. Work stays on each player’s device and is sent once saving resumes.
- The server knows the owner by the `admin` role of their Clerk account, which works on [every Stay Put Games site](https://github.com/michaeldrotar/stay-put-games#roles).

An account holds up to 200 levels, 50 lists, 200 replays and 20 MB in all. Runs on leaderboards count towards the 20 MB, and a full account gets its times there without a run to watch. It can make 120 changes a minute and 2,000 a day, check 10 replays a minute and 100 a day, and send 20 MB a day. [convex/usage.js](convex/usage.js) sets these limits and counts what each account holds. Anything that adds, replaces or removes something a player owns has to call `track` there. [convex/admin.js](convex/admin.js) answers the page.

For account deletion, subscribe to [Clerk’s signed webhooks](https://clerk.com/docs/guides/development/webhooks/syncing) for `user.deleted` at the deployment’s Convex HTTP actions URL with the path `/clerk-events`. Set `CLERK_WEBHOOK_SIGNING_SECRET` in that deployment. When an account is deleted, its private levels, earlier versions, lists, replays, times, leaderboard runs, reports and progress go with it. Remaining owners keep control of shared levels, editors and players keep levels that were shared with them, and public levels stay playable without their maker’s unpublished changes. Levels with no owners appear under **Abandoned levels** in [Admin](http://127.0.0.1:4173/admin), where private ones are identified only by level ID.

### Say what’s new

[src/updates.js](src/updates.js) holds the updates, newest first. Each day that something is published has one, with everything from that day in it, and a published one doesn’t change. Its `date` is the day it goes out, in UTC, and its address starts with it. The game plays the pictures itself, from the scenes in [src/moments.js](src/moments.js).

### Look closer at a level

Admins have a magnifier above any level that is played or replayed. It shows the triggers and the hit shapes, and tries the level in other themes. `?show=triggers,shapes` turns them on from a link. Every open tab shows the same.

### Recover one level from a backup

Download a [Convex backup ZIP](https://docs.convex.dev/database/backup-restore). With Node and `unzip` installed, run [the recovery script](scripts/recover-map.js) from the project root. Use the level ID or the public level link, and choose `draft` or `published`.

```sh
node scripts/recover-map.js backup.zip '<level ID or link>' recovered.moe draft
```

Choose **Open a link or file** on [Replays](http://127.0.0.1:4173/replays), or under **Level** in the [editor](http://127.0.0.1:4173/editor), to import the recovered content as a private copy. The command reads only the local archive and refuses to overwrite an existing file. It leaves accounts, permissions, public links and leaderboard times untouched.

### Run accounts locally

[Clerk](https://clerk.com) handles sign-in, and [Convex](https://convex.dev) stores levels, lists and replays and decides who can see them, in [convex/maps.js](convex/maps.js), [convex/lists.js](convex/lists.js) and [convex/replays.js](convex/replays.js). Without the database's address in `.env.local`, the sign-in button and the gallery stay hidden.

1. Run `npx convex dev` and keep it running. It adds the database's address to `.env.local`.
2. Run `npx convex env set CLERK_JWT_ISSUER_DOMAIN https://usable-bengal-4902.clerk.accounts.dev` so the database accepts sign-ins from Clerk's development copy.

The studio's [session.js](https://www.stayputgames.com/account/session.js) loads Clerk, and uses its development copy on `localhost` and `127.0.0.1`. Running the site and the account tests needs no secret key. To sign in as a test player, use any address like `name+clerk_test@example.com` with the code `424242`.

Clerk's session token needs the claim `"aud": "convex"`. In Clerk's development copy, **Challenge suspicious sign-ups** stays off under [Protections](https://dashboard.clerk.com/~/protect/protections), because it blocks the account tests.

### Deploy the database

The live database is [`grateful-bandicoot-559`](https://dashboard.convex.dev/t/michaeldrotar/margin-of-error/grateful-bandicoot-559). Run `CONVEX_DEPLOYMENT=prod:grateful-bandicoot-559 npx convex deploy` before merging a change to [convex](convex), so that the site never expects something the database doesn't have. To take down a level without `/admin`, run `npx convex run --deployment grateful-bandicoot-559 maps:takeDown '{"page":"<key>"}'`. To take down a list, run `npx convex run --deployment grateful-bandicoot-559 lists:takeDown '{"address":"<key>"}'`.

`npx convex run --deployment grateful-bandicoot-559 maps:addKeys` gives a key to every player and published level that has none. Run it after the deploy that adds keys, before merging. It changes nothing else, and running it again is harmless. `admin:countEveryone` counts what every account holds from scratch in the same way.

## Bring players from the old addresses

Browsers keep pages, progress, settings and replays per address, and the game has moved twice: from playmarginoferror.com to marginoferror.stayputgames.com, and then to bookofnope.stayputgames.com. The names of what it saves still start with `margin-of-error:`.

- [vercel.json](vercel.json) opens [moved.html](moved.html) for every link to an old address. It sends the player to the same page here, with everything their browser had there. Links go one address at a time, because an older address holds an older copy.
- The first time a browser opens the game here, [src/older-saves.js](src/older-saves.js) opens marginoferror.stayputgames.com in a hidden frame, which hands over whatever is there. It does that on every page except the homepage, `/privacy` and `/admin`. The page waits up to two and a half seconds. What comes later is kept, and is there on the next page. If the old address can’t be reached, it’s asked again. Safari hides the replays of another address from a frame. If there could be any, the page goes to the old address and straight back once, right after it has answered, and that puts the replays where the frame can read them.
- Things are brought once, and join what is already here. If a browser won't go on by itself, the page offers one button that copies everything, to paste at `/moved` at the next address.
- Nothing is deleted at an old address. [src/moved-page.js](src/moved-page.js) carries everything across, and [src/moved.js](src/moved.js) says what is taken along.

## Play without internet

After one visit, the browser keeps [a copy of the game](https://github.com/michaeldrotar/stubworks#play-without-internet) that opens when the site can’t be reached. `OFFLINE` in [vite.config.js](vite.config.js) lists the addresses it has. It holds the game’s own files, with the levels that come with the site. Other people’s levels aren’t in it, and neither are the homepage, `/admin` and the page for the old addresses. Without a connection, `/` opens the map.

A copy is only made on the site and on addresses that end in `.localhost`. To try it, run `npm run build` and `npx vite preview --port 4190`, open [book.localhost:4190/play](http://book.localhost:4190/play), then stop the server and reload.

## Count how the game gets played

[PostHog](https://posthog.com) counts visits, tries at each level, how people sort levels and whether they play one from there, editor use, how smoothly the game runs, sign-ins, sharing and errors. A production build needs PostHog's public project key in `VITE_POSTHOG_KEY`, and nothing is counted without it. The project needs **Cookieless tracking** turned on in its Web analytics settings, or PostHog throws the events away. [vercel.json](vercel.json) passes `/ingest` on the site to PostHog.

- [src/counting-rules.js](src/counting-rules.js) decides who is counted and what an event may hold. Only `bookofnope.stayputgames.com` counts, so local copies, tests and previews send nothing. A browser that sends Do Not Track or Global Privacy Control, or whose player turned counting off when `/privacy` had a button for it, isn't counted. A property that isn't on the list there is dropped, and addresses lose their names, IDs, queries and everything after the `#`.
- [src/analytics.js](src/analytics.js) sends the events. The rest of the game calls it with one line each.
- `level_beaten`, `level_left` and `editor_left` hold the average frame rate, `fps`, and the share of seconds under 30 frames, `slow_share`. [src/smoothness.js](src/smoothness.js) counts the screen's frames for one second in every ten while someone plays, so a page that rests isn't slow.
- Never send email addresses, player names, level contents or replays. When you add something new, update [privacy.html](privacy.html) too.

To watch the events without sending them, run `VITE_SHOW_EVENTS=1 npm run dev`. They're listed at the bottom right of every page.

## Play the main game

Travel the page with the left and right arrow keys or **A** and **D** and press **Enter** or **Space** to go through a door. **Home** and **End** go to the first and last open doors. With a controller, use the d-pad or stick and the button that chooses (**A** on Xbox and Nintendo, **Cross** on PlayStation), and the shoulder buttons for the first and last doors. On a touch screen, tap a door to run there and go in, and drag to look around. With reduced motion turned on, the blob moves between doors without the run.

Finishing a level opens the way to the next one. Gold stars mark finished levels, and a sunburst marks where to carry on. After the ending, choose **Carry on** or press **Enter**. To leave a level at any time, press **Esc**, or **Start** on a controller, and choose **Leave level**. The top button on a controller retries it (**Y** on Xbox, **X** on Nintendo, **Triangle** on PlayStation). The browser remembers which levels are finished.

### Change the main game

The site’s owner changes the main game in [Admin](http://127.0.0.1:4173/admin). Its levels are the owner’s own published levels.

- Edit one like any other level and publish it to change the game.
- Drag a level or use its arrows to move it, and **Take out** removes it from the game while it stays published.
- **Add to the game** puts another of the owner’s published levels at the end. The game holds up to 50.
- A level in the game can’t be unpublished or deleted until it is taken out, and isn’t in the gallery.

A level keeps its `/play/<id>` address, everyone’s progress and its leaderboard when its title or place changes. [convex/game.js](convex/game.js) holds the changes, and [src/main-game.js](src/main-game.js) loads the levels.

### The levels that come with the site

These are the main game whenever the database can’t be reached, or while the owner has no levels in it.

- Each file in [src/levels](src/levels) is an ordinary level that **Open a link or file** in the editor opens as it is. The file name is the level's ID, which its address and saved progress use. [src/starters.js](src/starters.js) lists the files.
- Each file in [src/zones](src/zones) is one zone of the main game. `page` is the scenery, which is also an ordinary level, and `levels` gives the IDs in order from left to right with the cell each door stands in. The blob crosses the page by the game's own rules, with the spikes, springs and gaps that are on it. `jumps` lists where the blob jumps on the way right and on the way left, in cells from the left edge. `npm test` checks that it can get between all the doors. `ZONES` in [src/routes.js](src/routes.js) lists the zones in order. When the owner’s game has a different number of levels, [src/world.js](src/world.js) spreads their doors over the same scenery.
- [test/starter-runs.json](test/starter-runs.json) holds a winning run of key presses for each of these levels, and `npm test` plays each one through the engine. To record one, finish the level, choose **Share replay**, then **Export replay**. `decodeReplay` in [src/replay-format.js](src/replay-format.js) turns the file into `runs`, and the last run's `inputs` are the key presses.

## Share a level

**Share** on any published level gives its link. In the editor, choose **Share**. Once the level is published, **Copy link** copies its short link, and anyone who opens it can play right away. Until then, **Share** shows the steps to [publish it](#accounts-and-publishing). **Save .moe file** saves any level as a file, published or not.

### What chat apps show

A link to a published level or to a replay that is kept online shows the level’s name, its maker and a picture in a chat. Chat apps don’t run scripts, so [vercel.json](vercel.json) sends only them, by the name they give, to [api/preview.js](api/preview.js), which puts those into the page. Players get the plain page from the CDN and never wait for it. To support another app, add its name to that rule.

[api/picture.js](api/picture.js) draws the picture with the game’s own drawing code: the page as a player first sees it, without triggers. The picture’s address changes when the level is published again. The names are kept for 5 minutes and a picture for an hour. A level that isn’t published, or a database that doesn’t answer within 3 seconds, leaves the site’s general preview. Chat apps keep their own copies for longer.

Nothing else on this site uses Vercel’s functions, so the `book-of-nope` rows under **Function Invocations** and **Active CPU** on [Vercel’s usage page](https://vercel.com/michael-drotars-projects/~/usage) are what previews use. `npx vercel billing usage --group-by project` lists the same for the last 30 days. To turn previews off, delete `api/`, `test/previews.test.js`, and `functions` and the first rewrite in `vercel.json`, then publish. Links then show the site’s general preview.

### Open a level or a replay

Choose **Open a link or file** under **Level** in the editor or on [Replays](http://127.0.0.1:4173/replays). Paste a link to a level or a replay, or choose a `.moe` or `.moe-replay` file. In the editor, a published level opens [to look inside](#look-inside-a-published-level), and elsewhere it opens to play. A level file is added as a new level of yours.

Levels and replays that were shared as codes still open. Choose **Have an old code?** there and paste a code that starts with `MOE:` or `MOE-REPLAY:`. Pasting a link or a code straight into the editor or the game also opens the dialog. [src/old-codes.js](src/old-codes.js) holds the support for these codes.

## Make a level

1. Choose **New level** on [your page](http://127.0.0.1:4173/me), or under **Level** in the editor. It starts with **Layer 1**. **Your levels** at the top left goes back to all of them. **Duplicate** and **Delete level** are under **Level** too, and in the **⋯** menu of each level on your page. A duplicate is a separate, unpublished level, and it counts as beaten if the original does. A guest can't undo a deletion, and an account keeps the level in **Trash** for 30 days.
2. Draw a floor, then place the **Ink blob** and **Door**. Use an additional layer for anything that should overlap terrain.
3. Draw a **Trigger**. Use the **Trigger tool (T)** and click a trigger, or double-click a trigger in **Layers** or on the canvas with **Select**. The active trigger is outlined in red, and selections are blue. A faded red outline previews new connections when you hover over an item or group. Drag it to set its destination. You can paint movable tiles in the shaded margin and drag their destinations onto the level.
4. Use the **Cue sheet** under the level to choose how things move, set offsets and speed, or add and remove targets. It lists every trigger from left to right with the items it moves. **Add connection** opens a list of items to add. Type to filter it by name, then click an item or press **Enter** to add the highlighted one, which is also highlighted in red on the level. The list stays open for adding more until you press **Esc** or click elsewhere. With the Trigger tool, pick an item and use the arrow keys to nudge its destination. Set **Repeatable** to run the trigger on reentry. Click another trigger to switch. Click empty space or press **Esc** to return to **Select (V)**. Use **Play test** to try the level.
   - **Slide** moves a thing flat along the page, so it pushes, carries and hurts on its way. **Lift** tears it loose, carries it over everything and puts it down, and it touches nothing until it lands. A block that lands on him pushes him aside if it catches less than a third of him.
   - **Speed** has common presets of **3**, **6**, **12** (the default), **25**, **50** and **100** cells per second. Type any whole number from 1 to 100 for a custom speed, or drag the end of a bar. The bars share one ruler, so their lengths compare how long each move takes.
   - **Preview** plays everything a trigger moves. Click anywhere or press a key to stop it and keep editing.
5. Return to editing or choose **Share** to publish the level or save it as a compressed `.moe` file.

The title is in the bar above the level. **Level** holds an optional **Note**, a hint or taunt written across the top under the title, the **Theme** it’s made in, and the **Music** that plays with it. **Listen** plays a song while you choose. A theme has two colors for blocks. **Color** switches between them, for the brush or for the selected blocks. [src/themes.js](src/themes.js) holds the themes.

### Select and organize

- Choose a brush or use **1–9** to draw. **0** selects the Buzzsaw and **C** selects Coin. The faded brush shows where the tile will go. **V** selects and **E** erases the top visible item in each cell per stroke. Use **Solo** to erase on one layer. **R** rotates spike and spring brushes or selected spike and spring tiles in quarter turns.
- Drag an item in Select to move it. Drag from empty space to draw a selection box. Use the arrow keys to move the selection one cell at a time. Hold **Shift** or **⌘/Ctrl** to add to the selection. **Alt/Option-click** cycles through items stacked in the same cell, and you can also pick them directly in **Layers**. Selected shapes show in blue above overlapping tiles in the current view.
- Each continuous stroke makes one group. Overlap matching tiles on the same layer to join their groups, or paint over a different type to replace that cell. A trigger stroke extends the first existing trigger it overlaps and keeps that trigger's settings, and any other triggers it overlaps join the same group. **G** groups selected items or ungroups a selected group into single cells. Each cell of an ungrouped trigger keeps that trigger's settings and movements. Groups can include different kinds of items on different layers. Anything that joins a group a trigger already moves will move with it. Select a group and press **Delete** to remove it.
- Press **⌘/Ctrl+A** to select every item on the active layer. In Select, clicking a layer row also selects its contents. Click an item row and **Shift-click** another on the same layer to add the rows between them. Shift-click across layers to add individual items, or **⌘/Ctrl-click** any row to add or remove it.
- Item rows show names like **Block 1** and **Block Group 1**, along with their cell counts. Each layer lists its newest items first. Press **F2** to rename a layer or item. Right-click a layer to rename, add, move or delete layers. Right-click an item row or an item on the paper to rename, group, rotate, copy, paste or delete it. Right-clicking an item in the selection keeps the whole selection. Drag layer rows or use the arrow buttons by the layer list to reorder them. While you drag, the list folds down to layer names so you can drop between layers or at either end.
- Once a level has more than eight things, **Find (F)** appears above it. Type part of a name, such as `trigger 2`, and press **Enter** or choose a match. What is highlighted in the list also stands out on the page. A trigger opens in the **Cue sheet**, ready to change, and anything else is selected in **Layers**.
- The same levels have arrows that fold a layer in **Layers** or a trigger in the **Cue sheet** down to its name, and the one beside **Cue sheet** folds or opens every trigger. Selecting something that is folded away opens its part until you select something else. What you fold stays in your browser. It isn't part of the level, and others who edit the level don't see it. [src/folds.js](src/folds.js) keeps it.
- To move items to another layer, drag their row in **Layers** onto that layer, or right-click and choose **Bring to front**, **Bring forward**, **Send backward** or **Send to back**. Press **⌘/Ctrl+]** or **⌘/Ctrl+[** to move one layer up or down, and add **Shift** to move to the top or bottom. Dragging a selected row moves the whole selection, and the list folds down to layer names while you drag. Trigger links and names stay with the moved items. A selection that spans layers keeps its spacing between them. If another item already fills a destination cell, nothing moves. An error names that layer, and whatever is in the way shows in red on the level until your next click or key press.
- To move part of a floor, select the floor and press **G** to ungroup it. Box-select the tiles that should move and press **G** again to group them. With the Trigger tool, select the trigger and drag that group to its destination. Arrows show the path and faded tiles show where it lands.
- Use **⌘/Ctrl+C** and **⌘/Ctrl+V** or **Copy** and **Paste** above the level. Copy a trigger and its target groups together to preserve their links in the pasted copy.

The **View** controls change how layers are drawn. **Stack** shows the usual order, **Light table** overlays tinted transparent sheets, and **Solo** isolates the selected layer. Each layer lists its contents and shows a thumbnail. Viewing modes do not change the level or its export.

Use A/D or left/right to move, Space/W/up to jump, R to retry, and M to mute. In a level you’re playing, in a play test and on the map, Escape opens **Settings**, which holds the game until Escape closes it. **Leave level** in that menu goes back to the map, the list or all levels, and **Leave play test** goes back to editing. After a win, Escape goes straight there. On a controller, **Start** does the same as Escape, the d-pad or stick moves through **Settings**, **A** chooses and **B** closes it, or **Cross** and **Circle** on PlayStation. Nintendo has **A** on the right and **B** at the bottom, the other way round from Xbox. In a level, the button in the same place does the same on every controller. Touch and gamepad movement and jumping are also supported. Phones and tablets show a round moving pad at the bottom left and a round **Jump** button at the bottom right, and so does any other touch screen once you touch it. Put a thumb down anywhere on the left half of the level and the pad centers under it, then slide left or right to move. Both controls are see-through, so the level shows wherever they cover it, and they darken while in use. Pressing a movement key or a controller button hides them. On a phone, tablet or narrow window the play screen fits the display upright or sideways. Held sideways, a phone puts the header and the bar under it in one row.

The ink blob leaves ink on whatever it bumps into, more the harder it hits, and finds something to do when it’s left alone. With reduced motion turned on, everything holds a still pose. After a death the page plays on for 1.4 seconds while the ink settles, or until you press a control, and the next attempt starts on clean paper. [src/splatter.js](src/splatter.js) works out where the ink goes and [src/paper-ink.js](src/paper-ink.js) draws it. Finishing the page stamps it and replays the attempts as translucent ghosts with moving traps and handwritten reactions. All ghosts appear at the start. The winning ghost moves first and finishes last, with the other ghosts starting up to 10 milliseconds apart. The replay skips still moments within each run. Multiple attempts are stapled together. Select **Replay** to watch the ending, **Try again** to restart the level, or **Skip** during the replay to see the finished page.

### Frame rate

The game draws about 60 frames a second, which saves battery on faster screens. **Settings**, at the end of the header on the map and in the levels, has **Full frame rate**, which draws every frame the screen offers. **Limit frame rate in background**, also there and off by default, draws about 30 frames a second while you use another window, even with **Full frame rate** on. The browser remembers both. The game plays at the same speed either way.

### Sound

Each level picks one of three songs, which plays quietly behind the game and keeps going between attempts. A level that doesn't pick one plays Tiptoe. Shared levels and replays keep their song.

Paper makes a sound when it slides, stops, is torn loose, is put down or pops out from behind other paper. So does he when he jumps, lands, hits a wall, bounces on a spring, takes a coin, goes through the door or dies, and so does a fresh page. Triggers are silent, and nothing hidden makes a sound before it’s set off. Blocks that move together make one sound. When separate things move at once, each waits a random moment of up to a quarter of a second, so you can tell them apart. Dying again and again gets a little quieter. The speaker button above the level opens the volume of the music and of the sound effects, each with a mute button. **M** mutes everything, and pressing it again brings back what was on. The game is silent while you use another window or tab, unless you turn on **Play sound in background** under the volumes. The game waits while the volumes are open. The browser remembers all of it. The game and its sound pause while a dialog or the menu is open. Browsers stay silent until the first key press, click or tap. The editor is silent until you choose **Play test**.

While the attempts replay together, you hear all of the winning one. The others are quieter, and you only hear what they did differently, once. The homepage demo is silent.

[src/soundtrack.js](src/soundtrack.js) has the music and [src/effects.js](src/effects.js) the sounds, all made in code. [src/ear.js](src/ear.js) tells what can be heard in a game, [src/replay-sounds.js](src/replay-sounds.js) picks what a replay plays, and [src/sound.js](src/sound.js) plays it.

### Keep and share replays

[Replays](http://127.0.0.1:4173/replays) opens with **Everyone’s**. **Yours** keeps the last 50 finishes in this browser, including play tests. Each replay includes all attempts through the win. Watching a replay adds nothing to the history. Star a finish on the ending screen or in **Yours** to keep it in **Starred** after the next 50. If you’re signed in, your account keeps your starred replays too, for only you to see, and **Starred** shows them on every device. [src/starred.js](src/starred.js) sends them, and they count towards the 200 replays an account can keep online. A replay stays only in the browser if it’s over 128 KB or was recorded with an older `PHYSICS`, and **Starred** says so. Clearing site data removes the replays that aren’t in an account.

To share a starred replay, choose **Share** and sign in. Choose a public player name if you don’t have one. Enter another player’s name and choose **Send** to put the replay in their **Sent to you**, or **Publish** to let anyone find it in [Everyone’s](http://127.0.0.1:4173/replays?view=public). A player can choose a name under **Sent to you** to receive replays. Search by level title and filter by attempts or exact player name. **Sent** lets you stop sharing with one player or take down a public listing. Other shares and copies people have saved stay available.

For a link or file, choose **Share replay** on the ending screen. On starred replays, choose **Link or file**. Choose **Copy link** for a link that plays the replay as soon as it opens, or export a `.moe-replay` file. The replay includes the level, each attempt, and moving traps. **Play this level** lets the recipient try the level themselves. They can also [open the link or the file](#open-a-level-or-a-replay) in the editor or on Replays. **Close replay** goes back.

When you're signed in, **Copy link** keeps the replay online and gives it a short `/replays/<id>` link that anyone can open. First the server replays the key presses and confirms that they win, in [convex/replayUploads.js](convex/replayUploads.js). A run on a published level counts for that level if it was played on the version that is published now. An account can keep up to 200 replays online, of up to 128 KB each. To take one down, run `npx convex run --deployment grateful-bandicoot-559 replays:takeDown '{"replay":"<id>"}'`.

For guests, the link holds the whole replay after the `#`, so nothing is uploaded. Many long attempts or a large level make a longer link. The dialog warns when some chat apps may cut it off.

A shared replay stores the level and the keys pressed in each attempt, and the game plays them again when it opens. Raise `PHYSICS` in [src/engine.js](src/engine.js) with any change that makes the same key presses play out differently. Replaying inputs from another physics version shows an error. [Local replays](src/replay-history.js) also store the recorded poses so they can play without rerunning those inputs.

### Movement reference

Each level carries the number of the rules it was made with, and [src/engine.js](src/engine.js) keeps them all, so a level plays the same for good. One with older rules says so, and its owner can update it from the badge in the editor. An updated level has to be beaten again and starts a new leaderboard. These are the current rules.

A regular jump has a fixed arc. On flat ground it rises **1.19 cells** and travels **3.04 cells** at full run speed. The engine offers about **0.11 s** of coyote time and jump buffering. One-way platforms catch the player on descent and allow passage from below. Springs have solid bodies and bounce the player from the face they point toward. An upright spring launches the player **3.8 cells** above that face.

A **Small Spike** is half the height and width of a standard spike. A **Spike Line** packs three short teeth into one cell. A spike's flat base is solid. Point it downward to make the base walkable. The point and sloped sides are deadly. A **Buzzsaw** occupies one cell and is lethal around the entire blade.

The player's collision box is **0.72 × 0.76 cells** for blocks, coins and the door. Saws, spikes and triggers feel a circle **0.36 cells** in radius that stands at the bottom of it. Saws are drawn and felt at **90%** of a cell and standard spikes at **85%**. Touch a coin to collect it. Collecting every coin unlocks the door, and each retry restores the coins. An unlocked door completes the page once it stops moving and at least 90% of the player's collision box is inside its cell. Triggers fire as soon as the circle touches a marked cell.

## Level format and architecture

[Foundation milestone and retained ideas](docs/foundation.html). Level files use the versioned `MOE1` envelope with gzip-compressed tile runs and shared movement offsets. The portable level schema and envelope are implemented in [src/format.js](src/format.js). The authored model, simulation, and renderer are separate modules.

## Tests

```sh
npm test
npm run build
```

For browser-based authoring and gameplay tests, install the Chromium test browser and run Playwright. On macOS/Linux, use a project-local browser cache:

```sh
PLAYWRIGHT_BROWSERS_PATH=.pw-browsers npx playwright install chromium
PLAYWRIGHT_BROWSERS_PATH=.pw-browsers npm run test:e2e
```

The browser tests reuse the local development server on port 4173 when it is already running.

## Demo video

To record the demo video in `public/media` again, run `npm i --no-save playwright ffmpeg-static` and then `npm run media`. [scripts/media.js](scripts/media.js) says what happens in it.

## Copyright

© 2026 Michael Drotar. All rights reserved. You're welcome to read the code, but not to copy or reuse it. Third-party parts keep their own licenses, listed in [THIRD_PARTY_NOTICES.txt](public/THIRD_PARTY_NOTICES.txt).
