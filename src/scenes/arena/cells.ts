// The chamber wall is a cube-sphere of 6 x 8 x 8 skewed flat panels. This file mirrors
// arena_common.wgsl exactly, so plates and texels know where on the wall they came from.
import { cross, dot, hash, mul, norm } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';

export const N = 8;
export const CELLS = 6 * N * N;
export const ARENA_R = 97;

export interface Cell {
  id: number;
  dir: V3; // through the cell's middle
  n: V3; // panel plane normal, pointing outward
  r: number; // plane distance from the center
}

const warp = (a: number): number => Math.tan(a * (Math.PI / 4)); // equal-angle cube map

export function faceDir(face: number, u: number, v: number): V3 {
  const a = warp(u);
  const b = warp(v);
  switch (face) {
    case 0: return norm([1, b, a]);
    case 1: return norm([-1, b, a]);
    case 2: return norm([a, 1, b]);
    case 3: return norm([a, -1, b]);
    case 4: return norm([a, b, 1]);
    default: return norm([a, b, -1]);
  }
}

export const cells: readonly Cell[] = Array.from({ length: CELLS }, (_, id) => {
  const face = Math.floor(id / (N * N));
  const ix = id % N;
  const iy = Math.floor(id / N) % N;
  const dir = faceDir(face, ((ix + 0.5) / N) * 2 - 1, ((iy + 0.5) / N) * 2 - 1);
  const j = (k: number): number => hash(id * 7 + k) * 2 - 1;
  return {
    id,
    dir,
    n: norm([dir[0] + j(0) * 0.11, dir[1] + j(1) * 0.11, dir[2] + j(2) * 0.11]),
    r: ARENA_R + j(3) * 2.6,
  };
});

/** Point on the wall for panel coordinates s, t in 0..1. */
export function wallPoint(id: number, s: number, t: number): V3 {
  const c = cells[id];
  const d = faceDir(Math.floor(id / (N * N)), (((id % N) + s) / N) * 2 - 1, (((Math.floor(id / N) % N) + t) / N) * 2 - 1);
  return mul(d, c.r / dot(d, c.n));
}

export const cellBasis = (id: number): Basis => {
  const f = mul(cells[id].n, -1); // facing into the room
  const up: V3 = Math.abs(f[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0];
  const r = norm(cross(up, f));
  return { r, u: cross(f, r), f };
};

/** Direction toward the exit tunnel, behind the warship as seen from the ship. */
export const EXIT_CELL_FACE = 4;

/**
 * The 256 panels that peel into texels. Panels near the entrance (-z) and the exit (+z) axis stay,
 * and so does a scattering of others that keep the room lit.
 */
export const PEEL: readonly number[] = cells
  .map((c) => {
    const ax = Math.abs(c.dir[2]);
    const keep = ax > 0.93 ? 100 : 0;
    return { id: c.id, k: keep + hash(c.id * 13 + 5) - 0.6 * c.dir[2] };
  })
  .sort((a, b) => a.k - b.k)
  .slice(0, 256)
  .map((x) => x.id);
export const peelSlot = (() => {
  const a = new Int32Array(CELLS).fill(-1);
  PEEL.forEach((id, i) => (a[id] = i));
  return a;
})();
