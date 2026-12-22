import type { MeshLayer } from '../engine/meshlayer.ts';
import { PROPS } from '../meshes/props.ts';
import { registerMachines } from './descent/machines.ts';

/** Loose structure that breaks away during the escape. */
export const DEBRIS = [
  'debris_panel', 'debris_girder', 'debris_door', 'debris_lamp', 'debris_pipes', 'debris_console', 'debris_rock_a', 'debris_rock_b', 'debris_rock_c',
] as const;

export function registerProps(l: MeshLayer): void {
  for (const d of DEBRIS) l.add(d, PROPS[d].build(), 40);
  registerMachines(l);
}
