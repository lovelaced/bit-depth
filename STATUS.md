# Status

## Finished

- **Spine:** clock, score format, seeking, debug panel, indexed color pipeline, headless capture tools.
- **Soundtrack:** all 192 bars, mixed. 17 audio tests pass. No one has listened to it critically yet.
- **Escape (bars 152-175)** at full quality, and the **exit (176-191)**: planet, credits, retreat to a dot.
  The live map in the cockpit and the handover from the boss arena are still missing.

## In progress

- Scenes 1-3, the two-worlds cathedral, the twist and pillar rooms, the automap, the reactor and the Keeper.

## Known faults

- The cockpit's map display is a placeholder with one lit pixel.
- The exit is not yet composited into the cockpit's map glass (bars 184-191), so the loop has a cut at bar 0.
- Bars 88-151 show the inbound flight instead of their own scenes.
- Performance has only been measured on an Apple M5 Max. The RTX 3060 target is unmeasured.

## Next

1. Verdict on the escape.
2. Merge the scenes above, then the glass compositing and the loop.
3. Quality tiers with a startup benchmark, calm mode review, the full automated test run.
4. Polish, four bars at a time.
