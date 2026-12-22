// Flat-shaded mesh data in one 32-byte vertex format.
//   0  float32x3  position
//   12 snorm8x4   normal.xyz, w free
//   16 float32x2  uv (meters or 0..1, up to the material)
//   24 uint8x4    ramp, material id, emission (0..255 = 0..4), part id
//   28 unorm8x4   albedo, gloss, damage weight, line strength
export type V3 = readonly [number, number, number];

export interface Attr {
  ramp: number;
  mat?: number;
  emit?: number; // 0..4
  part?: number;
  albedo?: number;
  gloss?: number;
  damage?: number;
  line?: number;
}

export interface MeshData {
  vertices: ArrayBuffer;
  count: number;
}

export const VERTEX_STRIDE = 32;
export const VERTEX_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: VERTEX_STRIDE,
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' },
    { shaderLocation: 1, offset: 12, format: 'snorm8x4' },
    { shaderLocation: 2, offset: 16, format: 'float32x2' },
    { shaderLocation: 3, offset: 24, format: 'uint8x4' },
    { shaderLocation: 4, offset: 28, format: 'unorm8x4' },
  ],
};

export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
export const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const lerp3 = (a: V3, b: V3, t: number): V3 => [
  a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t,
];

export class MeshBuilder {
  private buf = new ArrayBuffer(VERTEX_STRIDE * 1024);
  private f = new Float32Array(this.buf);
  private i8 = new Int8Array(this.buf);
  private u8 = new Uint8Array(this.buf);
  count = 0;

  private vert(p: V3, n: V3, uv: readonly [number, number], a: Attr): void {
    if ((this.count + 1) * VERTEX_STRIDE > this.buf.byteLength) {
      const nb = new ArrayBuffer(this.buf.byteLength * 2);
      new Uint8Array(nb).set(this.u8);
      this.buf = nb;
      this.f = new Float32Array(nb);
      this.i8 = new Int8Array(nb);
      this.u8 = new Uint8Array(nb);
    }
    const o = this.count * VERTEX_STRIDE;
    const q = o / 4;
    this.f[q] = p[0];
    this.f[q + 1] = p[1];
    this.f[q + 2] = p[2];
    this.i8[o + 12] = Math.round(n[0] * 127);
    this.i8[o + 13] = Math.round(n[1] * 127);
    this.i8[o + 14] = Math.round(n[2] * 127);
    this.f[q + 4] = uv[0];
    this.f[q + 5] = uv[1];
    const b = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
    this.u8[o + 24] = a.ramp;
    this.u8[o + 25] = a.mat ?? 0;
    this.u8[o + 26] = b((a.emit ?? 0) / 4);
    this.u8[o + 27] = a.part ?? 0;
    this.u8[o + 28] = b(a.albedo ?? 0.6);
    this.u8[o + 29] = b(a.gloss ?? 0.3);
    this.u8[o + 30] = b(a.damage ?? 0);
    this.u8[o + 31] = b(a.line ?? 1);
    this.count++;
  }

  /** The normal is cross(b - a, c - a). Order corners so that points outward. */
  tri(a: V3, b: V3, c: V3, at: Attr, uv: readonly (readonly [number, number])[] = [[0, 0], [1, 0], [0, 1]], n?: V3): this {
    const nn = n ?? norm(cross(sub(b, a), sub(c, a)));
    this.vert(a, nn, uv[0], at);
    this.vert(b, nn, uv[1], at);
    this.vert(c, nn, uv[2], at);
    return this;
  }

  quad(a: V3, b: V3, c: V3, d: V3, at: Attr, uv: readonly (readonly [number, number])[] = [[0, 0], [1, 0], [1, 1], [0, 1]]): this {
    this.tri(a, b, c, at, [uv[0], uv[1], uv[2]]);
    this.tri(a, c, d, at, [uv[0], uv[2], uv[3]]);
    return this;
  }

  /** Convex hull faces from two rings of equal length, joined and capped. */
  loft(rings: readonly (readonly V3[])[], at: Attr, capStart = true, capEnd = true): this {
    for (let r = 0; r + 1 < rings.length; r++) {
      const A = rings[r];
      const B = rings[r + 1];
      for (let i = 0; i < A.length; i++) {
        const j = (i + 1) % A.length;
        this.quad(A[i], A[j], B[j], B[i], at);
      }
    }
    const cap = (R: readonly V3[], flip: boolean) => {
      for (let i = 1; i + 1 < R.length; i++) flip ? this.tri(R[0], R[i + 1], R[i], at) : this.tri(R[0], R[i], R[i + 1], at);
    };
    if (capStart) cap(rings[0], true);
    if (capEnd) cap(rings[rings.length - 1], false);
    return this;
  }

  box(c: V3, h: V3, at: Attr): this {
    const p = (x: number, y: number, z: number): V3 => [c[0] + x * h[0], c[1] + y * h[1], c[2] + z * h[2]];
    this.quad(p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1), p(1, -1, -1), at);
    this.quad(p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), p(-1, -1, 1), at);
    this.quad(p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), p(-1, -1, -1), at);
    this.quad(p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), p(1, -1, 1), at);
    this.quad(p(-1, 1, -1), p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), at);
    this.quad(p(-1, -1, 1), p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), at);
    return this;
  }

  build(): MeshData {
    return { vertices: this.buf.slice(0, this.count * VERTEX_STRIDE), count: this.count };
  }
}
