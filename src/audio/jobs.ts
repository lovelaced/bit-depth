// One job per bus. The browser and Node both run exactly this code.
import { renderAcid } from './bus/acid.ts';
import { renderAtmos } from './bus/atmos.ts';
import { renderBeeper } from './bus/beeper.ts';
import { renderBreaks } from './bus/breaks.ts';
import { renderChords } from './bus/chords.ts';
import { renderFx } from './bus/fx.ts';
import { renderKick } from './bus/kick.ts';
import { renderLead } from './bus/lead.ts';
import { renderMetal } from './bus/metal.ts';
import { renderSub } from './bus/sub.ts';
import { renderWeapons } from './bus/weapons.ts';
import type { Stereo } from './dsp.ts';

export type BusName = 'kick' | 'breaks' | 'metal' | 'acid' | 'sub' | 'atmos' | 'lead' | 'chords' | 'fx' | 'weapons' | 'beeper';
/** Slowest first, so a machine with few cores finishes sooner. */
export const BUSES: readonly BusName[] = ['acid', 'weapons', 'lead', 'fx', 'breaks', 'chords', 'kick', 'metal', 'atmos', 'sub', 'beeper'];
const RENDER: Record<BusName, () => Stereo> = {
  kick: renderKick, breaks: renderBreaks, metal: renderMetal, acid: renderAcid, sub: renderSub,
  atmos: renderAtmos, lead: renderLead, chords: renderChords, fx: renderFx, weapons: renderWeapons, beeper: renderBeeper,
};
export const ENV_RATE = 120;
const HOP = 400;

export interface BusResult { name: BusName; L: Float32Array; R: Float32Array; env: Float32Array }
export function runBus(name: BusName): BusResult {
  const b = RENDER[name]();
  // Hand back tightly sized buffers so they can be transferred, not copied.
  const tight = (x: Float32Array): Float32Array => (x.byteLength === x.buffer.byteLength ? x : x.slice());
  const L = tight(b.L), R = tight(b.R);
  const env = new Float32Array(Math.floor(L.length / HOP));
  for (let k = 0; k < env.length; k++) {
    let e = 0;
    for (let i = k * HOP; i < (k + 1) * HOP; i++) e += L[i] * L[i] + R[i] * R[i];
    env[k] = Math.sqrt(e / (2 * HOP));
  }
  return { name, L, R, env };
}
