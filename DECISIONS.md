# Decisions

Departures from the build brief, and choices it left open.

## Settled with jet

- The demo is called **Bit Depth** (jet, Dec 22; it was Last Color Out). A drill bit, how deep the mine goes, and the number of
  bits in a color or a sound. The eight letters on the sign are eight bits, and color drains out of them from left to right.
  All on-screen copy is American English.
- Credits read "jet, with Claude".
- The look is meant to be **very reminiscent of the 1995 six-degrees-of-freedom mine shooters**: segments that read as
  skewed cubes, hard angular walls, large nearest-neighbor texels, wall panels with built-in lights, side passages that
  vanish into the dark, colored doors, a cramped gray cockpit, a wireframe automap. No textures, ships, robots, levels,
  sounds or logos are copied from any game.

## Changes to the brief

- **Color pipes.** Glass pipes carry color from the drills toward the reactor, always in the direction we fly. They tell the
  audience what the reactor is before we reach it. In the escape they run dry and burst.
- **The wound.** From bar 150.25 color visibly drains out of the Keeper's core, before the countdown lights up.
- **The escape is the same mine, backwards**, through the same segment graph, minus the impossible rooms.
- **Speed cues in the 2-color section** come from long edge lines and large shapes at least 30 m apart. Ribs every 8 m would turn
  to mush at 90 m/s.
- **The exit is an iris.** At 90 m/s the mouth is only 34 m away on bar 175 beat 4, far too big to be one pixel. So the last
  door is an iris that opens from a pinhole and fills the frame exactly on bar 176.
- **The picture is locked to 16:9** so framing is the same on every screen.

- **Access doors and keys.** At jet's request: blue, yellow and red access doors on bars 10, 14 and 18. The ship collects the
  matching key exactly one bar earlier and a lamp on the dash lights up. More spinning pickups follow, wilder as the infection
  grows. The soundtrack has a cue for each.
- **The escape uses eased copies of the inbound segments**, not literally the same ones. At 90 m/s the original bends would
  turn the camera at over 300 degrees a second. Materials, doors, signs and side passages are copied, bends are relaxed.
- **The escape walks back through computer history.** 256 to 16 colors keep textures and lighting. At 4 colors textures and
  soft light go and flat gray shapes remain, because texture detail turns to noise in four grays. At 2 colors only ink, paper,
  outlines and coarse halftone are left.
- **The escape strobes with the drums.** On each color drop, and on the main snares from 64 colors down, the palette turns inside
  out for two to eight frames: dark becomes light, hues stay. Only the final lookup changes, so it costs no colors. The last
  snare roll flips the picture on every hit and stops for the single white pixel of the exit. Lamps whip past every 17 m.
- **Exit bar 176:** in the last tenth of bar 175 the light eats the cockpit too, so the frame is fully white on the downbeat.
  The camera leaves the ship inside that white-out.

- **The start screen is the opening shot with the power off.** The letters of the title count from 0 to 255 in binary while the
  demo loads, the bulbs show the same progress, and the ship's lamp follows the pointer. A click plays the last bar of the
  song while the lights strike back on, and runs into bar 0 without a cut. All text is drawn in the mine's own pixel letters.
- **The file size is painted on the wall beside the mouth**, on the start screen and in the demo. It is the gzip size of every
  built file added together, in units of 1,024 bytes, and the build writes it (`vite.config.ts`).
- **No faces** (jet, Dec 22). The brief's sleeping face on the map, the Keeper's face and the faces in the rock are gone.
  The mine now folds into our own ship, and we fall through ship after ship into the reactor. Eyes stay: the eye doors, the
  eye in the cracked reactor, and eyes in the rock at bars 120-123.
- **The boss is a warship** (jet, Dec 22) with lasers, homing missiles and plasma, still built from the walls of the mine
  around the color core. Every shot is an event in `src/score/markers.ts`, read by both picture and sound.
- **No artist's palette** (jet, Dec 22: "way too on the nose"). The boss carries no palette, brush or other painter's prop, and
  is called the warship. Instead: quad lasers, plasma bursts, and bullet time at 112.5, 126.25, 134-138 and 149.5.
- **Rule 7 is relaxed for the ship** (jet, Dec 22): it may closely follow the original Descent ship, or better it. It is still
  modeled from scratch in code, with no files, names or logos from the game.
- **No flash limit and no calm version** (jet, Dec 22: "This is demoscene"). Rule 8 and section 8's flash and calm-mode parts of
  the brief no longer apply. The start screen keeps one line that warns about strobing.
- **Greetings** (from jet, in order of importance): s3krit, slapvanilla, strind, peetzweg, jakpan, the admirals. One lit sign each
  between bars 5 and 42, each on a wall that faces us; s3krit is first and largest.
- **Homecoming:** from bar 187 the opening scene is drawn at negative time around the planet on the map screen, starting gray.
  The last frame runs into the first by construction.

## Architecture

- **The mine is ray-traversed, not drawn as meshes per portal.** Each pixel marches through the segment it is in and steps
  through portals into the next segment's own space. Portals are therefore exact at any depth, impossible connections cost
  nothing, and walls can breathe, melt or liquefy because they are distance functions.
- **Ships, missiles, debris and texels are ordinary geometry** in the same G-buffer and depth buffer.
- **Color reduction is a palette animation.** Dying colors slide to their survivors inside the palette; the index buffer does
  not change until the slide ends. The quantizer then switches to the smaller number of shades.
- **Glow carries a hue direction**, so bloom can choose a palette ramp instead of adding color.
- No runtime dependencies. Dev dependencies are Vite, TypeScript and type packages.
