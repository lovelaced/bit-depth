// Solid geometry for the end of the dive: the access shaft and the chamber panels it opens into.
import type { Gpu } from '../../gpu/device.ts';
import { shader } from '../../gpu/shader.ts';
import { add, cross, mul, norm, sub } from '../../engine/math.ts';
import type { V3 } from '../../engine/math.ts';
import { Shared } from '../../engine/shared.ts';
import { DEPTH_STATE, GBUFFER_TARGETS } from '../../engine/types.ts';
import type { Layer } from '../../engine/types.ts';
import { LAYER } from '../../world/materials.ts';
import type { MineWorld } from '../../world/route.ts';
import { cells, wallPoint } from '../arena/cells.ts';
import { PIPES } from '../arena/keeper.ts';
import { shaft } from './chart.ts';

const STRIDE = 12;

function build(w: MineWorld): Float32Array {
  const out: number[] = [];
  /** A quad seen from `eye`. uv in meters. */
  const quad = (p: readonly [V3, V3, V3, V3], uv: readonly [number, number][], eye: V3, info: [number, number, number, number]) => {
    let n = norm(cross(sub(p[1], p[0]), sub(p[3], p[0])));
    const e = sub(eye, p[0]);
    if (n[0] * e[0] + n[1] * e[1] + n[2] * e[2] < 0) n = [-n[0], -n[1], -n[2]];
    for (const i of [0, 1, 2, 0, 2, 3]) out.push(...p[i], ...n, ...uv[i], ...info);
  };
  const parts = shaft(w);
  const mats = [LAYER.grate, LAYER.riveted_steel, LAYER.light_strip, LAYER.steel_panel_a];
  parts.forEach(({ seg, z0, z1, s0, s1 }, k) => {
    const id = (i: number) => ((k * 9 + i * 2) % 190 + 6) / 255;
    const mid: V3 = [0, 0, (z0 + z1) / 2];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) & 3;
      const grow = (q: readonly [number, number], k: number): [number, number] => [q[0] * k, q[1] * k];
      const a = grow(seg.entry[i], s0), b = grow(seg.entry[j], s0), c = grow(seg.exit[j], s1), d = grow(seg.exit[i], s1);
      const across = Math.hypot(b[0] - a[0], b[1] - a[1]);
      quad([[a[0], a[1], z0], [b[0], b[1], z0], [c[0], c[1], z1], [d[0], d[1], z1]],
        [[z0, 0], [z0, across], [z1, across], [z1, 0]], mid, [mats[i], id(i), i === 2 ? 1 : 0, 0]);
      // A steel ring at every portal.
      const inset = 0.9, deep = 0.45;
      const at = (q: readonly [number, number], s: number, z: number): V3 => [q[0] * s, q[1] * s, z];
      const A = a, B = b;
      const steel: [number, number, number, number] = [LAYER.beam, id(4), 0, 0];
      quad([at(A, 1, z0 - deep), at(B, 1, z0 - deep), at(B, inset, z0 - deep), at(A, inset, z0 - deep)], [[0, 0], [across, 0], [across, 0.6], [0, 0.6]], [0, 0, z0 - 20], steel);
      quad([at(A, inset, z0 - deep), at(B, inset, z0 - deep), at(B, inset, z0 + deep), at(A, inset, z0 + deep)], [[0, 0], [across, 0], [across, 0.9], [0, 0.9]], [0, 0, z0], steel);
    }
  });
  for (const c of cells) {
    if (c.dir[2] < -0.93) continue; // where the shaft comes in
    quad([wallPoint(c.id, 0, 0), wallPoint(c.id, 1, 0), wallPoint(c.id, 1, 1), wallPoint(c.id, 0, 1)], [[0, 0], [0, 0], [0, 0], [0, 0]], [0, 0, 0], [-1, ((c.id % 200) + 5) / 255, 0, 2]);
  }
  // The glass pipes from the walls to the reactor, with the measures the reactor scene gives them.
  PIPES.forEach(({ dir: f }, k) => {
    const r = norm(cross(Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], f));
    const u = cross(f, r);
    const tube = (r0: number, z0: number, r1: number, z1: number, id: number) => {
      const at = (j: number, q: number, z: number): V3 => {
        const a = (j / 8) * Math.PI * 2;
        return add(mul(f, z), add(mul(r, Math.cos(a) * q), mul(u, Math.sin(a) * q)));
      };
      for (let j = 0; j < 8; j++) {
        quad([at(j, r0, z0), at(j + 1, r0, z0), at(j + 1, r1, z1), at(j, r1, z1)], [[0, 0], [0, 0], [0, 0], [0, 0]], at(j + 0.5, 400, (z0 + z1) / 2), [-1, id / 255, 0, 0]);
      }
    };
    const step = (98 - 8.2) / 9;
    for (let i = 0; i < 9; i++) {
      const a = 8.2 + i * step, c = a + step;
      tube(0.95, a + 0.7, 0.95, c - 0.7, 210 + k);
      tube(1.3, a, 1.3, a + 0.8, 230);
      tube(1.3, c - 0.8, 1.3, c, 230);
    }
    tube(2.2, 6.4, 2, 7.2, 231);
    tube(2, 7.2, 1.3, 8.5, 231);
  });
  // The reactor, still dark.
  for (let i = 0; i < 24; i++) {
    const p = (k: number): V3 => [Math.cos((k / 24) * Math.PI * 2) * 6, Math.sin((k / 24) * Math.PI * 2) * 6, 0];
    quad([[0, 0, 0], p(i), p(i + 1), p(i + 1)], [[0, 0], [0, 0], [0, 0], [0, 0]], [0, 0, -50], [-1, 1 / 255, 0, 1]);
  }
  return Float32Array.from(out);
}

export class ShellLayer implements Layer {
  /** Surfaces exist up to this map z. */
  front = -1e4;
  light = 1;
  /** Share of the blank wall panels that have given way to the real ones. */
  open = 0;
  private gpu: Gpu;
  private vb: GPUBuffer;
  private ub: GPUBuffer;
  private n: number;
  private u = new Float32Array(4);
  private pipe!: GPURenderPipeline;
  private group!: GPUBindGroup;

  private constructor(gpu: Gpu, w: MineWorld) {
    this.gpu = gpu;
    const v = build(w);
    this.n = v.length / STRIDE;
    this.vb = gpu.device.createBuffer({ label: 'map shell', size: v.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    gpu.queue.writeBuffer(this.vb, 0, v as Float32Array<ArrayBuffer>);
    this.ub = gpu.device.createBuffer({ label: 'map shell', size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }
  static async create(gpu: Gpu, w: MineWorld): Promise<ShellLayer> {
    const self = new ShellLayer(gpu, w);
    const d = gpu.device;
    const module = await shader(gpu, 'automap_shell');
    const layout = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
    self.group = d.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: self.ub } }] });
    self.pipe = await d.createRenderPipelineAsync({
      label: 'map shell', layout: d.createPipelineLayout({ bindGroupLayouts: [Shared.layout(gpu), layout] }),
      vertex: {
        module,
        buffers: [{
          arrayStride: STRIDE * 4,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' },
            { shaderLocation: 2, offset: 24, format: 'float32x2' }, { shaderLocation: 3, offset: 32, format: 'float32x4' },
          ],
        }],
      },
      fragment: { module, targets: GBUFFER_TARGETS }, depthStencil: DEPTH_STATE,
    });
    return self;
  }
  prepare(): void {
    this.u.set([this.front, 30, this.light, this.open]);
    this.gpu.queue.writeBuffer(this.ub, 0, this.u);
  }
  draw(pass: GPURenderPassEncoder): void {
    pass.setPipeline(this.pipe);
    pass.setBindGroup(1, this.group);
    pass.setVertexBuffer(0, this.vb);
    pass.draw(this.n);
  }
}
