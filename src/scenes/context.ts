import type { Gpu } from '../gpu/device.ts';
import type { MeshLayer } from '../engine/meshlayer.ts';
import type { Shared } from '../engine/shared.ts';
import type { FrameState, Layer } from '../engine/types.ts';
import type { CockpitLayer } from '../meshes/cockpit.ts';
import type { MineLayer } from '../world/minelayer.ts';
import type { MineWorld } from '../world/route.ts';

/** What every scene can use. */
export interface Ctx {
  gpu: Gpu;
  shared: Shared;
  world: MineWorld;
  mine: MineLayer;
  /** Debris, numerals and other loose geometry inside the mine. */
  props: MeshLayer;
  cockpit: CockpitLayer;
  calm: boolean;
}

export interface Scene {
  /** Fill in the state for song time t and set up this scene's layers. Must be a pure function of t. */
  state(t: number, s: FrameState): FrameState;
  layers(t: number): Layer[];
  worldB?(t: number): Layer[] | null;
}
