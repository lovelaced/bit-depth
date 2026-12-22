// Countdown numerals built from lamp blocks, like giant pixels.
import type { MeshInstance } from '../engine/meshlayer.ts';
import { add, hash, mul, mulB, smooth, xform, ypr } from '../engine/math.ts';
import type { V3 } from '../engine/math.ts';
import { RAMP } from '../engine/ramps.ts';
import { MeshBuilder } from '../meshes/mesh.ts';
import type { MeshData } from '../meshes/mesh.ts';
import type { Pose } from '../world/mine.ts';

// 5 x 7 digits, drawn for this demo: heavy strokes, square corners, open counters.
const DIGITS: Record<string, string[]> = {
  '1': ['.##..', '###..', '.##..', '.##..', '.##..', '.##..', '#####'],
  '2': ['#####', '...##', '...##', '#####', '##...', '##...', '#####'],
  '4': ['##.##', '##.##', '##.##', '#####', '...##', '...##', '...##'],
  '5': ['#####', '##...', '##...', '#####', '...##', '...##', '#####'],
  '6': ['#####', '##...', '##...', '#####', '##.##', '##.##', '#####'],
  '8': ['#####', '##.##', '##.##', '#####', '##.##', '##.##', '#####'],
};

/** Cell centers, in cell units, for a number. Centered on the origin. */
export function numeralCells(text: string): [number, number][] {
  const out: [number, number][] = [];
  const width = text.length * 6 - 1;
  [...text].forEach((ch, k) => DIGITS[ch].forEach((row, y) => [...row].forEach((c, x) => {
    if (c === '#') out.push([k * 6 + x - (width - 1) / 2, 3 - y]);
  })));
  return out;
}

/** One lamp block: a glowing face in a steel tray. Unit size. */
export function buildBlock(): MeshData {
  const b = new MeshBuilder();
  b.box([0, 0, 0.05], [0.47, 0.47, 0.3], { ramp: RAMP.STEEL, albedo: 0.35, part: 1 });
  b.box([0, 0, 0], [0.40, 0.40, 0.42], { ramp: RAMP.WHITE, emit: 1.3, albedo: 0.9, part: 2 });
  return b.build();
}

/** Block size that fits a number inside the tunnel. */
export const gateSize = (text: string): number => [0.9, 0.58, 0.385][text.length - 1];

/**
 * Blocks for a gate at `gate` (its portal frame in camera space coordinates). `near` is the
 * distance from ship to gate in meters: in the last few meters the blocks swing out of the way.
 */
export function gateBlocks(text: string, gate: Pose, size: number, ramp: number, near: number, t: number, out: MeshInstance[]): void {
  const cells = numeralCells(text);
  const open = smooth(9, 1.5, near);
  cells.forEach(([x, y], i) => {
    const h = hash(i * 7 + text.length * 131);
    const r = Math.hypot(x, y) + 0.5;
    const push = open * (4.2 / r) * 0.9;
    const p: V3 = [x * (1 + push), y * (1 + push), open * (h - 0.5) * 3];
    const spin = open * (h - 0.5) * 2.4;
    const flick = hash(i * 13 + Math.floor(t * 9)) > 0.965 ? 0.35 : 1;
    out.push({
      pos: add(gate.pos, xform(gate.basis, mul(p, size))),
      basis: mulB(gate.basis, ypr(spin, spin * 0.7, spin)),
      scale: size, ramp, emit: flick, id: 0.9, flags: 0,
    });
  });
}
