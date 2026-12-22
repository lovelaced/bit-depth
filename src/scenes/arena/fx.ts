// Fills one instance buffer with everything that flies, burns or splashes at a given moment.
import { add, clamp, hash, mix, mul, noise1, norm, smooth, sub } from '../../engine/math.ts';
import type { V3 } from '../../engine/math.ts';
import { RAMP } from '../../engine/ramps.ts';
import { BAR } from '../../timeline.ts';
import { ballAt, balls, beamAt, boltAt, bolts, burstBall, burstRadius, bursts, gates, homerPos, homers, impacts } from './arsenal.ts';
import { BLASTS, MISSILE_COUNT, missile, shipPos } from './stage.ts';
import { VOLLEYS, cannonMouth, gunMuzzle } from './stance.ts';

/** Kinds understood by arena_fx.wgsl. */
const K = { BOLT: 0, BALL: 1, SMOKE: 2, TEXEL: 3, FIRE: 4, BEAM: 5, FLASH: 6, GATE: 7, LOCK: 8 } as const;
export const FX_FLOATS = 16;
export const FX_MAX = 6000;
const NONE: V3 = [0, 0, 0];
const SPLASH_HUES = [RAMP.VEIN_A, RAMP.TRIM, RAMP.SODIUM, RAMP.ACID, RAMP.COLD, RAMP.VEIN_C];

export class Fx {
  readonly data = new Float32Array(FX_MAX * FX_FLOATS);
  count = 0;

  private put(kind: number, a: V3, ra: number, b: V3, rb: number, ramp: number, ramp2: number, lum: number, seed: number, p = 0, q = 0): void {
    if (this.count >= FX_MAX) return;
    const o = this.count++ * FX_FLOATS;
    const d = this.data;
    d[o] = a[0]; d[o + 1] = a[1]; d[o + 2] = a[2]; d[o + 3] = ra;
    d[o + 4] = b[0]; d[o + 5] = b[1]; d[o + 6] = b[2]; d[o + 7] = rb;
    d[o + 8] = kind; d[o + 9] = ramp; d[o + 10] = ramp2; d[o + 11] = lum;
    d[o + 12] = seed; d[o + 13] = p; d[o + 14] = q; d[o + 15] = 0;
  }

  /** b: song bar, w: world bar, cam: camera position, space: portals the camera has crossed. */
  fill(b: number, w: number, cam: V3, space: number): void {
    this.count = 0;
    const flat = b >= 140 && b < 150;
    // Bolts, with a star of light at the muzzle.
    for (const x of bolts) {
      if (w <= x.w || w >= x.end) continue;
      boltAt(x, w, (t, h) => this.put(K.BOLT, t, x.quad ? 0.44 : 0.36, h, x.quad ? 0.52 : 0.44, x.ramp, RAMP.WHITE, 1, x.gun));
    }
    for (const v of VOLLEYS) {
      const age = (w - v.w) * BAR;
      if (age < 0 || age > 0.09) continue;
      for (const g of v.guns) this.put(K.FLASH, gunMuzzle(g, w), (v.quad ? 4.2 : 3.4) * (1 - age / 0.12), NONE, 0, RAMP.WHITE, RAMP.SODIUM, 2.4, v.n * 7 + g, 1 - age / 0.1);
    }
    this.plasma(w);
    // Homing missiles: bodies are drawn as meshes elsewhere, this is their smoke.
    for (const m of homers) {
      if (w <= m.w || w > m.end + 0.35) continue;
      this.trail((q) => homerPos(m, q), m.w, Math.min(w, m.end), w, m.ramp, m.ramp, 0.3, 0.42, m.seed, cam, flat);
    }
    for (let i = 1; i < MISSILE_COUNT; i++) {
      const s = missile(i, w);
      if (!s.alive || s.space !== space || missile(i, w - 0.3).space !== s.space) continue;
      this.trail((q) => missile(i, q).pos, w - 0.3, w, w, RAMP.WHITE, RAMP.STEEL, 0.22, 0.3, i * 3, cam, flat);
    }
    for (const g of gates) {
      const age = w - g.w;
      if (age > -0.12 && age < 0.35) this.put(K.GATE, g.pos, g.r * smooth(-0.12, -0.02, age) * (1 - smooth(0.2, 0.35, age)), add(g.pos, g.n), 0, g.ramp, RAMP.COLD, 1.6, 0);
    }
    if (b > 120.4 && b < 123.9) { // its lens has us: a frame closes in, notch by notch, and locks
      const step = Math.floor((b - 120.5) * 8) / 8;
      const close = b < 120.5 ? 1 : 1 - clamp(step / 1.5);
      const locked = b >= 122;
      this.put(K.LOCK, shipPos(w), mix(5.2, 24, close ** 1.5), NONE, 0, locked ? RAMP.VEIN_A : RAMP.WHITE, 0, locked && Math.floor(b * 8) % 2 ? 0.7 : 1.7, 0, smooth(120.4, 120.5, b), locked ? 1 : 0);
    }
    this.hits(w, cam, flat);
    for (const x of BLASTS) this.blast(x.pos, x.size, (w - x.bar) * BAR, x.bar === 134, cam);
  }

  private plasma(w: number): void {
    for (const x of balls) {
      const s = ballAt(x, w);
      if (s) this.put(K.BALL, s.pos, s.r, s.pos, 0, 0, 0, 1.15, x.seed);
      if (w > x.charge && w < x.w + 0.1) { // light gathers in the throat
        const k = smooth(x.charge, x.w, w);
        this.put(K.FLASH, cannonMouth(w), 9 * k * (1 + 0.15 * noise1(w * 90, 3)), NONE, 0, RAMP.VEIN_A, RAMP.WHITE, 1 + k, x.seed, 0.7);
      }
    }
    for (const x of bursts) {
      for (let k = 0; k < x.n; k++) {
        const r = burstRadius(x, k, w);
        if (w <= x.w || w >= x.ends[k] || r < 0.05) continue;
        const p = burstBall(x, k, w);
        this.put(K.BALL, p, r, p, 0, x.ramps[k], 1, 1.1, k * 1.9 + x.i);
        // A short tail of texels shows which way it turns.
        for (let j = 1; j < 9; j++) {
          const q = w - j * 0.011;
          if (q <= x.w) break;
          const t = burstBall(x, k, q);
          if (Math.hypot(...sub(t, p)) > 30) break; // it has just come back through a wall
          const h = (n: number): number => hash(k * 31 + j * 7 + x.i * 101 + n) - 0.5;
          this.put(K.TEXEL, add(t, mul(norm([h(0), h(1), h(2)]), r * 0.8)), 0.42 * (1 - j / 10), NONE, 0, x.ramps[k], 0, 1.4 * (1 - j / 9), h(3));
        }
      }
    }
    const beam = beamAt(w);
    if (beam && beam.k > 0) {
      this.put(K.BEAM, beam.a, 0.5 * beam.k, beam.b, 0.85 * beam.k, RAMP.TRIM, RAMP.WHITE, 1.4, 1);
      this.put(K.FLASH, beam.b, 6 + 1.2 * noise1(w * 70, 5), NONE, 0, RAMP.WHITE, RAMP.SODIUM, 2.6, 2, 0.8);
      for (let i = 0; i < 40; i++) { // sparks, each on its own short loop
        const t = w * 3 + hash(i * 5);
        const turn = Math.floor(t);
        this.spray(beam.b, beam.n, i + turn * 40, (t - turn) * 0.5, 1, RAMP.SODIUM, 0.38);
      }
    }
  }

  /** Smoke along a path: fat and fading toward its old end. */
  private trail(at: (w: number) => V3, from: number, to: number, w: number, ramp: number, cold: number, life: number, width: number, seed: number, cam: V3, flat: boolean): void {
    const step = 0.022;
    let a = at(to);
    for (let q = to - step; q > from; q -= step) {
      const young = clamp((w - q - step) / life);
      if (young >= 1) break;
      const age = clamp((w - q) / life);
      const c = at(q);
      const near = smooth(6, 20, Math.hypot(...sub(c, cam))); // nothing smears across the lens
      if (near > 0.01) this.put(K.SMOKE, a, width * (0.45 + 2.6 * young), c, width * (0.45 + 2.6 * age), ramp, young < 0.12 ? RAMP.SODIUM : young < 0.4 ? ramp : cold, flat ? 0.5 : mix(1.2, 0.3, smooth(0, 0.35, young)), seed + q * 9, (1 - young) * near, (1 - age) * near);
      a = c;
    }
  }
  /** One texel thrown off a surface, `sec` seconds ago. */
  private spray(p: V3, n: V3, i: number, sec: number, speed: number, ramp: number, big: number): void {
    const h = (k: number): number => hash(i * 7 + k);
    const life = 0.25 + 0.5 * h(5);
    if (sec > life) return;
    const d = norm(add(n, [(h(1) - 0.5) * 2.2, (h(2) - 0.5) * 2.2, (h(3) - 0.5) * 2.2]));
    const v = speed * (10 + 26 * h(4));
    const at = add(p, add(mul(d, (v * (1 - Math.exp(-3 * sec))) / 3), [0, -9 * sec * sec, 0]));
    this.put(K.TEXEL, at, big * (1 - (sec / life) ** 2), NONE, 0, h(6) > 0.8 ? RAMP.WHITE : ramp, 0, 1.8 * (1 - sec / life), h(6));
  }

  private hits(w: number, cam: V3, flat: boolean): void {
    let lo = 0, hi = impacts.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (impacts[m].w < w - 1.75) lo = m + 1; else hi = m;
    }
    for (let i = lo; i < impacts.length && impacts[i].w <= w; i++) {
      const x = impacts[i];
      const sec = (w - x.w) * BAR;
      const seed = i * 131;
      if (x.kind === 'missile' || x.kind === 'ship') this.blast(x.pos, x.size, sec, false, cam);
      if (sec > 0.8) continue;
      if (x.kind === 'bolt') {
        if (sec < 0.1) this.put(K.FLASH, add(x.pos, mul(x.n, 0.5)), 3.4 * (1 - sec / 0.12), NONE, 0, RAMP.WHITE, x.ramp, 2, seed, 1 - sec / 0.12);
      } else if ((x.kind === 'ball' || x.kind === 'plasma') && sec < 0.3) {
        this.put(K.FLASH, add(x.pos, mul(x.n, 1.5)), x.size * 3.4 * (1 - sec / 0.4), NONE, 0, RAMP.WHITE, x.ramp, 2.4, seed, 1 - sec / 0.35);
      }
      const great = x.kind === 'plasma';
      const n = great ? 220 : x.kind === 'bolt' ? 10 : x.kind === 'missile' ? 18 : x.kind === 'ball' ? 34 : 26;
      for (let j = 0; j < n; j++) this.spray(x.pos, x.n, seed + j, sec, great ? 1.5 : x.kind === 'bolt' ? 0.55 : 0.9, great ? SPLASH_HUES[j % 6] : x.ramp, flat ? 0.3 : great ? 0.9 : 0.42);
    }
  }

  /** A fireball: knots of flame that burn from white through orange to soot. The great one keeps its middle clear. */
  private blast(p: V3, size: number, sec: number, great: boolean, cam: V3): void {
    if (sec < 0 || sec > 2.6) return;
    const n = Math.min(26, Math.round(5 + size * 3.2));
    const seed = Math.round((p[0] * 7 + p[1] * 13 + p[2] * 17) * 10);
    if (sec < 0.14) this.put(K.FLASH, p, Math.min(size * 5, 0.42 * Math.hypot(...sub(p, cam))) * (1 - sec / 0.18), NONE, 0, RAMP.WHITE, RAMP.SODIUM, 3, seed, 1 - sec / 0.16);
    for (let i = 0; i < n; i++) {
      const h = (k: number): number => hash(seed + i * 13 + k);
      const life = (0.4 + 0.85 * h(1) + 0.07 * size) * (p[2] === -4 ? 0.55 : 1); // the last one clears quickly: the colors come through it
      const age = (sec - h(2) * 0.1) / life;
      if (age < 0 || age > 1) continue;
      const d = norm([h(3) - 0.5, h(4) - 0.5, h(5) - 0.5]);
      const at = add(p, mul(d, size * (great ? 1.5 : 0.25) + size * (0.4 + 2.0 * h(6)) * (1 - Math.exp(-sec * 5))));
      // Never let a flame sit on the lens.
      const r = size * (0.5 + 0.8 * h(7)) * Math.pow(age, 0.3) * (great ? 0.42 : 1) * smooth(3, 14, Math.hypot(...sub(at, cam)));
      if (r > 0.05) this.put(K.FIRE, at, r, at, 0, RAMP.SODIUM, RAMP.TRIM, 1.9, h(8) * 40, age);
    }
  }
}
