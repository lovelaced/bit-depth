// Draws the cockpit. The model itself is in cockpit_model.ts.
import type { Gpu } from '../gpu/device.ts';
import { shader } from '../gpu/shader.ts';
import type { Basis } from '../engine/math.ts';
import { ypr } from '../engine/math.ts';
import { Shared } from '../engine/shared.ts';
import { DEPTH_STATE, GBUFFER_TARGETS } from '../engine/types.ts';
import type { FrameState, Layer } from '../engine/types.ts';
import { buildCockpit } from './cockpit_model.ts';
import { VERTEX_LAYOUT } from './mesh.ts';
import type { V3 } from './mesh.ts';

export { COCKPIT_DAMAGE, COCKPIT_GLASS, buildCockpit, glassFillPose } from './cockpit_model.ts';

export interface CockpitView {
  /** Eye position and orientation in the camera's space. Offset it from the camera to add sway. */
  pos: V3;
  basis: Basis;
  /** 0..1, persists through the demo. */
  damage: number;
  /** Number shown on the right monitor, or -1 for idle. */
  digits: number;
  /** Brightness of the map display. */
  glass: number;
  /** Overall power for lamps and monitors, 0..1. Drops during the blackout. */
  power: number;
  /** Lamps blink in alarm, 0..1. */
  alarm: number;
  /** Access keys held: 1 blue, 2 yellow, 4 red. */
  keys: number;
  /** 0..1 at the moment of collection. Flares the newest key held. */
  keyFlash: number;
}
export const defaultCockpitView = (): CockpitView => ({
  pos: [0, 0, 0], basis: ypr(0, 0), damage: 0, digits: -1, glass: 1, power: 1, alarm: 0, keys: 0, keyFlash: 0,
});

/** Draws the cockpit. `display` is a 960x540 rgba8unorm texture: r = brightness, g = ramp / 15. */
export class CockpitLayer implements Layer {
  private gpu: Gpu;
  private vb: GPUBuffer;
  private count: number;
  private ub: GPUBuffer;
  private u = new Float32Array(24);
  private group: GPUBindGroup;
  private layout: GPUBindGroupLayout;
  private pipe!: GPURenderPipeline;
  view: CockpitView = defaultCockpitView();
  visible = true;

  private constructor(gpu: Gpu, display: GPUTextureView) {
    this.gpu = gpu;
    const d = gpu.device;
    const m = buildCockpit();
    this.count = m.count;
    this.vb = d.createBuffer({ label: 'cockpit', size: m.vertices.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    gpu.queue.writeBuffer(this.vb, 0, m.vertices);
    this.ub = d.createBuffer({ label: 'cockpit view', size: 96, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.layout = d.createBindGroupLayout({
      label: 'cockpit',
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      ],
    });
    this.group = d.createBindGroup({
      layout: this.layout,
      entries: [{ binding: 0, resource: { buffer: this.ub } }, { binding: 1, resource: display }],
    });
  }

  static async create(gpu: Gpu, display: GPUTextureView): Promise<CockpitLayer> {
    const self = new CockpitLayer(gpu, display);
    const module = await shader(gpu, 'cockpit');
    self.pipe = await gpu.device.createRenderPipelineAsync({
      label: 'cockpit',
      layout: gpu.device.createPipelineLayout({ bindGroupLayouts: [Shared.layout(gpu), self.layout] }),
      vertex: { module, entryPoint: 'vs', buffers: [VERTEX_LAYOUT] },
      fragment: { module, entryPoint: 'fs', targets: GBUFFER_TARGETS },
      depthStencil: DEPTH_STATE,
      primitive: { cullMode: 'back', frontFace: 'cw' },
    });
    return self;
  }

  prepare(): void {
    if (!this.visible) return;
    const { u, view: v } = this;
    for (let r = 0; r < 3; r++) {
      u[r * 4] = v.basis.r[r];
      u[r * 4 + 1] = v.basis.u[r];
      u[r * 4 + 2] = v.basis.f[r];
      u[r * 4 + 3] = v.pos[r];
    }
    u[12] = v.damage;
    u[13] = v.digits;
    u[14] = v.glass;
    u[15] = v.power;
    u[16] = v.alarm;
    u[17] = v.keys;
    u[18] = v.keyFlash;
    this.gpu.queue.writeBuffer(this.ub, 0, u);
  }

  draw(pass: GPURenderPassEncoder, _f: FrameState): void {
    if (!this.visible) return;
    pass.setPipeline(this.pipe);
    pass.setBindGroup(1, this.group);
    pass.setVertexBuffer(0, this.vb);
    pass.draw(this.count);
  }
}
