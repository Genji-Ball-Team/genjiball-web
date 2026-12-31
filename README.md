# Genji Ball for the web

[Genji Ball](https://github.com/Genji-Ball-Team/GenjiBall-CE) v1.3.3 in the browser, against bots or with friends: **[game.genjiball.us](https://game.genjiball.us)**

You pick how many bots, the ball's starting speed and v1.3.3's rules, and can send all of it to someone as a link. Up to 12
people can play in a room, logged in with Discord: one opens it, the others join by its link. The last 15 seconds of a game against bots can be
watched again and saved as a video. View, keys, HUD, crosshair, graphics and sound are in the settings.

```
npm ci
npm run dev        # http://localhost:4143
npm run rooms      # the room server, for playing with friends on the dev server
npm run check      # types, tests, build
npm run shots      # pictures of every screen in shots/, needs the dev server
npm run deploy     # checks, then uploads to game.genjiball.us
```

To open the dev server by another name than localhost, put that name in `DEV_HOSTS`.

Built with TypeScript, Vite, Three.js and [@genji-ball-team/ui](https://github.com/Genji-Ball-Team/genjiball-ui). `test/` replays
recordings from Overwatch to check that the ball and the movement are the same. Where everything is: [AGENTS.md](AGENTS.md).

## Not Blizzard's

Not affiliated with or endorsed by Blizzard Entertainment. The fighters are our own and not the character Genji.
