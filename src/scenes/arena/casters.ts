// A dozen capsules that stand in for the warship when a muzzle flash throws its shadow on the walls.
import { add, dot, mul, norm, sub } from '../../engine/math.ts';
import type { V3 } from '../../engine/math.ts';
import { BONE } from './hull.ts';
import type { WarshipMesh } from './hull.ts';
import { worldBar } from './stage.ts';
import { onBone } from './stance.ts';

export const CASTERS = 12;
interface Caster { bone: number; a: V3; b: V3; ra: number; rb: number; until: number }

export class Casters {
  readonly data = new Float32Array(CASTERS * 8);
  private list: Caster[];

  constructor(mesh: WarshipMesh) {
    /** Ends and bend of a run of plates, in the frame of the joint they hang from. */
    const run = (mod: string, bends: number, ra: number, rm: number, rb: number, until = Infinity): Caster[] => {
      const list = mesh.plates.filter((p) => p.mod === mod);
      let a = list[0].pos, b = list[0].pos, far = -1;
      for (const p of list) for (const q of list) {
        const d = Math.hypot(...sub(p.pos, q.pos));
        if (d > far) { far = d; a = p.pos; b = q.pos; }
      }
      if (Math.hypot(...b) < Math.hypot(...a)) [a, b] = [b, a]; // from the joint outward
      const bone = list[0].bone;
      if (!bends) return [{ bone, a, b, ra, rb, until }];
      const d = norm(sub(b, a));
      const off = (p: V3): number => { const e = sub(p, a); return Math.hypot(...sub(e, mul(d, dot(e, d)))); };
      const m = list.reduce((x, p) => (off(p.pos) > off(x) ? p.pos : x), a);
      return [{ bone, a, b: m, ra, rb: rm, until }, { bone, a: m, b, ra: rm, rb, until }];
    };
    const list: Caster[] = [
      { bone: BONE.HULL, a: [0, 0, -4], b: [0, 1, 20], ra: 13, rb: 10, until: worldBar(150.1) },
      { bone: BONE.PROW, a: [0, -3, -4], b: [0, -2, 14], ra: 8, rb: 7, until: worldBar(150.1) },
      ...run('clawL', 1, 4, 4.4, 1, worldBar(150.2)), ...run('clawR', 1, 3.4, 3.6, 1, 127.5), ...run('spurR', 0, 3, 0, 1.2, worldBar(150.2)),
      ...run('armL', 0, 3.4, 0, 2.6, worldBar(150.2)), ...run('armR', 0, 3.4, 0, 2.6, worldBar(150.2)),
      ...run('fin', 0, 3.2, 0, 1, worldBar(138)), ...run('tuskL', 0, 3, 0, 1, 134), ...run('pod', 0, 6, 0, 6, worldBar(150.1)),
    ];
    this.list = list.slice(0, CASTERS);
  }

  fill(w: number): Float32Array {
    this.list.forEach((c, i) => {
      const a = onBone(c.bone, c.a, w), b = onBone(c.bone, c.b, w);
      const on = w < c.until ? 1 : 0;
      this.data.set([...a, c.ra * on, ...b, c.rb * on], i * 8);
    });
    return this.data;
  }
}
export const between = (a: V3, b: V3): V3 => mul(add(a, b), 0.5);
