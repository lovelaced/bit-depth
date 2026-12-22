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

## Known faults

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
