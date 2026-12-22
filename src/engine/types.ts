import type { Basis, V3 } from './math.ts';
import type { PaletteFrame } from './palettes.ts';

export interface CameraPose {
  pos: V3; // in the local space of `seg`
  basis: Basis;
  fovX: number; // radians, horizontal
  seg: number; // mine segment that contains the camera
}

export interface LightDef {
  pos: V3;
  range: number;
  lum: number;
  ramp: number;
  dir?: V3;
  cosOuter?: number; // omit for a point light
  cosInner?: number;
  /** Lights ships and props but not the mine, which already has this lamp. */
  meshOnly?: boolean;
}

/** Settings for quantizing, line drawing, feedback and lookup. All plain numbers. */
export interface PostParams {
  exposure: number;
  gamma: number; // shade = (1 - exp(-b * exposure)) ^ (1/gamma)
  bloom: number;
  bloomThreshold: number;
  shades: number; // 2..16 brightness levels in use
  dither: number; // 0 none .. 1 full
  /** Outline drawing: 0 off. Mixed over the shaded image. */
  line: number;
  lineRamp: number; // ramp for lines, or -1 to keep each surface's ramp
  lineLum: number;
  /** 0 = normal fill, 1 = no fill at all (bare wireframe). */
  lineOnly: number;
  /** 1 = two-color graphic mode: ink, paper and surface-anchored halftone. */
  duotone: number;
  /** 2-color mode: 1 = light has eaten the whole frame, cockpit included. */
  flood: number;
  /** Two-worlds packing: index = shadeA * 16 + shadeB. */
  pack: number;
  // Feedback, in index space.
  persist: number; // chance that a pixel keeps its history
  streak: number; // 1 = history smears into tails along rays from the center instead of dissolving
  zoom: number; // history grows by this factor each tick (1 = still)
  twist: number; // radians per tick
  drift: readonly [number, number]; // pixels per tick
  mosh: number; // 0..1 block-based motion smear
  melt: number; // 0..1 columns slide downward
  /** Palette shockwave: pixels inside the sphere use palette B. radius < 0 disables. */
  waveCenter: V3;
  waveRadius: number;
  waveWidth: number; // bright front thickness in meters
  altAll: number; // 1 = the whole frame uses palette B
}

export const defaultPost = (): PostParams => ({
  exposure: 1, gamma: 1.7, bloom: 0.35, bloomThreshold: 0.9, shades: 16, dither: 1,
  line: 0, lineRamp: -1, lineLum: 0.8, lineOnly: 0, duotone: 0, flood: 0, pack: 0,
  persist: 0, streak: 0, zoom: 1, twist: 0, drift: [0, 0], mosh: 0, melt: 0,
  waveCenter: [0, 0, 0], waveRadius: -1, waveWidth: 2, altAll: 0,
});

/** Everything the renderer needs to draw one moment. A pure function of song time. */
export interface FrameState {
  t: number; // song time, s
  world: number; // world time, s
  bar: number;
  beat: number;
  tick: number; // floor(t * 60)
  scene: number; // 1..8
  cam: CameraPose;
  prevCam: CameraPose; // 1/60 s earlier, expressed in cam.seg space
  shipPos: V3;
  shipBasis: Basis;
  headlight: number;
  env: { kick: number; snare: number; acid: number; metal: number };
  fog: number;
  ambient: number;
  lights: LightDef[];
  user: Float32Array; // 32 floats, scene parameters (F.user)
  flags: number;
  post: PostParams;
  palette: PaletteFrame;
  calm: boolean;
  /** Adds nearby mine lamps to `lights`, once lamp levels are known. */
  mineLamps?: () => void;
}

/** A piece of the picture. All resources are created in its constructor, before playback. */
export interface Layer {
  /** Compute or upload work before the geometry pass. */
  prepare?(enc: GPUCommandEncoder, f: FrameState): void;
  /** Draw into the shared G-buffer (see wgsl/gbuffer.wgsl). Group 0 is already bound. */
  draw?(pass: GPURenderPassEncoder, f: FrameState): void;
  /** Fog and light shafts: reads the G-buffer (group 1), writes lum + idx. Only one layer may do this. */
  volume?(pass: GPURenderPassEncoder, f: FrameState): void;
}

export const GBUFFER_TARGETS: GPUColorTargetState[] = [
  { format: 'rgba16float' },
  { format: 'rgba8uint' },
  { format: 'rgba8unorm' },
];
export const DEPTH_FORMAT: GPUTextureFormat = 'depth32float';
export const DEPTH_STATE: GPUDepthStencilState = {
  format: DEPTH_FORMAT, depthCompare: 'greater-equal', depthWriteEnabled: true,
};
/** Targets of a volume pass: lum, idx. */
export const VOLUME_TARGETS: GPUColorTargetState[] = [{ format: 'rgba16float' }, { format: 'rgba8uint' }];
