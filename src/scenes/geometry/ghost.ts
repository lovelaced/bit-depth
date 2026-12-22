// The ship beside us in bars 74-78 is ours, four bars ago. Its small movements are the ones we made then.
import type { MeshLayer } from '../../engine/meshlayer.ts';
import type { FrameState } from '../../engine/types.ts';
import { RAMP } from '../../engine/ramps.ts';
import { SHIP, buildPlume, buildShip } from '../../meshes/ship.ts';
import { GUN } from '../../meshes/ship_lines.ts';
import { MAT, Solid } from '../../meshes/build.ts';
import { VERTEX_STRIDE } from '../../meshes/mesh.ts';
import type { MeshData } from '../../meshes/mesh.ts';
import { curveAt, flightAt } from '../../world/flight.ts';
import type { Flight } from '../../world/flight.ts';
import { poseInSeg } from '../../world/mine.ts';
import type { MineWorld } from '../../world/route.ts';
import { ORIGIN } from '../../world/route.ts';
import { distanceAtBar } from '../../world/speed.ts';
import { add, invB, mul, mulB, noise1, sub, xform, xformInv } from '../util.ts';
import type { Basis, V3 } from '../util.ts';

/** Where it flies: meters to our left, meters ahead, meters above our own line. */
export const BESIDE = { left: 9.6, ahead: 11.5, up: -3.0, scale: 1.25 } as const;

/** Our ship with nothing on it that reflects: only its own lamps show. */
function silhouette(): MeshData {
  const m = buildShip();
  const b = new Uint8Array(m.vertices.slice(0));
  for (let i = 0; i < m.count; i++) {
    b[i * VERTEX_STRIDE + 28] = Math.round(b[i * VERTEX_STRIDE + 28] * 0.05); // albedo
    b[i * VERTEX_STRIDE + 29] = Math.round(b[i * VERTEX_STRIDE + 29] * 0.25); // gloss
  }
  return { vertices: b.buffer, count: m.count };
}
/** Two slanted reflections across a pane, drawn as stipple. Unit pane: x 0..1 along, y 0..1 up. */
function glare(): MeshData {
  const b = new Solid();
  const at = { ramp: RAMP.WHITE, mat: MAT.GLASS, albedo: 0.9, gloss: 1, emit: 0.12, part: 1 };
  for (const [x, w] of [[0.18, 0.10], [0.34, 0.04]]) b.sheet([[x, 0, 0], [x + w, 0, 0], [x + w + 0.3, 1, 0], [x + 0.3, 1, 0]], at);
  return b.build();
}

export function addGhost(l: MeshLayer): void {
  l.add('ghost', silhouette(), 1).add('ghost_plume', buildPlume(), 2).add('glare', glare(), 24);
}

/** Pose of the other ship in the space of our current segment. */
export function besidePose(w: MineWorld, bar: number, now: Flight): { pos: V3; basis: Basis } {
  const then = flightAt(w, bar - 4);
  const track = curveAt(w, w.inbound, then.s);
  const at = curveAt(w, w.inbound, ORIGIN + distanceAtBar(bar) + BESIDE.ahead);
  const off = xformInv(track.basis, sub(then.ship.pos, track.pos));
  const pose = poseInSeg(w.mine, w.inbound, {
    seg: at.seg,
    pos: add(at.pos, xform(at.basis, [off[0] - BESIDE.left, off[1] + BESIDE.up, off[2]])),
    basis: mulB(at.basis, mulB(invB(track.basis), then.ship.basis)),
  }, at.i, now.i);
  return pose;
}

export function drawGhost(l: MeshLayer, s: FrameState, p: { pos: V3; basis: Basis }, t: number, snare: number): void {
  l.push('ghost', { pos: p.pos, basis: p.basis, scale: BESIDE.scale, emit: 1.15, id: 0.4 });
  const flick = 0.92 + 0.12 * noise1(t * 23, 77);
  SHIP.engines.forEach((e, i) => {
    const at = add(p.pos, xform(p.basis, mul(e, BESIDE.scale)));
    l.push('ghost_plume', { pos: at, basis: p.basis, scale: [0.5, 0.5, (2.3 + 0.9 * snare) * flick], emit: 1.5, seed: i * 3.7 });
    s.lights.push({ pos: add(at, xform(p.basis, [0, 0, -1.2])), range: 14, lum: 3.2 * flick, ramp: RAMP.COLD });
  });
  const b = p.basis;
  s.lights.push({ pos: add(p.pos, xform(b, mul(SHIP.headlight, BESIDE.scale))), range: 60, lum: 26, ramp: RAMP.WHITE, dir: b.f, cosOuter: 0.90, cosInner: 0.985 });
  // Running lights on the gun housings
  for (const [side, ramp] of [[-1, RAMP.TRIM], [1, RAMP.ACID]]) {
    s.lights.push({ pos: add(p.pos, xform(b, mul([side * (GUN.x + 0.4), GUN.y, -0.86], BESIDE.scale))), range: 9, lum: 1.6, ramp });
  }
}
