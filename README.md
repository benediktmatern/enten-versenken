# Enten versenken

An arcade shooter in the spirit of Moorhuhn: 90 seconds, a toy blaster with eight foam darts, a sea full of rubber ducks and a sky with gulls. Darts stick to what they hit. A duck that is hit takes on water and sinks. The sky follows the game: a clear day off Singapore, and a thunderstorm at night when the boss comes. Each time it turns out slightly different.

```sh
pnpm install
pnpm dev
```

Left click shoots, right click or space reloads, Esc pauses. On a touch screen, tap to shoot and tap the magazine to reload. The best score lives in the browser's `localStorage`.

Hits in a row, without a miss, climb a ladder:

| Hits | Reward | Points |
| --- | --- | --- |
| 3 | Akimbo: a second blaster with its own drum, still one dart per shot | ×2 |
| 5 | Burst: three darts per shot, which cost one | ×3 |
| 7 | Hyperfocus: slow motion, four times the targets, a picture that falls apart into its colours | ×5 |
| 15 more within one hyperfocus | The boss: 150 health, hits to the head count twice. It hurls ducks at the player, who can take two of them (each knocks out all darts, the third ends the fight), dives and comes up elsewhere, and gets angrier at 50 % and 20 % health. The clock stands still until it is sunk (+1000 points), has won or has reached the player. Either way hyperfocus and the series end with it. Sinking it also means ten seconds of drunken sight | |

A miss takes everything away, except during the boss fight. When hyperfocus runs out, the burst remains.

Not every target is a plain duck:

| Target | What it does |
| --- | --- |
| Gold | 100 points, more than twice as fast |
| Steel | Takes three darts: helmet, hull, duck (40 points). The first two keep the series but do not add to it |
| Red and white | A rescue duck. Hitting it costs 50 points and the series. It never jumps out of the water, stays grey in hyperfocus and never counts as hit by a near miss |
| Crate | Comes when darts run low. Hitting it fills the blasters at once |

- `lib/game.ts`: the rules (time, magazine, points, ladder, boss, how many targets set out and how fast). All numbers for balancing are at the top
- `lib/ocean/float.ts`: the physics (buoyancy on the visible waves, drag, wind, collisions, flooding through the hole)
- `lib/ocean/range.ts`: gulls, darts and the throws of the boss in flight, and what a shot hits
- `lib/ocean/toys.ts`: the shapes of blaster, dart, gull and crate. `mesh.ts` turns shapes into meshes and works out their ambient occlusion
- `lib/ocean/duck.ts`: the shape of the duck, as a mesh to draw and as cells that float
- `lib/ocean`: the rest of the WebGL sea. `light.ts` turns the sky into light and camera heading, `shaders.ts` holds atmosphere, clouds, water, ducks, depth of field, colour grading and the hyperfocus look, `engine.ts` draws a frame. `moon.webp` holds brightness and relief from the public maps in NASA’s [CGI Moon Kit](https://science.nasa.gov/svs/cgi-moon-kit)
- `lib/sky`: `modes.ts` holds the sky of each mode, how much it varies and the way from one to the other. `astro.ts` calculates where the sun and moon stand
- `lib/music.ts`: the soundtrack. A sequencer composes it live from one `Part` per phase (menu, three steps of the series, hyperfocus, boss, its sinking, drunken sight, result)
- `lib/sound.ts`: every other sound, made with Web Audio
- `components/Game.tsx`: input, pause and result
- `components/Welcome.tsx`: the opening and start screen
- `components/Hud.tsx`: everything on screen during a round (score, clock, boss, ammunition, series)
- The typeface is [Martian Mono](https://github.com/evilmartians/mono), licence in `app/fonts/MartianMono-OFL.txt`
- `components/Sea.tsx`: the frame loop
- `lib/tear.ts` and `components/Glitch.tsx`: lettering that has to be decoded and tears into see-through strips, by SVG filters on the live page. The broken picture behind it is `GLITCH_FRAG` in `lib/ocean/shaders.ts`: it keeps the last frame and drags lost blocks of it along. Targets stay in place, so aiming still works. With reduced motion nothing breaks
