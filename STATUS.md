# Status

## Finished

- **Spine:** clock, score format, seeking, debug panel, indexed color pipeline, headless capture tools.
- **Soundtrack:** all 192 bars, mixed. 17 audio tests pass. No one has listened to it critically yet.
- **Escape (bars 152-175)** at full quality, and the **exit (176-191)**: planet, credits, retreat to a dot.
  The handover from the boss arena is still missing.
- **Two worlds (64-71)**, the **map and face (88-95)** and the live map in the cockpit.
- **The loop:** the planet recedes into the map display (187-190) and the last frame matches the first.
- **Acceptance tests:** `npm test` runs everything in the brief's table.

## In progress

- Scenes 1-3, the twist and pillar rooms, the reactor and the Keeper.

## Known faults

- Bars 72-89 are a placeholder: from about bar 80 the ship is parked against an object and the view is blocked.
- Colors jump at bars 64 and 72, where the two-worlds scene meets its unfinished neighbors.
- The boss fight flashes up to 5 times a second around bar 112 (limit 3).
- Performance has only been measured on an Apple M5 Max. The RTX 3060 target is unmeasured.

## Next

1. Verdict on the escape.
2. Merge the scenes above and fix the joins between them.
3. Quality tiers with a startup benchmark, calm mode review, the full automated test run.
4. Polish, four bars at a time.
