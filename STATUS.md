# Status

## Finished

- **Rough cut:** every scene is in, joined without cuts, and the last frame runs into the first.
- **Spine:** clock, score format, seeking, debug panel, indexed color pipeline, headless capture tools.
- **Scenes 1-4 (bars 0-88):** descent, infection, two worlds, the twist and the pillar rooms.
- **Escape (152-175)** with palette inversions on the drums, and the **exit (176-191)**: planet, credits, retreat to a dot.
- **Soundtrack:** all 192 bars, mixed. The audio tests pass, but no one has listened to it critically yet.
- **Acceptance tests:** `npm test` runs the brief's table, minus flash safety, which jet dropped.

## Being rebuilt (jet's notes, Dec 22)

- **Our ship and cockpit:** sleek and low, close to the original Descent ship or better.
- **Map scene (88-96):** the mine folds into our own ship, and we fall through ship after ship. Replaces the face.
- **Boss (96-152):** a warship with lasers, missiles and plasma, and more bullet time. Replaces the Palette Keeper.
- **Sound** for all of the above.

## Known faults

- Performance has only been measured on an Apple M5 Max. The RTX 3060 target is unmeasured.
- Only the boss scene reads the `quality` option.

## Waiting for jet

- Verdict on the escape, the music and the rough cut.
- Bar 176 stays as it is for now. Idea on hold: the stolen color erupts from the crater and floods the planet.
- Real group names for the greetings.

## Next

1. Merge the rebuilt scenes, check the joins at bars 88, 96 and 152, run the full tests.
2. Remove the last unused calm-mode fields.
3. Quality tiers with a startup benchmark.
4. Polish, four bars at a time.
5. README, soundtrack WAV, one still per scene.
