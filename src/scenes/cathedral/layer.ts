// Draws the cathedral into the second world's G-buffer. Runs after the cockpit, and only where the
// cockpit left the depth buffer empty.
import type { Gpu } from '../../gpu/device.ts';
import { shader } from '../../gpu/shader.ts';
import { xform } from '../../engine/math.ts';
import type { V3 } from '../../engine/math.ts';
import { Shared } from '../../engine/shared.ts';
import { DEPTH_STATE, GBUFFER_TARGETS } from '../../engine/types.ts';
import type { FrameState, Layer } from '../../engine/types.ts';
import type { Nave } from './nave.ts';

export const BAY = 18;

export interface NaveView {
  /** Direction toward the sun and its strength. */
  sun: V3;
  sunLum: number;
  /** Distance from the camera to the far wall, m. It recedes as we fly, so the nave feels longer than it is. */
  reach: number;
  /** Dark center of the rose window, 0..1. */
  pupil: number;
  /** Lights running along the spine, in nave z. */
  pulses: { z: number; amp: number; width: number }[];
  /** Extra light in one window: bay number along the nave, side -1 or 1. */
  flares: { bay: number; side: number; amp: number }[];
}
export const defaultNaveView = (): NaveView => ({
  sun: [0.74, 0.48, 0.36], sunLum: 1, reach: 150, pupil: 0.4, pulses: [], flares: [],
});

export class CathedralLayer implements Layer {
  view: NaveView = defaultNaveView();
  private gpu: Gpu;
  private nave: Nave;
  private buf: GPUBuffer;
  private u = new Float32Array(24 + 64);
  private group: GPUBindGroup;
  private pipe: GPURenderPipeline;

  private constructor(gpu: Gpu, nave: Nave, buf: GPUBuffer, group: GPUBindGroup, pipe: GPURenderPipeline) {
    this.gpu = gpu;
    this.nave = nave;
    this.buf = buf;
    this.group = group;
    this.pipe = pipe;
  }

  static async create(gpu: Gpu, nave: Nave): Promise<CathedralLayer> {
    const d = gpu.device;
    const buf = d.createBuffer({ label: 'cathedral', size: (24 + 64) * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const layout = d.createBindGroupLayout({
      label: 'cathedral', entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }],
    });
    const group = d.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: buf } }] });
    const module = await shader(gpu, 'cathedral');
    const pipe = await d.createRenderPipelineAsync({
      label: 'cathedral',
      layout: d.createPipelineLayout({ bindGroupLayouts: [Shared.layout(gpu), layout] }),
      vertex: { module }, fragment: { module, targets: GBUFFER_TARGETS },
      depthStencil: { ...DEPTH_STATE, depthWriteEnabled: false },
    });
    return new CathedralLayer(gpu, nave, buf, group, pipe);
  }

  prepare(_enc: GPUCommandEncoder, f: FrameState): void {
    const { u, nave, view: v } = this;
    const at = nave.places.get(f.cam.seg);
    if (!at) return;
    u.fill(0);
    const { r, u: up, f: fw } = at.basis;
    u.set([r[0], up[0], fw[0], at.pos[0], r[1], up[1], fw[1], at.pos[1], r[2], up[2], fw[2], at.pos[2]], 0);
    u.set(nave.axis, 12);
    const l = Math.hypot(...v.sun);
    u.set([v.sun[0] / l, v.sun[1] / l, v.sun[2] / l, v.sunLum], 16);
    const camZ = xform(at.basis, f.cam.pos)[2] + at.pos[2];
    const bay0 = Math.floor(camZ / BAY);
    u.set([camZ + v.reach, v.pupil, 0, bay0], 20);
    v.pulses.slice(0, 8).forEach((p, i) => u.set([p.z, p.amp, p.width, 0], 24 + i * 4));
    for (const w of v.flares) {
      const k = w.bay - bay0;
      if (k >= 0 && k < 16) u[56 + k + (w.side > 0 ? 16 : 0)] += w.amp;
    }
    this.gpu.queue.writeBuffer(this.buf, 0, u);
  }
  draw(pass: GPURenderPassEncoder): void {
    pass.setPipeline(this.pipe);
    pass.setBindGroup(1, this.group);
    pass.draw(3);
  }
}
