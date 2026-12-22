// Story events shared by picture and sound. Both sides read this list, so a door that opens on
// screen and the clank it makes can never drift apart. Times are in bars (fractional allowed;
// .25 = one beat, .0625 = one sixteenth).

export type MarkerKind =
  | 'door' // a steel door opens (value 1 = plain, 2 = blue access, 3 = yellow access, 4 = red access)
  | 'pickup' // the ship collects a spinning pickup (value = PICKUP id)
  | 'breathe' // the wall panel swells (scene 2)
  | 'blackout' // every light goes out
  | 'relight' // lights return with the wrong palette
  | 'blink' // irises blink
  | 'worlds' // two-worlds dissolve begins (value 1 = to the cavern, 0 = back to the mine)
  | 'room' // the pillar loop enters a new room (value = room number 0..3)
  | 'lock' // the folding mine slams another part of our ship into place (value = 1..6, tail to nose)
  | 'eyes' // the map has finished folding into our own ship, and it powers up
  | 'dive' // we dive through its canopy
  | 'nest' // we fall through the map screen of the next ship inside (value = depth, 1 first)
  | 'missile' // a missile leaves the ship
  | 'impact' // a missile lands (value = strength 0..1)
  | 'shotdown' // the warship's guns hit our missile in flight
  | 'crack' // the reactor cracks
  | 'peel' // walls start peeling into the swarm
  | 'roar' // the warship's horn and engines (value = strength)
  | 'arm' // one of its weapons unfolds and locks (value: 1 lasers, 2 missile racks, 3 plasma cannon)
  | 'laser' // a burst of laser bolts, one per sixteenth for `dur` (value: 0 left guns, 1 right guns, 2 both, 3 quad: four bolts at once)
  | 'beam' // one continuous cutting beam that sweeps the room for `dur`
  | 'charge' // the plasma cannon draws in color for `dur`
  | 'plasma' // it fires. The ball crosses the room in about 0.75 bars.
  | 'plasmaburst' // a spinning ring or spiral of smaller plasma balls (value = how many)
  | 'slow' // bullet time for `dur`: the world crawls, the camera does not. It snaps back at the end.
  | 'salvo' // it launches homing missiles (value = how many), a few per sixteenth
  | 'target' // its eye locks onto our ship
  | 'shockwave' // a palette shockwave starts at the Keeper
  | 'liquefy'
  | 'watch' // eyes open in the rock on every side and follow us
  | 'storm' // wall mouths exhale a texel storm
  | 'fold' // the room folds
  | 'freeze' // world time almost stops
  | 'unfreeze'
  | 'strip' // renderer loses a layer (value: 1 textures, 2 lighting, 3 surfaces)
  | 'core' // the core is exposed
  | 'drain' // color drains out of the dead core
  | 'countdown' // escape numeral takes effect (value = colors left)
  | 'burst' // glass color pipes burst during the escape
  | 'exitpixel' // the exit appears as one pixel
  | 'exit'; // color returns

export interface Marker {
  kind: MarkerKind;
  bar: number;
  value: number;
  /** Length in bars, 0 for instantaneous. */
  dur: number;
}

/** Pickups float on the route and spin. The ship flies through each one at its marker time. */
export const PICKUP = { KEY_BLUE: 0, KEY_YELLOW: 1, KEY_RED: 2, ENERGY: 3, SHIELD: 4, MISSILES: 5 } as const;

const m = (kind: MarkerKind, bar: number, value = 1, dur = 0): Marker => ({ kind, bar, value, dur });

export const MARKERS: readonly Marker[] = [
  // Scene 1
  ...[4, 6, 8, 12, 22].map((b) => m('door', b, 1, 0.5)),
  // Access doors. Each key is collected exactly one bar before its door opens.
  m('pickup', 9, PICKUP.KEY_BLUE),
  m('door', 10, 2, 0.5),
  m('pickup', 13, PICKUP.KEY_YELLOW),
  m('door', 14, 3, 0.5),
  m('pickup', 17, PICKUP.KEY_RED),
  m('door', 18, 4, 0.5),
  m('pickup', 11.5, PICKUP.ENERGY),
  m('pickup', 20, PICKUP.MISSILES),
  m('pickup', 21, PICKUP.SHIELD),
  // Scene 2
  m('door', 28, 1, 0.5),
  m('breathe', 32, 1, 1),
  m('door', 36, 1, 0.5),
  m('blackout', 39, 1, 0.5),
  m('relight', 39.5),
  m('pickup', 26, PICKUP.ENERGY),
  m('pickup', 30.5, PICKUP.SHIELD),
  m('pickup', 37, PICKUP.ENERGY),
  // Scene 3: more of them, spinning harder, arriving on the kicks
  ...[41, 42, 43, 44.5, 45, 46, 50, 50.5, 53, 54.5, 57, 58, 58.5, 62, 62.5, 63].map((b, i) => m('pickup', b, 3 + (i % 3))),
  ...[48, 49.5, 51, 52, 53.5, 55].map((b) => m('blink', b, 1, 0.25)),
  m('worlds', 64, 1, 2),
  m('worlds', 68, 0, 0.25),
  m('worlds', 69, 1, 0.25),
  m('worlds', 70, 0, 0.25),
  m('worlds', 71, 1, 0.25),
  m('worlds', 72, 0, 0.25),
  // Scene 4
  ...[73, 74, 75, 76, 77, 78, 78.5, 79].map((b, i) => m('pickup', b, 3 + (i % 3))),
  m('room', 80, 0),
  m('room', 82.5, 1),
  m('room', 85, 2),
  m('room', 87.5, 3),
  ...[90.75, 90.875, 91, 91.125, 91.25, 91.3125].map((b, i) => m('lock', b, i + 1)),
  m('eyes', 92, 1, 0.5),
  m('dive', 93, 1, 1),
  ...[94, 94.5, 94.75, 95, 95.125, 95.25].map((b, i) => m('nest', b, i + 1)), // each fall is faster than the last
  // Scene 5
  m('missile', 102),
  m('impact', 103, 1),
  m('crack', 103.25, 1, 0.5),
  // Scene 6. The reactor was the heart of a warship. What it fires, and when, is listed at the end.
  // Color phase
  m('peel', 104, 1, 3),
  m('roar', 104, 0.7),
  m('shockwave', 104.5, 1, 1.5), // reaches the ship on bar 105 and knocks us out of the cockpit
  m('roar', 107, 1),
  m('shockwave', 108, 1, 1.5),
  m('missile', 108),
  m('shockwave', 110, 1, 1.5),
  m('missile', 110), // first one misses, camera whips onto this one
  m('shockwave', 112, 1, 1.5),
  m('impact', 113, 0.5), // hits an orbiting door
  m('missile', 113.5),
  m('shockwave', 114, 1, 1.5),
  m('impact', 115.5, 0.8), // first hit on the body
  // texture phase
  m('roar', 116, 0.9),
  m('liquefy', 116, 1, 4),
  m('watch', 120, 1, 4),
  m('storm', 124, 1, 1),
  m('storm', 125, 1, 1),
  m('storm', 126, 1, 1),
  m('missile', 126.75),
  m('impact', 127.5, 0.8),
  // geometry phase
  m('fold', 128, 1, 1),
  m('missile', 128.5),
  m('fold', 130, 2, 1),
  m('fold', 132, 3, 1),
  m('impact', 134, 1),
  m('freeze', 134.125, 1, 3.875),
  m('unfreeze', 138, 1),
  m('impact', 138, 1),
  // desperation
  m('strip', 140, 1),
  m('strip', 142, 2),
  m('strip', 144, 3),
  m('core', 145, 1, 3),
  m('missile', 148),
  m('impact', 150, 1),
  m('drain', 150.25, 1, 1.75),
  // The warship's weapons
  m('arm', 105.5, 1, 0.5),
  m('arm', 106, 2, 0.5),
  m('arm', 106.5, 3, 0.5),
  m('laser', 108.5, 0, 0.5),
  m('laser', 109, 1, 0.5),
  m('laser', 109.5, 2, 0.5), // shoots down our first missile
  m('shotdown', 109.75),
  m('plasmaburst', 110.5, 8),
  m('laser', 111, 0, 0.5),
  m('laser', 111.5, 1, 0.5),
  m('laser', 112.25, 3, 0.25),
  m('slow', 112.5, 1, 0.5), // we roll between the quad bolts. Time returns on the hit at 113
  m('laser', 114, 3, 0.5),
  m('plasmaburst', 114.75, 10),
  m('charge', 116, 1, 3),
  m('plasma', 119), // its splash on the wall opens the eyes
  m('target', 120.5, 1, 1.5),
  m('beam', 122, 1, 1.5),
  m('salvo', 124, 8, 0.5),
  m('salvo', 125, 12, 0.5),
  m('salvo', 126, 16, 0.25),
  m('slow', 126.25, 1, 0.5), // sixteen missiles hang around us. Time returns as we fire back at 126.75
  m('laser', 128.25, 0, 0.5), // out through one wall, back in through another
  m('laser', 129, 1, 0.5),
  m('plasmaburst', 129.5, 12), // a ring that folds through the walls with the room
  m('salvo', 130.5, 6, 0.25),
  m('laser', 131, 3, 0.5),
  m('charge', 132, 1, 1),
  m('salvo', 133, 12, 0.5), // these three are still in the air when time stops, for us to weave through
  m('plasma', 133.25), // our missile meets it in the middle on bar 134
  m('laser', 133.5, 3, 0.5),
  m('plasmaburst', 133.75, 10),
  m('laser', 138.5, 3, 0.5),
  m('plasmaburst', 139, 16),
  m('laser', 139.25, 3, 0.5),
  m('laser', 140.5, 0, 0.5),
  m('salvo', 141.25, 4, 0.25),
  m('charge', 142.25, 1, 0.75),
  m('plasma', 143, 0.7),
  m('laser', 144.5, 2, 0.5), // vector lasers
  m('plasmaburst', 145.25, 8),
  m('laser', 146, 1, 0.25), // half its guns are dead
  m('laser', 148.5, 3, 0.5), // everything it has left, at our last missile
  m('plasmaburst', 149, 12),
  m('laser', 149.25, 3, 0.25),
  m('slow', 149.5, 1, 0.5), // our missile slips through all of it, and lands on 150
  // Scene 7
  m('countdown', 152, 256),
  m('burst', 153.5),
  m('burst', 155),
  m('countdown', 156, 128),
  m('burst', 157.5),
  m('burst', 159),
  m('countdown', 160, 64),
  m('burst', 162),
  m('countdown', 164, 16),
  m('burst', 166.5),
  m('countdown', 168, 4),
  m('countdown', 172, 2),
  m('exitpixel', 175.75),
  m('exit', 176),
];

export const markers = (kind: MarkerKind): Marker[] => MARKERS.filter((x) => x.kind === kind);
