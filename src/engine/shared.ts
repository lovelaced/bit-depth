import type { Gpu } from '../gpu/device.ts';
import { cross } from './math.ts';
import type { Basis, V3 } from './math.ts';
import type { CameraPose, FrameState } from './types.ts';

export const MAX_LIGHTS = 64;
const FRAME_FLOATS = 128;
export const NEAR = 0.05;

/** Bind group 0: frame uniforms, lights, samplers, materials, signs. Make one per camera. */
export class Shared {
  static layout(gpu: Gpu): GPUBindGroupLayout {
    const all = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE;
    const g = gpu as Gpu & { sharedLayout?: GPUBindGroupLayout };
    return (g.sharedLayout ??= gpu.device.createBindGroupLayout({
      label: 'shared',
      entries: [
        { binding: 0, visibility: all, buffer: { type: 'uniform' } },
        { binding: 1, visibility: all, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: all, sampler: { type: 'filtering' } },
        { binding: 3, visibility: all, sampler: { type: 'filtering' } },
        { binding: 4, visibility: all, texture: { viewDimension: '2d-array' } },
        { binding: 5, visibility: all, texture: {} },
      ],
    }));
  }

  readonly group: GPUBindGroup;
  private gpu: Gpu;
  private frame: GPUBuffer;
  private lights: GPUBuffer;
  private f = new Float32Array(FRAME_FLOATS);
  private u = new Uint32Array(this.f.buffer);
  private l = new Float32Array(MAX_LIGHTS * 12);
  private lu = new Uint32Array(this.l.buffer);

  constructor(gpu: Gpu, materials: GPUTexture, signs: GPUTexture) {
    this.gpu = gpu;
    const d = gpu.device;
    this.frame = d.createBuffer({ label: 'frame', size: FRAME_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.lights = d.createBuffer({ label: 'lights', size: MAX_LIGHTS * 48, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.group = d.createBindGroup({
      label: 'shared',
      layout: Shared.layout(gpu),
      entries: [
        { binding: 0, resource: { buffer: this.frame } },
        { binding: 1, resource: { buffer: this.lights } },
        { binding: 2, resource: d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' }) },
        { binding: 3, resource: d.createSampler({ magFilter: 'nearest', minFilter: 'nearest', mipmapFilter: 'nearest', addressModeU: 'repeat', addressModeV: 'repeat' }) },
        { binding: 4, resource: materials.createView({ dimension: '2d-array' }) },
        { binding: 5, resource: signs.createView() },
      ],
    });
  }

  update(s: FrameState, w: number, h: number): void {
    const { f, u } = this;
    const tanX = Math.tan(s.cam.fovX / 2);
    const tanY = (tanX * h) / w;
    writeViewProj(f, 0, s.cam, tanX, tanY);
    const ptx = Math.tan(s.prevCam.fovX / 2);
    writeViewProj(f, 16, s.prevCam, ptx, (ptx * h) / w);
    const v = (o: number, a: V3) => {
      f[o] = a[0];
      f[o + 1] = a[1];
      f[o + 2] = a[2];
    };
    v(32, s.cam.pos);
    u[35] = s.cam.seg;
    v(36, s.cam.basis.r);
    f[39] = tanX;
    v(40, s.cam.basis.u);
    f[43] = tanY;
    v(44, s.cam.basis.f);
    f[47] = NEAR;
    f[48] = w;
    f[49] = h;
    f[50] = 1 / w;
    f[51] = 1 / h;
    f[52] = s.t;
    f[53] = s.world;
    f[54] = s.bar;
    f[55] = s.beat;
    f[56] = s.env.kick;
    f[57] = s.env.snare;
    f[58] = s.env.acid;
    f[59] = s.env.metal;
    u[60] = s.tick;
    u[61] = s.scene;
    const n = Math.min(MAX_LIGHTS, s.lights.length);
    u[62] = n;
    u[63] = s.flags;
    v(64, s.shipPos);
    f[67] = s.headlight;
    v(68, s.shipBasis.f);
    f[71] = s.calm ? 1 : 0;
    f[72] = s.fog;
    f[73] = s.ambient;
    f[74] = 1;
    f[75] = s.post.bloom;
    f.set(s.user, 76);
    this.gpu.queue.writeBuffer(this.frame, 0, f);
    for (let i = 0; i < n; i++) {
      const L = s.lights[i];
      const o = i * 12;
      this.l[o] = L.pos[0];
      this.l[o + 1] = L.pos[1];
      this.l[o + 2] = L.pos[2];
      this.l[o + 3] = L.range;
      const dir = L.dir ?? [0, 0, 1];
      this.l[o + 4] = dir[0];
      this.l[o + 5] = dir[1];
      this.l[o + 6] = dir[2];
      this.l[o + 7] = L.cosOuter ?? -1;
      this.l[o + 8] = L.lum;
      this.lu[o + 9] = L.ramp;
      this.l[o + 10] = L.cosInner ?? 1;
      this.l[o + 11] = L.meshOnly ? 1 : 0;
    }
    if (n) this.gpu.queue.writeBuffer(this.lights, 0, this.l, 0, n * 12);
  }
}

/** Column-major view-projection: clip = (x/tanX, y/tanY, near, z) for view space right, up, forward. */
function writeViewProj(out: Float32Array, o: number, c: CameraPose, tanX: number, tanY: number): void {
  const b: Basis = c.basis;
  const p = c.pos;
  const row = (a: V3, k: number, s: number) => {
    out[o + k] = a[0] * s;
    out[o + 4 + k] = a[1] * s;
    out[o + 8 + k] = a[2] * s;
    out[o + 12 + k] = -(a[0] * p[0] + a[1] * p[1] + a[2] * p[2]) * s;
  };
  row(b.r, 0, 1 / tanX);
  row(b.u, 1, 1 / tanY);
  out[o + 2] = out[o + 6] = out[o + 10] = 0;
  out[o + 14] = NEAR;
  row(b.f, 3, 1);
}
export const handedness = (b: Basis): number => {
  const c = cross(b.r, b.u);
  return c[0] * b.f[0] + c[1] * b.f[1] + c[2] * b.f[2];
};
