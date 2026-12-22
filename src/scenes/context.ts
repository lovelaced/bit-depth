import type { Gpu } from '../gpu/device.ts';
import type { MeshLayer } from '../engine/meshlayer.ts';
import type { Shared } from '../engine/shared.ts';
import type { FrameState, Layer } from '../engine/types.ts';
import type { CockpitLayer } from '../meshes/cockpit.ts';
import type { MineLayer } from '../world/minelayer.ts';
import type { MineWorld } from '../world/route.ts';

/** What every scene can use. */
/** What the start screen does to the opening shot: the power is off and the ship's lamp goes where the visitor points. */
export interface Prelude {
  /** Free-running seconds for everything that flickers. The hover itself follows song time. */
  clock: number;
  /** Share of the bulbs around the title that are lit, 0..1. */
  bulbs: number;
  /** Letters of the title that are lit: 8 bits, the first letter is the highest. */
  bits: number;
  /** Extra glow of the lit letters. */
  glow: number;
  /** Power in the yard, on our dash, and in our headlight, 0..1. */
  power: number;
  dash: number;
  lamp: number;
  /** Where the lamp points, in meters on the facade from the middle of the mouth, and how firmly (0 = the usual headlight). */
  aim: readonly [number, number];
  hold: number;
  /** Number on the right monitor, -1 = the usual trace. */
  digits: number;
}

export interface Ctx {
  prelude?: Prelude;
  gpu: Gpu;
  shared: Shared;
  world: MineWorld;
  mine: MineLayer;
  /** Debris, numerals and other loose geometry inside the mine. */
  props: MeshLayer;
  cockpit: CockpitLayer;
}

export interface Scene {
  /** Fill in the state for song time t and set up this scene's layers. Must be a pure function of t. */
  state(t: number, s: FrameState): FrameState;
  layers(t: number): Layer[];
  worldB?(t: number): Layer[] | null;
}
