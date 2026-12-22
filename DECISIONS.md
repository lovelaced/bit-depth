# Decisions

Departures from the build brief, and choices it left open.

## Settled with jet

- The title is spelled **Last Color Out**. All on-screen copy is American English.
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
- **Speed cues in the 2-color section** come from long edge lines. Large features are at least 30 m apart, because tunnel ribs
  every 8 m at 90 m/s would flicker at about 11 Hz and break the flash limit.
- **The exit is an iris.** At 90 m/s the mouth is only 34 m away on bar 175 beat 4, far too big to be one pixel. So the last
  door is an iris that opens from a pinhole and fills the frame exactly on bar 176.
- **The picture is locked to 16:9** so framing is the same on every screen.

## Architecture

- **The mine is ray-traversed, not drawn as meshes per portal.** Each pixel marches through the segment it is in and steps
  through portals into the next segment's own space. Portals are therefore exact at any depth, impossible connections cost
  nothing, and walls can breathe, melt or liquefy because they are distance functions.
- **Ships, missiles, debris and texels are ordinary geometry** in the same G-buffer and depth buffer.
- **Color reduction is a palette animation.** Dying colors slide to their survivors inside the palette; the index buffer does
  not change until the slide ends. The quantizer then switches to the smaller number of shades.
- **Glow carries a hue direction**, so bloom can choose a palette ramp instead of adding color.
- No runtime dependencies. Dev dependencies are Vite, TypeScript and type packages.
