# Status

## Finished

- **Rough cut:** every scene is in, joined without cuts, and the last frame runs into the first.
- **Spine:** clock, score format, seeking, debug panel, indexed color pipeline, headless capture tools.
- **Scenes 1-4 (bars 0-88):** descent, infection, two worlds, the twist and the pillar rooms.
- **Escape (152-175)** with palette inversions on the drums, and the **exit (176-191)**: planet, credits, retreat to a dot.
- **Soundtrack:** all 192 bars, mixed. The audio tests pass, but no one has listened to it critically yet.
- **Acceptance tests:** `npm test` runs the brief's table, minus flash safety, which jet dropped.

- **Rebuilt on Dec 22 from jet's notes:** our ship and cockpit, the map scene (the mine folds into our own ship), the boss
  (a warship with lasers, missiles and plasma), and the sound for all of them.
- **Start screen:** the opening shot with the power off, with the zipped size painted on the wall.

## Live

- https://bit-depth.vercel.app, deployed by hand from a build of `main` on Dec 22. Pushing to GitHub does not update it.

## Browsers

- **Chrome:** the full test suite.
- **Firefox 162:** every scene visited, no errors, 120 fps on an M5 Max.
- **WebKit** (a test build of Safari's engine): played through once at 3456x1944, no errors, memory flat at about 1.6 GB.
- If the browser's graphics process dies or stalls, the picture restarts within a second or two and rejoins the song. In Safari
  it has to move into a new frame (`moveHouse` in `src/main.ts`), because the old page never gets another adapter.

## Known faults

- The first visit takes about 6 seconds to show the real picture on an M5 Max, because the browser compiles every shader
  first. Until then only the sign is on screen. Later visits take about half a second. Building the opening shot's shaders
  first would fix it.
- Performance has only been measured on an Apple M5 Max. The RTX 3060 target is unmeasured.
- Only the boss scene reads the `quality` option.

## Waiting for jet

- Verdict on the escape, the music and the rough cut.
- Bar 176 stays as it is for now. Idea on hold: the stolen color erupts from the crater and floods the planet.

## Next

1. Remove the last unused calm-mode fields.
2. Quality tiers with a startup benchmark.
3. Polish, four bars at a time.
4. README, soundtrack WAV, one still per scene.
