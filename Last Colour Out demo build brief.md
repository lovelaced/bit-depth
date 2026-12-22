# Last Colour Out: demo build brief

Dec 22, 2026 · @jet

## 1. Mission

Build **Last Colour Out** (working title): a 4:48 real-time audiovisual demo that runs in a browser on WebGPU. It is one unbroken flight through a mine, in the spirit of 1990s six-degrees-of-freedom shooters, and it gets steadily stranger until the renderer itself is under attack.

**The story in one line:** the mine extracts colour, the reactor holds the world’s palette together, and destroying it makes every colour in existence start to die.

The audience is a demoparty crowd watching on a big screen with loud sound. They know every standard trick. The demo wins them over in three ways:

1. **Restraint, then escalation.** The first 36 seconds look like a lovingly made retro flythrough and nothing more.
2. **Honest technique.** The 256-colour limit is real, the impossible rooms are real portals, and the two-worlds image really is one indexed frame.
3. **The signature moment.** During the escape, picture and sound lose resolution together: 256 colours down to 2, and 16-bit audio down to a 1-bit beeper. At the exit, both return on the same downbeat.

If time or performance forces a choice, protect the signature moment first, the boss second and everything else third.

### How to read this brief

- **MUST** is a requirement. Do not change it without asking.
- **SHOULD** is the default. You may depart from it if the result is visibly better; record why in `DECISIONS.md`.
- Anything not specified is yours to decide. Choose the bolder option that still reads clearly on a projector.
- Bars are numbered from 0. “Bar 104” means the downbeat of bar 104. Ranges include both ends.

## 2. Hard rules

1. **One take.** There MUST be no cuts, crossfades between cameras or fades to black. The camera may only change place by flying there, by passing through a portal, or by flying into a screen whose image then fills the view.
2. **Real indexed colour.** From bar 0 to bar 175, the scene MUST be written as palette indices and coloured in one final lookup. No effect may add colour after that lookup.
3. **Everything is generated.** Ship no image, audio, model, video or font files. Geometry, textures, lettering and music are all made in code.
4. **Deterministic and seekable.** Any moment MUST render the same whether reached by playing or by jumping to it. Use seeded randomness only.
5. **Audio is the master clock.** Picture follows sound, never the reverse.
6. **No hitches.** Every pipeline, texture and buffer MUST be created before playback starts.
7. **Original work.** Evoke the genre without copying any existing game’s ships, robots, levels, textures, logos, sounds or music.
8. **Flash safety.** The limits in section 8 apply to every scene and override any effect described here.

### Stack

- TypeScript, WGSL and Vite, with raw WebGPU. No Three.js or other engine, and no runtime dependencies.
- Output is a static site that works from any plain HTTPS host.
- WebGPU changes quickly, so check current documentation for API details, limits and browser support rather than relying on memory.

## 3. Master timeline

The demo is 192 bars of 4/4 at a constant **160 BPM**, exactly 288 seconds. The tempo never changes; only its feel does.

| Unit | Seconds | Samples at 48 kHz | Frames at 60 fps |
| --- | --- | --- | --- |
| Bar | 1.5 | 72,000 | 90 |
| Beat | 0.375 | 18,000 | 22.5 |
| Sixteenth | 0.09375 | 4,500 | 5.625 |

| Start | Bars | Scene | Music | Flight speed |
| --- | --- | --- | --- | --- |
| 0:00 | 0–23 | Descent | Half-time grind, drones, metal | 12 m/s |
| 0:36 | 24–39 | First contact | A lone acid line enters | 16 m/s |
| 1:00 | 40–71 | Infection | Full acid and four-to-the-floor | 24 m/s |
| 1:48 | 72–95 | Geometry gives up | Reversed breaks, polyrhythm | 20 m/s |
| 2:24 | 96–103 | Reactor | One hum, one heartbeat | 4 m/s |
| 2:36 | 104–151 | Boss | Distorted kicks, jungle, screaming acid | Free camera |
| 3:48 | 152–175 | Escape | Flat-out jungle, siren lead | 45 rising to 90 m/s |
| 4:24 | 176–191 | Exit | No drums, huge warm chords | 90 falling to 0 m/s |

The main corridors are about 8 m wide, so 90 m/s passes roughly eleven corridor widths each second.

## 4. Shot list

### Scene 1: Descent (bars 0–23)

Play it completely straight. Nothing psychedelic is allowed here.

- **Bars 0–3:** The ship hovers at the mine mouth. The cockpit frame is visible, and its small map display shows a dark field with one bright pixel. That pixel pays off in the final shot.
- **Bars 4–15:** We drop in and bank through faceted rock, steel doors, grates and flickering lamps. Doors open on downbeats. The ship’s headlight sways slightly behind the steering.
- **Bars 16–23:** We pass abandoned mining machines. Their drills point at thin veins of colour in otherwise grey-brown rock.
- **Palette:** Rust, slate, sodium orange and one cold blue. Keep it muted, because the rest of the demo spends what this scene saves.

### Scene 2: First contact (bars 24–39)

- **Bars 24–31:** The veins pulse with the acid line, one pulse travelling along the wall per note.
- **Bar 32:** One wall panel *breathes*: it swells 15 cm, holds, and settles within one bar. The camera does not react. Nothing else moves.
- **Bars 33–38:** Everything is normal again, which should feel worse.
- **Bar 39:** Every light goes out for two beats. When they return, the palette is wrong.

### Scene 3: Infection (bars 40–71)

- **Bars 40–47:** Textures melt and flow along the walls towards the camera. Kicks advance the palette rotation by one step.
- **Bars 48–55:** Doors become irises. They blink, and their pupils track the ship.
- **Bars 56–63:** The walls become liquid while the corridor keeps its shape. Feedback trails smear along the direction of flight.
- **Bars 64–71, the two-worlds showstopper:** The corridor dissolves into a completely different place, a cathedral-like cavern of organic ribs, using a palette change alone. Dissolve there over bars 64–65, hold, return on bar 68, then alternate once per bar until bar 71. Both scenes MUST share the same camera path. Section 5 defines the method.

### Scene 4: Geometry gives up (bars 72–95)

- **Bars 72–79:** The corridor twists through 540 degrees, and the camera follows the floor. A side window shows another ship flying level with us. It is ours, four bars in the past, seen only as a silhouette with matching running lights.
- **Bars 80–87:** We circle one square pillar three times. Each circuit takes the same turns and enters a different room: flooded, frozen, then upside down and full of drifting furniture. The pillar stays in view throughout so nobody can miss the trick.
- **Bars 88–95, the automap:** The camera leans into the cockpit map display until its image fills the view. We are now inside a rotating wireframe of the whole mine. It pulls back until the network is clearly **a sleeping face**. On bar 92 its eyes open. We dive through the left pupil, and the wireframe gains surfaces as we arrive in the reactor chamber.

### Scene 5: Reactor (bars 96–103)

- A spherical chamber 200 m across, almost black. At its centre hangs a 12 m sphere of pure, slowly cycling colour, the most beautiful object in the demo so far.
- We approach slowly. Fine dust, faint god rays, and the sphere’s colours sliding across the chamber wall.
- **Bar 102:** The ship fires one missile. We watch it travel for a full bar.
- **Bar 103:** Impact and total silence. A hairline crack runs around the sphere. An eye looks out through it.

### Scene 6: The Palette Keeper (bars 104–151)

The reactor was an egg. The Keeper assembles itself from wall panels, doors, lamps and more than half a million wall texels, all orbiting a core of raw colour. It is about 60 m tall, with a face that echoes the automap. Its silhouette MUST read instantly in a single frame.

| Bars | Phase | What it does | Camera |
| --- | --- | --- | --- |
| 104–107 | Colour | The walls peel off and form the body. The first shockwave hits. | Knocked out of the cockpit. We see our ship from outside for the first time. |
| 108–115 | Colour | Shockwaves sweep the room. Whatever they cross changes palette, including our ship. | Rides a missile through the debris, misses, whips onto the next one. |
| 116–119 | Texture | The arena liquefies and pours upwards. | Dolly zoom: the room stretches away while the Keeper stays the same size. |
| 120–123 | Texture | Its face surfaces in the rock on every side. | The Keeper’s own view of our tiny ship, in smeared false colour. |
| 124–127 | Texture | Mouths in the walls exhale texel storms. | Skims the liquid surface, then climbs. |
| 128–133 | Geometry | The room folds like paper. Missiles leave through one wall and return through another. | Follows one missile through three folds. |
| 134–137 | Geometry | An explosion freezes mid-burst. Only the palette keeps moving. | A 270-degree orbit weaving through the debris. |
| 138–139 | Geometry | Time slams back on the downbeat of bar 138. | Thrown backwards by the blast. |
| 140–147 | Desperation | It strips the renderer: textures go at 140, lighting at 142, surfaces at 144. Bare wireframe remains, and its core is visible at last. | Slow and steady. The storm is over. |
| 148–151 | Desperation | One missile. Impact on bar 150. | Follows the shot, then dives through the canopy and back into the pilot’s seat by the end of bar 151. |

The fight MUST read as cause and effect: attack, dodge, opening, shot. The ship takes visible damage that persists until the end.

### Scene 7: Escape (bars 152–175)

No new ideas. Speed, collapse and dying colours only. We race back through places the audience recognises, now breaking apart.

| Bars | Colours | Ramps × shades | What dies |
| --- | --- | --- | --- |
| 152–155 | 256 | 16 × 16 | Nothing yet. The countdown lights up. |
| 156–159 | 128 | 16 × 8 | Subtlety: gradients begin to band |
| 160–163 | 64 | 8 × 8 | Half of all hues |
| 164–167 | 16 | 4 × 4 | Almost everything |
| 168–171 | 4 | 1 × 4 | Hue itself |
| 172–175 | 2 | 1 × 2 | Grey |

- The remaining colour count is the countdown. It appears as large numerals built into the tunnel ahead, and we fly through each one as it takes effect.
- Each loss lands on its downbeat. Dying colours slide into their nearest survivors over one beat.
- Field of view widens from 80 to 110 degrees across the scene.
- **The 2-colour section MUST stay readable at 90 m/s.** Use bold edge lines, large shapes and dither anchored to surfaces so it does not swim. Treat it as striking graphic design, not as a degraded image.
- **Bar 175, beat 4:** The exit appears as one white pixel, then a disc. It fills the frame exactly at bar 176.

### Scene 8: Exit (bars 176–191)

- **Bar 176:** Full colour, full resolution and high dynamic range all return on one downbeat. We burst from the crater above a living planet: volumetric cloud, ocean glint, atmosphere, low sun. It MUST be the most beautiful image in the demo and look nothing like what came before.
- **Bars 177–183:** The damaged ship glides. Credits appear as physical lettering catching the sunlight.
- **Bars 184–189:** The camera pulls back. The planet shrinks, its sky turns out to be the glass of our own cockpit map display, and the world around the glass is grey, indexed rock.
- **Bars 190–191:** The planet is now one bright pixel on that display. We are hovering at the mine mouth, exactly as in bar 0. The demo loops seamlessly.

### Greetings

Group names appear as mine signage in scenes 1 to 4 and warp along with the walls they are mounted on. Read the names, credits and title from one `credits.ts` file. Use obvious placeholders until real names are supplied; do not invent groups or people.

## 5. Render architecture

### Indexed colour pipeline

The palette holds 256 entries, arranged as **16 ramps of 16 shades**. A pixel’s index is `ramp * 16 + shade`.

1. **Geometry pass** writes ramp, surface UV, normal, emission and depth.
2. **Lighting** produces a single high-precision brightness value per pixel, including shadows, fog, light shafts and glow. Glow MUST be added here, before quantising.
3. **Quantise** turns brightness into one of 16 shades using blue-noise or ordered dither. A strongly coloured light may move some pixels to its own ramp, chosen by the same dither.
4. **Index-space effects** then run: feedback, smearing, palette shockwaves and datamosh. They move or rewrite indices and never blend them as numbers.
5. **Palette lookup** converts index to colour. It is the only place colour exists.
6. **Nearest-neighbour upscale** by a whole number to the canvas.

**Resolution:** `scale = max(1, round(outputHeight / 540))`, and internal size is output size divided by scale, rounded up. A 1080p canvas renders at 960 × 540, and 4K uses the same grid at 4×. This gives crisp retro pixels and leaves a large GPU budget per pixel. Use it for lavish lighting.

**Palettes** are authored by hand in code with perceptual ramps, preferably in OKLCH, with hue shifting between shadows and highlights. Define at least 12 named palettes. Interpolate between palettes in OKLab. Cycling rotates colours within or across ramps.

**Palette shockwaves** need two palettes on screen at once. Use a per-pixel mask to select palette A or B, and count colours per palette. Rule 2 still holds, since both come from the same lookup.

### Two worlds in one frame

For bars 64–71, render both scenes at 16 shades each and pack them into one byte: `index = shadeA * 16 + shadeB`. Palette A ignores the low four bits, and palette B ignores the high four. Interpolating between the two palettes dissolves one world into the other while the index buffer knows nothing about it. With `?debug=indices`, display the raw index buffer to prove it.

### Exit pipeline

From bar 176, switch to a native-resolution linear HDR pipeline with proper tone mapping. The indexed cockpit returns around the display glass from bar 184, so composite the two pipelines with a hard edge at the glass. By bar 190 the whole frame is indexed again.

### World and portals

- Build the mine as a **graph of convex segments joined by portals**. Each segment is a deformed box with its own transform. Traverse it from the camera, clipping the view to each portal, to a depth of at least 8.
- Connections need not make sense in normal space. The three-rooms pillar is then only a graph that takes three circuits to close, with no special trick required.
- Author the route by hand. Procedural detail such as chamfers, bolts, pipes, rock facets and cables goes on top.
- Generate the materials with compute shaders into texture arrays: rock, riveted steel, grating, hazard stripes, glowing vein and door skin at minimum. They need a hand-pixelled character with strong shapes, not generic noise.
- Use ray-marched distance fields for the reactor, the liquid walls and the Keeper’s face, sharing one depth buffer with the meshes.
- Automap edges come from the same segment graph as the real level. The face MUST be the actual layout of the mine, or a remapped version of it that visibly unfolds into place.

### The swarm

- Use 1,048,576 texels at the top quality tier. Each stores its home position on a wall, its ramp and shade, and a random seed.
- Position MUST be a pure function of time: blend from home to target along a curl-noise path with a per-texel delay. With no accumulated simulation state, seeking stays exact.
- When home, texels align perfectly with the wall texture, so the moment of peeling has no visible pop.
- Targets include the Keeper’s body, storm streams, frozen explosion debris and home again.

### Feedback effects

These are the only effects allowed to depend on previous frames. Advance them at a fixed 60 steps per second, whatever the display rate. After a seek, rebuild them by pre-rolling two seconds.

## 6. Music and sound

**Style:** industrial acid that mutates into jungle. In half-time it is an 80 BPM machine grind; in full-time it is breakbeats at escape velocity. It MUST stand up as a track with the screen turned off.

### How it is made

- Write the score as data in TypeScript: notes, drum hits, automation and scene markers.
- Synthesise it in Web Workers at 48 kHz in stereo, one worker per bus, before playback starts. Mix to a single `AudioBuffer`. A graphics stall can then never break the sound.
- Run the same code in Node to write a WAV file for testing.
- Target 15 seconds or less of loading on a modern laptop. If TypeScript is too slow, move the inner loops to WebAssembly.
- Export the score’s events, plus a loudness envelope per bus at 120 Hz, for the visuals.

### Instruments

| Bus | Sound |
| --- | --- |
| Kick | Pitch-swept sine with a click; heavily saturated in the boss |
| Breaks | Original breakbeats built from synthesised hits, then sliced, reversed and re-pitched. No sampled breaks. |
| Metal | Modal and FM strikes for clanks, doors and rails |
| Acid | Saw or square into a resonant four-pole ladder filter with drive, accent and slide, oversampled to avoid harsh aliasing |
| Sub | Clean sine, mono, side-chained to the kick |
| Atmosphere | Drones, machinery, granular clouds |
| Lead | The Keeper’s roar and the escape siren |
| Chords | Wide, warm detuned pads for the exit |
| Effects | Missiles, impacts, texel storms, countdown |

### The motif

One five-note figure runs through everything, over a D root.

- **Mine version:** D4, E♭4, A4, G4, E♭4. It is tense and never comes home.
- **Exit version:** D4, E4, A4, F♯4, D4. The same shape in D major, finally landing on the root.
- **Rhythm:** sixteenths 0, 3, 6, 10 and 12 of a bar.

It appears as distant clanking in scene 1, the acid line in scenes 2 and 3, fragments in scene 4, a slow heartbeat hum in scene 5, the roar in scene 6 and the siren in scene 7. The resolved version MUST NOT be heard before bar 176.

### Boss: the Keeper plays the track

- **Colour phase:** shockwaves sweep the acid filter.
- **Texture phase:** the mix smears into long feedback delays and pitch drift.
- **Geometry phase:** bars are sliced, reversed and folded. Bars 134–137 freeze into a granular cloud, and bar 138 slams back at full level.
- **Desperation:** layers vanish along with the renderer until only hi-hats and sub remain.

### Escape: the audio loses its colours too

| Bars | Colours | Audio |
| --- | --- | --- |
| 152–155 | 256 | 16-bit, 48 kHz |
| 156–159 | 128 | 12-bit, 24 kHz |
| 160–163 | 64 | 8-bit, 16 kHz |
| 164–167 | 16 | 4-bit, 12 kHz |
| 168–171 | 4 | 2-bit, 8 kHz |
| 172–175 | 2 | 1-bit beeper |

The last stage is not a filter over the mix. It is a **separate 1-bit arrangement** of the same tune, with every voice built from square pulses switching a single on/off output, as on a computer with only a beeper. Compose it properly so it is thrilling, not merely broken.

### Exit and mix

At bar 176, drums stop and the full-range D major chord opens with the resolved motif above it. From bar 184 it thins until bar 191 joins the opening drone without a click.

- Integrated loudness: −11 LUFS, give or take 1. True peak no higher than −1 dBTP.
- Bars 96–101 stay at least 15 LU below the boss. Bar 103 falls to digital silence after the impact.
- Everything below 100 Hz is mono.

## 7. Clock, camera and sync

### Two clocks

- **Song time** comes from the audio context, corrected for output latency where the browser reports it. It drives music, palettes and all sync events.
- **World time** is an authored function of song time. It drives physical motion: ship, debris, doors and liquid. Bullet time is world time slowing almost to zero while song time carries on.

Render every frame with `renderFrame(songTime)`. Nothing may advance by counting frames or by adding up frame times.

### Sync

Visuals read exact events from the score. Do not use FFT analysis or beat detection.

- A visual hit starts on the first frame at or after its audio event.
- Give each instrument one consistent visual job per scene, so the audience learns the connection. For example, acid notes always light the veins, and kicks always step the palette.
- Leave some hits unanswered. If everything reacts, nothing appears to.

### Camera

- The ship follows a hand-authored spline, with roll, look-ahead and field of view as separate tracks. Position and velocity MUST be continuous except on authored impacts.
- It should feel piloted: it banks into turns, brakes late, overshoots a little and corrects.
- Camera and ship are separate objects. In the cockpit, the camera lags the ship slightly under acceleration.
- Roll stays at or below 180 degrees per second. Camera shake lasts under half a second and follows impacts only.
- Frame every showstopper so its subject is large, central and unobstructed for at least one full bar.
- When the camera flies into a screen, the last frame of the outer view and the first frame of the inner view MUST match.

### Developer controls

| URL option | Effect |
| --- | --- |
| `?bar=104` | Start at that bar |
| `?loop=104-107` | Repeat a range of bars |
| `?still=12.5` | Render one exact moment, in seconds, and stop |
| `?debug=1` | Scrubber, bar counter, GPU timings, colour count, event lanes |
| `?debug=indices` | Show the raw index buffer |
| `?quality=low` | Force a quality tier: `low`, `medium` or `high` |
| `?calm=1` | Reduced-motion and reduced-flash version |

## 8. Performance, compatibility and safety

### Performance targets

- **High tier:** a steady 60 fps at 1080p output on a desktop GPU of roughly RTX 3060 class. GPU time stays at or below 13 ms at the 99th percentile.
- **Medium and low tiers:** use 524,288 and 262,144 texels, with fewer ray-march steps and shorter light shafts. Never remove a scene or a showstopper.
- Pick the tier with a short benchmark during loading. Do not change it during playback.
- Allocate nothing per frame in the main loop beyond what the WebGPU API itself requires.

### Start screen

- Show the title, a real loading bar, a photosensitivity warning, the calm option and a “click to start” prompt. The click unlocks audio and enters full screen.
- If WebGPU is missing, say so plainly and suggest a current desktop browser. Do not build a WebGL fallback.
- If the GPU device is lost during playback, show a restart prompt rather than a frozen frame.

### Flash safety

- Any region covering more than a quarter of the frame MUST NOT flash more than three times in any one second. A flash is a pair of opposing brightness changes.
- Large palette swaps happen at most once per beat, which is 2.67 per second. Match the average brightness of consecutive palettes to within 10 percent, so the hue jumps while the brightness holds.
- Do not alternate large areas of saturated red.
- Avoid full-frame, high-contrast stripes that pulse or reverse, especially in the 2-colour section.
- Calm mode halves camera roll and shake, replaces palette swaps with one-bar fades and disables strobing.

These limits reduce risk but do not certify the demo as safe, so the warning always stays.

## 9. Build order

Work in this order. Each stage ends with something that runs and with evidence that it works. Do not start a stage while the previous one is failing.

1. **Spine.** Clock, score format, seeking, debug controls, indexed pipeline and automated screenshots. *Done when* a plain test corridor plays in sync and passes the colour-count test.
2. **The escape, finished.** Build bars 152–177 to final quality, including music, the 1-bit arrangement and the first two bars of the exit. *Done when* the return of colour gives you a genuine jolt. If it does not, fix it before building anything else.
3. **Full music.** All 192 bars, mixed. *Done when* the WAV passes its tests and tells the story without pictures.
4. **Complete rough cut.** Every scene present in simple form, with final camera path and timing. *Done when* all 4:48 plays as one take.
5. **Scenes 1 to 3**, including the two-worlds dissolve.
6. **Scene 4**, including the pillar and the automap.
7. **Scenes 5 and 6.** Build the Keeper’s silhouette first, then motion, then detail.
8. **Scene 8 and the loop.**
9. **Polish.** Go through the demo four bars at a time. Find the weakest moment, improve it, and repeat until the weakest moment is good.

Reserve serious effort for stage 9. It is where a technically complete demo becomes an impressive one.

## 10. Acceptance and working method

### Automated tests

| Test | Passes when |
| --- | --- |
| Colour count | Frames sampled from bars 0–175 contain no more than 256 distinct colours per active palette. Each escape stage meets its own limit once its one-beat transition ends. |
| Seeking | A frame reached by playing and the same frame reached by jumping are identical on the same machine, apart from feedback scenes, which may differ by up to 1 percent of pixels. |
| Audio length | The mix is exactly 13,824,000 samples per channel. |
| Audio levels | Loudness, peak and quiet-section targets in section 6 are met. |
| 1-bit audio | Bars 172–175 contain only two sample values before the final output filter. |
| Loop | The first frame and the wrapped final frame match, and the audio joins without a click. |
| Flash safety | Low-resolution luminance analysis of the whole demo finds no breach of section 8. |
| Pipelines | No shader or pipeline is created after playback starts. |

### Visual review

Tests cannot tell you whether it looks good. After each visual change, render stills and **look at them**. For motion, render a contact sheet of 16 frames across the affected bars. Ask these questions:

- Can a stranger tell what this is within one second?
- Is there one clear subject, with strong contrast between near and far?
- Would this frame work as the demo’s thumbnail?
- Does it look authored, or like default noise and glow?
- Is this moment clearly different from the one 16 bars earlier?

If an answer is no, keep working. Common failures to avoid: murky darkness, uniform noise textures, glow used to hide weak shapes, constant camera shake, and effects that run at full strength all the time.

### Working method

- Keep `DECISIONS.md` for departures from this brief and `STATUS.md` for finished work, known faults and next steps. Update both at the end of each stage so another session can resume.
- Commit at every working milestone.
- Report honestly. If you have no real GPU, say that performance is unmeasured, use a software adapter for stills, and list what a person must check on real hardware. Never claim to have heard the music; report the measurements and ask for a listening check.
- Do not quietly simplify a showstopper. If one is not working, show the best attempt and explain the obstacle.
- Ask before changing the story, the timeline or a MUST. Settle everything else yourself.

### Deliverables

- Source repository with one command each for development, tests and production build
- Static production build
- `README.md` covering controls, browser needs and architecture
- Rendered WAV of the soundtrack
- One 1920 × 1080 still from each scene

**It is finished when** all tests pass, no four-bar stretch is filler, and a first-time viewer can retell the story: we went in, we broke the thing that held colour together, and we barely got out.
