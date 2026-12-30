# Genji Ball for the web: notes for coding agents

A new game from 2026-12-30: TypeScript, Vite, Three.js and `@genji-ball-team/ui` for colours, font and buttons.
Live at game.genjiball.us. `npm run deploy` checks, builds and uploads it (`wrangler.toml`): ask before deploying, and only to the
Genji Ball Cloudflare account pinned there. Push and open PRs only when asked.

## Where things are

- `src/sim/` is the game itself: v1.3.3 at 62.5 ticks a second. No Three.js, no DOM. What it plays by is in `sim/rules.ts`.
- `src/view/` draws it, `src/ui/` is the menu and HUD, `src/main.ts` ties the screens together.
- `test/` replays recordings from Overwatch (`test/recordings/`) and compares the ball and the movement tick by tick.
  Keep those tests passing: they are why it plays like the real thing. Bounces off the island aren't in the recordings.

## Things to know

- **Three waters**, as in v1.3.3 on Workshop Island. Players float on an unseen surface just under the island's edge
  (`Water` in `sim/body.ts`). The ball skims on an unseen surface at -15 (the "Moderate" water of `waterOf` in `sim/rules.ts`). Only the sea at the bottom, about
  -26, is drawn (`SEA` in `view/world.ts`), with the island as a tall block standing in it.
- **The bubble** in the middle has v1.3.3's size (3.5) and pushes players out half a metre before they touch it. Hiding it
  in the settings also takes its push away (the user's call; v1.3.3 has no such switch). `view/arena.ts` draws it, the bounce pads and the edge of a smaller arena.
- **The rules** (`sim/rules.ts`): v1.3.3's settings, ranges and presets in one table, which `ui/rules.ts` makes the Rules panel
  from. The recordings only cover the defaults, so those must keep playing exactly the same. The other motions, physics,
  mobilities, waters, pads and abilities follow v1.3.3's code but were never compared with Overwatch. Left out: tournaments,
  breaks, duels, the sandbox, and "critical slash", which does nothing in v1.3.3.
- **On purpose not like v1.3.3**: a ball that circles its target for too long goes straight at it (`ASTRAY` in `sim/game.ts`), or
  rounds could stall for minutes; and a preset sets every rule, where v1.3.3 keeps some of the host's own.
- **Settings**: `ui/menu.ts` holds every choice, with its default, and remembers it. A new slider or switch needs its input in
  `index.html`, a line there and its effect in the callback in `main.ts`. Keys are in `src/keys.ts`; nothing else names one.
- **Replays** (`src/replay/`): `tape.ts` writes down every tick of the last 15 seconds (numbers, not a video, so it costs next to
  nothing while you play) and gives it back as a `Film`, which `view/show.ts` draws like a game: it only knows `Played`. Something
  new that `Show` reads from a game has to go on the tape too. `video.ts` films the canvas while the replay plays.
- **Links** (`ui/link.ts`): the bots, starting speed and every changed rule after the `#`. Renaming a rule breaks old links.
  A dev address on http has no clipboard API: `copy` has the old way as well.
- **The HUD** (`ui/layout.ts`, `ui/editor.ts`): style.css has the usual places, a moved part gets inline styles instead. Fingers have
  their own layouts, upright and sideways. A new part needs its line in `PARTS`. The crosshair is in `ui/crosshair.ts`.
- **The bots** follow the rules of v1.3.3's own bot. Never show a name for them, only "bots". With several, rounds get
  long: they rarely miss before the ball is at its top speed.
- **The look**: near-black, green only where it counts, the logo's cut as the motif. You are green, bots are grey, orange
  means the ball is after someone.
- **The fighter** is one skinned mesh, `public/fighter.glb`, made by `tools/fighter-model.py` in headless Blender
  (`blender -b --factory-startup -P tools/fighter-model.py`). `view/poses.ts` has the poses, `view/fighter.ts` moves it.
- **Judging distance** matters more than anything pretty: the ball shrinks with distance, marks the floor right below it, and
  far things fade into the haze. Only the player the ball is after sees the ring round it, as in v1.3.3.
- **Speed.** `view/quality.ts` picks how much is drawn on "Auto". During a round it may only move the resolution, in small
  steps. Changing a level must never need new shaders, so everything that can appear is drawn once at the start
  (`Stage.warm`): a new effect or material has to be in the scene by then, or be passed to it.
- **Any frame rate** from 30 to 240 and up must look the same: ease with `1 - Math.exp(-rate * dt)`, never a fixed share per frame.
- Measure with `tools/perf.mjs`, on a copy of the folder with its own Vite: the dev server reloads whenever someone saves.
- **Security headers** are in `public/_headers`. The dev server doesn't send them: after loading something new (a font, another
  site, a blob), try the build with `npx wrangler dev`.
- **Copy** is plain and short.
- Check pictures with `npm run shots`, headless only.
