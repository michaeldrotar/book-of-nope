# Book of Nope

- `/` is the homepage, which markets the game. The game is at `/play`.
- Players see these words: a **level** is one thing to play or build, the **map** is `/play`, a **list** is levels in an order, and a **page** is the paper in the game. In the code and the database, a player's level is a `map`.
- Merging to `main` doesn't publish. Sites are published overnight.
- Anything players would notice goes into the newest entry of [src/updates.js](src/updates.js). Its `date` is part of its address and must be the day it's published, in UTC. Sites go out at about 5 am Eastern, so check the date right before merging, and add a new entry instead of changing one that is already published.
- Before working on the homepage, visit counts, accounts, online play or publishing, read the [guide to making a Stay Put Games game](https://github.com/michaeldrotar/stay-put-games/blob/main/GAMES.md).
