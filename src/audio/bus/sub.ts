import { song } from '../../score/song.ts';
import { Ducker, SR, mtof, sat, sin1, type Stereo } from '../dsp.ts';
import { S, buffer, duckHits, foldTail } from './common.ts';

export function renderSub(): Stereo {
  const out = buffer();
  const duck = new Ducker(duckHits, 0.92, 0.055);
  const list = song.subs;
  let i = -1;
  let ph = 0;
  let f = 36.7;
  let env = 0;
  const atk = 1 / (0.005 * SR);
  const rel = 1 / (0.02 * SR);
  const n = out.L.length;
  for (let s = 0; s < n; s++) {
    while (i + 1 < list.length && S(list[i + 1].t) <= s) i++;
    const e = i >= 0 ? list[i] : undefined;
    const u = e ? s / SR - e.t : 0;
    const on = e !== undefined && u < e.dur;
    env = on ? Math.min(1, env + atk) : Math.max(0, env - rel);
    if (env === 0) continue;
    if (e) {
      // Glide to the target note over the last third of the gate.
      const g = e.to === e.note ? 0 : Math.min(1, Math.max(0, (u / e.dur - 0.6) / 0.4));
      const target = mtof(e.note + (e.to - e.note) * g);
      f += (target - f) * 0.0025;
    }
    ph += f / SR;
    if (ph > 1) ph -= 1;
    const v = e ? e.vel : 1;
    // Mostly sine. A trace of second and third harmonic lets small speakers find it.
    const x = sat((sin1(ph) + 0.1 * sin1(ph * 2) + 0.05 * sin1(ph * 3)) * 1.1) * 0.62 * v * env * env * (3 - 2 * env) * duck.at(s);
    out.L[s] = x;
    out.R[s] = x;
  }
  return foldTail(out);
}
